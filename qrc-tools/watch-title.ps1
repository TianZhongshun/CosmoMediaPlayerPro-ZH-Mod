# Write the currently playing track ("Title - Artist") to qq-title.txt.
#
# Reads Windows' media session (SMTC) -- the same source the wallpaper uses -- instead of
# the window title. QQ Music drops its window title when minimised to the tray, which made
# the lyric sync lose the track; the media session keeps working either way.
param([switch]$Once)

$ErrorActionPreference = 'SilentlyContinue'
$out = Join-Path $PSScriptRoot 'qq-title.txt'
$lock = Join-Path $PSScriptRoot '.watch-title.pid'
$last = $null

# Single instance. The login shortcut and a manual double-click can both start
# this watcher; without a lock they pile up (each polling SMTC every 600ms).
# A stale PID file must not block a fresh start, so verify the recorded process
# is still alive AND is really another watch-title instance.
if (-not $Once) {
    $oldPid = 0
    if (Test-Path $lock) { $oldPid = [int](Get-Content $lock -Raw) }
    if ($oldPid -gt 0 -and $oldPid -ne $PID) {
        $oldProc = Get-CimInstance Win32_Process -Filter "ProcessId=$oldPid"
        if ($oldProc -and $oldProc.CommandLine -like '*watch-title.ps1*') {
            exit 0
        }
    }
    [System.IO.File]::WriteAllText($lock, [string]$PID)
    try {
        $me = Get-CimInstance Win32_Process -Filter "ProcessId=$PID"
        if ($me -and $me.CommandLine -like '*watch-title.ps1*') {
            [System.IO.File]::WriteAllText($lock, [string]$PID)
        }
    } catch { }
}

try { Add-Type -AssemblyName System.Runtime.WindowsRuntime | Out-Null } catch { }

$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]

function Await($op, $type) {
    try {
        $task = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
        if (-not $task.Wait(3000)) { return $null }
        return $task.Result
    } catch { return $null }
}

$mgrType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime]
$mgr = Await ($mgrType::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])

while ($true) {
    $title = ''
    try {
        $s = $null
        if ($mgr) {
            foreach ($cand in $mgr.GetSessions()) {
                try {
                    if ($cand.GetPlaybackInfo().PlaybackStatus -eq 4) { $s = $cand; break }
                } catch { }
            }
            if (-not $s) { $s = $mgr.GetCurrentSession() }
        }
        if ($s) {
            $p = Await ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
            if ($p -and $p.Title) {
                $title = if ($p.Artist) { $p.Title + ' - ' + $p.Artist } else { $p.Title }
            }
        }
    } catch { }

    $title = $title.Trim()
    if ($title -ne $last) {
        try { [System.IO.File]::WriteAllText($out, $title, (New-Object System.Text.UTF8Encoding($false))) } catch {}
        $last = $title
    }
    if ($Once) { break }
    Start-Sleep -Milliseconds 600
}
