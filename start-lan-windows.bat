@echo off
rem Agent Office - open to phones on the same Wi-Fi. Windows will ask to allow Node.
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 18 or newer is required. Install it from https://nodejs.org and run this file again.
  pause
  exit /b 1
)
set OFFICE_HOST=0.0.0.0
echo The addresses to open on your phone are printed below.
node server.js
pause
