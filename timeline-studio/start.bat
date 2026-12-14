@echo off
REM Inicia Timeline Studio en http://localhost:8765 y abre el navegador (Edge/Chrome).
cd /d "%~dp0"
set PORT=8765
where python >nul 2>nul
if errorlevel 1 (
  echo No se encontro Python. Abriendo index.html directamente...
  start "" "%~dp0index.html"
  exit /b
)
start "" "http://localhost:%PORT%/index.html"
echo Timeline Studio en http://localhost:%PORT%  (cierra esta ventana para detener)
python -m http.server %PORT% --bind 127.0.0.1
