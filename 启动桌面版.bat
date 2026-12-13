@echo off
chcp 65001 >nul
title 相册系统 - 桌面版
cd /d "%~dp0"

echo ============================================
echo   相册系统 - Electron 桌面版
echo ============================================
echo.

where node >nul 2>nul
if errorlevel 1 goto NO_NODE
goto NODE_OK

:NO_NODE
echo [错误] 构建需要 Node.js，请先安装 Node.js 22.5 或更高版本。
echo 如果已有打包好的 exe，可直接双击 release-app 目录下的程序，无需 Node。
echo.
pause
exit /b 1

:NODE_OK
if exist "node_modules" goto DEPS_OK
echo [安装] 首次运行，正在安装依赖，请稍候...
call npm install
if errorlevel 1 goto DEPS_FAIL

:DEPS_OK
echo [构建] 正在构建前端...
call npm run build
if errorlevel 1 goto BUILD_FAIL

echo [启动] 正在打开桌面应用...
set ELECTRON_RUN_AS_NODE=
start "" "%~dp0node_modules\electron\dist\electron.exe" .
echo.
echo 提示：关闭应用窗口即可退出。
echo 如需生成可独立运行的 exe，执行: npm run dist
echo.
timeout /t 3 /nobreak >nul
exit /b 0

:DEPS_FAIL
echo [错误] 依赖安装失败，请检查网络后重试。
pause
exit /b 1

:BUILD_FAIL
echo [错误] 前端构建失败。
pause
exit /b 1
