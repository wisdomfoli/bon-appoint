@echo off
rem Double-clic sur Windows : lance la caisse et l'ouvre dans le navigateur.
cd /d "%~dp0"
if "%PORT%"=="" set PORT=4300
curl -sf -o nul http://localhost:%PORT%/api/commerces
if not errorlevel 1 (
  start "" http://localhost:%PORT%
  exit /b 0
)
where npm >nul 2>nul
if errorlevel 1 (
  echo Node.js manque. Installez-le depuis https://nodejs.org puis recommencez.
  pause
  exit /b 1
)
echo Installation en cours si besoin...
call npm install --no-audit --no-fund
if errorlevel 1 (
  echo Installation impossible. Regardez la connexion internet puis recommencez.
  pause
  exit /b 1
)
echo Gardez ce terminal ouvert pendant la vente : le fermer stoppe la caisse.
call npm start -- --ouvrir
pause
