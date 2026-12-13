@echo off
chcp 65001 >nul
title 相册系统 - 一键启动
cd /d "%~dp0"

echo ============================================
echo   相册系统 Local Photo Album
echo ============================================
echo.

where node >nul 2>nul
if errorlevel 1 goto NO_NODE
node -v
goto NODE_OK

:NO_NODE
echo [错误] 未检测到 Node.js。
echo 请先安装 Node.js 22.5 或更高版本: https://nodejs.org
echo.
pause
exit /b 1

:NODE_OK
if exist "node_modules" goto DEPS_OK
echo [安装] 首次运行，正在安装依赖，请稍候...
call npm install
if errorlevel 1 goto DEPS_FAIL

:DEPS_OK
if not exist "data" mkdir data
echo.
echo [启动] 后端服务  http://localhost:3001
start "相册系统-后端" cmd /k "node --disable-warning=ExperimentalWarning server/index.js"
echo [启动] 前端服务  http://localhost:5173
start "相册系统-前端" cmd /k "npx vite --host"

echo.
echo [等待] 正在等待服务启动...
timeout /t 5 /nobreak >nul
start "" "http://localhost:5173"

echo.
echo ============================================
echo  已打开浏览器，可以开始使用了。
echo   1. 左侧点"导入文件夹"，双击进入目录后导入
echo   2. 关闭"相册系统-后端/前端"窗口即可停止服务
echo   3. 数据保存在 data\album.db
echo ============================================
echo.
pause
exit /b 0

:DEPS_FAIL
echo [错误] 依赖安装失败，请检查网络后重试。
echo.
pause
exit /b 1
