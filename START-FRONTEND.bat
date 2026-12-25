@echo off
echo ================================================
echo  STIKA DMS — Frontend Web Application
echo  Four P Trading PLC
echo ================================================
echo.
echo Starting frontend on http://localhost:5173
echo.
cd /d "%~dp0frontend"
npm run dev
pause
