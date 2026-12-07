@echo off
rem Stop the lyric sync, the title watcher and the seek service.
rem Only kills processes whose command line mentions our own scripts,
rem so other Node.js programs are left alone.
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$me=$PID; Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $me -and ($_.CommandLine -like '*lyric-sync.mjs*' -or $_.CommandLine -like '*seek-server.mjs*' -or $_.CommandLine -like '*watch-title.ps1*') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"

del /q "%~dp0qrc-tools\.sync.pid" >nul 2>&1
del /q "%~dp0qrc-tools\.watch-title.pid" >nul 2>&1
del /q "%~dp0qrc-tools\.seek.pid" >nul 2>&1

echo Lyrics sync and seek service stopped.
timeout /t 2 >nul
