# Windows handoff and opening evidence

> **Verified layout, 2026-12-09 (receipt 33).** The worker share is `\\192.168.0.11\tally-agent` (the NetBIOS name hangs from the development PC) and is `C:\tally-agent`: scripts, `config`, `logs`. The installed code and today's agent log write the active voucher register working data to **`D:\tally-agent\work\vreg-in`** (hard-coded in `agent.py`, `fetch_vreg_local.py`, `inv_movement_job.py`, `parse_rm_pm_issues.py`, `vreg_purchases_job.py`), while `vreg_common.py` still names the C: path, whose copy on the share is stale. Treat both roots as candidates until `ASUS_PN41_OPERATOR_BUNDLE.ps1` reports which exist. The earlier ASUS-PN14 reference is obsolete.

Use a versioned checkout from draft PR #573 on ASUS-PN41. The earlier active dispatcher ran from `C:\tally-agent`; VREG data was under `D:\tally-agent\work\vreg-in`. Verify both before any installation. Run in the agent account or with permission to inspect its Python process. Use Python 3 with `psutil` available, an approved worker maintenance interval, and access to the configured loopback Tally listener.

```powershell
$runner = '.\tools\tally-agent-canonical\run_inventory_acceptance.py'
Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match '-m scripts\.agent(\s|$)' } | Select-Object ProcessId, ExecutablePath
$agentPid = [int](Read-Host 'Verified live agent PID')
$agentArgs = @('--code-root','C:\tally-agent','--data-root','D:\tally-agent','--agent-pid',$agentPid)
py -3 $runner @agentArgs --preflight-only
```

Confirm the executable, working directory, dispatcher and producer SHA-256, and the producer's configured VREG path in the output. Preflight also checks each installed consumer file against the packaged base or target hash. Review a changed dispatcher or producer source before accepting its digest. If the producer now constructs the path dynamically, verify its effective configuration and update the check in the versioned runner before continuing.

```powershell
$reviewed = @('--dispatcher-sha256',(Read-Host 'Reviewed dispatcher digest'),'--producer-sha256',(Read-Host 'Reviewed producer digest'))
py -3 $runner @agentArgs @reviewed --company 'SASV 2024-2025'
```

This captures opening evidence under the data root, installs the consumer in the verified code root and checks installed hashes. A failed opening probe leaves the installation untouched. Use `--opening-only` for the later FY probes after verifying the FY24–25 quantities and units. Use `--verify-only` to verify installed consumer hashes without an opening request.

## Producer integration and one-day acceptance

The installed package contains the consumer and manifest writer. In the versioned `FETCH_VREG_LOCAL` dispatcher, propagate the queue job ID to the local producer. At the point where the validated full-day XML has been published atomically, publish its manifest before marking the producer done. Use the exact payload that was published and the UTC completion timestamp.

```python
from datetime import date, datetime, timezone
from scripts.inv_vreg_handoff import ExportIdentity, publish_validated_xml

publish_validated_xml(
    local_vreg_root / "canonical-manifests",
    ExportIdentity(company, date.fromisoformat(reporting_date), str(producer_job_id)),
    validated_xml_bytes,
    datetime.now(timezone.utc),
)
```

Bind the snippet to the installed producer's variables, validated publication point, and its actual `work/vreg-in` location. Keep the manifest directory under the same Windows service account permissions as its export files. Run the producer with force enabled for one completed day in the registered company. After it finishes, supply its job UUID as `vreg_producer_job_id` and the start of the eligible run interval as ISO UTC `vreg_reusable_after` in the canonical upsert tokens for that same day. An operator should capture both the producer completion and the canonical receipt.

```sql
select created_at,company,vreg_date,outcome,source_hash,
       details->>'source_mode' source_mode,details->>'producer_job_id' producer_job_id
from public.inv_movement_receipt
where details->>'producer_job_id' = '<producer-job-uuid>'
order by created_at desc;
```

Acceptance requires one successful receipt with `verified_legacy_handoff`, the expected reporting date and the matching producer ID and digest. Exercise fallback once by withholding the reusable producer token. Confirm successful direct extraction and the canonical source evidence. Promote the handoff to unattended operation only after both paths pass and coexistence is measured. The permanent 45-day schedule can already run using its existing direct extraction path.

For rollback, stop adding producer tokens, revert the versioned producer hook, and restore the installer backup recorded in its install receipt. Leave regular producer and legacy cron jobs active.

```powershell
py -3 $runner @agentArgs @reviewed --rollback '<backup_dir from INSTALL_RECEIPT>'
```

## Bounded Tally opening-balance probe

[Opening balance collection template](INVENTORY_OPENING_BALANCE_COLLECTION.xml) requests the Stock Item master opening field explicitly. Render the exact registered company and its first financial date in YYYYMMDD. Begin with SASV 2024-2025 and 20240401. Use the configured local Tally endpoint and existing validated request mechanism during an operator-controlled window. Keep the request and response on the existing secured agent share. Record company, year, request and response SHA-256, byte count, export time and report identity.

Require the response to contain an explicit opening quantity and its unit for sampled items, verified against the Tally UI at the same company and first financial date. Check selected zero and positive openings and confirm any item-level opening represents the same scope as the stock equation. Obtain a location-specific report if the item master only exposes company-level totals. Hold the FY25–26 and FY26–27 probes until the FY24–25 response passes. The prior stock/rate export yielded closing quantity only. The new template is XML-validated and requires execution against the actual Tally installation.
