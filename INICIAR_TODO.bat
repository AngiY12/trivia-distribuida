@echo off
setlocal EnableExtensions EnableDelayedExpansion
cd /d "%~dp0"

set "NODE_ARG=%~1"
set "PEER_IP=%~2"

if defined NODE_ARG (
  if /i "!NODE_ARG!"=="1" goto node_arg_valid
  if /i "!NODE_ARG!"=="2" goto node_arg_valid
  echo.
  echo Uso:
  echo   INICIAR_TODO.bat                  Levanta Node 1 + Node 2 en esta PC.
  echo   INICIAR_TODO.bat 1 ^<IP_PC2^>      Levanta solo Node 1; peer en PC 2.
  echo   INICIAR_TODO.bat 2 ^<IP_PC1^>      Levanta solo Node 2; peer en PC 1.
  pause
  exit /b 1
)
:node_arg_valid

where docker >nul 2>&1
if errorlevel 1 (
  echo.
  echo ERROR: Docker no esta instalado o no esta en el PATH.
  echo Instala Docker Desktop y vuelve a ejecutar este archivo.
  pause
  exit /b 1
)

docker info >nul 2>&1
if not errorlevel 1 goto docker_ready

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

:docker_ready
if defined JOIN_HOST (
  echo Usando JOIN_HOST definido: !JOIN_HOST!
  if not defined JOIN_HOSTS set "JOIN_HOSTS=!JOIN_HOST!"
) else (
  for /f "usebackq tokens=1,* delims==" %%A in (`powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\select-lan-ip.ps1"`) do set "%%A=%%B"
)
if not defined JOIN_HOST (
  set "JOIN_HOST=localhost"
  set "JOIN_HOSTS=localhost"
  echo ADVERTENCIA: no se pudo detectar la IP LAN. El QR usara localhost.
  echo Define la IP manualmente antes de ejecutar: set JOIN_HOST=192.168.x.x
)

echo.
echo IP LAN seleccionada para el QR: !JOIN_HOST!
echo IPs LAN disponibles:           !JOIN_HOSTS!

if defined NODE_ARG goto start_single_node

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
echo   Smart Client: health-check 1 s; failover tras 3 fallos
echo   P2P: heartbeat 0.5 s; timeout 3 s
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
goto finished

:start_single_node
if not defined PEER_IP (
  set /p "PEER_IP=IP LAN de la otra PC (sin http://): "
)
if not defined PEER_IP (
  echo.
  echo ERROR: falta la IP LAN de la otra PC.
  echo Uso: INICIAR_TODO.bat 1 192.168.1.11
  echo      INICIAR_TODO.bat 2 192.168.1.10
  pause
  exit /b 1
)

rem Acepta tanto 192.168.1.11 como http://192.168.1.11:4002/
set "PEER_IP=!PEER_IP:http://=!"
set "PEER_IP=!PEER_IP:https://=!"
for /f "tokens=1 delims=:/" %%A in ("!PEER_IP!") do set "PEER_IP=%%A"
if /i "!PEER_IP!"=="!JOIN_HOST!" (
  echo ADVERTENCIA: la IP del peer coincide con la IP local de esta PC.
  echo Revisa la IP LAN de la otra maquina antes de continuar.
)

if "!NODE_ARG!"=="1" (
  set "SERVICIO=node1"
  set "PEER_NODE=node2"
  set "LOCAL_API=http://!JOIN_HOST!:4001"
  set "PEER_URL=http://!PEER_IP!:4002"
  set "FRONTEND_PORT=8081"
  set "VITE_NODE1_URL=http://!JOIN_HOST!:4001"
  set "VITE_NODE2_URL=http://!PEER_IP!:4002"
  set "VITE_NODE1_FRONTEND_URL=http://!JOIN_HOST!:8081"
  set "VITE_NODE2_FRONTEND_URL=http://!PEER_IP!:8082"
  set "NODE1_PEER_URL=http://!PEER_IP!:4002"
  set "NODE2_PEER_URL="
) else (
  set "SERVICIO=node2"
  set "PEER_NODE=node1"
  set "LOCAL_API=http://!JOIN_HOST!:4002"
  set "PEER_URL=http://!PEER_IP!:4001"
  set "FRONTEND_PORT=8082"
  set "VITE_NODE1_URL=http://!PEER_IP!:4001"
  set "VITE_NODE2_URL=http://!JOIN_HOST!:4002"
  set "VITE_NODE1_FRONTEND_URL=http://!PEER_IP!:8081"
  set "VITE_NODE2_FRONTEND_URL=http://!JOIN_HOST!:8082"
  set "NODE2_PEER_URL=http://!PEER_IP!:4001"
  set "NODE1_PEER_URL="
)

echo.
echo Levantando !SERVICIO! en modo distribuido...
echo   API/WS local:  !LOCAL_API!
echo   Peer !PEER_NODE!:     !PEER_URL!
echo   Frontend:      http://localhost:!FRONTEND_PORT!
echo.
docker compose up -d --build --remove-orphans !SERVICIO!
if errorlevel 1 (
  echo.
  echo ERROR: docker compose no pudo levantar !SERVICIO!.
  echo Revisa Docker Desktop, la IP del peer y los puertos 4001/4002 y 8081/8082.
  pause
  exit /b 1
)

echo.
echo Nodo iniciado en modo distribuido:
echo   Servicio:      !SERVICIO!
echo   API/WS local:  !LOCAL_API!
echo   Peer P2P:      !PEER_URL!
echo   Frontend:      http://localhost:!FRONTEND_PORT!
echo   QR             IP LAN publicada: !JOIN_HOST!
echo   Smart Client:  health-check 1 s; failover tras 3 fallos
echo   P2P:           heartbeat 0.5 s; timeout 3 s
echo.
echo Recuerda permitir en el Firewall de Windows entrantes TCP 4001, 4002,
echo 8081 y 8082 en ambas PCs.
echo.
start "" "http://localhost:!FRONTEND_PORT!"
goto finished

:finished
pause
endlocal
