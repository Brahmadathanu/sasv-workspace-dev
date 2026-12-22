# EI Final Closure — Server Candidate Receipt (#641, draft)

Status: reviewable server candidate. NOT deployed, NOT merged, no production writes, issue #641 stays open. Client phase not started.

## 1. Scope delivered
- Migration `supabase/migrations/20261222110046_ei_final_closure_traded_products_641.sql` (md5 pre-image guards, 3 s lock timeout):
  - `products.is_traded_product boolean NOT NULL DEFAULT false`; governed `rpc_create_product` / `rpc_update_product` gain trailing `p_is_traded_product boolean DEFAULT NULL` (omitted = unchanged/false; change needs approval reference; true refused while manufacturing history or active SKUs exist) and an additive `is_traded_product` result column.
  - Manufacturing safeguards: planning view excludes traded products; row guard `TRADED_PRODUCT_NOT_MANUFACTURED` (23514) on 11 manufacturing tables; activation check marks PM BOM / batch size / route `not_applicable` for traded products, MRP and selling-price/GST stay mandatory, `PACK_UOM_VALID` added. No dummy BOMs.
  - `public.sku_alias_identity(text)` and `v_stock_to_ids` / `v_unmapped_stock_today` reconciled on one canonical identity (collision precondition in the migration).
  - `stock_checker_query`: `traded` filter (`only`/`exclude`), row `is_traded_product`, additive totals `value_traded` / `value_manufactured`; all existing keys retained.
- Rollback `scripts/periodic-reporting/ei-final-closure-641-rollback.sql` restores exact pre-image md5s; refuses (`ROLLBACK_REFUSED`) once traded rows exist.
- Governed seed candidate `ei-final-closure-641-seed.sql` (dry-run default; `-v commit=1`): 8 traded products, 10 INACTIVE SKUs, 14 raw aliases, then stock snapshot republish for the stock date.

## 2. Mapping manifest
Charma Mahima 75 g (3 aliases) and 15 g sample (1); Charma Sudhi 75 g (3) and 15 g sample (1); Kripa Virgin Coconut Oil 100 mL (1); Nallamangalam Blue 150 g (1); Agarbathi Jasmin / Raat Rani / Sandal 27 g (1 each); Honey 250 g (1). Sub-group: existing id 65 (no taxonomy write).

## 3. Verification (local PG16 disposable; PG17 in hosted CI)
`EI_FINAL_CLOSURE_641_PASS`, `_ROLLBACK_PASS`, `_POSTROLLBACK_PASS`, `_SEED_PASS`, `_HARNESS_DONE`. Fixture reconciliation: raw 259,458.80 = mapped 259,158.80 + residual 300.00; unmapped traded value 258,158.80 -> 0. Guard overhead ~171 ms per 21,800 inserted rows. Consumables validator changeset: patch applies cleanly, 7 tests pass.
Production read-only baseline: 21 Dec sales unmapped 16,118.88 of 387,731.07; 1-21 Dec unmapped 185,541.54 (10 names, 129 lines); 22 Dec stock unmapped 21 rows / 14 names / 258,158.80. Pre-image md5s and all 10 patch anchors verified against production.

## 4. Items not delivered, with exact reason
- **IND priority**: remains `NOT_ESTABLISHED`. Consumables stock snapshot ends 2026-12-12 (source ETL issue below), so no current stock-coverage basis exists; consumption rates exist (`v_proc_item_consumption_rate`) but lead-time policy coverage and current stock are not evidenced. Not fabricated; unchanged `material_priority_v1`.
- **Consumables ETL**: validator correction prepared and tested (changeset `consumables-stock-structure-641`), NOT installed; needs agent-machine access (read one 20 Dec chunk, check agent log for 13 Dec, confirm a known-good empty response includes HEADER/STATUS=1 and BODY). No data backfilled.
- **Material freshness**: engine unchanged (no defect proven). Expected stale window after the seed: seed touches products/product_skus/sku_aliases/sku_stock_snapshot, so readiness is stale until the next refresh (tick throttles to >30 min).
- **Report-generation performance**: not optimised; no production-shaped fixture exists, so no measured A/B. Baseline remains mean 15.18 s / max 23.79 s per call (target 20 s, ceiling 30 s).
- Unassigned-territory 42,003 cause: not investigated.

## 5. Deployment procedure (guarded)
1. Verify pre-image md5s and ACLs (guard in migration does this). 2. Apply migration in a quiet window. 3. Owner-authorised seed with `-v commit=1` (inserts trigger ~24 full sales-state refreshes — rehearse), then `refresh_sales_monthly()`. 4. Read-only verification: traded SKUs absent from `v_product_bulk_consolidated_effective` and `mrp_plm_fill_plan_monthly`; unmapped values fall to genuine exceptions only. 5. Rollback only before traded rows exist; afterwards compensate by forward migration.

## 6. Client contract (for the later client phase)
- `rpc_create_product(..., p_is_traded_product boolean default null)` / `rpc_update_product(..., p_is_traded_product boolean default null)`: authenticated + service_role; result gains `is_traded_product`. Error `TRADED_PRODUCT_NOT_MANUFACTURED` (23514) on manufacturing writes.
- `stock_checker_query`: new optional `traded` filter ('only'/'exclude', invalid raises); rows gain `is_traded_product`; totals gain `value_traded`, `value_manufactured`.
- `costing.fn_sku_activation_missing_items`: for traded products adds `is_traded_product:true` and `not_applicable`.
- Traded SKUs appear in Stock Checker only once active (needs approved MRP and selling/GST policy).

## 7. Open owner decisions
MRP and selling/GST approvals for traded SKUs; extension to `?33/-` price-variant aliases and other historical names (25 g agarbathi, Honey 100 g etc. remain genuine exceptions); sub-group 65 choice; price-only aliases mapped to the 75 g SKU per the approved list.

## 8. Protected files
No applied migration, public client file, guard, Electron or release metadata changed. No guard/pin registration made.
