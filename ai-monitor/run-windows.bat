@echo off
chcp 65001 >nul
rem تشغيل خدمة المراقبة على ويندوز — لو وقفت (أو بعد إعادة التشغيل اليومية الساعة 4) ترجع وحدها بعد 5 ثواني
cd /d "%~dp0"
title خدمة المراقبة بالكاميرات
:loop
".venv\Scripts\python.exe" monitor.py
echo الخدمة وقفت — ترجع بعد 5 ثواني...
timeout /t 5 /nobreak >nul
goto loop
