# 在启动器拉起 Codex 之前，确保 ~\.codex\config.toml 的 [desktop].appearanceTheme 为目标主题（"dark" 或 "light"）。
# 规则：只做这一处最小文本替换；值已是目标值就不写、也不留新备份；改动前留 .bak；
#       原子写（临时文件 -> 校验 -> 替换）；任何失败只回滚并返回 error，绝不阻断 Codex 启动。
# 安全：绝不在输出、日志或异常信息里打印配置内容（可能含密钥 / token），只报路径与原因。
param(
  [string]$DefaultCodexConfigPath = (Join-Path $env:USERPROFILE '.codex\config.toml')
)

function Get-TomlLineTable([string]$text) {
  # 逐行索引：Start=行首下标，Length=不含换行的长度，Next=下一行行首，HasNewline=该行是否以换行结束
  $lines = New-Object System.Collections.ArrayList
  $start = 0
  for ($i = 0; $i -lt $text.Length; $i++) {
    if ($text[$i] -eq [char]"`n") {
      $len = $i - $start
      if ($len -gt 0 -and $text[$i - 1] -eq [char]"`r") { $len-- }
      [void]$lines.Add(@{ Start = $start; Length = $len; Next = $i + 1; HasNewline = $true })
      $start = $i + 1
    }
  }
  if ($start -lt $text.Length) {
    [void]$lines.Add(@{ Start = $start; Length = $text.Length - $start; Next = $text.Length; HasNewline = $false })
  }
  return ,$lines
}

function Find-TomlSection([string]$text, [string]$name) {
  # 返回 @{ HeaderIndex; BodyStart; BodyEnd }（BodyEnd 为下一个表头行下标，或行数），找不到返回 $null
  $lines = Get-TomlLineTable $text
  $headerRe = [regex]('^\s*\[\s*' + [regex]::Escape($name) + '\s*\]\s*(#.*)?$')
  $anyHeaderRe = [regex]'^\s*\['
  $headerIndex = -1
  for ($i = 0; $i -lt $lines.Count; $i++) {
    if ($headerRe.IsMatch($text.Substring($lines[$i].Start, $lines[$i].Length))) { $headerIndex = $i; break }
  }
  if ($headerIndex -lt 0) { return $null }
  $bodyEnd = $lines.Count
  for ($i = $headerIndex + 1; $i -lt $lines.Count; $i++) {
    if ($anyHeaderRe.IsMatch($text.Substring($lines[$i].Start, $lines[$i].Length))) { $bodyEnd = $i; break }
  }
  return @{ HeaderIndex = $headerIndex; BodyStart = $headerIndex + 1; BodyEnd = $bodyEnd; Lines = $lines }
}

function Get-DesktopThemeLine([string]$text) {
  # 在 [desktop] 段里找 appearanceTheme 行；返回 @{ LineIndex; Match; Section } 或 @{ Section = $null } / @{ LineIndex = -1; Section }
  $section = Find-TomlSection $text 'desktop'
  if (-not $section) { return @{ Section = $null; LineIndex = -1 } }
  $pattern = @'
^(?<pre>\s*(?:"appearanceTheme"|appearanceTheme)\s*=\s*)(?<val>"(?:[^"\\]|\\.)*"|'[^']*'|[^\s#]+)(?<post>\s*(?:#.*)?)$
'@
  $keyRe = [regex]$pattern
  $lines = $section.Lines
  for ($i = $section.BodyStart; $i -lt $section.BodyEnd; $i++) {
    $content = $text.Substring($lines[$i].Start, $lines[$i].Length)
    $m = $keyRe.Match($content)
    if ($m.Success) { return @{ Section = $section; LineIndex = $i; Match = $m } }
  }
  return @{ Section = $section; LineIndex = -1 }
}

function Get-TomlNewline([string]$text) {
  if ($text.Contains("`r`n")) { return "`r`n" }
  return "`n"
}

function Set-DesktopThemeInText([string]$src, [string]$Theme = 'dark') {
  # 返回 @{ Text = 新文本; Changed = 是否有变化 }；结构异常时 throw
  if ($Theme -cne 'dark' -and $Theme -cne 'light') { throw '不支持的主题值。' }
  $quoted = '"' + $Theme + '"'
  $nl = Get-TomlNewline $src
  $found = Get-DesktopThemeLine $src

  if (-not $found.Section) {
    # 整段缺失：在文件末尾补一个 [desktop]
    $prefix = if ($src.Length -eq 0) { '' }
              elseif ($src.EndsWith("`n")) { $nl }
              else { $nl + $nl }
    $block = $prefix + '[desktop]' + $nl + 'appearanceTheme = ' + $quoted + $nl
    return @{ Text = $src + $block; Changed = $true }
  }

  $lines = $found.Section.Lines
  if ($found.LineIndex -ge 0) {
    $m = $found.Match
    $bare = $m.Groups['val'].Value.Trim('"').Trim("'")
    if ($bare -ceq $Theme) { return @{ Text = $src; Changed = $false } }
    $line = $lines[$found.LineIndex]
    $newContent = $m.Groups['pre'].Value + $quoted + $m.Groups['post'].Value
    $text = $src.Substring(0, $line.Start) + $newContent + $src.Substring($line.Start + $line.Length)
    return @{ Text = $text; Changed = $true }
  }

  # 段在、键缺：插到 [desktop] 段最后一个非空行之后
  $last = -1
  for ($i = $found.Section.BodyStart; $i -lt $found.Section.BodyEnd; $i++) {
    if ($src.Substring($lines[$i].Start, $lines[$i].Length).Trim().Length -gt 0) { $last = $i }
  }
  if ($last -lt 0) {
    # 空段：直接接在表头行后
    $header = $lines[$found.Section.HeaderIndex]
    if ($header.HasNewline) {
      $text = $src.Insert($header.Next, 'appearanceTheme = ' + $quoted + $nl)
    } else {
      $text = $src + $nl + 'appearanceTheme = ' + $quoted
    }
    return @{ Text = $text; Changed = $true }
  }
  $tail = $lines[$last]
  if ($tail.HasNewline) {
    $text = $src.Insert($tail.Next, 'appearanceTheme = ' + $quoted + $nl)
  } else {
    $text = $src + $nl + 'appearanceTheme = ' + $quoted
  }
  return @{ Text = $text; Changed = $true }
}

function Test-DesktopThemeText([string]$oldText, [string]$newText, [string]$Theme = 'dark') {
  # 返回空串表示通过；否则返回原因。只比对结构，不泄漏配置内容。
  $found = Get-DesktopThemeLine $newText
  if (-not $found.Section) { return '改后找不到 [desktop] 段。' }
  if ($found.LineIndex -lt 0) { return '改后 [desktop] 里没有 appearanceTheme。' }
  $val = $found.Match.Groups['val'].Value.Trim('"').Trim("'")
  if ($val -cne $Theme) { return ('改后 appearanceTheme 的值不是 ' + $Theme + '。') }

  $nlRe = [regex]"`r?`n"
  $oldLines = $nlRe.Split($oldText)
  $newLines = $nlRe.Split($newText)
  $i = 0
  $min = [Math]::Min($oldLines.Count, $newLines.Count)
  while ($i -lt $min -and $oldLines[$i] -ceq $newLines[$i]) { $i++ }
  $j = 0
  while ($j -lt ($min - $i) -and
         $oldLines[$oldLines.Count - 1 - $j] -ceq $newLines[$newLines.Count - 1 - $j]) { $j++ }
  $oldEnd = $oldLines.Count - 1 - $j
  $newEnd = $newLines.Count - 1 - $j
  if ($oldEnd -lt $i) { $oldMid = @() } else { $oldMid = @($oldLines[$i..$oldEnd]) }
  if ($newEnd -lt $i) { $newMid = @() } else { $newMid = @($newLines[$i..$newEnd]) }
  if ($newMid.Count -lt 1) { return '没有检测到改动。' }
  $themeLines = @($newMid | Where-Object { $_ -match '^\s*(?:"appearanceTheme"|appearanceTheme)\s*=' })
  if ($themeLines.Count -ne 1) { return '改动区域里 appearanceTheme 行数不对。' }
  $quotedPattern = [regex]::Escape('"' + $Theme + '"')
  if ($themeLines[0] -notmatch $quotedPattern) { return ('改动区域里没有写入 "' + $Theme + '"。') }
  $unexpected = @($newMid | Where-Object {
      $_.Trim().Length -gt 0 -and
      $_ -notmatch '^\s*\[desktop\]\s*$' -and
      $_ -notmatch '^\s*(?:"appearanceTheme"|appearanceTheme)\s*=' })
  if ($unexpected.Count -gt 0) { return '改动区域里出现了预期之外的行。' }
  if (($newMid.Count - $oldMid.Count) -gt 8) { return '改动的行数超出预期。' }
  return ''
}

function Write-AtomicText([string]$Path, [string]$Text, [string]$BackupPath) {
  # 临时文件 -> 校验 -> 替换；失败回滚到备份
  $enc = [Text.Encoding]::GetEncoding(28591)
  $tmp = $Path + '.tmp-appearance'
  try {
    [IO.File]::WriteAllBytes($tmp, $enc.GetBytes($Text))
    if (-not ($enc.GetString([IO.File]::ReadAllBytes($tmp)) -ceq $Text)) { throw '临时文件写入不完整。' }
    try { [IO.File]::Replace($tmp, $Path, $null) }
    catch { Move-Item -LiteralPath $tmp -Destination $Path -Force -ErrorAction Stop }
    if (-not ($enc.GetString([IO.File]::ReadAllBytes($Path)) -ceq $Text)) { throw '写回后复验不一致。' }
  } catch {
    $reason = $_.Exception.Message
    try { if ($BackupPath -and (Test-Path -LiteralPath $BackupPath)) { Copy-Item -LiteralPath $BackupPath -Destination $Path -Force -ErrorAction Stop } } catch {}
    if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue }
    throw $reason
  }
}

function Set-CodexDarkAppearance {
  <#
    确保 [desktop].appearanceTheme 为目标主题（默认 "dark"，支持 "light"）。
    返回 'unchanged' / 'changed' / 'missing' / 'error: <原因>'，永不 throw，永不阻断调用方。
  #>
  param(
    [string]$Path = $DefaultCodexConfigPath,
    [ValidateSet('dark', 'light')]
    [string]$Theme = 'dark',
    [switch]$Quiet
  )
  $ErrorActionPreference = 'Stop'
  try {
    if (-not $Path) { throw '没有配置路径。' }
    if (-not (Test-Path -LiteralPath $Path)) { return 'missing' }
    if ((Get-Item -LiteralPath $Path).PSIsContainer) { throw '配置路径是文件夹，不是文件。' }

    $enc = [Text.Encoding]::GetEncoding(28591)
    $old = $enc.GetString([IO.File]::ReadAllBytes($Path))
    $r = Set-DesktopThemeInText -src $old -Theme $Theme
    if (-not $r.Changed) { return 'unchanged' }

    $err = Test-DesktopThemeText -oldText $old -newText $r.Text -Theme $Theme
    if ($err) { throw $err }

    $bak = $Path + '.bak-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + $Theme
    Copy-Item -LiteralPath $Path -Destination $bak -ErrorAction Stop
    Write-AtomicText -Path $Path -Text $r.Text -BackupPath $bak
    return 'changed'
  } catch {
    $reason = $_.Exception.Message
    $label = if ($Theme -eq 'light') { '浅色' } else { '深色' }
    if (-not $Quiet) { Write-Warning ('Codex 外观没切成' + $label + '（不影响启动）：' + $reason) }
    return ('error: ' + $reason)
  }
}
