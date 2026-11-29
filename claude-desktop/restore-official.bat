@echo off
rem Double-click to restore the original Claude files from backup-official (pristine).
rem Close Claude completely first (including the tray icon).
rem ASCII only on purpose: cmd.exe reads .bat files in the system code page.
cd /d "%~dp0"
echo Restoring official Claude files from backup-official ...
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0restore-p3r.ps1" -Official
set RC=%ERRORLEVEL%
echo.
if "%RC%"=="0" (echo Result: OK) else (echo Result: FAILED, exit code %RC%. See install.log in this folder.)
if not defined P3R_NOPAUSE pause
exit /b %RC%
