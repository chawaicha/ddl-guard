@echo off
rem keep CRLF (Windows) - do not convert to LF
chcp 65001 >nul
title DDL Guard - Demo
cd /d "%~dp0.."
set DDLG_OFFLINE=1
set "DDL_BROWSER_HEADLESS="

echo.
echo [1/2] 写入演示任务（强制本地，不写 Supabase）...
node tools\seed-demo.mjs
if errorlevel 1 (
  echo.
  echo 演示数据没写进去，先看上面的报错。
  pause
  exit /b 1
)

if /i "%~1"=="seed-only" exit /b 0

echo.
echo [2/2] 启动面板...
echo 浏览器会自动打开 127.0.0.1:47823；大约 3 分钟后弹追杀。
echo 关掉这个窗口就停止面板。
echo.
node app\scripts\panel.mjs
if errorlevel 1 (
  echo.
  echo 面板退出了，先看上面的报错。
  pause
)
