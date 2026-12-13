@echo off
chcp 65001 >nul
title 相册系统 - 打包桌面版
cd /d "%~dp0"

echo ============================================
echo   相册系统 - 打包为免安装桌面应用
echo ============================================
echo.

where node >nul 2>nul
if errorlevel 1 goto NO_NODE
goto NODE_OK

:NO_NODE
echo [错误] 需要 Node.js 22.5+，请先安装。
pause
exit /b 1

:NODE_OK
echo [1/5] 检查 Electron 运行时...
if exist "node_modules\electron\dist\electron.exe" goto STEP2
echo [提示] Electron 二进制缺失，正在安装...
call npm install

:STEP2
echo [2/5] 构建前端...
call npm run build
if errorlevel 1 goto BUILD_FAIL

echo [3/5] 组装应用目录...
if exist "release-app" rmdir /s /q "release-app"
mkdir "release-app\resources\app"

xcopy /E /I /Y /Q "node_modules\electron\dist\*" "release-app\" >nul
xcopy /E /I /Y /Q "electron" "release-app\resources\app\electron" >nul
xcopy /E /I /Y /Q "server" "release-app\resources\app\server" >nul
xcopy /E /I /Y /Q "dist" "release-app\resources\app\dist" >nul
xcopy /E /I /Y /Q "node_modules" "release-app\resources\app\node_modules" >nul
copy /Y "package.json" "release-app\resources\app\" >nul
if exist "release-app\resources\default_app.asar" del /q "release-app\resources\default_app.asar"

echo [4/5] 重命名主程序...
copy /Y "release-app\electron.exe" "release-app\相册系统.exe" >nul

echo [5/5] 完成！
echo.
echo ============================================
echo  桌面应用已生成：release-app\相册系统.exe
echo  双击即可运行，无需 Node.js 或浏览器。
echo.
echo  数据目录：release-app\resources\app\data\
echo  如需生成带安装向导的 NSIS 安装包，执行: npm run dist
echo ============================================
echo.
pause
exit /b 0

:BUILD_FAIL
echo [错误] 构建失败。
pause
exit /b 1
