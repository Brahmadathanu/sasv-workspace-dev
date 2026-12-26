# EI Final Closure #641 — origin-split and commercial finished-goods correction (pre-deployment receipt, exact head)

> **Confidentiality note (26 December 2026):** live business figures and names tied to them have been withheld from this public copy. Technical decisions, pins, migration identifiers and outstanding work are unchanged. The originals are held privately by the owner.

Date: 2026-12-22 · Draft PR #675 · Branch `claude/fervent-curie-9js68j`
Status: DEPLOYED to production on 2026-12-22 — see EI_FINAL_CLOSURE_SERVER_FINAL_PRODUCTION_RECEIPT_20261222.md.
Code head verified by CI: `3e7912585595473edc98317810e0d33b24183e71` (this receipt is a documentation-only commit on top).
Migration: `supabase/migrations/20261222153000_ei_final_closure_stock_origin_split_641.sql` — sha256 `31842ec622f23f0c6578b42f6f47b4cead956abf27f4a2aea0a7b0d39acb3221` (27,434 bytes).
Rollback: `scripts/periodic-reporting/ei-final-closure-641-origin-split-rollback.sql` — sha256 `cd6667b016b5c943c0a3726767e519ac790bd5eee81f68cdb2557979102a4567`.
Previously applied migrations (`20261222110046` and earlier) are untouched.

## 1. Defects and policy

1. **Stock Checker origin defect.** `v_stock_checker` serves rows by origin; the traded widening sat only in the stock-checker-without-fill-planner branch, so a user holding both modules saw no held traded stock.
2. **Commercial finished-goods contract.** `v_mis_fg_inventory_position` and `v_mis_finished_goods_tab_summary` are the Finished Goods lens position (commercial inventory; the scope note says manufacturing inventory is handled separately). They read the module-gated `v_stock_checker`, so their value depended on the viewer's modules. Production finding: lens-only holders saw [amount withheld] / NULL while the executive scope analytics showed [amount withheld].

Policy applied: commercial finished-goods valuation includes legitimately held traded stock regardless of SKU activation; manufacturing and production metrics exclude traded products; commercial figures are identical for every lens holder; the manufactured/traded split is separately identifiable. [amount withheld] of held stock is **not** excluded to obtain viewer independence.

## 2. Changed objects (9) — no tables, no data writes, no refresh work

| Object | Change | Pre-image md5 |
|---|---|---|
| `v_stock_checker` | new traded-only branch for stock-checker AND (fill-planner OR job); forecast branch excludes traded; branches disjoint | `ea8025be24d2d990cfc17dc331777e64` |
| `v_fill_inputs` | excludes traded products (reloptions kept) | `6d24222ed2d14be3817e73991186c12d` |
| `v_fill_inputs_monthly` | excludes traded products (reloptions kept) | `89b829bfcaa589d785cdfe87dc1eff99` |
| `v_mis_fg_inventory_position` | value/units from lens position `ei_fg_scope`; counts manufactured-only, NULL when register unreadable | `d1ee545f9f9e8fd104f9109da9bcde37` |
| `v_mis_finished_goods_tab_summary` | same | `830c3f486970ebd670473f01da8d1488` |
| `app_private.fill_result` | refuses traded products like unknown products | `d7be87a050c9c60dfba0689b152bb996` |
| `app_private.ei_fg_scope` | includes held (non-zero) traded SKUs even if inactive | `13c0988f13f5842609f6ba15d5cab657` |
| `app_private.ei_fg_stock_evidence` | traded no longer "inactive residual"; adds `traded_value`, `traded_rows` | `a22a33168899b03ef45d653ee60e57e7` |
| `get_mis_finished_goods_scope_analytics` | adds `skus_traded`, `stock_value_by_origin`; traded excluded from missing-forecast cells | `2a716aa260dc53c404476d55b6b83ae6` |

Asserted unchanged: `stock_checker_query` (`f69009a1…`), `get_mis_finished_goods_sku_page` (`29ffe4fc…`), all ACLs/owners, reloptions, signatures and every view column list (a materialised view, `mv_mis_executive_summary`, depends on both MIS views, so they change only via `CREATE OR REPLACE`). The migration guard aborts unless every pre-image md5 matches.

## 3. Evidence before deployment

- Local PostgreSQL 16.16: full origin harness incl. signed HTTP/PostgREST, defect reproduction, rollback to pre-image, re-apply.
- Hosted CI at `3e79125…`: `isolated (16)` PostgreSQL 16.16 (job 157787933563) and `isolated (17)` PostgreSQL 17.12 (job 157787934203) both green, including the earlier closure, seed, rollback and signed-HTTP markers.
- Earlier client regressions (unaffected by server-only changes): Fill Planner core 20/20, browser 56/56; `executive-intelligence-r8-stock` 32/32; PEQ compat 22, pwa 5, render-regression 1.
- **Production rehearsal (22 Dec, single transaction, deliberately rolled back, nothing persisted):** unmodified migration + post-conditions + role-switched checks + rollback + md5 verification of all 11 objects → rollback restored exact pre-image. Results under real `authenticated` role:
  - Stock Checker owner (SC+FP) [withheld] rows / 10 traded / [amount withheld]; SC-only [withheld]; SC+lens [withheld]; FP-only [withheld] (no traded); lens-only and non-holder 0; no duplicate SKU rows.
  - `stock_checker_query` traded-only: [withheld] SKUs, IK [amount withheld] / OK [amount withheld] / KKD [amount withheld] = [amount withheld], manufactured 0.
  - MIS position and tab: [amount withheld] for owner **and lens-only** (previously 0); counts NULL for lens-only; owner counts [withheld] SKUs; non-lens users get no rows / denial; anon denied.
  - Analytics: [withheld] SKUs, `skus_traded` 10, by-origin [amount withheld] / [amount withheld]; evidence `inactive_value` [amount withheld], `traded_value` [amount withheld], raw [amount withheld].
  - Fill Planner: 0 traded rows in `v_fill_inputs`, `v_fill_inputs_monthly`, `v_demand_products_current_month`; `calc_fill_plan` on a traded id → "Unknown/inactive product".
  - Observation: the `service_role` simulation errors with `permission denied for table sku_mrp_policy` for `v_stock_checker`/position; to be compared with the pre-image after deployment (expected pre-existing, not introduced here).

## 4. Deployment and rollback plan

Apply the unmodified file as one migration (ledger `20261222153000 / ei_final_closure_stock_origin_split_641`) outside the 06:10 and 14:30 UTC job windows; the guard and post-conditions fail closed. Roll back, if ever needed, with the rollback script **before** any rollback of `20261222110046`; it verifies all md5s.

## 5. Open items (tracked, not closed)

- Fill Planner product picker still lists traded products → include in the consolidated client package.
- Client reconciliation label "Active SASV stock" should include traded; traded SKUs carry cover status COVER_UNAVAILABLE ("not applicable (traded)" in the client).
- Legacy count columns remain manufactured-only by contract.
- `mv_mis_executive_summary` picks up the new valuation at its next scheduled refresh (no forced refresh).
- Consumables ETL, IND consumption/UOM evidence, territory [amount withheld] reconciliation, performance A/B, historical alias exceptions, SKU activation pending MRP/selling-price/GST approvals remain open.
- PR #675 not merged; no client work; no Electron release; #641 open.
