# 10 — Consolidated approval request (Approval A readiness checkpoint)

Approval A authorises **one package**, executed end-to-end without further routine approvals:

| # | Step | Object / file | Reversible by |
|---|---|---|---|
| 1 | Re-run C2+C4 SQL in an always-aborting statement (final committed text) | — | n/a (nothing persists) |
| 2 | Apply C2 v2 + C4 v2 (additive: 8 tables, 13 functions, 11 views, RLS/ACL as specified) | `prepared/PREPARED_C2_…sql`, `PREPARED_C4_…sql` | `PREPARED_C2_rollback.sql` |
| 3 | Varali → IND/Fuel (1 row, guarded) | `prepared/PREPARED_C5_…sql` | `update … set group_id=null where stock_item_id=978` |
| 4 | Install agent files via the share (4 new, 2 replaced, base-hash guarded, backups, receipt) | `install_agent_files.py --apply` | `--rollback <backup_dir>` (restores 2 files, deletes 4) |
| 5 | **No agent restart** (jobs run in fresh FETCH_XML worker subprocesses). Runtime proof = probes succeed | — | — |
| 6 | Company probes for the three companies | `enqueue_inv_company_probe` ×3 | harmless reads |
| 7 | Pilot — FY 2026-27 days **2026-04-01, 06-01, 06-05, 08-06, 12-04** (+ idempotent re-run of 04-01 and 08-06) | `enqueue_inv_movement_range` priority 9 | delete queued rows; facts for these days are replace-by-day |
| 8 | Aggregate census jobs (3 companies; includes already-fetched `D:` artifacts via `local_file`) | `enqueue_inv_census` | n/a (aggregates only) |
| 9 | Record receipts: migration versions, installed file hashes, pilot results into `REMOTE_OPERABLE_HANDOVER.md`; push | — | — |

**Pilot acceptance (every claimed date is included):** Fire Wood 2026-04-01 = 8 vouchers / **5,600 Kg** consumption, +5,587 Kg adjustment excluded, stock equation 13 + 5,587 − 5,600 = 0 vs snapshots (13 → 0), Varali **170 Kg** (21,080.27 → 20,910.27); RM/PM parity exact vs legacy for 2026-04-01, 06-01, 06-05; **2026-08-06 differences limited to the explained set** (2 issue-return lines +22.66 Kg legacy-overcount, `RM -Thriphaladi Enna` 60 Kg stub, `RM - Tribulene Podimarunnu` 11.95 Kg dropped by legacy, plus late-posted lines present in DB but not in the retained XML); unclassified lines visible and excluded; idempotent re-run (same counts); receipts complete; **daily ETL unaffected** (no daily job failures/regressions during the pilot window; agent log shows no new errors from standard job types).

**Remaining owner confirmations (do not block A; rules are data and re-applicable):** (1) wastage treatment in replenishment demand (default excluded); (2) Receipt-Note policy if RM/PM/IND receipt notes exist (default: counted at invoice); (3) `Btl`/`Tin` per-item UOM equivalence.
**Not part of A:** FY backfills (Approval B), downstream switch (C), retirement (D).

**Honest residual risks:** pilot has not yet run on the live agent (this checkpoint precedes it); `Receipt Note`/purchase-return/RM-transfer rules unverified on real data (census jobs in step 8 are designed to produce that evidence); Costing/EI/`proc_pec_*` review outstanding (server-side).
