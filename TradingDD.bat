@echo off
setlocal
cd /d "%~dp0"

if not exist "%~dp0node_modules" (
  echo Installing dependencies for the first time...
  call npm.cmd install
  if errorlevel 1 exit /b 1
)

if not exist "%~dp0dist\renderer\index.html" (
  echo Building renderer...
  call npm.cmd run build
  if errorlevel 1 exit /b 1
)

if not exist "%~dp0dist\electron\main.js" (
  echo Building electron main...
  call npm.cmd run build:electron
  if errorlevel 1 exit /b 1
)

start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0."
