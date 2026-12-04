@echo off
setlocal
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-all.ps1"
if errorlevel 1 (
  echo.
  echo No se pudo iniciar el sistema. Revisa los mensajes anteriores.
  pause
)
endlocal
