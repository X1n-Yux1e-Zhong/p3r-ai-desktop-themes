@echo off
setlocal
set "SCRIPT=%~dp0server.mjs"
where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js not found in PATH. Please install Node.js 22+ first.
  pause
  exit /b 1
)
start "" /b node "%SCRIPT%"
echo P3R Media Server started on http://127.0.0.1:47319
echo Check health: http://127.0.0.1:47319/health
endlocal
