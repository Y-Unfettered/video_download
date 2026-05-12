@echo off
cd /d "D:\视频下载\catcatch-desktop\node_modules\electron\dist"

echo 解压 Electron...
powershell -command "Expand-Archive -Path 'electron-v28.3.3-win32-x64.zip' -DestinationPath 'temp-unpacked' -Force"

echo 创建应用目录...
mkdir temp-unpacked\resources\app 2>nul

echo 复制应用文件...
xcopy /E /I /Y "D:\视频下载\catcatch-desktop\dist\main" "temp-unpacked\resources\app\main"
xcopy /E /I /Y "D:\视频下载\catcatch-desktop\dist\preload" "temp-unpacked\resources\app\preload"
xcopy /E /I /Y "D:\视频下载\catcatch-desktop\dist\renderer" "temp-unpacked\resources\app\renderer"
xcopy /E /I /Y "D:\视频下载\catcatch-desktop\package.json" "temp-unpacked\resources\app\"

echo.
echo 完成！运行应用：
echo temp-unpacked\electron.exe
echo.
pause
