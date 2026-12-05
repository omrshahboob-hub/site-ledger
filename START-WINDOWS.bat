@echo off
chcp 65001 >nul
title Site Ledger
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 goto nonode

if exist node_modules goto envcheck
echo Installing (first time only, needs internet)...
call npm install --omit=dev
if errorlevel 1 goto failed

:envcheck
if exist .env goto run
echo.
set /p OWNER=Type your email (this will be the platform owner account): 
> .env echo OWNER_EMAIL=%OWNER%
>> .env echo COOKIE_SECURE=0
>> .env echo PORT=3000

:run
echo.
echo ============================================================
echo  Site Ledger is starting. The browser will open by itself.
echo  FIRST RUN ONLY: copy the "Temporary password" shown below.
echo  Keep this window open while you use the system.
echo ============================================================
echo.
start "" cmd /c "timeout /t 4 >nul & start http://localhost:3000"
node --disable-warning=ExperimentalWarning --env-file-if-exists=.env server.js
pause
exit /b

:nonode
echo Node.js is not installed.
echo Download the LTS version from nodejs.org, install it, then run this file again.
start https://nodejs.org
pause
exit /b

:failed
echo Installation failed. Check the internet connection and try again.
pause
