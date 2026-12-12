@echo off
rem Agent Office - light interface on this PC only
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 18 or newer is required. Install it from https://nodejs.org and run this file again.
  pause
  exit /b 1
)
set OFFICE_HOST=127.0.0.1
start "" http://localhost:4173/light
node server.js --light
pause
