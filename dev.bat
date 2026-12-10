@echo off
setlocal EnableExtensions
cd /d "%~dp0"

echo ==================================================
echo   Video Player - local dev
echo ==================================================
echo.
echo   dir : %CD%
echo.

where node >nul 2>nul
if errorlevel 1 goto no_node
where pnpm >nul 2>nul
if errorlevel 1 goto no_pnpm

if not exist "node_modules\expo\package.json" goto install
echo [1/3] deps: ok
goto ports

:install
echo [1/3] installing deps (first run, slow)...
call pnpm install
if errorlevel 1 goto install_failed

:ports
set "API_PORT=8099"
set "WEB_PORT=8081"
set "STARTED="

call :probe http://localhost:%API_PORT%/healthz
if "%PROBE%"=="ok" goto api_running
echo [2/3] starting dev-server on port %API_PORT%
start "video-player dev-server" cmd /k pnpm dev:server
set "STARTED=1"
call :wait http://localhost:%API_PORT%/healthz 40
if "%PROBE%"=="ok" goto api_ok
echo [x] dev-server did not start. Check the new window for the error.
goto fail

:api_running
echo [2/3] dev-server already running on %API_PORT%, reusing

:api_ok
call :probe http://localhost:%WEB_PORT%/
if "%PROBE%"=="ok" goto web_running
echo [3/3] starting web UI on port %WEB_PORT%
start "video-player web" cmd /k pnpm web
set "STARTED=1"
call :wait http://localhost:%WEB_PORT%/ 60
if "%PROBE%"=="ok" goto web_ok
echo [x] web UI did not start. Check the new window for the error.
goto fail

:web_running
echo [3/3] web UI already running on %WEB_PORT%, reusing

:web_ok
echo.
echo   open : http://localhost:%WEB_PORT%
if defined STARTED echo   servers run in the new windows; close them to stop.
if not defined STARTED echo   servers were already running before this window.
echo.
start "" "http://localhost:%WEB_PORT%"
exit /b 0

:probe
set "PROBE=no"
curl -s -o nul -m 2 %~1
if not errorlevel 1 set "PROBE=ok"
exit /b 0

:wait
set "PROBE=no"
set /a WAITED=0
:wait_loop
call :probe %~1
if "%PROBE%"=="ok" exit /b 0
set /a WAITED+=1
if %WAITED% GEQ %~2 exit /b 1
ping -n 2 127.0.0.1 >nul
goto wait_loop

:no_node
echo [x] Node.js not found. Install Node 22 or newer: https://nodejs.org
goto fail

:no_pnpm
echo [x] pnpm not found. Run: npm i -g pnpm
goto fail

:install_failed
echo [x] pnpm install failed. See the error above.

:fail
echo.
pause
exit /b 1
