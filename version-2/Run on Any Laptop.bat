@echo off
rem Sets up a Windows laptop from nothing: Node.js, libraries, checks, repairs, start.
setlocal
title CareToken setup
cd /d "%~dp0"
if not exist "scripts\launch.js" (
  echo.
  echo   Extract the whole ZIP file first, then run this file from the extracted folder.
  pause
  exit /b 1
)
echo.
echo   Checking this laptop...
call :check
if not errorlevel 1 goto start

echo   Node.js 22 or newer is needed. Installing it from the official source...
echo   Windows may ask for permission.
where winget >nul 2>nul
if errorlevel 1 goto manual
call winget install --id OpenJS.NodeJS.LTS --exact --source winget
rem A new program is not on this window's path yet.
set "PATH=%ProgramFiles%\nodejs;%PATH%"
call :check
if errorlevel 1 goto manual

:start
node scripts\launch.js %*
if errorlevel 1 pause
exit /b

:manual
echo.
echo   Node.js could not be installed automatically.
echo   Install the LTS version from the page that opens, then run this file again.
start "" https://nodejs.org/en/download
pause
exit /b 1

:check
where node >nul 2>nul || exit /b 1
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)"
exit /b
