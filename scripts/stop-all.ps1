$ErrorActionPreference = 'SilentlyContinue'
$root = Split-Path -Parent $PSScriptRoot
$dataDir = Join-Path $root 'data'

function Stop-Port {
  param([int]$Port)
  try {
    $owners = @(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue |
      Select-Object -ExpandProperty OwningProcess -Unique)
    foreach ($owner in $owners) {
      if ($owner -and $owner -gt 0) {
        Stop-Process -Id $owner -Force -ErrorAction SilentlyContinue
      }
    }
  } catch { }
}

function Stop-RecordedProcess {
  param([string]$PidFile)
  if (-not (Test-Path -LiteralPath $PidFile)) { return }
  $raw = Get-Content -LiteralPath $PidFile -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($raw -match '^\d+$') {
    $process = Get-Process -Id ([int]$raw) -ErrorAction SilentlyContinue
    if ($process -and $process.ProcessName -eq 'node') {
      Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
    }
  }
  Remove-Item -LiteralPath $PidFile -Force -ErrorAction SilentlyContinue
}

Write-Host 'Deteniendo servicios de trivia...'

if (Test-Path -LiteralPath $dataDir) {
  $pidFiles = @(Get-ChildItem -LiteralPath $dataDir -Filter '*.pid' -File -ErrorAction SilentlyContinue |
    Select-Object -ExpandProperty FullName)
  foreach ($pidFile in $pidFiles) {
    Stop-RecordedProcess -PidFile $pidFile
  }
}

foreach ($port in 4001, 4002, 8080) {
  Stop-Port -Port $port
}

for ($attempt = 0; $attempt -lt 5; $attempt++) {
  $busy = @()
  foreach ($port in 4001, 4002, 8080) {
    if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) {
      $busy += $port
    }
  }
  if ($busy.Count -eq 0) { break }
  foreach ($port in $busy) { Stop-Port -Port $port }
  Start-Sleep -Milliseconds 400
}

$stillBusy = @()
foreach ($port in 4001, 4002, 8080) {
  if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) {
    $stillBusy += $port
  }
}

if ($stillBusy.Count -eq 0) {
  Write-Host 'Servicios detenidos. Puertos 4001, 4002 y 8080 liberados.' -ForegroundColor Green
} else {
  Write-Host ('Advertencia: siguen ocupados los puertos: ' + ($stillBusy -join ', ')) -ForegroundColor Yellow
}

exit 0
