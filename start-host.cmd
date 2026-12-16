@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
pushd "%~dp0" || goto badfolder
if not exist "dist\host.mjs" goto badfiles
if not exist "dist\index.html" goto badfiles
node -e "const v=process.versions.node.split('.').map(Number);process.exit(v[0]>22||(v[0]===22&&v[1]>=18)?0:1)" >nul 2>&1
if errorlevel 1 goto badnode
echo Tank Trouble - Windows host
echo.
echo [1] This PC only - test using two browser windows
echo [2] Local network - play with another device on the same network
echo [3] Public HTTPS proxy - TCP 4173
choice /c 123 /n /m "Choose [1/2/3]: "
if errorlevel 255 goto failed
if errorlevel 3 goto proxy
if errorlevel 2 goto lan
if not errorlevel 1 goto done
node "dist\host.mjs"
if errorlevel 1 goto failed
goto done
:lan
node "dist\host.mjs" --lan
if errorlevel 1 goto failed
goto done
:proxy
node "dist\host.mjs" --proxy
if errorlevel 1 goto failed
goto done
:badnode
echo Install Node.js 22.18 or newer from https://nodejs.org/en/download
echo Then close this window and open start-host.cmd again.
goto failed
:badfiles
echo Missing game files. Use Extract All on the ZIP before starting it.
goto failed
:badfolder
echo Could not open the game folder. Extract all files to a local folder and retry.
pause
exit /b 1
:failed
echo.
pause
popd
exit /b 1
:done
popd
exit /b 0
