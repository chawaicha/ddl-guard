@echo off
chcp 65001 >nul
title DDL Guard - Reminder Test
cd /d "%~dp0.."
rem Local reminder test. Do NOT set DDLG_NO_POPUP here.
set "DDLG_OFFLINE=1"
set "DDLG_NO_POPUP="
set "DDL_BROWSER_HEADLESS="
set "DDLG_PANEL_PORT=47831"
set "DDLG_PUB_PORT=47832"
rem Stop any production alarm first, then this panel starts a local alarm.
node app\scripts\alarm.mjs stop >nul 2>&1
echo.
echo Reminder test panel: http://127.0.0.1:47831
echo This window WILL pop soft/chase reminders.
echo To stop: create an empty file at ddl-guard\data\remind-stop,
echo or just close this window.
echo.
node app\scripts\panel.mjs
if errorlevel 1 (
  echo.
  echo Panel exited. Read the error above.
  pause
)
