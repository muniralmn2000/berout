@echo off
chcp 65001 >nul
cd /d "%~dp0"
title الرابط العام - مستشفى بيروت (Cloudflare)
rem الرابط العام: يفتح المنظومة (نسخة التجربة) من أي مكان عن طريق Cloudflare Tunnel - مجاني
if not exist "cloudflared.exe" (
  echo ما لقيتش cloudflared.exe في فولدر المنظومة - نزّله وحطه هنا
  pause
  exit /b
)
netstat -ano | findstr /r /c:":8797 .*LISTENING" >nul
if errorlevel 1 (
  echo المنظومة طافية - نشغلوها
  start "" "%~dp0تشغيل-التجربة.bat"
  timeout /t 8 >nul
)
echo.
echo نشغلوا الرابط العام... العنوان الثابت يطلع تحت بعد شوية
echo خلي النافذة هذي مفتوحة - لو تسكرت الرابط يوقف
echo.
node tools\public-link.js 8797 data/trial
pause
