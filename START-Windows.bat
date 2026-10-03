@echo off
rem TAPIK Online on a Windows PC (requires Node.js LTS from nodejs.org)
cd /d "%~dp0"
where node >nul 2>&1 || (echo Node.js is not installed. Download LTS from https://nodejs.org & pause & exit /b)
start "" http://localhost:8765/
node server\server.js
pause
