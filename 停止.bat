@echo off
setlocal
cd /d "%~dp0"

powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='SilentlyContinue'; $stopped=$false; if (Test-Path 'data\server.json') { try { $j = Get-Content 'data\server.json' -Raw | ConvertFrom-Json; if ($j.pid -and (Get-Process -Id $j.pid -ErrorAction SilentlyContinue)) { Stop-Process -Id $j.pid -Force; $stopped=$true; Remove-Item 'data\server.json' -Force -ErrorAction SilentlyContinue } } catch {} }; if ($stopped) { Write-Host '画境后台服务已停止。' } else { Write-Host '画境当前没有在运行。' }"

ping -n 3 127.0.0.1 >nul
