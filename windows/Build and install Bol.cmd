@echo off
rem Double-click to update Bol, build its installer and install it. After this, start Bol from the Start menu
rem or the desktop icon. Needs Git and Node.js 22+ (and Claude Code signed in, for the default backend).
setlocal
cd /d "%~dp0"

echo Updating Bol...
git pull
if errorlevel 1 echo Couldn't update from GitHub; building what's here.

echo Installing packages (first time takes a few minutes)...
call npm install --no-audit --no-fund
if errorlevel 1 goto failed

echo Building the installer...
call npm run dist
if errorlevel 1 goto failed

for %%f in ("dist\Bol-Setup-*.exe") do set "SETUP=%%f"
if not defined SETUP goto failed

echo Closing any running Bol, then installing...
taskkill /im Bol.exe /f >nul 2>&1
start "" /wait "%SETUP%"
echo Done. Bol is installed: start it from the Start menu or the desktop icon.
pause
exit /b 0

:failed
echo.
echo Something went wrong above. Copy the last lines and send them to Claude.
pause
exit /b 1
