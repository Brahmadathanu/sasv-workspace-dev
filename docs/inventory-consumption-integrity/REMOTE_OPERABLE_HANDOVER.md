# Remote-operable handover — canonical inventory ETL (RM / PM / IND)

> Status (2026-12-05 ~22:40 IST): **Approval A executed.** Migrations applied, agent files installed, remote agent executed probes + pilot + idempotent re-runs successfully. Census still draining (section 8b). Full historical recovery is **not** scheduled (Approval B pending).

## 1. Repository
Branch `feat/inventory-canonical-movement-etl` · PR [#573](https://github.com/Brahmadathanu/sasv-workspace-dev/pull/573) (draft) · latest commit: see `git log -1` on the branch (this file is part of it). Previous reviewed head `37feb83d93ee…`.

## 2. Confirmed decisions
Varali ⇒ existing IND/Fuel group (C5). Wastage separate from operational consumption and replenishment demand (default: not in replenishment until confirmed). RMS by voucher purpose (paired IN+OUT ⇒ conversion; IN-only excess/new stock ⇒ positive adjustment; OUT-only loss ⇒ negative adjustment; else unclassified). UOM: reuse governed units; `Pcs`→`Nos`; `Btl`/`Tin` unmapped (per-item override table). Receipt Note + Invoice: inward counted once (at invoice). Details and evidence: docs 01–06.

## 3. Production status (all applied 2026-12-05)
| Item | Status |
|---|---|
| `20261205165747_inv_movement_canonical_contract_c2_v2` | **applied**, registered; repo copy `supabase/migrations/20261205165747_…sql` |
| `20261205165830_inv_movement_scheduling_monitoring_c4_v2` | **applied**, registered; repo copy present |
| `20261205165834_inv_varali_fuel_classification_c5` | **applied** (Varali group_id 40 = fuel; 1 row) |
| Post-apply checks | 3 companies, 33 rules, RLS on all 6 `inv_movement_*` tables, anon/authenticated have **no** privilege on tables/views/functions; service_role has |
| Agent install | **done** 2026-12-05 16:58:54 UTC; receipt `receipts/INSTALL_RECEIPT_20261205_222851.json`; backup dir on the Tally PC `scripts/_bak_inv_movement_20261205_222851`; **no restart** |
| Note | applied SQL omitted comment lines only; the repo files keep comments (semantically identical) |

## 4. Verified active installation (evidence)
`\\ASUS-PN41\tally-agent` = `C:\tally-agent` on the Tally PC (live log growth; `Using agent.py at: C:\tally-agent\scripts\agent.py`; `.pyc` headers match share source mtime/size; runner `agent_runner.bat` → Python313 `-m scripts.agent`). `D:\tally-agent` is a separate data directory on the same PC (hard-coded `work\vreg-in`, not shared). The agent loads modules at start (last restart 2026-11-30 13:17 UTC) and cannot be restarted from the share, **but FETCH_XML spawns a fresh `scripts.fetch_xml_worker` subprocess per job**, so the new inventory jobs (dispatch templates) run from freshly loaded files. The agent is independent of the development PC (it polls Supabase). Doc 04 has the details.

## 5. Installed file hashes (from installer receipt; parser `inv-movement-v1.1`)
| File | sha256 before | sha256 after (verified) |
|---|---|---|
| scripts/inv_movement_parse.py | (new) | `e009224b0e9c5bc53ef4d6ff7958b94732eeda81ca72a3968c454b0c86c53624` |
| scripts/inv_movement_job.py | (new) | `68d4292d2c01b07cb22eb46422cdfe6b26584c3f5d81fa7bf059f599ccea130d` |
| scripts/fetch_xml_worker.py | `10da6628…8ae2` | `53b438a44cbf960ba13918c2166d23226770a2f183652f808d8f232b53b7edfe` |
| scripts/tally_source_validate.py | `18b7c811…849e` | `dd756517d010a552c0e409ea829e5d85c53386ce2844a551fec39bb6b51117c8` |
| config/requests/inv_*.xml (3 dispatch markers) | (new) | `6c4db607bbb727dd1b618ce93e39607f28242257f11fbac6b5c470fc0aaaf991` |
Remote execution proof: receipts with `host=ASUS-PN41`, `parser_version=inv-movement-v1.1` (no agent restart; fresh worker subprocess per job).

## 6. Historical company accessibility (verified 2026-12-05 22:23 IST, existing `FETCH_VREG_LOCAL` handler, one day each)
| Company | Probe day | Result |
|---|---|---|
| SASV 2024-2025 | 2025-03-30 | **accessible** — job `324ef01c…` done, 2,181 KB |
| SASV 2025-2026 | 2026-03-29 | **accessible** — job `6ae25782…` done, 10,427 KB (earlier LINEERROR at 20:27 IST is resolved) |
| SASV 2026-2027 | 2026-04-15 … 2026-11-12 (8 days) | **accessible** — all 8 census fetches done |
The new `PROBE_TALLY_COMPANY`-style probes (receipts) run after install ⏳.

## 7. Pilot results (SASV 2026-2027, run `pilot1`, plus `redo-pilot1` idempotency re-runs) — **ACCEPTED**
| Day | parsed | stored | evidence-only | unclassified | unmapped relevant | UOM issues |
|---|---|---|---|---|---|---|
| 2026-04-01 | 309 | 221 | 88 | 0 | 15 | 15 |
| 2026-06-01 | 1,448 | 292 | 1,156 | 0 | 87 | 87 |
| 2026-06-05 | 1,248 | 168 | 1,080 | 0 | 19 | 19 |
| 2026-08-06 | 2,190 | 197 | 1,993 | 0 | 18 | 18 |
| 2026-12-04 | 1,343 | 119 | 1,224 | 0 | — | — |
All receipts `SUCCESS`; `redo-pilot1` for 04-01 and 08-06 returned **identical counts**, 0 duplicate `(company, voucher_guid, line_key)` keys; extraction state `COMPLETE`, `last_attempt_status=SUCCESS`. No errors from existing job types in the agent log after install (0 `Agent error` lines; only FETCH_XML jobs ran).
* **Fire Wood 2026-04-01:** 8 `Firewood - Issue` lines = **5,600 Kg** consumption (month view `consumed_qty=5600`, `replenishment_qty=5600`); the **+5,587 Kg** `adjustment_positive` is reported separately (`adjustment_positive_qty=5587`) and excluded. Stock equation (`v_inv_movement_reconciliation`, fuel source): closing 03-31 **13.0** → 04-01 **0.0**, net movement −13 (= +5,587 − 5,600), **residual 0**, window fully covered.
* **Varali:** 2 lines = **170 Kg**; snapshot 21,080.27 → 20,910.27; net −170, **residual 0**.
* **RM/PM parity vs legacy `tally_rm_pm_issues_snapshot`:** RM Kg/Ltr exact on 06-01, 06-05, 12-04; PM Nos differs by 4 / 8 / 6 Nos = adhesive-tape **IND** items issued on `PM - Issue` vouchers (canonical reports them as IND consumption; legacy counted them as PM). **2026-08-06 fully reconciled:** RM Ltr 206 exact; RM Kg legacy 2,381.686 = canonical OUT 2,299.026 + 22.660 issue-returns (legacy counted as consumption) + 60.000 stub `RM -Thriphaladi Enna` (legacy mis-detected parent); canonical additionally includes 11.950 Kg `RM - Tribulene Podimarunnu` (unmapped alias; legacy dropped it); the 53,500 Nos line is the same line (legacy label RM, canonical item category PM). Late-posted vouchers explain the 25 extra lines vs the retained XML (parsed 2,190 now vs 2,165 earlier).
* **Safeguards observed:** unclassified lines 0 on pilot days (unknown voucher types would be `unclassified`, tested earlier); `unmapped_relevant_lines`/`norm_issue_lines` are unmapped item names (stored, excluded from normalised consumption, visible in `v_inv_movement_unmapped_summary`).
* **Measured volumes:** 5 days = 997 stored lines + 5,541 evidence-only lines; a 40 MB day (08-06) completed in ≈ 1 min; pilot of 5 days + 2 re-runs ≈ 6 min wall-clock including interleaved census jobs ⇒ ≈ 365 days ≈ 4–6 h per FY at priority 9. Estimated stored rows ≈ 70–80 k/FY (≈ 40 MB with indexes) — confirm after FY 2026-27 recovery.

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
| 1 | Corrected code installed in the verified active installation | **Yes** (receipt + hashes §5) |
| 2 | Remote agent executed new job types | **Yes** (3 probes, pilot, re-runs, census) |
| 3 | No further local edits indispensable | **Yes by design** (no restart, jobs run from server-controlled params); only the install itself is local |
| 4 | Three companies accessible | **Yes** (§6) |
| 5 | Migrations/receipts recorded | **Yes** (§3) |
| 6 | Pilot results available | **Yes** (§7) |
| 7 | Historical enqueue + monitoring SQL ready | **Yes** (doc 07, tested) |
| 8 | Diagnostics sufficient | **Yes** (receipts + diagnostics view; tested against the DB) |
| 9 | Hashes and parser versions recorded | **Yes** (§5) |
| 10 | Rollback/recovery available | **Yes** (doc 09) |
