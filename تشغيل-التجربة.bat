@echo off
chcp 65001 >nul
cd /d "%~dp0"
title نسخة التجربة الحقيقية - مستشفى بيروت
rem نسخة التجربة: تشغيل فعلي وفاضية، بياناتها في data\trial ومنفصلة عن المنظومة الأصلية
if not exist "data\trial\hospital.db" (
  echo ما لقيتش نسخة التجربة في data\trial
  pause
  exit /b
)
netstat -ano | findstr /r /c:":8797 .*LISTENING" >nul
if not errorlevel 1 (
  echo نسخة التجربة شغالة من قبل - نفتحلك المتصفح
  start "" http://localhost:8797
  timeout /t 3 >nul
  exit /b
)
set PORT=8797
set HTTPS_PORT=8447
set DATA_DIR=data\trial
start "" http://localhost:8797
node server\run.js
pause
