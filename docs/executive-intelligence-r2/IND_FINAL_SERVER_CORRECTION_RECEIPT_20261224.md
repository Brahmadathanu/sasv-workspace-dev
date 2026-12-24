# IND final server correction - candidate completion receipt (#641, PR #677)

Status: CANDIDATE. Nothing has been applied to production. No client, Electron, PN41 or module-registry change. Issue #641 stays open. Awaiting independent ChatGPT verification and one owner authorisation for the controlled deploy.

## Artifacts

| Path | git blob | SHA-256 |
|---|---|---|
| supabase/migrations/20261224100000_ind_final_planning_correction_641.sql (forward, guarded) | 48ee0160c3f0b7316f45cbd5879a787a0bf6c6c9 | dfcea7c5be8a2b65bcdb87d9f6a8f0088281aab1375afc79dca9e2d392103a14 |
| scripts/ind-canonical-641/ind-final-correction-641-rollback.sql | fe39efc015c11e13dba572d03cf614a4aae558f5 | 6e051d64b73b8ef9bfbd3d14038f704c6543eda60fad57fe965a1ff5be48a123 |
| scripts/ind-canonical-641/ind-final-641-acceptance.sql | 00b958fc4f80b84cfce42c15142a437d49cafbb2 | - |

Also touched: `ind-canonical-641-coupled.sql` (includes the new acceptance), `ind-canonical-641-coupled-run.sh` (requires `IND_FINAL_641_PASS`; deploy-tail temp table), `.github/workflows/periodic-reporting.yml` (path filters). No applied migration, protected file, pin or guard was modified.

## What the migration does

1. **Alias lifecycle.** `inv_stock_item_alias.is_current_stock_alias` (default true). The 8 superseded Tally names (ids 1868, 1867, 1862, 1875, 1892, 2121, 2129, 1863) are retired as *current stock names* in one statement; `status` stays `mapped`, so `v_purchases_by_item`, the movement resolver and costing keep every historical row (4 purchase rows = 3,447.24 verified unchanged, live and in the fixture). A row-level trigger refuses reactivation or re-pointing of a retired alias unless an explicit session approval is set. The A5 name `Copier Paper - A5 (80 GSM)` is mapped to item 2663 (idempotent). `last_updated_by` is left NULL: no actor is invented.
2. **Stock view.** `v_stock_current_by_item` joins current aliases only; qty is NULL (withheld, never partial) on duplicate identity, missing current alias, NULL qty, or a retired name reappearing with non-zero stock.
3. **Evidence.** `app_private.v_ind_item_month_evidence` normalises name/case/group once; reviews DUPLICATE_IDENTITY, UOM_MISMATCH, ALIAS_OVERLAP, PARTIAL_ALIASES, QUANTITY_MISSING. `v_item_consumption_ind_monthly` and `ind_history_months_v1` read it (same columns, options, ACLs). `app_private.ind_source_uom_v1` is a narrow definer lookup because the unit maps are not readable by `authenticated`.
4. **Shared planner.** `ind_requirement_core_v1` adds `forecast_state` COMPLETE / PROVISIONAL / UNAVAILABLE (PROVISIONAL = 8-11 consecutive observed months ending at the latest closed month, positive usage, all other gates clean), `forecast_basis`, `history_basis_months`, window dates, `provisional_forecast_qty`, `provisional_net_requirement_qty`. Provisional rows keep gate `IND_DEMAND_SOURCE_REVIEW` and `recommended_qty` NULL: **never an automatic purchase**. `ind_priority_v1` ranks established and provisional rows in one deterministic order (cover, name, id) with per-item `evidence_state`, `basis_months`, `basis_text`; top-level `evidence`, `provisional_items`, `provisional_ranked_items`. `proc_pec_s5_unified_plan`, the PR writer and their ACLs are untouched (hash 16eee270...).
5. **FY rollover.** `app_private.ind_fy_close_readiness_v1(date)` (contract IND_FY_CLOSE_READINESS_V1; derived from snapshot, OBSERVED rows and `etl_jobs`; no new storage) reports close month, exact company `SASV YYYY-YYYY`, expected/observed/missing items, active/failed jobs, next close date, state NOT_ASSESSABLE / READY / FY_CLOSE_PENDING. `exception_diagnostics_v1` gains IND_FY_CLOSE_PENDING, IND_CONSUMPTION_EVIDENCE_CONFLICT, IND_RETIRED_NAME_REAPPEARED and per-item missing months (on screen only, never in documents). Job 86 and `enqueue_ind_monthly_jobs` are unchanged.

## Pre/post images (production, read-only, zero drift verified 2026-12-24)

Pinned by the migration guard: v_stock_current_by_item 3745ce177ff4a24c45ea8da2d5ec35b9; v_item_consumption_ind_monthly 281ab2ae6a44263997ed6442d9414982; ind_history_months_v1 9f5098de098a69984465b2f14dc0c64c; ind_requirement_core_v1 f35d347390fb6d746435712976f15548; ind_priority_v1 5ba5bef1598ed6490890eb0b8490aa91; exception_diagnostics_v1 85f7bfe80767823d1775b8408d269e83. Preserved: ind_enqueue_closed_months_v1 672ad87cb92ddbc8dd80f8657d7c6af6; enqueue_ind_monthly_jobs f6e182185c7e0352b55355637cff2001; proc_pec_s5_unified_plan 16eee2702ba4eb246e5284d58bad7ef8. The rollback restores these hashes exactly and asserts them.

## Test results (local, disposable clusters; no production writes)

| Case | PG17.12 | PG16.16 |
|---|---|---|
| Coupled chain: real 20261222190036 + 20261223120000 + new migration with guard intact, 28 numbered cases F0-F2, A1-A4, B1-B2, C1-C5, D1-D3, R1-R5, rollback, re-apply (IND_FINAL_641_PASS) | pass | pass |
| Previous coupled pass lines (IND_CANONICAL_641_COUPLED_PASS, EI_EVIDENCE_641_ROLLBACK_PASS) | pass | pass |
| Standalone ind-canonical-641-run.sh (acceptance, concurrency, guard isolation, rollback, re-apply) | pass | pass |
| Node: gate parity (906 combinations), pec-protected-path-guard (493/493), inv-resolver-guard, fresh-install-overlay, migration-eol-guard | pass | - |

Covered by the acceptance: the production defect reproduced before the migration; exactly 8 retirements; history, purchases and unchanged RM/PM/FG paths; projection workload (one 8-row UPDATE + one INSERT); reactivation/re-point refusals; retired-name-reappears withhold (positive withholds, zero does not); duplicate/overlap/partial-alias/unit/placeholder rules; PROVISIONAL/COMPLETE/UNAVAILABLE for 7/8/11/12 months, gaps, all-zero, missing stock, indent, MOQ, plan; PEC and EI reading the same core; FY clock cases (31 March, 1 April, incomplete, wrong month, complete); exact-company enqueue, dry-run, idempotent retry, wrong company refused; rollback exactness; pre-existing identical A5 accepted; different-identity A5 and drifted alias note abort the migration with nothing changed.

### Contract examples (from the acceptance fixtures)

- COMPLETE: `{"forecast_state":"COMPLETE","forecast_basis":"CONSUMPTION_12_MONTHS","history_basis_months":12,"gate":"AUTO_ELIGIBLE","recommended_qty":<number>}`
- PROVISIONAL: `{"forecast_state":"PROVISIONAL","forecast_basis":"CONSUMPTION_PROVISIONAL","history_basis_months":8,"gate":"IND_DEMAND_SOURCE_REVIEW","recommended_qty":null,"provisional_forecast_qty":...,"provisional_net_requirement_qty":...}` and in EI `evidence_state:"PROVISIONAL","basis_text":"Based on 8 months of recorded consumption"`
- UNAVAILABLE: `{"forecast_state":"UNAVAILABLE","gate":"IND_DEMAND_SOURCE_REVIEW" (or the first failing gate),"recommended_qty":null}`

## Production-shaped read-only simulation (live data 2026-12-24; SQL replication, not the deployed function)

- 70 normalised stock identities in today's snapshot; 70 current aliases map to 70 items once A5 is mapped (today 69: A5 unmapped, 8 rows missing).
- 560 observed April-November rows map to 70 items; all 70 have 8 months (before: 552 rows / 69 items).
- 4 purchase rows = 3,447.24 unchanged. RM/PM/FG objects untouched.
- Of 70: 27 PROVISIONAL with positive demand, 42 zero demand (UNAVAILABLE), 1 UOM review (item 2811 Carbon Paper: source Nos vs default Pkt).
- Ranked after stock/indent/MOQ/unit gates at a one-month horizon: **13** (net>0), all at cover 0: Box Strap White 12 MM - 5 KG, Dish Wash Liquid, Engine Oil (SAE 20W-40), Finger Grip, Highlighter Pen, Marker (Permanent), Marker (White Board), Note Book - College / A4, Note Book - School Size, Plastic Gunny Bag, Plastic Sutli Roll, Stapler Pin 24/6, Whitener Pen. This differs from the earlier gross-deficit figure of 23; 23 is not asserted. Plan rows and the MOQ unit rule were not simulated in SQL; the deployed function result must be read back after deploy.

## Blockers and limitations (stated, not hidden)

1. **Signed HTTP (PostgREST) was not run for this candidate locally**: the pinned PostgREST binary is only in the hosted CI checkout. The public HTTP surface does not change: the planner, PR writer and the two public views keep identical ACL/options (asserted in B2/R1), and every new object is in `app_private`, which PostgREST does not expose. Hosted CI runs the existing signed-HTTP steps; their result for the exact head is reported below when available.
2. `enqueue_ind_monthly_jobs` (hash preserved) accepts a company name with no year pattern; the readiness reports company reachability `UNVERIFIED`.
3. The alias UPDATE/INSERT fire the existing statement-level projection trigger, which invalidates all inventory months once per statement (2 statements). Documented, not disabled.
4. The migration is untested on the real production database by design.

## Deploy runbook (NOT executed; requires owner authorisation)

Quiet window; capture ACL/owner/options preimages and the 10 hashes; apply the migration and the ledger row atomically (guarded); read back the 8 flags, A5, view/function hashes, 70/560 coverage, 4 purchase rows = 3,447.24, planner hash; call `ind_priority_v1` and `ind_fy_close_readiness_v1` and time them; run the rollback script on any failed post-condition.
