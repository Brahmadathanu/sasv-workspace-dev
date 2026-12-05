# 09 — Deployment and rollback runbook

Order matters. Steps marked **[GATE n]** need the approval in doc 10.

0. **(optional, no gate) Complete the census** on the Tally PC (read-only): `cd C:\tally-agent` → copy `tools/tally-agent-canonical/scripts/{inv_movement_parse.py,census_vreg.py,__init__.py}` to a scratch folder (not into `scripts/`) → `python -m scripts.census_vreg out.json D:\tally-agent\work\vreg-in\voucher_register_2026-04-15.xml …` (the 8 `20261205C` days). Review voucher types not in doc 02.
1. **Dry-run server migration** in an aborting transaction (as done in doc 05) to re-confirm the final C2+C4 files.
2. **[GATE 1] Apply** `PREPARED_C2_…contract.sql`, then `PREPARED_C4_…health.sql` (single migration each; repo copy to `supabase/migrations/<ts>_…` in the same PR for DB–repo parity; record the migration version as the deployment receipt).
3. **[GATE 2] Install agent** (Tally PC, agent idle or briefly stopped):
   1. Backup: copy `scripts\agent.py`, `scripts\tally_source_validate.py` to `scripts\_bak_pre_inv_movement\`.
   2. Copy `inv_movement_parse.py`, `inv_movement_job.py` into `scripts\`.
   3. In a scratch copy run `git apply --check` for both patches; then apply (`git apply --ignore-whitespace patches\agent.patch patches\tally_source_validate.patch`).
   4. `python -c "import scripts.agent"` smoke import (no dispatch), then `restart_agent_once.bat`.
   5. Queue one `PROBE_TALLY_COMPANY` for `SASV 2026-2027`.
4. **Pilot (still gate 2/3-limited):** `enqueue_inv_movement_range('SASV 2026-2027','2026-04-01','2026-04-07','pilot1', p_dry_run=>false)`; verify 2026-04-01 shows Fire Wood 5,600 consumption / 5,587 adjustment, `v_inv_rm_pm_issue_parity` zero diff for 04-01, 06-01, 06-05; check `v_inv_movement_unclassified`.
5. **[GATE 3] Backfill** FY26-27 to yesterday in 31-day batches; then daily recurring job (below); then historical FYs after a successful `PROBE_TALLY_COMPANY`.
6. **Recurring (after approval):** daily at ~02:45 UTC enqueue `enqueue_inv_movement_range(<current company>, current_date-8, current_date-1, 'daily-'||current_date, p_skip_probe=>true)` — the trailing 8 days are re-extracted because late postings change past days (doc 06 B). Health alert query: `select * from v_inv_movement_etl_health where days_behind > 2 or failed_days > 0 or unavailable_days > 0`.
7. **[GATE 4]** downstream repoint (doc 08) only after parity/reconciliation acceptance.
8. **[GATE 5]** retire legacy monthly source: keep table (read-only) as evidence; drop only on explicit approval.

## Rollback
| Layer | Rollback |
|---|---|
| Agent | restore the two files from `_bak_pre_inv_movement`, delete the two new files, restart; first `delete from etl_jobs where status='queued' and job_type in ('UPSERT_INV_MOVEMENTS','PROBE_TALLY_COMPANY')` |
| Server | `PREPARED_C2_rollback.sql` (+ drop C4 objects: `v_inv_rm_pm_issue_parity`, `v_inv_movement_etl_health`, `inv_movement_missing_days`, `enqueue_inv_movement_range`, `inv_company_fy_bounds`) — additive objects only, no legacy data touched |
| Downstream | revert the repoint migration (kept separate for this reason) |
Receipts to keep: migration versions, agent file hashes (before/after), first pilot `etl_jobs` ids, parity/reconciliation query outputs.

## Housekeeping from this session (already in production DB)
* 8 `FETCH_VREG_LOCAL` census jobs (`census_pkgC:*`, done) left flat XML files in `D:\tally-agent\work\vreg-in\` (28–50 MB each) — delete after census.
* 2 probe jobs queued for 22:35 IST (doc 07).
