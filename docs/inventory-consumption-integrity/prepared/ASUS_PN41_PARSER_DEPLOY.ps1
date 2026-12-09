<#  Install parser v1.2 on the Tally worker host (ASUS-PN41). Prepared for the OWNER; it is NOT run by Claude.
    Copies one file. Does not stop, start or reconfigure anything, does not touch .env, config, logs or work\.
    Usage (Windows PowerShell 5.1):   .\ASUS_PN41_PARSER_DEPLOY.ps1 -Stage C:\tally-agent\operator_stage_20261209
    Rollback:                          .\ASUS_PN41_PARSER_DEPLOY.ps1 -Rollback
#>
param(
  [string]$CodeRoot = 'C:\tally-agent',
  [string]$Stage = 'C:\tally-agent\operator_stage_20261209',
  [string]$ExpectedNewSha256 = '779b5b016e769f60d6130ae88d0345441ae5c3dda0b8f1770eb1083b1016cf7f',
  [string]$ExpectedOldSha256 = 'e009224b0e9c5bc53ef4d6ff7958b94732eeda81ca72a3968c454b0c86c53624',
  [switch]$Rollback
)
$ErrorActionPreference = 'Stop'
function Fail([string]$m) { Write-Error $m; exit 1 }
$dst = Join-Path $CodeRoot 'scripts\inv_movement_parse.py'
$bak = Join-Path $CodeRoot 'scripts\inv_movement_parse.py.v1.1.bak'
function Sha([string]$p) { (Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant() }
if (-not (Test-Path -LiteralPath $dst)) { Fail "Installed parser not found: $dst" }
if ($Rollback) {
  if (-not (Test-Path -LiteralPath $bak)) { Fail 'No backup to roll back to' }
  if ((Sha $bak) -ne $ExpectedOldSha256) { Fail 'Backup is not the expected v1.1 file' }
  Copy-Item -LiteralPath $bak -Destination $dst -Force
  "Rolled back. Installed sha256 = $(Sha $dst)"; exit 0
}
$src = (Join-Path (Join-Path $Stage 'parser_v1_2') 'inv_movement_parse.py')
if (-not (Test-Path -LiteralPath $src)) { Fail "Staged parser not found: $src" }
if ((Sha $src) -ne $ExpectedNewSha256) { Fail "Staged parser hash mismatch: $(Sha $src)" }
$cur = Sha $dst
if ($cur -eq $ExpectedNewSha256) { 'Already installed.'; exit 0 }
if ($cur -ne $ExpectedOldSha256) { Fail "Installed parser is neither v1.1 nor v1.2 (sha256 $cur); stop and report" }
if (Test-Path -LiteralPath $bak) { Fail "Backup already exists: $bak (keep it; remove only after review)" }
$venvPy = Join-Path $CodeRoot '.venv\Scripts\python.exe'
if (-not (Test-Path -LiteralPath $venvPy)) { Fail 'Worker virtual environment not found' }
& $venvPy -I -c "import ast,sys;ast.parse(open(sys.argv[1],encoding='utf-8').read())" $src
if ($LASTEXITCODE -ne 0) { Fail 'Staged parser does not compile' }
Copy-Item -LiteralPath $dst -Destination $bak
Copy-Item -LiteralPath $src -Destination $dst
if ((Sha $dst) -ne $ExpectedNewSha256) { Copy-Item -LiteralPath $bak -Destination $dst -Force; Fail 'Copy verification failed; v1.1 restored' }
$ver = & $venvPy -I -c "import sys;sys.path.insert(0,sys.argv[1]);import inv_movement_parse as p;print(p.PARSER_VERSION)" (Join-Path $CodeRoot 'scripts')
if ($LASTEXITCODE -ne 0 -or $ver -ne 'inv-movement-v1.2') { Copy-Item -LiteralPath $bak -Destination $dst -Force; Fail "Import check failed ($ver); v1.1 restored" }
"Installed parser $ver sha256=$(Sha $dst). Backup: $bak"
'The worker picks the file up on its next job if it launches Python per job; if it is a long-running process, restarting it is a separate owner decision.'
