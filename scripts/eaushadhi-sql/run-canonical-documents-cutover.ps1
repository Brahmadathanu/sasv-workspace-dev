# E-Aushadhi canonical documents Stage 1: guarded runner for the ATOMIC production apply. Run by the OWNER in their own terminal (it prompts for the database
# password, which only psql ever sees). It verifies the exact approved bytes first, then runs canonical-documents-atomic-apply.sql (one transaction).
# Usage:  powershell -File scripts\eaushadhi-sql\run-canonical-documents-cutover.ps1 -Workspace <checkout of main> -ApplySha256 <hash from the authorisation> -ConfirmDeploymentLock
param(
  [Parameter(Mandatory = $true)][string]$Workspace,
  [Parameter(Mandatory = $true)][string]$ApplySha256,
  [switch]$ConfirmDeploymentLock
)
$ErrorActionPreference = 'Stop'
if (-not $ConfirmDeploymentLock) { throw 'Refusing: pass -ConfirmDeploymentLock only when no other migration or Edge deployment for this project is running or planned until the freeze is lifted.' }
$expected = @{
  'supabase\migrations\20261226100000_eaushadhi_canonical_documents_stage1.sql'    = '60ded043ba32835d6437fda31133c4c27ebb7aad08d3d3f3cb3207aab23917f8'
  'docs\eaushadhi\canonical-documents-rollback\rollback_stage1_pre_data_only.sql'  = 'db35c53f9d94cc697614a94627750c255a80d46ee698a83573adf276e0c07ead'
  'supabase\functions\eaushadhi-qc-report-verify\index.ts'                         = 'b5b4bf2c42d9eaddd11a790a1288abb61e7ee35b95aa0a3860152c8b2ebddf24'
  'supabase\tests\eaushadhi\fixtures\edge_verifier_v3_deployed_20261225.ts'        = '2509399bba08f5957e4cc3b954b600c1273f008a187d47e011cb4afb0ff87bbe'
  'scripts\eaushadhi-sql\canonical-documents-atomic-apply.sql'                     = $ApplySha256.ToLower()
}
foreach ($k in $expected.Keys) {
  $h = (Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $Workspace $k)).Hash.ToLower()
  if ($h -ne $expected[$k]) { throw "Refusing: $k hashes to $h, expected $($expected[$k])" }
  Write-Host "verified $k"
}
Set-Location $Workspace
$env:PGCLIENTENCODING = 'UTF8'
$conn = 'host=aws-0-ap-south-1.pooler.supabase.com port=5432 dbname=postgres user=postgres.qhmoqtxpeasamtlxaoak sslmode=require'
Write-Host 'Connecting (session pooler, port 5432). Enter the database password when psql asks. The transaction commits only if every check and the migration succeed.'
& psql $conn -X -v ON_ERROR_STOP=1 -f 'scripts\eaushadhi-sql\canonical-documents-atomic-apply.sql'
if ($LASTEXITCODE -ne 0) {
  Write-Host "psql exit code $LASTEXITCODE. DO NOT RETRY and do not assume anything either way: the connection may have been lost around COMMIT."
  Write-Host 'Tell the assistant; the production ledger and object state are verified read-only first. A refusal printed as ATOMIC_APPLY_REFUSED happened before any change.'
  exit $LASTEXITCODE
}
Write-Host 'psql finished with exit code 0. Tell the assistant, who verifies the state read-only before the Edge deployment.'
