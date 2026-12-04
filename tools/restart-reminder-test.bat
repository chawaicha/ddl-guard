@echo off
chcp 65001 >nul
title DDL Guard - Restart Reminder Test
cd /d "%~dp0.."
echo.
echo Stopping old DDL Guard panel / alarm / reminder processes...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0stop-ddlg.ps1"
timeout /t 2 >nul
echo.
echo Starting one fresh reminder test panel in this window...
call "%~dp0start-reminder-test.bat"
