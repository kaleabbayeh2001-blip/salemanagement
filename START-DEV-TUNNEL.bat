@echo off
echo ================================================
echo  STIKA DMS — Dev Server + Cloudflare Tunnel
echo  Four P Trading PLC
echo ================================================
echo.

REM ── Check cloudflared exists ──────────────────────
if not exist "C:\tools\cloudflared.exe" (
    echo [ERROR] cloudflared.exe not found at C:\tools\cloudflared.exe
    echo.
    echo  Please download it from:
    echo  https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe
    echo  and save it as C:\tools\cloudflared.exe
    echo.
    pause
    exit /b 1
)

REM ── Start Backend ─────────────────────────────────
echo [1/3] Starting Backend on port 5000...
start "STIKA Backend" cmd /k "cd /d "%~dp0backend" && npm run dev"

REM ── Wait for backend to be ready ──────────────────
echo       Waiting 5 seconds for backend to initialize...
timeout /t 5 /nobreak >nul

REM ── Start Frontend ────────────────────────────────
echo [2/3] Starting Frontend on port 5173...
start "STIKA Frontend" cmd /k "cd /d "%~dp0frontend" && npm run dev"

REM ── Wait for frontend to be ready ─────────────────
echo       Waiting 8 seconds for frontend to initialize...
timeout /t 8 /nobreak >nul

REM ── Start Cloudflare Tunnel ───────────────────────
echo [3/3] Starting Cloudflare Tunnel...
echo.
echo ================================================
echo  Look for the HTTPS URL below and open it
echo  on your phone to test GPS features.
echo.
echo  Example:
echo  https://something-random.trycloudflare.com
echo ================================================
echo.
start "STIKA Tunnel" cmd /k "C:\tools\cloudflared.exe tunnel --url http://localhost:5173"

echo.
echo  All three windows are now open.
echo  Check the "STIKA Tunnel" window for your HTTPS URL.
echo.
pause
