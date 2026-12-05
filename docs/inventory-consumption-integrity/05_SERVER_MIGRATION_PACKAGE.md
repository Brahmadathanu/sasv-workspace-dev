# 05 — Server migration package (Package C2) — prepared, NOT applied

Files (`docs/inventory-consumption-integrity/prepared/`): `PREPARED_C2_inv_movement_canonical_contract.sql`, `PREPARED_C4_historical_enqueue_and_health.sql`, `PREPARED_C2_rollback.sql` (C4 objects: drop `v_inv_rm_pm_issue_parity`, `v_inv_movement_etl_health`, `inv_movement_missing_days`, `enqueue_inv_movement_range`, `inv_company_fy_bounds` — listed in the rollback header comment of the runbook).

**Purely additive** — no existing object altered. Objects: `inv_tally_uom_alias`, `inv_movement_class_rule`, `inv_movement_extract_batch`, `inv_movement_line` (+4 indexes, RLS on, no anon/authenticated access), functions `inv_classify_movement_line`, `inv_movement_resolve_line`, `ingest_inv_movement_day` / `record_inv_movement_batch_failure` / `inv_reclassify_movements` (service_role only), views `v_inv_movement_covered_day`, `…_unclassified`, `…_normalisation_issues`, `…_month_coverage`, `v_inv_consumption_month_v2`, `v_inv_consumption_rate_v2`, `v_inv_snapshot_union`, `v_inv_movement_reconciliation`; C4: `enqueue_inv_movement_range`, `inv_movement_missing_days`, `v_inv_movement_etl_health`, `v_inv_rm_pm_issue_parity`.

**Why a new fact:** existing facts cannot provide GUID/line identity, direction, voucher type/mode, godown, original UOM and company for IND or non-issue movements (doc 03). **Not duplicated:** purchases, sales, FG transfers.

## Verification performed (live DB, inside statements that always abort ⇒ nothing persisted; confirmed afterwards: none of the objects exist)
Rolled-back probe proved rollback semantics first. Then, against live `inv_stock_item_alias` / class map / `inv_uom`:
* migration body executed without error; fixture with the known case: **Fire Wood April consumed = 5,600**, **adjustment_qty_excluded = 5,587 (not consumption)**, Sales Order line classified `order_no_stock_effect`, unknown voucher type ⇒ `UNCLASSIFIED` and visible in `v_inv_movement_unclassified`, re-ingest idempotent (12 stored after two ingests), empty replace refused, failure does not overwrite a COMPLETE day, UNAVAILABLE recorded.
* Two defects found and fixed during testing: (1) three-valued-logic bug in out-of-scope accounting; (2) missing g→Kg conversion — now uses the governed inverse of a verified reverse conversion (1000 Gm. ⇒ 1 Kg verified).
* C4: enqueue refuses un-probed company, wrong-FY range, today/future dates, non-FY company names; dry-run plan, SKIP_COMPLETE, idempotent re-enqueue, priority 9; health/missing-day/parity views compile and run.
Not re-run after the final cosmetic edits: the full C2 file as one unit post-fix (the two changed functions were re-tested standalone) — re-run the aborting test as step 1 of the runbook.

## Known limitations
* Rule seeds are *proposals* needing owner sign-off (doc 02 open decisions).
* `inv_uom` lacks Btl/Pcs/Tin: those lines are `UOM_UNMAPPED` (visible, excluded from normalised consumption) until governed UOMs/conversions are added.
* `v_inv_movement_reconciliation` scans 855 k snapshot pairs; always filter by item/date (or materialise) before UI use.
* Snapshots are taken ≈03:00 UTC; same-day later postings produce `late_posted` residuals by design.
