param(
  [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$backendDir = Join-Path $root 'backend'
$frontendDir = Join-Path $root 'frontend'
$dataDir = Join-Path $root 'data'

if (-not (Test-Path -LiteralPath $dataDir)) {
  New-Item -ItemType Directory -Path $dataDir | Out-Null
}

$nodeCommand = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCommand) {
  Write-Host 'ERROR: Node.js no esta instalado o no esta en el PATH.' -ForegroundColor Red
  exit 1
}
$nodeExe = $nodeCommand.Source

function Stop-Port {
  param([int]$Port)
  $owners = @(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue |
    Select-Object -ExpandProperty OwningProcess -Unique)
  foreach ($owner in $owners) {
    if ($owner -and $owner -gt 0) {
      try { Stop-Process -Id $owner -Force -ErrorAction Stop } catch { }
    }
  }
}

function Stop-RecordedProcess {
  param([string]$PidFile)
  if (-not (Test-Path -LiteralPath $PidFile)) { return }
  $raw = Get-Content -LiteralPath $PidFile -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($raw -match '^\d+$') {
    $process = Get-Process -Id ([int]$raw) -ErrorAction SilentlyContinue
    if ($process -and $process.ProcessName -eq 'node') {
      try { Stop-Process -Id $process.Id -Force -ErrorAction Stop } catch { }
    }
  }
  Remove-Item -LiteralPath $PidFile -Force -ErrorAction SilentlyContinue
}

function Test-NewerSources {
  param([string]$SourceDir, [string]$Artifact)
  if (-not (Test-Path -LiteralPath $Artifact)) { return $true }
  $artifactTime = (Get-Item -LiteralPath $Artifact).LastWriteTimeUtc
  $newest = Get-ChildItem -LiteralPath $SourceDir -Recurse -File -ErrorAction SilentlyContinue |
    Sort-Object -Property LastWriteTimeUtc -Descending |
    Select-Object -First 1
  if ($null -eq $newest) { return $false }
  return ($newest.LastWriteTimeUtc -gt $artifactTime)
}

function Invoke-BuildIfNeeded {
  param(
    [string]$Directory,
    [string]$SourceDir,
    [string]$Artifact,
    [string]$Label
  )
  $modules = Join-Path $Directory 'node_modules'
  if (-not (Test-Path -LiteralPath $modules)) {
    Write-Host "Instalando dependencias de $Label..."
    Push-Location -LiteralPath $Directory
    try {
      & npm install
      if ($LASTEXITCODE -ne 0) { throw "Fallo npm install de $Label" }
    } finally { Pop-Location }
  }
  if (Test-NewerSources -SourceDir $SourceDir -Artifact $Artifact) {
    Write-Host "Compilando $Label..."
    Push-Location -LiteralPath $Directory
    try {
      & npm run build
      if ($LASTEXITCODE -ne 0) { throw "Fallo la compilacion de $Label" }
    } finally { Pop-Location }
  }
}

Write-Host 'Deteniendo procesos anteriores en los puertos 4001, 4002 y 8080...'
foreach ($name in 'node1', 'node2', 'frontend') {
  Stop-RecordedProcess -PidFile (Join-Path $dataDir ($name + '.run.pid'))
}
Stop-RecordedProcess -PidFile (Join-Path $dataDir 'node1.pid')
Stop-RecordedProcess -PidFile (Join-Path $dataDir 'node2.pid')
foreach ($port in 4001, 4002, 8080) {
  Stop-Port -Port $port
}
Start-Sleep -Milliseconds 700

foreach ($name in 'node1', 'node2', 'frontend') {
  foreach ($suffix in '.run.log', '.run.err.log') {
    Remove-Item -LiteralPath (Join-Path $dataDir ($name + $suffix)) -Force -ErrorAction SilentlyContinue
  }
}

Invoke-BuildIfNeeded -Directory $backendDir -SourceDir (Join-Path $backendDir 'src') `
  -Artifact (Join-Path $backendDir 'dist\main.js') -Label 'backend'
Invoke-BuildIfNeeded -Directory $frontendDir -SourceDir (Join-Path $frontendDir 'src') `
  -Artifact (Join-Path $frontendDir 'dist\index.html') -Label 'frontend'

function Start-NodeProcess {
  param(
    [string]$Name,
    [hashtable]$Environment,
    [string]$WorkingDirectory,
    [string]$Arguments
  )
  foreach ($key in $Environment.Keys) {
    Set-Item -Path ('Env:' + $key) -Value ([string]$Environment[$key])
  }
  $stdout = Join-Path $dataDir ($Name + '.run.log')
  $stderr = Join-Path $dataDir ($Name + '.run.err.log')
  $process = Start-Process -FilePath $nodeExe -ArgumentList $Arguments `
    -WorkingDirectory $WorkingDirectory -WindowStyle Hidden `
    -RedirectStandardOutput $stdout -RedirectStandardError $stderr -PassThru
  Set-Content -LiteralPath (Join-Path $dataDir ($Name + '.run.pid')) `
    -Value $process.Id -Encoding ASCII
  return $process
}

Write-Host 'Iniciando Node 1 (:4001)...'
$null = Start-NodeProcess -Name 'node1' -WorkingDirectory $backendDir -Arguments 'dist/main.js' -Environment @{
  NODE_ID    = 'node1'
  PORT       = '4001'
  PEER_ID    = 'node2'
  PEER_URL   = 'http://127.0.0.1:4002'
  ROLE       = 'active'
  PUBLIC_URL = 'http://localhost:4001'
  DB_PATH    = (Join-Path $dataDir 'node1.db')
}

Write-Host 'Iniciando Node 2 (:4002)...'
$null = Start-NodeProcess -Name 'node2' -WorkingDirectory $backendDir -Arguments 'dist/main.js' -Environment @{
  NODE_ID    = 'node2'
  PORT       = '4002'
  PEER_ID    = 'node1'
  PEER_URL   = 'http://127.0.0.1:4001'
  ROLE       = 'passive'
  PUBLIC_URL = 'http://localhost:4002'
  DB_PATH    = (Join-Path $dataDir 'node2.db')
}

Write-Host 'Iniciando frontend (:8080)...'
$null = Start-NodeProcess -Name 'frontend' -WorkingDirectory $frontendDir -Arguments 'server.mjs' -Environment @{
  PORT = '8080'
}

function Test-Endpoint {
  param([string]$Url)
  try {
    Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 2 | Out-Null
    return $true
  } catch {
    return $false
  }
}

Write-Host 'Esperando a que los servicios respondan...'
$deadline = (Get-Date).AddSeconds(30)
$ready = @{ node1 = $false; node2 = $false; frontend = $false }
while ((Get-Date) -lt $deadline) {
  if (-not $ready.node1) { $ready.node1 = Test-Endpoint 'http://127.0.0.1:4001/health' }
  if (-not $ready.node2) { $ready.node2 = Test-Endpoint 'http://127.0.0.1:4002/health' }
  if (-not $ready.frontend) { $ready.frontend = Test-Endpoint 'http://127.0.0.1:8080/' }
  if ($ready.node1 -and $ready.node2 -and $ready.frontend) { break }
  Start-Sleep -Milliseconds 400
}

function Get-HealthText {
  param([string]$Url)
  try {
    $health = Invoke-RestMethod -Uri $Url -TimeoutSec 2
    return ('role={0} term={1} seq={2}' -f $health.role, $health.term, $health.lastSeq)
  } catch {
    return 'sin respuesta'
  }
}

Write-Host ''
Write-Host 'Sistema iniciado' -ForegroundColor Green
Write-Host ('  Nodo 1   http://localhost:4001   ' + (Get-HealthText 'http://127.0.0.1:4001/health'))
Write-Host ('  Nodo 2   http://localhost:4002   ' + (Get-HealthText 'http://127.0.0.1:4002/health'))
if ($ready.frontend) {
  Write-Host '  Frontend http://localhost:8080' -ForegroundColor Green
} else {
  Write-Host '  Frontend http://localhost:8080   (aun no responde)' -ForegroundColor Yellow
}
Write-Host ''
Write-Host 'Para apagar todo ejecuta DETENER_TODO.bat'

if (-not $NoBrowser -and $ready.frontend) {
  try {
    Start-Process 'http://localhost:8080'
  } catch {
    Write-Host 'No se pudo abrir el navegador automaticamente.' -ForegroundColor Yellow
  }
}

if ($ready.frontend) { exit 0 } else { exit 1 }
