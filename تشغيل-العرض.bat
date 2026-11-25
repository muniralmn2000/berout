@echo off
chcp 65001 >nul
cd /d "%~dp0"
title سيرفر منظومة مستشفى بيروت
start "" http://localhost:8767
node server\app.js
pause
