Option Explicit
Dim fso, shell, scriptDir, uri, nodeScript, cmd, re
If WScript.Arguments.Count < 1 Then WScript.Quit 0
uri = WScript.Arguments(0)
Set re = New RegExp
re.Pattern = "^codex://[A-Za-z0-9._~:/?#\[\]@!$&'()*+,;=%-]+$"
re.IgnoreCase = True
If Not re.Test(uri) Then WScript.Quit 0
Set fso = CreateObject("Scripting.FileSystemObject")
scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
nodeScript = fso.BuildPath(scriptDir, "open-uri.mjs")
Set shell = CreateObject("WScript.Shell")
cmd = "node.exe """ & nodeScript & """ """ & uri & """"
shell.Run cmd, 0, False
