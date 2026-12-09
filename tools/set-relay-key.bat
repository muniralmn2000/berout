@echo off
cd /d "%~dp0.."
node --no-warnings tools\set-relay-key.js
echo.
pause
