# ASUS-PN41 operator runbook (receipt 34)

Read-only against Tally and the worker configuration. Only the share (file access) is used from the dev PC.
The bundle itself runs **on ASUS-PN41**, never through a UNC path (the Tally listener is loopback-only).
Use the IP form of the share; no hostname troubleshooting.

## A. On the dev PC: stage the two files on the share (new folder only)

```powershell
$wt   = 'D:\claude-sessions\sasv-wt-inv-final'
$dest = '\\192.168.0.11\tally-agent\operator_stage_20261209'
New-Item -ItemType Directory -Path "$dest\tools\tally-agent-canonical\scripts" -ErrorAction Stop | Out-Null
Copy-Item "$wt\docs\inventory-consumption-integrity\prepared\ASUS_PN41_OPERATOR_BUNDLE.ps1" $dest
Copy-Item "$wt\tools\tally-agent-canonical\scripts\journal_ancestry_audit.py" "$dest\tools\tally-agent-canonical\scripts"
(Get-FileHash "$dest\ASUS_PN41_OPERATOR_BUNDLE.ps1").Hash, (Get-FileHash "$dest\tools\tally-agent-canonical\scripts\journal_ancestry_audit.py").Hash
```

The two hashes of the staged files, for the working-tree bytes at receipt 34 (a checkout with different line endings will differ; the comparison is only a copy-integrity check against the dev PC files):
`6943BB811DD4F44F8C0228474FA3D0A189983FD01225FF71FF205CB4909C387` and
`9C6E0246BB3CA89809AD87D63A01DBAF1BE08FEA79081D0FEFA51CE3E4A4EDD5`.
`New-Item` without `-Force` fails if the folder already exists, so nothing is overwritten.

## B. On ASUS-PN41 (existing remote desktop session, worker account): verify layout, stage the installed parser, run

1. Verify the actual C:/D: layout (read-only; prints paths and existence only):

```powershell
foreach ($r in 'C:\tally-agent','D:\tally-agent') { '{0}  exists={1}  scripts={2}  vreg-in={3}  logs={4}' -f $r,(Test-Path $r),(Test-Path "$r\scripts"),(Test-Path "$r\work\vreg-in"),(Test-Path "$r\logs") }
Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'scripts\.agent' } | Select-Object ProcessId, ExecutablePath
```

2. Check Python and lxml, stage the **installed** parser next to the audit tool and prove it is the deployed v1.1 file:

```powershell
py -3 -c "import lxml; print('lxml ok')"
$stage = 'C:\tally-agent\operator_stage_20261209'
Copy-Item 'C:\tally-agent\scripts\inv_movement_parse.py' "$stage\tools\tally-agent-canonical\scripts\" 
(Get-FileHash "$stage\tools\tally-agent-canonical\scripts\inv_movement_parse.py").Hash
```

   Expected `E009224B0E9C5BC53EF4D6FF7958B94732EEDA81CA72A3968C454B0C86C53624`. If `lxml` is missing, stop and report; do not install anything.

3. Run the exercise (this is the only command that reads Tally; it takes one validated Voucher Register extraction for 8 June 2026 and writes only new evidence files):

```powershell
cd $stage
# only if scripts are blocked: Set-ExecutionPolicy -Scope Process RemoteSigned (this window only)
.\ASUS_PN41_OPERATOR_BUNDLE.ps1 -Checkout $stage
```

   The last line names the evidence folder (`<DataRoot>\work\evidence\journal-20260608-<timestamp>\`); a copy `summary-<timestamp>.json` is also written beside the script, so step 4 is no longer needed.

4. Make `summary.json` retrievable through the share (the evidence folder may be on D:, which the share does not show). Replace the path with the one printed in step 3:

```powershell
Copy-Item '<DataRoot>\work\evidence\journal-20260608\summary.json' 'C:\tally-agent\operator_stage_20261209\summary.json'
```

## C. On the dev PC: retrieve

```powershell
Copy-Item '\\192.168.0.11\tally-agent\operator_stage_20261209\summary.json' 'D:\claude-sessions\sasv-operator-return\summary.json'
```

Create `D:\claude-sessions\sasv-operator-return` first if needed (outside Git). `summary.json` holds counts, hashes, paths and voucher numbers only. Do not return the raw XML.

## D. Cleanup (optional, owner's choice)

`operator_stage_20261209` can be deleted from `C:\tally-agent` once `summary.json` is retrieved. The evidence folder is kept (it holds the fresh register and audits).
