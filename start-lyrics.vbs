' Start the lyric sync with no window at all.
'
' Double-click THIS instead of the .bat. There is no console window, so there is
' nothing to close by accident -- the sync keeps running until you run stop-lyrics.bat
' or sign out.
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

base = fso.GetParentFolderName(WScript.ScriptFullName)
bat = base & "\start-lyrics-silent.bat"

If Not fso.FileExists(bat) Then
    MsgBox "start-lyrics-silent.bat not found next to this file.", 16, "Cosmo lyrics"
    WScript.Quit 1
End If

' 0 = hidden window, False = do not wait
sh.Run """" & bat & """", 0, False
