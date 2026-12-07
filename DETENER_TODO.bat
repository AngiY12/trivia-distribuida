@echo off
setlocal EnableExtensions
cd /d "%~dp0"

where docker >nul 2>&1
if errorlevel 1 (
  echo ERROR: Docker no esta instalado o no esta en el PATH.
  pause
  exit /b 1
)

docker info >nul 2>&1
if errorlevel 1 (
  echo Docker Desktop no esta activo. No hay contenedores que detener.
  pause
  exit /b 0
)

echo Deteniendo los 2 contenedores de nodo y las redes del proyecto...
echo Los volumenes node1-data y node2-data se conservan.
docker compose down --remove-orphans
if errorlevel 1 (
  echo.
  echo ERROR: no se pudieron detener los contenedores.
  pause
  exit /b 1
)

echo.
echo Sistema detenido. Puertos 4001, 4002, 8081 y 8082 liberados.
echo Volumenes conservados. Para borrar tambien las bases de datos:
echo   docker compose down -v
pause
endlocal
