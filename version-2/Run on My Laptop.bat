@echo off
rem Quick start, for a laptop that already has Node.js.
title CareToken
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Use "Run on Any Laptop.bat" instead.
  pause
  exit /b 1
)
echo.
echo   Starting CareToken...
node scripts\launch.js --quick %*
if errorlevel 1 pause
