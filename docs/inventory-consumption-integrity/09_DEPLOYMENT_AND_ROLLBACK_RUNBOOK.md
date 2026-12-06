# 09 — Deployment and rollback runbook (Approval A package)

1. **Aborting full run** of the committed C2+C4 files (rule notes included), then the post-apply checks below.
2. **Apply** C2, then C4, then C5 (`supabase` MCP `apply_migration`; copy the same text to `supabase/migrations/<ts>_…` in the PR for DB-repo parity; record the migration versions).
3. **Agent files:** `python tools/tally-agent-canonical/install_agent_files.py --agent-root \\\\ASUS-PN41\\tally-agent --dry-run` then `--apply`; keep `INSTALL_RECEIPT_<ts>.json` and copy its hashes into the handover. No restart.
4. **Probes** x3 (doc 07 section 0). Success receipts prove the active remote agent loaded and executed the new code.
5. **Pilot** days and **census** (doc 10 steps 7-8). Collect receipts, `v_inv_movement_etl_health`, parity and reconciliation evidence.
6. **Post-apply checks:** `select count(*) from inv_movement_company` = 3; anon/authenticated have no privileges on any `inv_movement_*` / `v_inv_*` object (`has_table_privilege`, `has_function_privilege`); Varali group = fuel; `v_inv_movement_job_diagnostics` shows the probe/pilot jobs with receipts; agent log has no new errors from existing job types.

## Rollback
| Layer | Action |
|---|---|
| Agent files | `install_agent_files.py --agent-root <root> --rollback _bak_inv_movement_<ts>` (restores `fetch_xml_worker.py`, `tally_source_validate.py`; deletes the 4 new files). First: `delete from etl_jobs where job_type='FETCH_XML' and status='queued' and params->>'request_path' like 'inv\_%'` |
| Server | `PREPARED_C2_rollback.sql` (drops C2+C4 objects only; legacy tables untouched) |
| Varali | `update public.inv_stock_item_class_map set group_id=null where stock_item_id=978 and group_id=40` |
Receipts to keep: migration versions, installer receipt (file hashes), probe/pilot job ids and receipt ids.

## If the agent itself must be restarted later
Not required for these jobs. If the agent is ever restarted (reboot, `restart_agent_once.bat`), nothing needs reinstalling; `patches/agent.patch` is optional.
