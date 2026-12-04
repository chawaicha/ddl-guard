@echo off
rem keep CRLF (Windows) - do not convert to LF
chcp 65001 >nul
title DDL Guard
cd /d "%~dp0"
set "DDL_BROWSER_HEADLESS="

echo.
echo 启动 DDL Guard（使用 ddl-guard\.env 的配置；没有 .env 就自动用本地 JSON）...
echo 浏览器会自动打开 127.0.0.1:47823。
echo.
node app\scripts\panel.mjs
if errorlevel 1 (
  echo.
  echo 面板退出了，先看上面的报错。
  pause
)
