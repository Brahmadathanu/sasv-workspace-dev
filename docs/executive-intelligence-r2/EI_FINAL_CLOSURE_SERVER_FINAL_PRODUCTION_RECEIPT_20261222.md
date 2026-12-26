# EI Final Closure #641 — consolidated final SERVER production receipt

> **Confidentiality note (26 December 2026):** live business figures and names tied to them have been withheld from this public copy. Technical decisions, pins, migration identifiers and outstanding work are unchanged. The originals are held privately by the owner.

Date: 2026-12-22 · Production project `qhmoqtxpeasamtlxaoak` (PostgreSQL 17.4) · Draft PR #675 · Branch `claude/fervent-curie-9js68j`
Code head verified by hosted CI: `3e7912585595473edc98317810e0d33b24183e71`; this receipt and the pre-deployment receipt are documentation-only commits on top.
Status: **server work deployed. PR #675 not merged, no client implementation, no Electron release, issue #641 open, EI workflow NOT declared closed.**

## 1. Deployed migrations (production ledger)

| Version | Name | Status |
|---|---|---|
| `20261222110046` | `ei_final_closure_traded_products_641` | applied earlier (seed, taxonomy mapping, guards); not repeated, not modified |
| `20261222153000` | `ei_final_closure_stock_origin_split_641` | **applied 2026-12-22 ≈15:47 UTC** |

- The seed, taxonomy and the 14 classification approvals were not repeated. No previously applied migration was modified.
- Applied text is byte-identical to the repository file: stored statement md5 `8648f6dabff5cd083f308cfcd098a7f6` = file md5, 27,434 bytes, sha256 `31842ec6…3221`.
- The MCP apply tool stamped the ledger row `20261222154731`; I corrected that metadata (version only, statement untouched) to `20261222153000` so ledger and repository agree.
- Pre-deployment: exact-head receipt published first (`930fe53`); pre-flight 15:46 UTC clean (ledger last `20261222110046`, 0 other active sessions, 0 waiting locks, 0 idle-in-transaction); the in-migration pre-image guard (11 md5s) and post-conditions passed (the migration committed).
- A full rehearsal (migration + checks + rollback + md5 restore, one transaction, rolled back) had passed on production immediately before.

## 2. Object manifest (after deployment)

| Object | New md5 | Notes |
|---|---|---|
| `v_stock_checker` | `eaf27083d10133689d7da21e29e87551` | reloptions none, ACL unchanged |
| `v_fill_inputs` | `55b42d277015e69ed3f8e5f17db300db` | reloptions `{security_barrier=true,security_invoker=t}` kept |
| `v_fill_inputs_monthly` | `3ff7d1d3408216cd10db010b0095118d` | reloptions `{security_invoker=true}` kept |
| `v_mis_fg_inventory_position` | `c6dcd3d23e46578596a17f619cb196d9` | column list unchanged |
| `v_mis_finished_goods_tab_summary` | `6d93e88400253c41af7f670105369df4` | column list unchanged |
| `app_private.fill_result` | `21667669afb1918a26804b723a50dc65` | |
| `app_private.ei_fg_scope` | `2e633c440dd19a72a794b069c9733fb8` | |
| `app_private.ei_fg_stock_evidence` | `3064aa5caeaa787dbc4d1ee1021e7a7d` | |
| `get_mis_finished_goods_scope_analytics` | `9e36767b7136a430d6aba9fe84694493` | |
| unchanged (asserted) `stock_checker_query` | `f69009a11ac4f1633bf03f6aba1222d2` | |
| unchanged (asserted) `get_mis_finished_goods_sku_page` | `29ffe4fc076b8a56c6449282e85fcbb0` | |

Owners and ACLs unchanged (views: `anon=m, authenticated=rm`, no PUBLIC; functions: postgres/authenticated/service_role execute only). All new md5s equal those of the rehearsal. No tables, data or refresh work were touched.

## 3. Semantic resolution of the MIS views

`v_mis_fg_inventory_position` and `v_mis_finished_goods_tab_summary` are **commercial finished-goods** views (Finished Goods lens; consumed by the executive Finished Goods card, the SKU register/exports and the periodic report section). They previously read module-gated `v_stock_checker`, so lens-only holders saw [amount withheld] / NULL. Valuation and units now come from the single lens position `ei_fg_scope` (identical for every lens holder, includes held traded stock, inactive SKUs included). Counts and cover buckets keep their manufactured-only `v_stock_checker` source for compatibility and are NULL (not 0) when that register is unreadable. The manufactured / traded split is reported by `get_mis_finished_goods_scope_analytics.stock_value_by_origin` and Stock Checker totals. [amount withheld] of held stock is included, not excluded.

## 4. Post-deployment verification (production, real `authenticated`/`anon` roles, rolled-back transaction)

- **Stock Checker visibility:** owner (SC+FP) [withheld] rows / 10 traded / [amount withheld] (was [withheld] / 0); SC-only [withheld]; SC+lens [withheld]; FP-only [withheld] (no stock-checker permission → manufactured only, unchanged); lens-only and non-holder 0; anon denied; duplicate SKU rows 0. `stock_checker_query` traded-only = [withheld] SKUs, IK [amount withheld] + OK [amount withheld] + KKD [amount withheld] = [amount withheld], manufactured 0.
- **Fill Planner exclusions:** 0 traded rows in `v_fill_inputs` ([withheld]), `v_fill_inputs_monthly` ([withheld]), `v_demand_products_current_month`, `v_supply_candidates_current_month`; `calc_fill_plan` for a traded product → "Unknown/inactive product" (same as unknown product); row counts equal the pre-deployment manufactured counts; 0 active traded SKUs.
- **MIS valuation reconciliation:** position and tab = [amount withheld] / [withheld] units for owner, SC+lens and **lens-only (previously 0)**; IK [amount withheld] + KKD [amount withheld] + OK [amount withheld]; owner counts [withheld] SKUs (155/200/118 cover buckets unchanged from baseline); lens-only counts NULL; users without the lens get no rows / denial. Analytics: [withheld] SKUs, `skus_traded` 10, by-origin manufactured [amount withheld] + traded [amount withheld] = [amount withheld]; evidence raw [amount withheld], inactive [amount withheld] (was [amount withheld] incl. traded), traded [amount withheld] (19 snapshot rows), consistent with snapshot [amount withheld].
- **PEQ compatibility:** [withheld] ranked rows in `mv_production_priority_queue_current_month`, 0 traded; `active_queue_coverage()` [withheld] pipeline rows, [withheld] matched, 23 unmatched (unchanged); queue last refreshed 06:10 UTC, no forced refresh.
- **Material readiness:** run 56 (14:30 UTC, SUCCESS, [withheld] rows reconciled, 0 failures, 0 traded), `source_changed_at` null, no refresh requested — deployment caused no extra refresh work; next scheduled run left untouched.
- **Database health:** 0 other active sessions, 0 waiting locks, 0 idle-in-transaction.
- **Sales / classification integrity:** not touched by this migration (no data written); stock snapshot [amount withheld] = raw.

Observation (not introduced here): a `service_role` role-switch simulation of `v_stock_checker` / the MIS position errors with `permission denied for table costing.sku_mrp_policy` (that table is granted to `authenticated` only). No grant or the referenced branch was changed by this migration; I did not run a pre-image comparison of this specific simulation, so I record it as an observation for the reporting-job owner, not as proven pre-existing.

## 5. Regression evidence

Local PG16.16 full origin harness incl. signed HTTP/PostgREST; hosted CI at `3e79125…`: `isolated (16)` PG16.16 (job 157787933563) and `isolated (17)` PG17.12 (job 157787934203) green, including the earlier closure/seed/rollback/signed-HTTP markers; Fill Planner core 20/20, browser 56/56; `executive-intelligence-r8-stock` 32/32; PEQ compat 22 / pwa 5 / render-regression 1 (client suites unaffected by server-only changes).

## 6. Rollback

`scripts/periodic-reporting/ei-final-closure-641-origin-split-rollback.sql` (sha256 `cd6667b0…a4567`) restores the exact pre-image and verifies all 11 md5s; run it **before** any rollback of `20261222110046`. Rehearsed on production in a rolled-back transaction.

## 7. Consolidated client package (not started)

- Fill Planner product picker still lists traded products → exclude (server already refuses them in `calc_fill_plan`).
- Executive reconciliation label "Active SASV stock" → include held traded stock; show traded SKUs' cover as "not applicable (traded)" (server status COVER_UNAVAILABLE).
- Optionally display `stock_value_by_origin` / `skus_traded`.

## 8. Still open (tracked, not closed)

`mv_mis_executive_summary` picks up the new valuation ([amount withheld] → [amount withheld]) at its next scheduled refresh; consumables ETL; IND consumption/UOM evidence; territory [amount withheld] reconciliation ([amount withheld] reproduced on the fact basis); performance A/B; historical alias exceptions (`[price withheld]` etc.); SKU activation pending MRP, selling-price and GST approvals ([withheld] traded SKUs remain inactive).
