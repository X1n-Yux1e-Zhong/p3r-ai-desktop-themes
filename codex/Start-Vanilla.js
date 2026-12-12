// Windows Script Host entry point for the vanilla Codex desktop shortcut.
var files = new ActiveXObject("Scripting.FileSystemObject");
var shell = new ActiveXObject("WScript.Shell");
var project = files.GetParentFolderName(WScript.ScriptFullName);
var launcher = files.BuildPath(project, "Start-Vanilla.ps1");
var powerShell = files.BuildPath(files.GetSpecialFolder(0).Path, "System32\\WindowsPowerShell\\v1.0\\powershell.exe");

var result = shell.Run('"' + powerShell + '" -NoProfile -NonInteractive -WindowStyle Hidden' +
    ' -ExecutionPolicy Bypass -File "' + launcher + '"', 0, true);
if (result !== 0) {
    shell.Popup("Could not open vanilla Codex. Run Start-Vanilla.ps1 to see the error.", 0, "Codex Vanilla", 16);
}
WScript.Quit(result);
