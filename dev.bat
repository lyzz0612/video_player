@echo off
chcp 65001 >nul
setlocal
title 片库 - 本地开发
cd /d "%~dp0"

echo ============================================================
echo   片库 本地开发
echo ============================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [x] 找不到 Node.js，请先装 Node 22 以上。
  pause
  exit /b 1
)
echo [1/3] Node
node -v

if not exist "node_modules\expo\package.json" (
  echo [2/3] 首次安装依赖，会比较慢...
  call pnpm install
  if errorlevel 1 (
    echo [x] 依赖安装失败。
    pause
    exit /b 1
  )
) else (
  echo [2/3] 依赖已就绪
)

echo [3/3] 启动两个窗口：
echo       - 本地测试服务器（core + SQLite，端口 8099）
echo       - 网页界面（端口 8081，/api 会转发到 8099）
echo.
echo   浏览器会自动打开 http://localhost:8081
echo   关掉这两个窗口就停了。
echo.

start "片库 dev-server" cmd /k pnpm dev:server
timeout /t 4 >nul
start "片库 web" cmd /k pnpm web

timeout /t 6 >nul
start "" "http://localhost:8081"

exit /b 0