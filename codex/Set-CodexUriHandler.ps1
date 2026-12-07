[CmdletBinding()]
param(
    [ValidateSet('Install', 'Uninstall', 'Status')]
    [string]$Action = 'Install'
)

$ErrorActionPreference = 'Stop'
$bareShellKey = 'HKCU:\Software\Classes\codex\shell'
$progIdKey = 'HKCU:\Software\Classes\CodexP3R.UriHandler'
$progIdCmdKey = Join-Path $progIdKey 'shell\open\command'
$capKey = 'HKCU:\Software\CodexP3R\Capabilities'
$urlAssocKey = Join-Path $capKey 'URLAssociations'
$regAppsKey = 'HKCU:\Software\RegisteredApplications'
$vbsPath = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot 'src\open-uri.vbs'))
$expectedCmd = "wscript.exe //B //NoLogo `"$vbsPath`" `"%1`""

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public class CodexAssocCheck {
  [DllImport("Shlwapi.dll", CharSet = CharSet.Unicode)]
  public static extern int AssocQueryString(uint flags, uint str, string pszAssoc, string pszExtra, StringBuilder pszOut, ref uint pcchOut);
  [DllImport("Shell32.dll")]
  public static extern void SHChangeNotify(uint wEventId, uint uFlags, IntPtr dwItem1, IntPtr dwItem2);
  public static string Query(string assoc, uint str) {
    uint len = 1024;
    var sb = new StringBuilder((int)len);
    int hr = AssocQueryString(0, str, assoc, "open", sb, ref len);
    return hr == 0 ? sb.ToString() : ("HR=0x" + hr.ToString("X8"));
  }
  public static void NotifyChanged() {
    SHChangeNotify(0x08000000, 0x0000, IntPtr.Zero, IntPtr.Zero);
  }
}
'@ -ErrorAction SilentlyContinue

if ($Action -eq 'Install') {
    if (-not (Test-Path -LiteralPath $vbsPath -PathType Leaf)) {
        throw "Missing URI forwarder script: $vbsPath"
    }
    if (Test-Path $bareShellKey) {
        Remove-Item -Path $bareShellKey -Recurse -Force
    }
    New-Item -Path $progIdCmdKey -Force | Out-Null
    Set-ItemProperty -Path $progIdKey -Name '(default)' -Value 'Codex P3R'
    Set-ItemProperty -Path $progIdKey -Name 'FriendlyTypeName' -Value 'Codex P3R'
    Set-ItemProperty -Path $progIdKey -Name 'URL Protocol' -Value ''
    Set-ItemProperty -Path $progIdCmdKey -Name '(default)' -Value $expectedCmd

    New-Item -Path $urlAssocKey -Force | Out-Null
    Set-ItemProperty -Path $capKey -Name 'ApplicationName' -Value 'Codex P3R'
    Set-ItemProperty -Path $capKey -Name 'ApplicationDescription' -Value 'Routes codex:// links into the P3R themed Codex desktop window'
    Set-ItemProperty -Path $urlAssocKey -Name 'codex' -Value 'CodexP3R.UriHandler'

    New-Item -Path $regAppsKey -Force | Out-Null
    Set-ItemProperty -Path $regAppsKey -Name 'CodexP3R' -Value 'Software\CodexP3R\Capabilities'

    [CodexAssocCheck]::NotifyChanged()
    Write-Output "Registered Codex P3R protocol handler (CodexP3R.UriHandler)."
} elseif ($Action -eq 'Uninstall') {
    if (Test-Path $bareShellKey) { Remove-Item -Path $bareShellKey -Recurse -Force }
    if (Test-Path $progIdKey) { Remove-Item -Path $progIdKey -Recurse -Force }
    if (Test-Path 'HKCU:\Software\CodexP3R') { Remove-Item -Path 'HKCU:\Software\CodexP3R' -Recurse -Force }
    if (Test-Path $regAppsKey) { Remove-ItemProperty -Path $regAppsKey -Name 'CodexP3R' -ErrorAction SilentlyContinue }
    [CodexAssocCheck]::NotifyChanged()
    Write-Output 'Removed Codex P3R protocol handler registration.'
}

[PSCustomObject]@{
    EffectiveCommand = [CodexAssocCheck]::Query('codex', 1)
    EffectiveProgId  = [CodexAssocCheck]::Query('codex', 20)
    RegisteredProgId = if (Test-Path $progIdCmdKey) { (Get-ItemProperty $progIdCmdKey).'(default)' } else { $null }
} | ConvertTo-Json
