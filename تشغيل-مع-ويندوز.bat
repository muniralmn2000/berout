@echo off
chcp 65001 >nul
cd /d "%~dp0"
title تشغيل منظومة مستشفى بيروت مع ويندوز
rem يحط اختصار لـ "تشغيل-دائم.vbs" في فولدر بدء التشغيل — المنظومة تشتغل وحدها كل ما الجهاز يفتح
rem للإلغاء: شغّل الملف هذا مرة ثانية واختار 2
echo.
echo   1 = المنظومة تشتغل وحدها مع ويندوز
echo   2 = الغي التشغيل التلقائي
echo.
set /p CH=اختار 1 او 2 ثم Enter:
set "LNK=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\منظومة-مستشفى-بيروت.lnk"
if "%CH%"=="2" (
  del "%LNK%" 2>nul
  echo.
  echo   ✓ اتلغى — المنظومة ما تشتغلش وحدها مع ويندوز
  pause
  exit /b
)
powershell -NoProfile -ExecutionPolicy Bypass -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:LNK); $s.TargetPath='wscript.exe'; $s.Arguments='\"%~dp0تشغيل-دائم.vbs\"'; $s.WorkingDirectory='%~dp0'; $s.Description='منظومة مستشفى بيروت'; $s.Save()"
if exist "%LNK%" (
  echo.
  echo   ✓ تمام — من توّا المنظومة تشتغل وحدها كل ما الجهاز يفتح
  echo     ولو طاحت لأي سبب ترجع وحدها خلال ثواني
) else (
  echo.
  echo   ✕ ما نجحش — جرّب تشغّل الملف كمسؤول
)
pause
