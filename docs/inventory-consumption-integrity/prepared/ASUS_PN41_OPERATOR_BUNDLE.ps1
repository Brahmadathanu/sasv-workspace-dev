# ASUS-PN41 consolidated operator exercise (read-only apart from new evidence files).
# Run once, on ASUS-PN41 itself, as the worker account, through the existing remote desktop session.
# It never starts, stops or reconfigures the agent, services, scheduled tasks, firewall or Tally.
# Do not run this through a UNC path from another computer: the Tally listener is loopback-only.
#
#   powershell -ExecutionPolicy Bypass -File .\ASUS_PN41_OPERATOR_BUNDLE.ps1 -Checkout <path to the PR 583 checkout>
#
# Evidence goes to <DataRoot>\work\evidence\journal-20260608\ (new directory, exclusive-create files).
# Return only summary.json (it contains counts, hashes, paths and voucher numbers; no secrets).
[CmdletBinding()]
param(
  [Parameter(Mandatory)][string]$Checkout,
  [string[]]$CodeRoots = @('C:\tally-agent'),
  [string[]]$DataRoots = @('D:\tally-agent', 'C:\tally-agent'),
  [string]$Company = 'SASV 2026-2027',
  [string]$Day = '2026-06-08'
)
$ErrorActionPreference = 'Stop'
$OriginalDigest = '0e726898165932b4f043d6b93ef6e0da4903ab7f0f381a7cf3674a8f4cf0826d'
$CensusDigest   = '27396518b7d3fcb3aa70a48fb3d44b905962764591098fb8db873fbf6abbd492'
$JournalNumbers = '001','002','003','004','005','006','007','008','009','010','011','012',
                  '18609','18622','18624','18625','18626','18634','18697'
$summary = [ordered]@{ started_utc = (Get-Date).ToUniversalTime().ToString('o'); host = $env:COMPUTERNAME }

# 1. Which roots exist and which one the running agent uses (names and paths only; no environment, no secrets).
$summary.roots = foreach ($r in $CodeRoots + $DataRoots | Select-Object -Unique) {
  [ordered]@{ root = $r; exists = (Test-Path -LiteralPath $r)
              vreg_in = (Test-Path -LiteralPath "$r\work\vreg-in"); logs = (Test-Path -LiteralPath "$r\logs") }
}
$summary.agent_processes = @(Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'scripts\.agent' } |
  ForEach-Object { [ordered]@{ pid = $_.ProcessId; exe = $_.ExecutablePath
                               cwd_hint = ($_.CommandLine -replace '(?i)(key|token|secret)=\S+', '$1=<redacted>') } })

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
$summary.original_search = foreach ($f in $found) {
  $d = Get-XmlDigest $f.FullName
  [ordered]@{ path = $f.FullName; bytes = $f.Length; modified_utc = $f.LastWriteTimeUtc.ToString('o'); sha256 = $d
              matches_original = ($d -eq $OriginalDigest); matches_census = ($d -eq $CensusDigest) }
}
$summary.paths_searched = @($DataRoots | Where-Object { Test-Path -LiteralPath $_ })

# 3. Evidence directory and one fresh validated Voucher Register through the installed worker.
$dataRoot = ($DataRoots | Where-Object { Test-Path -LiteralPath "$_\work" } | Select-Object -First 1)
$evidence = Join-Path $dataRoot 'work\evidence\journal-20260608'
New-Item -ItemType Directory -Path $evidence | Out-Null      # fails if it already exists: intentional
$codeRoot = ($CodeRoots | Where-Object { Test-Path -LiteralPath "$_\scripts\inv_movement_job.py" } | Select-Object -First 1)
$fresh = Join-Path $evidence 'voucher-register-20260608-fresh.xml'
Push-Location $codeRoot
try {
  $env:SASV_JOURNAL_CAPTURE = $fresh
  @'
import hashlib, json, os, datetime
from pathlib import Path
from scripts.inv_movement_job import _fetch_validated
raw, validation = _fetch_validated(os.environ["SASV_DAY"], os.environ["SASV_COMPANY"])
with Path(os.environ["SASV_JOURNAL_CAPTURE"]).open("xb") as out:
    out.write(raw)
print(json.dumps({"bytes": len(raw), "sha256": hashlib.sha256(raw).hexdigest(),
                  "validation": str(validation.outcome),
                  "fetched_utc": datetime.datetime.now(datetime.timezone.utc).isoformat()}))
'@ | & { $env:SASV_DAY = $Day; $env:SASV_COMPANY = $Company; py -3 - } | Tee-Object -Variable freshJson | Out-Null
  $summary.fresh_fetch = ($freshJson | ConvertFrom-Json)
} finally {
  Remove-Item Env:SASV_JOURNAL_CAPTURE, Env:SASV_DAY, Env:SASV_COMPANY -ErrorAction SilentlyContinue
  Pop-Location
}

# 4. Structural audit of every candidate source (original if found, fresh always). Names are hashed.
$sources = @($fresh) + @($found | Where-Object { $_.Extension -in '.xml', '.gz' } | ForEach-Object FullName)
$summary.audits = foreach ($s in $sources | Select-Object -Unique) {
  $name = (Split-Path $s -Leaf) -replace '[^A-Za-z0-9.-]', '_'
  $out = Join-Path $evidence "ancestry-$name.json"
  py -3 (Join-Path $Checkout 'tools\tally-agent-canonical\scripts\journal_ancestry_audit.py') $s $Day --numbers @JournalNumbers |
    Set-Content -LiteralPath $out -Encoding utf8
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
$summary | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $evidence 'summary.json') -Encoding utf8
Write-Host "Done. Return $evidence\summary.json"
