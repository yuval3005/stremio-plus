@echo off
title Stremio Plus
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Installing it now...
  winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
  echo.
  echo Node.js was installed. Please CLOSE this window and double-click Start-Stremio-Plus.bat again.
  pause
  exit /b
)

where pnpm >nul 2>nul
if errorlevel 1 (
  echo Installing pnpm...
  call npm install -g pnpm
)

if not exist node_modules (
  echo First run: installing files, this takes a few minutes...
  call pnpm install
)

echo Starting Stremio Plus... your browser will open in a moment.
start "" cmd /c "timeout /t 25 >nul & start https://127.0.0.1:47831"
call pnpm start
pause
