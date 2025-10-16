@echo off
echo Starting Surgical Valuation App...
echo.

REM Start Node.js server in a new window
start "Node.js Server" cmd /k "cd /d %~dp0 && npm start"

REM Wait a few seconds for server to start
timeout /t 5 /nobreak

REM Start Cloudflare Tunnel in a new window
start "Cloudflare Tunnel" cmd /k "cd /d %~dp0 && cloudflared.exe tunnel --config config.yml run surgical-valuation"

echo.
echo ========================================
echo Surgical Valuation App is starting...
echo ========================================
echo.
echo Local URL: http://localhost:3001
echo Public URL: https://valuation.cidrum.com
echo.
echo Both servers are running in separate windows.
echo Close those windows to stop the servers.
echo ========================================
