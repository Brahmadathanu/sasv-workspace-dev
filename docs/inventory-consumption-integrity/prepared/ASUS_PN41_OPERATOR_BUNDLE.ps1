# ASUS-PN41 consolidated operator exercise (read-only apart from new evidence files).
# Run once, on ASUS-PN41 itself, as the worker account, through the existing remote desktop session.
# It never starts, stops or reconfigures the agent, services, scheduled tasks, firewall or Tally.
# Do not run this through a UNC path from another computer: the Tally listener is loopback-only.
#
#   .\ASUS_PN41_OPERATOR_BUNDLE.ps1 -Checkout <folder holding tools\tally-agent-canonical\scripts\journal_ancestry_audit.py>
#
# Run it under the machine's existing execution policy. If the policy blocks the file, stop and report;
# do not override the policy. Evidence goes to a NEW time-stamped folder
# <DataRoot>\work\evidence\journal-20260608-<yyyyMMddHHmmss>\ ; nothing existing is overwritten or removed.
# summary.json holds counts, hashes, paths and voucher numbers: no command lines, environment or secrets.
[CmdletBinding()]
param(
  [Parameter(Mandatory)][string]$Checkout,
  [string[]]$CodeRoots = @('C:\tally-agent'),
  [string[]]$DataRoots = @('D:\tally-agent', 'C:\tally-agent'),
  [string]$Company = 'SASV 2026-2027',
  [string]$Day = '2026-06-08'
)
$ErrorActionPreference = 'Stop'
function Fail([string]$m) { Write-Error $m; exit 1 }
function Invoke-Native([scriptblock]$Block, [string]$What) {
  $out = & $Block
  if ($LASTEXITCODE -ne 0) { Fail "$What failed with exit code $LASTEXITCODE" }
  $out
}
$OriginalDigest = '0e726898165932b4f043d6b93ef6e0da4903ab7f0f381a7cf3674a8f4cf0826d'
$CensusDigest   = '27396518b7d3fcb3aa70a48fb3d44b905962764591098fb8db873fbf6abbd492'
$JournalNumbers = '001','002','003','004','005','006','007','008','009','010','011','012',
                  '18609','18622','18624','18625','18626','18634','18697'
$summary = [ordered]@{ started_utc = (Get-Date).ToUniversalTime().ToString('o'); host = $env:COMPUTERNAME }

# 1. Verify the actual code and data roots (existence, newest log and VREG working-file write times; no command lines).
function Get-NewestWrite([string]$Dir) {
  if (-not (Test-Path -LiteralPath $Dir)) { return $null }
  $f = Get-ChildItem -LiteralPath $Dir -Recurse -File -ErrorAction SilentlyContinue | Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1
  if ($f) { $f.LastWriteTimeUtc.ToString('o') } else { $null }
}
$summary.roots = foreach ($r in $CodeRoots + $DataRoots | Select-Object -Unique) {
  [ordered]@{ root = $r; exists = (Test-Path -LiteralPath $r)
              code = (Test-Path -LiteralPath "$r\scripts\inv_movement_job.py")
              vreg_in = (Test-Path -LiteralPath "$r\work\vreg-in"); logs = (Test-Path -LiteralPath "$r\logs")
              newest_log_write_utc = (Get-NewestWrite "$r\logs"); newest_vreg_in_write_utc = (Get-NewestWrite "$r\work\vreg-in") }
}
# Running agent: PID and executable path only. The command line is deliberately not recorded.
$summary.agent_processes = @(Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'scripts\.agent' } |
  ForEach-Object { [ordered]@{ pid = $_.ProcessId; exe = $_.ExecutablePath } })

# 2. Search for a retained original 8 June Voucher Register and compare decompressed digests.
function Get-XmlDigest([string]$Path) {
  $bytes = [IO.File]::ReadAllBytes($Path)
  if ($bytes.Length -ge 2 -and $bytes[0] -eq 0x1f -and $bytes[1] -eq 0x8b) {
    $in = New-Object IO.MemoryStream(,$bytes); $gz = New-Object IO.Compression.GZipStream($in, [IO.Compression.CompressionMode]::Decompress)
    $out = New-Object IO.MemoryStream; $gz.CopyTo($out); $bytes = $out.ToArray()
  }
  $sha = [Security.Cryptography.SHA256]::Create()
  ([BitConverter]::ToString($sha.ComputeHash($bytes)) -replace '-', '').ToLower()
}
$found = @()
foreach ($r in $DataRoots | Select-Object -Unique | Where-Object { Test-Path -LiteralPath $_ }) {
  $found += Get-ChildItem -LiteralPath $r -Recurse -File -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -match '2026-?06-?08|20260608' -and $_.Extension -in '.xml', '.gz' }
}
$summary.original_search = @(foreach ($f in $found) {
  $d = Get-XmlDigest $f.FullName
  [ordered]@{ path = $f.FullName; bytes = $f.Length; modified_utc = $f.LastWriteTimeUtc.ToString('o'); sha256 = $d
              matches_original = ($d -eq $OriginalDigest); matches_census = ($d -eq $CensusDigest) }
})
$summary.paths_searched = @($DataRoots | Where-Object { Test-Path -LiteralPath $_ })

# 3. Choose roots from evidence, then one fresh validated Voucher Register through the installed worker.
$codeRoot = @($CodeRoots | Where-Object { Test-Path -LiteralPath "$_\scripts\inv_movement_job.py" }) | Select-Object -First 1
if (-not $codeRoot) { Fail 'No code root contains scripts\inv_movement_job.py' }
# The live data root is the one with a VREG working folder whose logs were written most recently.
$cand = @($DataRoots | Select-Object -Unique | Where-Object { Test-Path -LiteralPath "$_\work\vreg-in" } |
  ForEach-Object { [pscustomobject]@{ Root = $_; Log = (Get-NewestWrite "$_\logs") } } | Where-Object { $_.Log } | Sort-Object Log -Descending)
if ($cand.Count -eq 0) { Fail 'No data root with work\vreg-in and recent logs was found' }
if ($cand.Count -gt 1) { $summary.data_root_note = 'more than one root has VREG and logs; newest log wins' }
$dataRoot = $cand[0].Root
$summary.selected = [ordered]@{ code_root = $codeRoot; data_root = $dataRoot }
# Interpreter: the worker's own virtual environment if present (same packages as the agent), else the py launcher.
$venvPy = Join-Path $codeRoot '.venv\Scripts\python.exe'
$pyExe = if (Test-Path -LiteralPath $venvPy) { @($venvPy) } else { @('py', '-3') }
$pyArgs = if ($pyExe.Count -gt 1) { $pyExe[1..($pyExe.Count-1)] } else { @() }
$summary.python = ($pyExe -join ' ')
$null = Invoke-Native { & $pyExe[0] @($pyArgs) -c 'import lxml' } 'lxml import check'
$stamp = (Get-Date).ToUniversalTime().ToString('yyyyMMddHHmmss')
$evidence = Join-Path $dataRoot "work\evidence\journal-20260608-$stamp"
if (Test-Path -LiteralPath $evidence) { Fail "Evidence folder already exists: $evidence" }
New-Item -ItemType Directory -Path $evidence | Out-Null
$fresh = Join-Path $evidence 'voucher-register-20260608-fresh.xml'
$parser = Join-Path $Checkout 'tools\tally-agent-canonical\scripts\inv_movement_parse.py'
if (-not (Test-Path -LiteralPath $parser)) { Fail "Missing $parser (stage the installed parser first)" }
$summary.parser_sha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $parser).Hash.ToLower()
$summary.parser_matches_installed = ($summary.parser_sha256 -eq (Get-FileHash -Algorithm SHA256 -LiteralPath "$codeRoot\scripts\inv_movement_parse.py").Hash.ToLower())
if (-not $summary.parser_matches_installed) { Fail 'Staged parser differs from the installed parser' }
$pyCode = @'
import hashlib, json, os, datetime
from pathlib import Path
from scripts.inv_movement_job import _fetch_validated
raw, validation = _fetch_validated(os.environ["SASV_DAY"], os.environ["SASV_COMPANY"])
with Path(os.environ["SASV_JOURNAL_CAPTURE"]).open("xb") as out:
    out.write(raw)
print(json.dumps({"bytes": len(raw), "sha256": hashlib.sha256(raw).hexdigest(),
                  "validation": str(validation.outcome),
                  "fetched_utc": datetime.datetime.now(datetime.timezone.utc).isoformat()}))
'@
Push-Location $codeRoot
try {
  $env:SASV_JOURNAL_CAPTURE = $fresh; $env:SASV_DAY = $Day; $env:SASV_COMPANY = $Company
  $freshJson = Invoke-Native { $pyCode | & $pyExe[0] @($pyArgs) - } 'Fresh Voucher Register extraction'
  $summary.fresh_fetch = (($freshJson -join "`n") | ConvertFrom-Json)
} finally {
  Remove-Item Env:SASV_JOURNAL_CAPTURE, Env:SASV_DAY, Env:SASV_COMPANY -ErrorAction SilentlyContinue
  Pop-Location
}
if (-not (Test-Path -LiteralPath $fresh)) { Fail 'Fresh extraction produced no file' }

# 4. Structural audit of every candidate source (original if found, fresh always). Names are hashed.
$sources = @($fresh) + @($found | Where-Object { $_.Extension -in '.xml', '.gz' } | ForEach-Object FullName)
$summary.audits = foreach ($s in $sources | Select-Object -Unique) {
  $name = (Split-Path $s -Leaf) -replace '[^A-Za-z0-9.-]', '_'
  $out = Join-Path $evidence "ancestry-$name.json"
  $audit = Join-Path $Checkout 'tools\tally-agent-canonical\scripts\journal_ancestry_audit.py'
  $json = Invoke-Native { & $pyExe[0] @($pyArgs) $audit $s $Day --numbers @JournalNumbers } "Ancestry audit of $s"
  [IO.File]::WriteAllText($out, ($json -join "`n"), (New-Object Text.UTF8Encoding($false)))
  $a = Get-Content -LiteralPath $out -Raw | ConvertFrom-Json
  [ordered]@{ source = $s; audit_file = $out; source_sha256 = $a.source_sha256
              selected = $a.selected_vouchers
              with_stock_but_no_parser_lines = $a.selected_with_stock_elements_but_no_parser_lines
              without_any_stock_element = $a.selected_without_any_stock_element
              stock_paths_by_type = $a.stock_paths_by_voucher_type }
}

# 5. Scheduler and service evidence for the legacy monthly writer (names and state only; nothing is changed).
$summary.scheduled_tasks = @(Get-ScheduledTask -ErrorAction SilentlyContinue |
  Where-Object { $_.TaskName -match 'tally|agent|consum|vreg' -or $_.TaskPath -match 'tally|agent' } |
  ForEach-Object { $i = $_ | Get-ScheduledTaskInfo -ErrorAction SilentlyContinue
    [ordered]@{ name = $_.TaskName; path = $_.TaskPath; state = "$($_.State)"
                last_run = $i.LastRunTime; last_result = $i.LastTaskResult } })
$summary.services = @(Get-Service -ErrorAction SilentlyContinue | Where-Object { $_.Name -match 'tally|agent' } |
  ForEach-Object { [ordered]@{ name = $_.Name; status = "$($_.Status)"; start = "$($_.StartType)" } })
$summary.finished_utc = (Get-Date).ToUniversalTime().ToString('o')
[IO.File]::WriteAllText((Join-Path $evidence 'summary.json'), ($summary | ConvertTo-Json -Depth 8), (New-Object Text.UTF8Encoding($false)))
# Hand-over copy beside the staged files so it can be fetched through the share (new file; never overwrites).
$handover = Join-Path $Checkout "summary-$stamp.json"
Copy-Item -LiteralPath (Join-Path $evidence 'summary.json') -Destination $handover
Write-Host "Done. Evidence: $evidence"
Write-Host "Hand-over copy: $handover"
