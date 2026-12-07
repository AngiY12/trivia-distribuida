@echo off
setlocal EnableExtensions EnableDelayedExpansion
cd /d "%~dp0"

where docker >nul 2>&1
if errorlevel 1 (
  echo.
  echo ERROR: Docker no esta instalado o no esta en el PATH.
  echo Instala Docker Desktop y vuelve a ejecutar este archivo.
  pause
  exit /b 1
)

docker info >nul 2>&1
if errorlevel 1 (
  echo Docker Desktop no esta activo. Iniciandolo...
  if exist "%ProgramFiles%\Docker\Docker\Docker Desktop.exe" (
    start "" "%ProgramFiles%\Docker\Docker\Docker Desktop.exe"
  ) else (
    echo No se encontro Docker Desktop en la ruta habitual.
  )

  set /a tries=0
  :wait_docker
  timeout /t 2 /nobreak >nul
  docker info >nul 2>&1
  if not errorlevel 1 goto docker_ready
  set /a tries+=1
  if !tries! GEQ 60 (
    echo.
    echo ERROR: Docker Desktop no respondio despues de 120 segundos.
    pause
    exit /b 1
  )
  echo Esperando a Docker Desktop... !tries!/60
  goto wait_docker
)

:docker_ready
if defined JOIN_HOST (
  echo Usando JOIN_HOST definido: !JOIN_HOST!
) else (
  for /f "usebackq delims=" %%I in (`powershell -NoProfile -Command "$cfg = Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -ne $null -and $_.NetAdapter.Status -eq 'Up' -and $_.InterfaceAlias -notmatch 'vEthernet|VirtualBox|VMware|WSL|Docker|Loopback|Tailscale|Hyper-V' } | Sort-Object { $_.NetAdapter.InterfaceMetric } | Select-Object -First 1; if ($cfg) { $cfg.IPv4Address.IPAddress }"`) do set "JOIN_HOST=%%I"
)
if not defined JOIN_HOST (
  set "JOIN_HOST=localhost"
  echo ADVERTENCIA: no se pudo detectar la IP LAN. El QR usara localhost.
  echo Define la IP manualmente antes de ejecutar: set JOIN_HOST=192.168.x.x
)

echo.
echo Reconstruyendo y levantando los 2 nodos completos (backend + frontend)...
set "SERVICIOS=node1 node2"
docker compose up -d --build --remove-orphans %SERVICIOS%
if errorlevel 1 (
  echo.
  echo ERROR: docker compose no pudo levantar el sistema.
  echo Revisa que Docker Desktop este activo y que los puertos 4001, 4002, 8081 y 8082 esten libres.
  pause
  exit /b 1
)

echo.
echo Sistema iniciado:
echo   Nodo 1  Frontend http://localhost:8081   API/WS http://localhost:4001
echo   Nodo 2  Frontend http://localhost:8082   API/WS http://localhost:4002
echo   Cada contenedor incluye backend + frontend + SQLite WAL local.
echo   QR      IP LAN publicada: !JOIN_HOST!
echo.
echo   Si la IP del QR no es correcta, cierra esta ventana y ejecuta:
echo     set JOIN_HOST=192.168.x.x
echo     INICIAR_TODO.bat
echo.
echo Subdominios locales opcionales (agrega a C:\Windows\System32\drivers\etc\hosts):
echo   127.0.0.1 nodo1.trivia.local
echo   127.0.0.1 nodo2.trivia.local
echo   Nodo 1  http://nodo1.trivia.local:8081
echo   Nodo 2  http://nodo2.trivia.local:8082
echo.
start "" "http://localhost:8081"
pause
endlocal
