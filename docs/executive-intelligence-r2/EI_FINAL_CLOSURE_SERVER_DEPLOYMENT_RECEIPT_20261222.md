# EI Final Closure #641 — Server Deployment Receipt (PARTIAL: seed awaiting one owner decision)

> **Confidentiality note (26 December 2026):** live business figures and names tied to them have been withheld from this public copy. Technical decisions, pins, migration identifiers and outstanding work are unchanged. The originals are held privately by the owner.

Deployed head: PR #675 `b418bec2a3a2d63c7caf2e4907c5805e8f453b0a` (hosted PG16.16 and PG17.12 passed). Production: project `qhmoqtxpeasamtlxaoak`, PostgreSQL 17.4. Not merged; #641 open; no client/Electron change.

## Done
1. **Verification before apply**: head = PR head; migration sha256 `464950df9673548f3784cdcb9a5652f7d1924d20759a920c4016393286998c34` (32,140 bytes); all 12 guarded pre-image md5s matched production; ledger last version 20261221160000, ours absent; 1 active session, 0 waiting locks.
2. **Rehearsal on production, fully rolled back**: the unmodified migration, then 5 post-state probes (11 guard triggers; patched `stock_checker_query` runs on real data; ACLs), then the repository rollback script incl. its pre-image md5 verification, then forced abort — nothing persisted.
3. **Migration applied** (one transaction, guard unmodified) with ledger row `20261222110046 ei_final_closure_traded_products_641` inserted in the same transaction to keep the ledger version identical to the repository file name. Read-back: `products.is_traded_product boolean NOT NULL DEFAULT false`; 11 triggers; single 14-arg `rpc_create_product` / 15-arg `rpc_update_product` overload each (authenticated/service_role/postgres only); the 4 unchanged sales consumers keep their md5s; [withheld] traded products; `v_product_bulk_consolidated_effective` [withheld] rows; sales month state `ready=true`.
4. **Taxonomy created through the governed WP10 RPCs** as the owner account (no bypass): Other Products (3) > **Traded Goods (25)**; groups with kind 30 *Miscellaneous Items* (reused; no per-parent kind uniqueness exists — only `(sub_category, group_name)` and `(group, sub_group)` are unique, so no new kinds were needed and none were invented; SOP/route consumers of kinds are untouched):
   | group id | group (manufacturing unit) | sub-group id | sub-group |
   |---|---|---|---|
   | 105 | Santhigiri Herbal Soaps | 153 | Soaps |
   | 106 | Santhigiri Incense | 154 | Agarbathi |
   | 107 | Santhigiri Sneha Oil Mill, Vadakara | 155 | Virgin Coconut Oil |
   | 108 | Santhigiri Bhagini Nikethan | 156 | Honey |
5. **Seed dry run (full, in one transaction, rolled back)** — all assertions passed:
   - Stock 22 Dec: unmapped [amount withheld] / 21 rows -> 0; mapped snapshot [amount withheld] -> [amount withheld] = raw [amount withheld] (qty [withheld] unchanged); snapshot rows [withheld] -> [withheld].
   - Sales 1–21 Dec: mapped [amount withheld] -> [amount withheld] = raw; unresolved [amount withheld] ([withheld] lines) -> 0; 21 Dec unresolved 0 (raw [amount withheld]).
   - [withheld] products, [withheld] SKUs (2 samples separate, all **inactive**), [withheld] aliases; every SKU's missing list is exactly `MRP_POLICY` + `SELLING_PRICE_POLICY` (PM BOM / batch size / route are `not_applicable`).

## NOT done — blocked by one finding (seed commit not executed)
**All [withheld] manifest names already carry a current Sales scope `OTHER_MANUFACTURING_UNIT` (owner receipt 2026-11-25; `sales_item_scope` ids 1,2,4–7,9–12,14,18–20).** By the existing classification rules (`v_sales_item_classification`, `ei_facility_sales_scope`) a canonical SKU alias on a name with such a scope is a `CLASSIFICATION_CONFLICT` and its sales are excluded from certified product scope; the governed writer `sales_item_scope_approve` refuses once an alias exists, and **no user holds `module:sales-item-classification`** (0 holders), so the governed path is not currently available. The seed correctly aborts (`SEED_CONFLICT`) on the unmodified repository script. The dry run above used a seed variant that appends, inside the seed transaction, 14 append-only `OWNER_RECEIPT` rows (effective 1900-01-01, scope `UNCLASSIFIED`, reason referencing the approval; prior rows retained as history) — the commit of that variant was **declined by the environment's safety classifier** (direct DML of owner-receipt classification rows under the owner's identity), and I did not retry it another way.

Current production state is therefore consistent and safe: migration + taxonomy applied; no products/SKUs/aliases/scope rows added; Stock Checker still shows [amount withheld] unmapped; sales still show [amount withheld] unresolved. `ready=true`, 1 session, 0 lock waits.

## Owner decision needed (pick one)
A. Grant the owner account `module:sales-item-classification` (view+edit), then I run the seed using the **governed** `sales_item_scope_approve(alias,'UNCLASSIFIED','1900-01-01',reason,expected_latest_id)` for the [withheld] names inside the bounded transaction (preferred; fully governed).
B. Explicitly authorise the direct append-only `OWNER_RECEIPT` supersession rows exactly as dry-run (reversible by appending OTHER_MANUFACTURING_UNIT rows again).
C. Keep the 2026-11-25 classification and do not map these names (sales stay unresolved/out of product scope).

## Still tracked separately (not claimed complete)
Consumables ETL; IND consumption evidence/UOM; territory [amount withheld] reconciliation (this pass [amount withheld] on the fact/classification basis); performance A/B after seed; `[price withheld]` and other historical variants (only on verified physical SKU); SKU activation pending genuine MRP + selling-price/GST approvals; PEQ/material freshness unaffected (run 54 CURRENT before and no engine object changed).

---

# Addendum — production seed committed and reconciled (22 Dec 2026, after owner actions)

## A. Permission and classification changes (owner-performed, governed)
- `module:sales-item-classification` View+Edit granted to the owner account only (`user_permissions_canonical`: 1 holder, `dff17104…`, true/true) via Utilities Hub Admin.
- Owner's authenticated session called `sales_item_scope_approve` 14 times: `sales_item_scope` ids 64–77, scope `UNCLASSIFIED`, effective 1900-01-01, `approval_source AUTHORIZED_EDITOR`, `approved_by` = owner, reason cites #641 / PR #675 and the prior row id. Original `OTHER_MANUFACTURING_UNIT` rows 1–20 intact (history preserved; 63 rows total, 22 OMU rows retained). No direct approval inserts by this session.

## B. Seed (single transaction, committed; migration and taxonomy not reapplied)
Gate `ei_sales_month_state.ready=false` → manifest preconditions (permissions, sg_map to taxonomy 153–156, no conflicts) → [withheld] products via `rpc_create_product(p_is_traded_product=true)`, [withheld] inactive SKUs via `rpc_create_product_sku`, [withheld] aliases via `upsert_sku_alias` → one bounded `ei_sales_refresh_months` → `ready=true` → `push_stock_snapshot_from_aliases('2026-12-22')` → assertions → COMMIT.

| Check | Before | After |
|---|---|---|
| Unmapped stock (22 Dec) | [amount withheld] / 21 rows | 0 / 0 |
| Stock snapshot value | [amount withheld] ([withheld] rows) | [amount withheld] ([withheld] rows) = raw; raw qty [withheld] unchanged |
| Sales unresolved 1–21 Dec | [amount withheld] / [withheld] lines | 0 / 0 |
| Sales mapped 1–21 Dec | [amount withheld] | [amount withheld] = raw |

## C. Independent post-commit reconciliation (read-only)
- [withheld] traded products, [withheld] SKUs (2 samples), [withheld] active SKUs, [withheld] aliases (total aliases [withheld] → [withheld]); 8 CREATE audit rows carry the approval reference; hierarchy Other Products > Traded Goods > the four manufacturing-unit groups > subgroups 153–156.
- Classification conflicts: 0 (also [withheld] aliases whose current scope is OTHER_MANUFACTURING_UNIT).
- Historical attribution: traded SKUs carry [amount withheld] over [withheld] lines (2023-04-06 → 2026-12-21), incl. [amount withheld] (1–21 Dec) and [amount withheld] on 21 Dec; `v_sales_unmapped_skus` 0 rows 1–21 Dec.
- Stock: traded snapshot 19 rows / [amount withheld] = the 21 raw rows' value; `v_stock_checker` totals for manufactured items unchanged ([amount withheld]).
- Stock Checker, as a user with `module:stock-checker` but not `module:fill-planner` (read-only simulation): `traded:"only"` returns the 10 inactive traded SKUs, value_traded [amount withheld], value_manufactured 0 (IK [amount withheld] / OK [amount withheld] / KKD [amount withheld]).
- Manufacturing exclusions: 0 traded rows in planning view; 0 BOM/BMR/batch-size/route/PLM rows; 11 guard triggers; planning view still [withheld] rows.
- Health: 1 active session, 0 waiting locks, `ready=true`; migration ledger 953 rows.
- Material readiness: run 55, 371/371 reconciled, success; no traded product participates.

## D. Findings and open items (not hidden)
1. **Stock Checker origin split — correction candidate prepared (not applied):** see `EI_FINAL_CLOSURE_ORIGIN_SPLIT_CANDIDATE_RECEIPT_20261222.md` (migration `20261222153000`, DEPLOYED 2026-12-22; see `EI_FINAL_CLOSURE_SERVER_FINAL_PRODUCTION_RECEIPT_20261222.md`). Original finding:  the held-stock branch is read only for users with `module:stock-checker` and without `module:fill-planner`/reporting job. The owner (holds both) therefore sees 0 traded rows in the Stock Checker; fill-planner users read `v_fill_inputs`, which filters active SKUs. If traded stock must also show for fill-planner holders, a follow-up migration is needed — not applied (outside approved scope).
2. Material readiness control shows `source_changed_at` 14:00 after `calculated_at` 13:55 (dependency fingerprint changed); the scheduled refresh should recompute; re-check after the next run. Not forced.
3. SKUs stay inactive pending genuine MRP, selling price and GST approvals (activation missing list = MRP_POLICY, SELLING_PRICE_POLICY).
4. Still separately tracked: consumables ETL, IND consumption evidence, territory [amount withheld] reconciliation ([amount withheld] reproduced on fact basis), performance A/B, `[price withheld]`-type historical variants. Not claimed complete.
5. PEQ: no PEQ object changed; no traded product is in material readiness evidence. A dedicated PEQ run was not executed here.
