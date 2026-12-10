@echo off
chcp 65001 >nul
setlocal EnableExtensions
title 片库 本地开发
cd /d "%~dp0"

echo ============================================================
echo   片库 本地开发
echo ============================================================
echo.

where node >nul 2>nul
if errorlevel 1 goto :no_node

where pnpm >nul 2>nul
if errorlevel 1 goto :no_pnpm

if not exist "node_modules\expo\package.json" goto :install
echo [1/3] 依赖已就绪
goto :ports

:install
echo [1/3] 首次安装依赖，会比较慢...
call pnpm install
if errorlevel 1 goto :install_failed

:ports
set "API_PORT=8099"
set "WEB_PORT=8081"
set "STARTED="

rem 已经在跑就不重复启动（会话复用，库在 data\）
call :probe http://localhost:%API_PORT%/healthz
if "%PROBE%"=="ok" goto :api_running
echo [2/3] 启动本地测试服务器（%API_PORT%）
start "片库 dev-server" cmd /k pnpm dev:server
set "STARTED=1"
call :wait http://localhost:%API_PORT%/healthz 40
if "%PROBE%"=="ok" goto :api_ok
echo [x] 本地测试服务器没起来，看刚弹出的窗口里的报错。
goto :fail

:api_running
echo [2/3] 本地测试服务器已在 %API_PORT% 运行，复用

:api_ok
call :probe http://localhost:%WEB_PORT%/
if "%PROBE%"=="ok" goto :web_running
echo [3/3] 启动网页界面（%WEB_PORT%）
start "片库 web" cmd /k pnpm web
set "STARTED=1"
call :wait http://localhost:%WEB_PORT%/ 60
if "%PROBE%"=="ok" goto :web_ok
echo [x] 网页界面没起来，看刚弹出的窗口里的报错。
goto :fail

:web_running
echo [3/3] 网页界面已在 %WEB_PORT% 运行，复用

:web_ok
echo.
echo   地址： http://localhost:%WEB_PORT%
if defined STARTED echo   服务在刚弹出的窗口里，关掉就停。
if not defined STARTED echo   服务是之前起的，本窗口关了不影响。
echo.
start "" "http://localhost:%WEB_PORT%"
exit /b 0

rem ---- 探测一个地址是否能通，结果放 PROBE
:probe
set "PROBE=no"
curl -s -o nul -m 2 %~1
if not errorlevel 1 set "PROBE=ok"
exit /b 0

rem ---- 反复探测直到通或超时（次数 × 1 秒）
:wait
set "PROBE=no"
set /a WAITED=0
:wait_loop
call :probe %~1
if "%PROBE%"=="ok" exit /b 0
set /a WAITED+=1
if %WAITED% GEQ %~2 exit /b 1
ping -n 2 127.0.0.1 >nul
goto :wait_loop

:no_node
echo [x] 找不到 Node.js，请先装 Node 22 以上：https://nodejs.org
goto :fail

:no_pnpm
echo [x] 找不到 pnpm。先执行： npm i -g pnpm
goto :fail

:install_failed
echo [x] 依赖安装失败，看上面的报错。

:fail
echo.
pause
exit /b 1
