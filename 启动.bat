@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title 画境 · AI 绘画工坊

set "NODE_EXE="
where node >nul 2>nul
if not errorlevel 1 set "NODE_EXE=node"
if not defined NODE_EXE if exist "%LOCALAPPDATA%\Programs\DeepSeek Harness\resources\runtime\primary-runtime\dependencies\node\bin\node.exe" set "NODE_EXE=%LOCALAPPDATA%\Programs\DeepSeek Harness\resources\runtime\primary-runtime\dependencies\node\bin\node.exe"
if not defined NODE_EXE if exist "%ProgramFiles%\nodejs\node.exe" set "NODE_EXE=%ProgramFiles%\nodejs\node.exe"
if not defined NODE_EXE if exist "%ProgramFiles(x86)%\nodejs\node.exe" set "NODE_EXE=%ProgramFiles(x86)%\nodejs\node.exe"
if not defined NODE_EXE if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "NODE_EXE=%LOCALAPPDATA%\Programs\nodejs\node.exe"

if not defined NODE_EXE (
  echo.
  echo   未找到 Node.js 运行时。
  echo   请先安装 Node.js 20 或更高版本：https://nodejs.org/
  echo.
  pause
  exit /b 1
)

if not exist "data" mkdir "data"

rem 带 --console 参数：保留黑窗口并显示日志（排查问题用）
if /i "%~1"=="--console" (
  "%NODE_EXE%" server.js
  if errorlevel 1 pause
  exit /b
)

rem 默认：后台隐藏启动（不保留黑窗口）；若已在运行则直接打开已有页面
powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command "$ErrorActionPreference='SilentlyContinue'; if (Test-Path 'data\server.json') { try { $j = Get-Content 'data\server.json' -Raw | ConvertFrom-Json; if ($j.pid -and (Get-Process -Id $j.pid -ErrorAction SilentlyContinue)) { Start-Process $j.url; exit 0 } } catch {} }; Start-Process -FilePath '%NODE_EXE%' -ArgumentList 'server.js' -WindowStyle Hidden -RedirectStandardOutput 'data\server.log' -RedirectStandardError 'data\server.err.log'"
exit /b 0
