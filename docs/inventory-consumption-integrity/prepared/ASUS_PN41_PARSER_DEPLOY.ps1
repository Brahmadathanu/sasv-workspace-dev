<#  Install parser v1.2 + structural-completeness job on the Tally worker host (ASUS-PN41). Prepared for the OWNER; NOT run by Claude.
    Copies exactly TWO files (scripts\inv_movement_parse.py and scripts\inv_movement_job.py), each hash-gated before and after.
    Does not stop, start or reconfigure anything; does not touch .env, config, logs or work\.
    Usage (Windows PowerShell 5.1):   .\ASUS_PN41_PARSER_DEPLOY.ps1 -Stage C:\tally-agent\operator_stage_20261209
    Rollback:                          .\ASUS_PN41_PARSER_DEPLOY.ps1 -Rollback
    Stage layout: <Stage>\parser_v1_2\inv_movement_parse.py and <Stage>\parser_v1_2\inv_movement_job.py
#>
param(
  [string]$CodeRoot = 'C:\tally-agent',
  [string]$Stage = 'C:\tally-agent\operator_stage_20261209',
  [switch]$Rollback
)
$ErrorActionPreference = 'Stop'
function Fail([string]$m) { Write-Error $m; exit 1 }
function Sha([string]$p) { (Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant() }
# Hash gates. "Old" accepts the repository (LF) form or the Windows (CRLF) form of the previous revision.
$files = @(
  @{ Name = 'inv_movement_parse.py'
     New = 'a878ea9c31ad4a07836911f7c3d327f719b3134c28b18f734e621e7dc289573c'
     Old = @('e009224b0e9c5bc53ef4d6ff7958b94732eeda81ca72a3968c454b0c86c53624','f44002aff8cd4de6aeda936c62a62b3acee40c8d8f0ec7dc432ec641bcc36cb7') },
  @{ Name = 'inv_movement_job.py'
     New = '68231fc2425fcb1ec452716e753006b907692e950daf55dce838747809a309ed'
     Old = @('80f19ca4c0abf9f87314f0a43df7406dec32625f286b8976f11f55637a2a47aa','e4976078e2c8c2101e168d86986c63ea64fafa4ae7286891fde5d844d1a4b170') }
)
$scripts = Join-Path $CodeRoot 'scripts'
$venvPy = Join-Path $CodeRoot '.venv\Scripts\python.exe'
if (-not (Test-Path -LiteralPath $venvPy)) { Fail 'Worker virtual environment not found' }
foreach ($f in $files) {
  $f.Dst = Join-Path $scripts $f.Name
  $f.Bak = Join-Path $scripts ($f.Name + '.v1.1.bak')
  if (-not (Test-Path -LiteralPath $f.Dst)) { Fail "Installed file not found: $($f.Dst)" }
}
if ($Rollback) {
  foreach ($f in $files) {
    if (-not (Test-Path -LiteralPath $f.Bak)) { Fail "No backup to roll back to: $($f.Bak)" }
    if ($f.Old -notcontains (Sha $f.Bak)) { Fail "Backup is not the expected previous file: $($f.Bak)" }
  }
  foreach ($f in $files) { Copy-Item -LiteralPath $f.Bak -Destination $f.Dst -Force; "Rolled back $($f.Name). sha256 = $(Sha $f.Dst)" }
  exit 0
}
$stageDir = Join-Path $Stage 'parser_v1_2'
$todo = @()
foreach ($f in $files) {
  $f.Src = Join-Path $stageDir $f.Name
  if (-not (Test-Path -LiteralPath $f.Src)) { Fail "Staged file not found: $($f.Src)" }
  if ((Sha $f.Src) -ne $f.New) { Fail "Staged $($f.Name) hash mismatch: $(Sha $f.Src)" }
  $cur = Sha $f.Dst
  if ($cur -eq $f.New) { "$($f.Name): already installed."; continue }
  if ($f.Old -notcontains $cur) { Fail "Installed $($f.Name) is neither the previous nor the new revision (sha256 $cur); stop and report" }
  if (Test-Path -LiteralPath $f.Bak) { Fail "Backup already exists: $($f.Bak) (keep it; remove only after review)" }
  & $venvPy -I -c "import ast,sys;ast.parse(open(sys.argv[1],encoding='utf-8').read())" $f.Src
  if ($LASTEXITCODE -ne 0) { Fail "Staged $($f.Name) does not compile" }
  $todo += $f
}
$done = @()
foreach ($f in $todo) {
  Copy-Item -LiteralPath $f.Dst -Destination $f.Bak
  Copy-Item -LiteralPath $f.Src -Destination $f.Dst
  $done += $f
  if ((Sha $f.Dst) -ne $f.New) {
    foreach ($d in $done) { Copy-Item -LiteralPath $d.Bak -Destination $d.Dst -Force }
    Fail "Copy verification failed for $($f.Name); previous files restored"
  }
}
$ver = & $venvPy -I -c "import sys;sys.path.insert(0,sys.argv[1]);import inv_movement_parse as p;print(p.PARSER_VERSION)" $scripts
if ($LASTEXITCODE -ne 0 -or $ver -ne 'inv-movement-v1.2') {
  foreach ($d in $done) { Copy-Item -LiteralPath $d.Bak -Destination $d.Dst -Force }
  Fail "Import check failed ($ver); previous files restored"
}
foreach ($f in $files) { "Installed $($f.Name) sha256=$(Sha $f.Dst)" }
"Parser version $ver. Backups: *.v1.1.bak in $scripts"
'The worker picks the files up on its next job if it launches Python per job; if it is a long-running process, restarting it is a separate owner decision.'
