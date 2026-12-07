# Windows handoff and opening evidence

Use the agent package from the reviewed PR head during a worker maintenance interval. Run the acceptance runner on the Windows producer host from a versioned checkout.

```powershell
py -3 .\tools\tally-agent-canonical\run_inventory_acceptance.py --agent-root 'D:\tally-agent'
```

The runner checks installed hashes, issues one FY24–25 opening report request against the local Tally listener, records request and response hashes under the agent work directory, then installs and verifies the consumer. A failed opening probe leaves the consumer installation untouched. Set `--tally-url` only if the installed loopback listener differs from the default. After verifying FY24–25 quantities and units in Tally, use the same runner with `--company 'SASV 2025-2026'` or `--company 'SASV 2026-2027'` for subsequent boundaries.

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
py -3 .\tools\tally-agent-canonical\run_inventory_acceptance.py --agent-root 'D:\tally-agent' --rollback '<backup_dir from INSTALL_RECEIPT>'
```

## Bounded Tally opening-balance probe

[Opening balance collection template](INVENTORY_OPENING_BALANCE_COLLECTION.xml) requests the Stock Item master opening field explicitly. Render the exact registered company and its first financial date in YYYYMMDD. Begin with SASV 2024-2025 and 20240401. Use the configured local Tally endpoint and existing validated request mechanism during an operator-controlled window. Keep the request and response on the existing secured agent share. Record company, year, request and response SHA-256, byte count, export time and report identity.

Require the response to contain an explicit opening quantity and its unit for sampled items, verified against the Tally UI at the same company and first financial date. Check selected zero and positive openings and confirm any item-level opening represents the same scope as the stock equation. Obtain a location-specific report if the item master only exposes company-level totals. Hold the FY25–26 and FY26–27 probes until the FY24–25 response passes. The prior stock/rate export yielded closing quantity only. The new template is XML-validated and requires execution against the actual Tally installation.
