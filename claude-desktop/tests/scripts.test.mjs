import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { root } from './_helpers.mjs';

function ps1Files() {
  const out = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('backup-')) continue;
      if (entry.name === 'node_modules' || entry.name === 'out') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.ps1')) out.push(full);
    }
  };
  walk(root);
  return out.sort();
}

const scripts = ps1Files();
assert.ok(scripts.length >= 7, `expected at least 7 PS scripts, got ${scripts.length}`);

test('every non-ASCII PowerShell script is saved as UTF-8 with BOM', () => {
  for (const file of scripts) {
    const buf = fs.readFileSync(file);
    const bom = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
    const body = bom ? buf.subarray(3) : buf;
    const nonAscii = body.some((byte) => byte >= 0x80);
    if (nonAscii) assert.ok(bom, `${path.basename(file)} contains non-ASCII but lacks a UTF-8 BOM`);
  }
  for (const name of ['Install-DesktopShortcuts.ps1', 'setup-p3r.ps1', 'p3r-common.ps1']) {
    const file = path.join(root, name);
    assert.ok(fs.existsSync(file), `${name} missing`);
    const buf = fs.readFileSync(file);
    assert.deepEqual([...buf.subarray(0, 3)], [0xef, 0xbb, 0xbf], `${name} BOM`);
  }
});

test('Windows PowerShell 5.1 parses every script without errors', { timeout: 120000 }, () => {
  const quote = (value) => `'${value.replace(/'/g, "''")}'`;
  const command = [
    `$root = ${quote(root)};`,
    '$bad = @();',
    "Get-ChildItem -LiteralPath $root -Recurse -Filter *.ps1 -File |",
    "  Where-Object { $_.FullName -notmatch '\\\\backup-(official|current)\\\\' -and $_.FullName -notmatch '\\\\node_modules\\\\' } |",
    '  ForEach-Object {',
    '    $tokens = $null; $errors = $null;',
    '    [void][System.Management.Automation.Language.Parser]::ParseFile($_.FullName, [ref]$tokens, [ref]$errors);',
    '    if ($errors.Count -gt 0) { $bad += ($_.FullName + ": " + $errors[0].Message) }',
    '  };',
    "if ($bad.Count -gt 0) { Write-Output ($bad -join ' || '); exit 1 } else { Write-Output 'PSPARSE_OK' }"
  ].join('\n');
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
    encoding: 'utf8',
    timeout: 110000
  });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /PSPARSE_OK/);
});

test('VBS launchers run hidden (window style 0, no wait) and stay ASCII', () => {
  for (const name of ['launch/Claude-P3R.vbs', 'launch/Claude-Vanilla.vbs']) {
    const file = path.join(root, name);
    const buf = fs.readFileSync(file);
    assert.ok(buf.every((byte) => byte < 0x80), `${name} must stay ASCII for cscript/wscript`);
    const text = buf.toString('ascii');
    assert.match(text, /sh\.Run\s+"powershell\.exe.*?",\s*0,\s*False/, `${name} hidden launch`);
    assert.match(text, /-WindowStyle Hidden/, `${name} hides the PowerShell window`);
    assert.doesNotMatch(text, /,\s*1,\s*True/);
  }
});

test('dual-entry launchers toggle mode.json in the right direction', () => {
  const p3r = fs.readFileSync(path.join(root, 'Start-Claude-P3R.ps1'), 'utf8');
  const vanilla = fs.readFileSync(path.join(root, 'Start-Claude-Vanilla.ps1'), 'utf8');
  assert.ok(p3r.includes('Set-P3RMode $true'));
  assert.ok(vanilla.includes('Set-P3RMode $false'));
  for (const text of [p3r, vanilla]) {
    assert.ok(text.includes('Get-ClaudeLaunchTarget'));
    assert.ok(text.includes('explorer.exe'));
    assert.ok(text.includes('-DryRun'));
  }
});

test('common helpers resolve the dynamic AppsFolder target and never overwrite mode.json', () => {
  const common = fs.readFileSync(path.join(root, 'p3r-common.ps1'), 'utf8');
  assert.ok(common.includes('shell:AppsFolder'));
  assert.ok(common.includes('Get-AppxPackage'));
  assert.ok(common.includes('PackageFamilyName'));
  assert.ok(common.includes('Application Id'));
  assert.ok(common.includes('function Set-P3RMode'));
  assert.ok(common.includes('function Install-WebAssets'));
  assert.match(common, /if \(-not \(Test-Path -LiteralPath \$P3RMode\)\)/);
});

test('shortcut installer extracts the icon at install time and supports dry-run/force', () => {
  const text = fs.readFileSync(path.join(root, 'Install-DesktopShortcuts.ps1'), 'utf8');
  assert.ok(text.includes('ExtractAssociatedIcon'));
  assert.ok(text.includes("Join-Path $P3RHome 'assets'"));
  assert.ok(text.includes("Join-Path $iconDir 'claude.ico'"));
  assert.ok(text.includes('-DryRun'));
  assert.ok(text.includes('-Force'));
  assert.ok(text.includes('Claude · P3R 版'));
  assert.ok(text.includes('Claude · 原版干活'));
});

test('shortcut installer dry-run does not write anything and exits cleanly', { timeout: 120000 }, () => {
  const result = spawnSync('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-File', path.join(root, 'Install-DesktopShortcuts.ps1'), '-DryRun'
  ], { encoding: 'utf8', timeout: 110000 });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(`${result.stdout}\n${result.stderr}`, /DryRun:/);
});
