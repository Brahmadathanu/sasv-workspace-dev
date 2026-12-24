# E-Aushadhi native preparation: guarded runner for the ATOMIC production apply. Run by the OWNER in their own terminal (it prompts for the database password,
# which only psql ever sees). It verifies the exact approved bytes first, then runs scripts/eaushadhi-sql/native-preparation-atomic-apply.sql (one transaction).
# Usage:  powershell -File run-native-preparation-cutover.ps1 -Workspace D:\claude-sessions\ea-cutover-ws -ApplyScript <path to native-preparation-atomic-apply.sql> -ApplySha256 <hash from the procedure>
param(
  [Parameter(Mandatory = $true)][string]$Workspace,
  [Parameter(Mandatory = $true)][string]$ApplyScript,
  [Parameter(Mandatory = $true)][string]$ApplySha256,
  [switch]$ConfirmFreezeInEffect
)
$ErrorActionPreference = 'Stop'
$expected = @{
  'supabase\migrations\20261223210000_eaushadhi_native_manual_preparation.sql' = '6b7b54094c4dcc7a0e456919143e8d8b5755a48dc049582e1fa36c83c66fd18f'
  'supabase\functions\eaushadhi-qc-report-verify\index.ts'                      = '2509399bba08f5957e4cc3b954b600c1273f008a187d47e011cb4afb0ff87bbe'
  'supabase\functions\eaushadhi-support-doc-verify\index.ts'                    = 'f2d9ec32b31abd278eba820b4c0009bbc5104ccae3b09f729378710cee824d7e'
}
if (-not $ConfirmFreezeInEffect) { throw 'Refusing: pass -ConfirmFreezeInEffect only after the e-Aushadhi preparation write freeze is in effect.' }
foreach ($k in $expected.Keys) {
  $h = (Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $Workspace $k)).Hash.ToLower()
  if ($h -ne $expected[$k]) { throw "Refusing: $k hashes to $h, expected $($expected[$k])" }
  Write-Host "verified $k"
}
$a = (Get-FileHash -Algorithm SHA256 -LiteralPath $ApplyScript).Hash.ToLower()
if ($a -ne $ApplySha256.ToLower()) { throw "Refusing: apply script hashes to $a, expected $ApplySha256" }
Write-Host "verified apply script $a"
Set-Location $Workspace
$conn = 'host=aws-0-ap-south-1.pooler.supabase.com port=5432 dbname=postgres user=postgres.qhmoqtxpeasamtlxaoak sslmode=require'
Write-Host 'Connecting (session pooler, port 5432). Enter the database password when psql asks. The transaction commits only if every check and the migration succeed.'
& psql $conn -X -v ON_ERROR_STOP=1 -f $ApplyScript
if ($LASTEXITCODE -ne 0) {
  Write-Host "psql exit code $LASTEXITCODE. DO NOT RETRY and do not assume anything either way: the connection may have been lost around COMMIT."
  Write-Host 'Tell the assistant; the actual production ledger and object state are verified read-only first. A refusal printed as ATOMIC_APPLY_REFUSED happened before any change.'
  exit $LASTEXITCODE
}
Write-Host 'psql finished with exit code 0.'
