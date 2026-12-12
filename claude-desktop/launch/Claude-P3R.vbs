Option Explicit
' Claude - P3R edition. Runs the PowerShell launcher fully hidden (no console).
Dim fso, sh, ps
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
ps = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName)) & "\Start-Claude-P3R.ps1"
sh.Run "powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & ps & """", 0, False
