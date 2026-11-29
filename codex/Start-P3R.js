// Windows Script Host entry point for the desktop shortcut.
var files = new ActiveXObject("Scripting.FileSystemObject");
var shell = new ActiveXObject("WScript.Shell");
var project = files.GetParentFolderName(WScript.ScriptFullName);
var launcher = files.BuildPath(project, "P3R.ps1");
var powerShell = files.BuildPath(files.GetSpecialFolder(0).Path, "System32\\WindowsPowerShell\\v1.0\\powershell.exe");

var result = shell.Run('"' + powerShell + '" -NoProfile -NonInteractive -WindowStyle Hidden' +
    ' -ExecutionPolicy RemoteSigned -File "' + launcher + '" -Action Start', 0, true);
if (result !== 0) {
    shell.Popup("Could not open the P3R window. Open Start-P3R.cmd to see the error.", 0, "Codex P3R", 16);
}
WScript.Quit(result);
