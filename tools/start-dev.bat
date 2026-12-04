@echo off
chcp 65001 >nul
title DDL Guard - Dev
cd /d "%~dp0.."
set DDLG_OFFLINE=1
set DDLG_NO_POPUP=1
set DDLG_PANEL_PORT=47825
set DDLG_PUB_PORT=47826
echo.
echo 开发面板：http://127.0.0.1:47825
echo 只写本机 data，不碰 Supabase；不弹提醒。
echo.
node app\scripts\panel.mjs
if errorlevel 1 (
  echo.
  echo 面板退出了，先看上面的报错。
  pause
)
