# Remote-operable handover — canonical inventory ETL (RM / PM / IND)

> Status at checkpoint (2026-12-05 ~22:30 IST): **prepared, tested, awaiting Approval A.** Production DB and the agent install are **unchanged**. This file is updated in place after deployment (sections marked ⏳).

## 1. Repository
Branch `feat/inventory-canonical-movement-etl` · PR [#573](https://github.com/Brahmadathanu/sasv-workspace-dev/pull/573) (draft) · latest commit: see `git log -1` on the branch (this file is part of it). Previous reviewed head `37feb83d93ee…`.

## 2. Confirmed decisions
Varali ⇒ existing IND/Fuel group (C5). Wastage separate from operational consumption and replenishment demand (default: not in replenishment until confirmed). RMS by voucher purpose (paired IN+OUT ⇒ conversion; IN-only excess/new stock ⇒ positive adjustment; OUT-only loss ⇒ negative adjustment; else unclassified). UOM: reuse governed units; `Pcs`→`Nos`; `Btl`/`Tin` unmapped (per-item override table). Receipt Note + Invoice: inward counted once (at invoice). Details and evidence: docs 01–06.

## 3. Production status
| Item | Status |
|---|---|
| C2 v2 + C4 v2 migrations | **not applied** (verified in aborting transactions) |
| C5 Varali | **not applied** |
| Agent files | **not installed** (dry-run against the live share: 4 NEW, 2 REPLACE, 0 PRECONDITION_FAILED) |
| Census/probe jobs already in production queue | 8 `census_pkgC:*` FETCH_VREG_LOCAL (done), 2 `probe_pkgC4:*` FETCH_VREG_LOCAL (done), 3 earlier `inv_mov` fixtures were inside aborted tests (none persisted) |

## 4. Verified active installation (evidence)
`\\ASUS-PN41\tally-agent` = `C:\tally-agent` on the Tally PC (live log growth; `Using agent.py at: C:\tally-agent\scripts\agent.py`; `.pyc` headers match share source mtime/size; runner `agent_runner.bat` → Python313 `-m scripts.agent`). `D:\tally-agent` is a separate data directory on the same PC (hard-coded `work\vreg-in`, not shared). The agent loads modules at start (last restart 2026-11-30 13:17 UTC) and cannot be restarted from the share, **but FETCH_XML spawns a fresh `scripts.fetch_xml_worker` subprocess per job**, so the new inventory jobs (dispatch templates) run from freshly loaded files. The agent is independent of the development PC (it polls Supabase). Doc 04 has the details.

## 5. Installed file hashes ⏳
Installer writes `scripts/INSTALL_RECEIPT_<ts>.json` (before/after sha256, parser `inv-movement-v1.1`). Package sources (LF, git): parse `e009224b…`, job `68d4292d…`, worker `53b438a4…`, validator `dd756517…`, installer `f60feeba…`; pinned **base** hashes: worker `10da6628…`, validator `18b7c811…` (current live files).

## 6. Historical company accessibility (verified 2026-12-05 22:23 IST, existing `FETCH_VREG_LOCAL` handler, one day each)
| Company | Probe day | Result |
|---|---|---|
| SASV 2024-2025 | 2025-03-30 | **accessible** — job `324ef01c…` done, 2,181 KB |
| SASV 2025-2026 | 2026-03-29 | **accessible** — job `6ae25782…` done, 10,427 KB (earlier LINEERROR at 20:27 IST is resolved) |
| SASV 2026-2027 | 2026-04-15 … 2026-11-12 (8 days) | **accessible** — all 8 census fetches done |
The new `PROBE_TALLY_COMPANY`-style probes (receipts) run after install ⏳.

## 7. Pilot ⏳ — acceptance in doc 10 (dates 2026-04-01, 06-01, 06-05, 08-06, 12-04 + idempotent re-runs). Results to be pasted here with receipt ids.

## 8. Exact remaining server-side work (no office access needed)
1. Apply C2/C4/C5 (after approval); copy to `supabase/migrations` for parity. 2. Run probes/pilot/census (doc 07). 3. Owner confirmations: wastage-in-replenishment, Receipt-Note policy, Btl/Tin equivalence. 4. Review `proc_pec_jit_mrp_plan`, `proc_pec_s4_new_pr_plan`, `proc_pec_s5_unified_plan`, `proc_pec_ccf_pr_preview`, Costing and Executive Intelligence dependencies before any switch (doc 08). 5. Approval B backfills; recurring daily + 8-day trailing re-extraction. 6. Approval C downstream repoint (MOS v2 using `rate_authoritative_6m`), Approval D legacy retirement.

## 9. Scheduling SQL — doc 07 (probes, dry-run, batches, resume, throttle, monitoring, diagnostics, coverage, reconciliation).

## 10. Outstanding defects / uncertainties
* Not re-run as a single unit after two final WHERE fixes (isolated verification done) — deployment step 1 re-runs the committed text.
* Receipt-Note/purchase-return/RM-transfer rules unverified on real data; census (pilot step) designed to supply evidence.
* Existing agent suite has 3 stale-mock failures + 1 stale test module (pre-existing, unrelated; doc 04).
* `Btl`/`Tin` normalisation gap; reconciliation unfiltered-scan cost; no module RLS policies yet (default deny).
* Daily/historical concurrency relies on the single FETCH_XML worker serialisation + priority 9.

## 11. Rollback — doc 09.

## 12. Instructions for ChatGPT / Claude Cloud (no network-share access)
Use only Supabase (service role) and GitHub. (a) Read this file and doc 10. (b) After Approval A is recorded here, run doc 07 §0 probes; confirm receipts with `outcome='SUCCESS'` and `parser_version='inv-movement-v1.1'`. (c) Operate via `v_inv_movement_job_diagnostics`, `v_inv_movement_etl_health`, `inv_movement_missing_days`. (d) A failing job shows the sanitised cause in `failure_reason`; `COMPANY_UNAVAILABLE` ⇒ ask the administrator to load the company; parse/period errors are deterministic (do not retry blindly). (e) Never write to `\\ASUS-PN41\tally-agent`; agent file changes (if ever needed) require an on-site operator running `install_agent_files.py`.

## 13. Handover criteria
| # | Criterion | Status |
|---|---|---|
| 1 | Corrected code installed in the verified active installation | ⏳ after approval |
| 2 | Remote agent executed new job types | ⏳ |
| 3 | No further local edits indispensable | **Yes by design** (no restart, jobs run from server-controlled params); only the install itself is local |
| 4 | Three companies accessible | **Yes** (§6) |
| 5 | Migrations/receipts recorded | ⏳ |
| 6 | Pilot results available | ⏳ |
| 7 | Historical enqueue + monitoring SQL ready | **Yes** (doc 07, tested) |
| 8 | Diagnostics sufficient | **Yes** (receipts + diagnostics view; tested against the DB) |
| 9 | Hashes and parser versions recorded | ⏳ (installer receipt) |
| 10 | Rollback/recovery available | **Yes** (doc 09) |
