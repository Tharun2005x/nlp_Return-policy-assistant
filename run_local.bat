@echo off
setlocal
cd /d "%~dp0"
if not exist .venv\Scripts\python.exe (
  echo Create the virtual environment first with python -m venv .venv
  exit /b 1
)
if not exist frontend\node_modules (
  call npm.cmd --prefix frontend ci
  if errorlevel 1 exit /b 1
)
call npm.cmd --prefix frontend run build
if errorlevel 1 exit /b 1
.venv\Scripts\python.exe start.py
