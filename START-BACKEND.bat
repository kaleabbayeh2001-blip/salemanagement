@echo off
echo ================================================
echo  STIKA DMS — Backend API Server
echo  Four P Trading PLC
echo ================================================
echo.
echo Starting backend on http://localhost:3001
echo.
cd /d "%~dp0backend"
npm run dev
pause
