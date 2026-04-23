@echo off
setlocal
cd /d D:\wechat-codex-multitask-workspace
powershell -NoProfile -ExecutionPolicy Bypass -File "D:\wechat-codex-multitask-workspace\scripts\switch-wechat-account.ps1"
set "EXIT_CODE=%ERRORLEVEL%"
if not "%EXIT_CODE%"=="0" (
  echo.
  echo Launcher exited with code %EXIT_CODE%.
  pause
  exit /b %EXIT_CODE%
)
endlocal
