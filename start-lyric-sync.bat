@echo off
title Cosmo Live Lyrics Sync
cd /d "%~dp0qrc-tools"

set "NODE_EXE="
where node >nul 2>&1
if %errorlevel%==0 (
    set "NODE_EXE=node"
) else (
    echo Node.js not found. Please install Node.js 22 or newer from https://nodejs.org
    pause
    exit /b
)

rem Remove any orphaned watchers / sync from an earlier session first.
powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command ^
  "$me=$PID; Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $me -and (($_.Name -eq 'powershell.exe' -and $_.CommandLine -like '*watch-title.ps1*') -or ($_.Name -eq 'node.exe' -and $_.CommandLine -like '*lyric-sync.mjs*')) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
if exist "qrc-tools\.watch-title.pid" del /q "qrc-tools\.watch-title.pid" >nul 2>&1
if exist "qrc-tools\.sync.pid" del /q "qrc-tools\.sync.pid" >nul 2>&1

rem Background watcher: writes the current QQ Music song to qq-title.txt
start "" /min powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0qrc-tools\watch-title.ps1"

echo Live lyrics sync is running.
echo Only the song QQ Music is playing right now is loaded -- a few KB, not a big library.
echo Keep this window open. Close it to stop.
echo.
"%NODE_EXE%" lyric-sync.mjs

rem Stop the title watcher when this window closes
taskkill /f /im powershell.exe /fi "WINDOWTITLE eq *watch-title*" >nul 2>&1
pause
