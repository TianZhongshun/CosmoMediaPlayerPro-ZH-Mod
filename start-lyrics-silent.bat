@echo off
rem Silent start: same as start-lyric-sync.bat but no console output.
rem Used by the Startup shortcut so nothing flashes at login.
cd /d "%~dp0qrc-tools"

set "NODE_EXE="
where node >nul 2>&1
if %errorlevel%==0 (
    set "NODE_EXE=node"
) else (
    echo Node.js was not found. Install it from https://nodejs.org (LTS), then run this again.
    exit /b 1
)

if not exist "qq-title.txt" type nul > "qq-title.txt"

rem Remove any orphaned watchers / sync from an earlier session before starting
rem a fresh pair. Matches only our own command lines, so other processes are safe.
powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command ^
  "$me=$PID; Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $me -and (($_.Name -eq 'powershell.exe' -and $_.CommandLine -like '*watch-title.ps1*') -or ($_.Name -eq 'node.exe' -and $_.CommandLine -like '*lyric-sync.mjs*')) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
if exist ".watch-title.pid" del /q ".watch-title.pid" >nul 2>&1
if exist ".sync.pid" del /q ".sync.pid" >nul 2>&1

rem Reads the playing track from the Windows media session, so it still works
rem when QQ Music is minimised to the tray.
start "" /b powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0qrc-tools\watch-title.ps1"
"%NODE_EXE%" lyric-sync.mjs
