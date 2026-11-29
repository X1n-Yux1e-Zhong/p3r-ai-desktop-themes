@echo off
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0P3R.ps1" -Action Restore
if errorlevel 1 pause
