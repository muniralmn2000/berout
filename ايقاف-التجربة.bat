@echo off
chcp 65001 >nul
cd /d "%~dp0"
title ايقاف نسخة التجربة والرابط العام
rem يوقف نسخة التجربة (8797) والرابط العام بس — المنظومة الأصلية (8767) ما تتلمسش
powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -match 'public-link\.js' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }; Get-CimInstance Win32_Process -Filter \"Name='cloudflared.exe'\" | Where-Object { $_.CommandLine -match 'localhost:8797' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }; $c = Get-NetTCPConnection -LocalPort 8797 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1; if ($c) { $p = Get-CimInstance Win32_Process -Filter \"ProcessId=$($c.OwningProcess)\"; $pp = Get-CimInstance Win32_Process -Filter \"ProcessId=$($p.ParentProcessId)\"; if ($pp -and $pp.CommandLine -match 'run\.js') { Stop-Process -Id $pp.ProcessId -Force }; Stop-Process -Id $p.ProcessId -Force }"
echo.
echo   ✓ وقفت نسخة التجربة والرابط العام
pause
