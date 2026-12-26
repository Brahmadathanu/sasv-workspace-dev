# IND final server correction - performance correction receipt (#641, PR #677)

> **Confidentiality note (26 December 2026):** live business figures and names tied to them have been withheld from this public copy. Technical decisions, pins, migration identifiers and outstanding work are unchanged. The originals are held privately by the owner.

Status: CANDIDATE for ChatGPT review. **Nothing is applied to production by this change. No merge, no deployment** until ChatGPT has reviewed the corrected head and the owner has given a fresh authorisation. No client, Electron, PN41, agent, module-registry, cron or unrelated database change. Issue #641 stays open.

> **Update (deployment-safety pass).** Section 4's harness and section 7's runbook are superseded by `IND_FINAL_SERVER_DEPLOYMENT_SAFETY_RECEIPT_20261224.md` (legacy movement data in the fixture, the automatic-enforcement probe `ind-final-641-prod-probe.sql` that replaces `ind-final-641-prod-probe.sql`, authenticated-role measurement, the performance-only rejection gate, merge sequence, runbook v3). The SQL, the hashes in section 6 and the numbers below, taken on the lighter fixture, are unchanged; the new fixture's numbers are in the safety receipt.

The exact head SHA, the hosted run ids and the pinned artifact hashes of the final push are in the closing comment on PR #677 (a file cannot contain its own commit id).

## 1. What failed, and why it was root-caused as a query shape (not tuning)

First deployment attempt (head `3288c769`, 2026-12-24): the migration applied atomically and its catalogue post-image matched, but at production size `ind_history_months_v1`, `v_item_consumption_ind_monthly`, `ind_requirement_core_v1`, `ind_priority_v1` and the EI/PEC paths exceeded the statement timeout (> 55 s; baseline of the same paths on the live project: 0.01 s history, 0.5 s consumption by item, 0.9-1.2 s core/priority/diagnostics). It was rolled back with the tested script; production is at its exact pre-deployment state.

Root cause, from execution plans (not guessed):

1. **Correlated self-reference.** The consumers filtered with `NOT EXISTS (SELECT 1 FROM v_ind_item_month_evidence r WHERE r.item_id=... AND r.month_start_date=... AND r.review IS NOT NULL)`. The evidence view is an aggregate; the planner estimated 1-3 rows for it and chose a Nested Loop Anti Join that re-evaluates the aggregate for every outer row: quadratic.
2. **Per-row alias count.** The evidence view counted the current aliases of an item with a scalar subquery per consumption row; once it was an uncorrelated join, the planner again inlined it as the inner side of a nested loop (`HashAggregate ... loops=84329`, 60.7 million rows removed by join filter) - the same quadratic shape in a different place.
3. **Per-group subplans in the stock view.** `v_stock_current_by_item` evaluated, per group, a sequential scan of the alias table (current-alias count) and a join of the retired-name check against the snapshot (also visible in the first measurements: 1.9-2.0 s at 20x against 25 ms after correction).
4. **Wide GROUP BY.** `v_item_consumption_ind_monthly` grouped the evidence rows by sixteen classification columns, sorting the 84k-row population and spilling to temp files.

CI could not see any of this: its fixtures hold tens of rows.

## 2. Corrected implementation (single canonical source, no cache, no parallel view, no versioned copy)

The public contracts (names, columns, grants, options) are unchanged; only the query shapes are.

| Defect | Correction |
|---|---|
| correlated `NOT EXISTS` against the evidence view (history function, consumption view, core) | `month_blocked` is a **window column** of the one evidence view: `bool_or(review IS NOT NULL) OVER (PARTITION BY item_id, month_start_date)`. Consumers filter `NOT month_blocked`. Same semantics: one review in any kind of an item-month excludes that item-month. |
| per-row current-alias count | the alias set (about 2k mapped Tally aliases) is windowed once: `count(*) FILTER (WHERE is_current_stock_alias) OVER (PARTITION BY inv_stock_item_id, source_kind)`; the consumption rows join it by hash on the normalised key (`al AS MATERIALIZED`). |
| per-group subplans in `v_stock_current_by_item` | two per-item `MATERIALIZED` CTEs (current-alias count; item has a non-zero stock row under a retired name) per source kind, joined 1:1. Semantics identical (A1-A4, B1-B3 unchanged). |
| wide `GROUP BY` in `v_item_consumption_ind_monthly` | the evidence is summed once per item-month (`ev` CTE) and the classification is joined 1:1; no sixteen-column grouping or sort. |
| `ind_requirement_core_v1`, `exception_diagnostics_v1`, `ind_fy_close_readiness_v1` | per-item facts as `LEFT JOIN`s (12-month run via one join; missing months via `array_agg` per item; readiness reads the close month once, `MATERIALIZED`, and the latest snapshot per group by a join instead of a per-row subquery). |

Preserved exactly (the whole functional acceptance is unchanged and green on PG16 and PG17): alias lifecycle (8 guarded retirements, A5, guard on INSERT/UPDATE/DELETE/TRUNCATE, GUC approval and reason), FY close roster strictly before 1 April with both groups required, missing-group handling (`ROSTER_GROUP_MISSING`), PROVISIONAL forecast, Carbon Paper 2811 as an unresolved `UOM_MISMATCH` review (no conversion factor anywhere), no prior-company enqueue, planner/enqueuer/cron job 86 unchanged, signed HTTP.

## 3. Review of the dependent chain for the same patterns

Every consumer of the evidence layer and every per-row construct of the new objects was reviewed: `ind_history_months_v1` (now a plain filter), `v_item_consumption_ind_monthly` and therefore `v_item_consumption_monthly_by_item` (full outer join on item and month; unchanged), `ind_requirement_core_v1` (`obs_months`, `mo`, `run`, `history`, `evrev` use the window flag and are evaluated once; the 12-month run is a join, not a per-item `EXISTS`), `ind_priority_v1` (one core call, `MATERIALIZED`), `exception_diagnostics_v1` (missing months per item by `array_agg`; latest snapshot by join), `ind_fy_close_readiness_v1` (close-month reads are `MATERIALIZED` once), and `proc_pec_s5_review_plan` through the shared core. No correlated reference to an aggregated relation remains in the changed objects. Remaining per-row work is index lookups by primary key (stock item and classification) and the SECURITY DEFINER unit lookup `ind_source_uom_v1` (one row per consumption row, constant cost).

Known limits, stated plainly: (a) plans for some PL/pgSQL-internal statements are estimate-driven; the acceptance measures end-to-end time, plans and loops rather than pinning a plan; (b) plan choice still depends on row estimates: a first revision of this correction let the planner underestimate the alias set tenfold (three correlated filters) and pick a nested loop, which made `ind_fy_close_readiness_v1` take 1.2 s at 20x on PG17 (56 ms on PG16) and diagnostics 4.9 s; moving the `inv_stock_item_id IS NOT NULL` test from the alias CTE into the join corrected the estimate (readiness 47 ms, diagnostics 2.6 s on PG17). The acceptance therefore measures end-to-end time on both majors and the deployment probe is the final guard; (c) the stock view and `v_item_consumption_monthly_by_item` still read the legacy movement paths, whose cost (about 0.5 s on the live project today) is outside this change.

## 4. Production-scale acceptance (new, in CI on PG16 and PG17)

`scripts/ind-canonical-641/ind-final-641-scale.sql` (population loader and timed calls), `ind-final-641-scale-run.sh` (one clean database per population, pre-correction baseline and corrected), `ind-final-641-scale-check.py` (assertions and report). Production-shaped populations with the live access paths (index definitions read from the live catalogue), fresh statistics, 5 MB `work_mem` (live: 5120 kB), each measured call a separate top-level statement with its own timeout, via `EXPLAIN (ANALYZE, BUFFERS)` (time, loops, shared hits, temp blocks):

| population | items | months | observed item-month rows | aliases | stock catalogue |
|---|---:|---:|---:|---:|---:|
| S1 production | 70 | 11 | ~1,100 (live: 780 + current year growth) | ~2.2k (live 2,234) | 2.4k items |
| S2 5x growth | 350 | 36 | ~12.9k | ~5.4k (every fifth item carries 2 retired names) | 2.4k + |
| S3 20x growth | 1,400 | 60 | ~84.3k | ~14k | 2.4k + |

Thresholds (justification in the checker): per call S1 1.5 s, S2 3.0 s, S3 6.0 s (live API roles: `authenticated` 8 s, `anon` 3 s; live baseline of these paths 0.9-1.2 s); linear growth bound `time(S_n) <= 1.5 x rows ratio x max(time(S1), 20 ms)`; temp written 0 blocks at S1/S2 and at most 10,000 (~80 MB) at S3; no timeouts. Statement timeouts were NOT raised.

**The acceptance rejects the failed first correction.** CI runs the same S1 acceptance against the migration of `3288c769` (kept verbatim in `scripts/ind-canonical-641/failed-head-3288c769/`) with the 8 s API limit and requires the checker to fail. Locally on PG17: six calls (`ind_history_months_v1`, `v_item_consumption_ind_monthly`, `ind_requirement_core_v1`, `ind_priority_v1`, `exception_diagnostics_v1`, `proc_pec_s5_review_plan`) hit the 8 s limit at production size and `ind_fy_close_readiness_v1` took 2.4 s: `SCALE_ACCEPTANCE_FAIL`.

Results, PG17 (production is PG 17.4), pre-correction baseline vs corrected, milliseconds (full table with loops, buffers and temp blocks in the CI step summary and reproducible with the runner):

| call | S1 base | S1 now | S2 base | S2 now | S3 base | S3 now |
|---|---:|---:|---:|---:|---:|---:|
| ind_history_months_v1 | 1.6 | 122* | 5.9 | 69 | 15.4 | 210 |
| v_item_consumption_ind_monthly | 5.0 | 20 | 94 | 235 | 168 | 1,274 |
| v_stock_current_by_item | 14.6 | 5.2 | 148 | 28 | 1,395 | 29 |
| ind_requirement_core_v1 | 39 | 237 | 382 | 479 | > 60,000 | 1,800 |
| ind_priority_v1 | 31 | 206 | 389 | 460 | n/m | 1,822 |
| exception_diagnostics_v1 | 36 | 711 | 405 | 785 | n/m | 2,599 |
| proc_pec_s5_review_plan | 34 | 208 | 390 | 493 | 241,171 | 1,845 |
| ind_fy_close_readiness_v1 | - | 4.3 | - | 15 | - | 47 |

\* first call of a cold session; 15 ms on PG16 and on a warm session. S1 values were taken with PG16 and PG17 running concurrently on one workstation, so they are an upper bound. Baseline S3 core/PEC were measured once (core exceeded 60 s; PEC 241 s) and are not re-run on every acceptance. The pre-correction functions grow superlinearly by themselves; the corrected implementation is linear to sub-linear (S3 core 1.8 s for 14x the S1 item count).

PG16 results are equivalent (S3: consumption view 1.3 s, core 3.5 s, diagnostics 4.1 s, readiness 56 ms; S1 diagnostics 186 ms). Both runs were made concurrently on one workstation; the hosted CI values are in the PR closing comment.

## 5. Storage, workload, source of truth

No table, index, cache, materialised view, job or cron entry is added; the evidence view stays a derived, stateless view; the single column added (`is_current_stock_alias`) is from the earlier design. Temp files at 20x are about 20 MB per call (measured). Index review: the live `tally_ind_monthly_item_month_idx` (partial, item and month) and `uq_ind_monthly_item_month` serve the new plans; the alias table has no index on `inv_stock_item_id` and none is added (the alias set is small and is read once per call; the earlier per-group scans were the problem, not the missing index). Future financial-year transitions only add about 560 observed rows a year; the 20x population (150 years of the current rate) still passes. Recurring database workload: none added.

## 6. Artifacts

| Path | git blob | SHA-256 |
|---|---|---|
| supabase/migrations/20261224100000_ind_final_planning_correction_641.sql | 46851352272543cf45138b451c626dd9528b8f0c | 7c81bee362d146eff2e8b1abad10227abc6f798141aabbb4932894834e9eba63 |
| scripts/ind-canonical-641/ind-final-correction-641-rollback.sql | 5e26cb017d22d3173579d05acaa26467dc96c678 | 6b8117a46adf10d9e24685f17809c6c0b3c3ea96522857b9a2727dda113840ea |
| scripts/ind-canonical-641/failed-head-3288c769/migration.sql (regression input only, never deployed again) | f588fc8f16973543dade9529a21c9358fa20f628 | e090c042ffcee73edca78ced6dd26bb0ebded71d85210c42378deecba749d65f |

Post-image hashes pinned by the rollback guard (identical on PG16 and PG17): ind_fy_close_readiness_v1 `ea2b87a42181730acac210a7cbaddd56`; ind_history_months_v1 `6881efffcc76ed4c1d4b7922d5e0f242`; ind_requirement_core_v1 `2ca5f8e0e0209013123a745452677472`; ind_source_uom_v1 `0465f79edaa18b406fcf98812c508a96`; inv_alias_lifecycle_guard_v1 `661d9bbf4496fb07c02dd673fdc522f3`; exception_diagnostics_v1 `3147b48a723912e372b99a80471d3d60`; ind_priority_v1 `0d88e6a79aa6df166fff9dec206c4166`; v_ind_item_month_evidence `8e133c4a70981fd21637b0aec6c6b37d`; v_item_consumption_ind_monthly `0bd9ed1ebe05fd138309026d534683f6`; v_stock_current_by_item `9d4a14d0226784f701ae44d42c77cf01`. Pre-image (production, unchanged and re-verified after the rollback): v_stock_current_by_item `3745ce177ff4a24c45ea8da2d5ec35b9`, v_item_consumption_ind_monthly `281ab2ae6a44263997ed6442d9414982`, v_item_consumption_monthly_by_item `c9810a5356f82a296c43312c93cb8c5e`, ind_history_months_v1 `9f5098de098a69984465b2f14dc0c64c`, ind_requirement_core_v1 `f35d347390fb6d746435712976f15548`, ind_priority_v1 `5ba5bef1598ed6490890eb0b8490aa91`, exception_diagnostics_v1 `85f7bfe80767823d1775b8408d269e83`; planner `16eee270...`, enqueuer `f6e18218...`, job 86 function `672ad87c...` untouched.

Verified locally on PG16 and PG17: functional acceptance (A1-D3, R1-R7: atomic apply, rollback, re-apply, refusal cases) `IND_FINAL_641_PASS`, `IND_CANONICAL_641_COUPLED_PASS`, `EI_EVIDENCE_641_ROLLBACK_PASS`; signed HTTP (PG17, local PostgREST stand-in; the real PostgREST runs in CI) `IND_FINAL_641_SIGNED_HTTP_PASS`; scale acceptance `IND_FINAL_641_SCALE_PASS` on both; failed-head rejection `SCALE_ACCEPTANCE_FAIL`.

## 7. Revised deployment runbook (applies only after review and a fresh owner authorisation)

1. Gate 1 as before: exact head, hosted CI on that head (including the two new scale steps), blob and SHA-256 above, protected-path guard.
2. **Baseline timing, read-only, immediately before the apply:** run `scripts/ind-canonical-641/ind-final-641-prod-timing.sql` on production. Every call must be `OK` (today: history 12 ms, consumption view 12 ms, by-item view 534 ms, stock view 89 ms, core 1,206 ms, priority 927 ms, diagnostics 942 ms; PEC review plan is skipped because it needs an authenticated caller and runs the same core; readiness is absent). Stop if any call is not OK or the queue is not empty.
3. Apply atomically exactly as before (lock timeout, queue check, migration with its preimage guard, ledger row, wrapper hash check, COMMIT). Keep the rollback script open.
4. **Post-apply timing within five minutes, before any operational acceptance:** run the same probe. **Rollback thresholds:** any call erroring, timing out, or taking more than 4,000 ms (half of the 8 s API limit), or more than 4x its baseline plus 1,000 ms, means: run `ind-final-correction-641-rollback.sql` in one transaction at once (guard, restore, post-check, delete the ledger row of this migration as in `rollback-atomic-641.sql`) and verify the pre-image hashes above. Total exposure to a defect is therefore bounded by the apply-to-probe interval (minutes), not by operator discovery.
5. Only after the probe passes: catalogue readback against the post-image hashes above, then the functional production checks (alias lifecycle in a `BEGIN ... ROLLBACK` as `postgres` with and without approval, no role impersonation; FY roster boundary and missing-group cases read-only; reporting and inventory reads; purchases reconciliation [amount withheld] over 4 rows).
6. Carbon Paper 2811 stays an unresolved UOM review; no conversion factor; no prior-company enqueue.

## 8. Remaining limitations and operational dependencies

- Production has not yet run this corrected migration: its production behaviour is evidenced by CI/fixture acceptance and the read-only baseline above, not by production execution. The deployment probe in step 4 is the guard.
- The fixture's legacy movement data is far smaller than production's (178k movement lines), so the absolute fixture baselines (tens of ms) understate production's legacy paths (0.5-1.2 s); thresholds are therefore set against the live 8 s API limit and the live baseline, and the growth bound is relative.
- Operational: FY26-27 close governed procedure (owner-confirmed reachability, exact company, 1-10 items per call), Carbon Paper 2811 master-data decision, agent/PN41 operations unchanged, client work not started.
