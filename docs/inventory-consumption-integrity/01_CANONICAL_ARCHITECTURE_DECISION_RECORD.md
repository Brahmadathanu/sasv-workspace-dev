# 01 — Canonical architecture and source-of-truth decision record

**Decision:** one voucher-line movement fact (`inv_movement_line`) fed from the **existing daily Voucher Register** export, classified **server-side**, is the single authoritative source for RM, PM and IND movements, consumption, rolling rates and months-of-stock. Monthly consumption is *derived*, never extracted.

## Why not the alternatives (evidence in Package 1B and docs 02/03/06)
| Option | Verdict | Evidence |
|---|---|---|
| Reuse `tally_rm_pm_issues_snapshot` | Insufficient | Only `RM - Issue`/`PM - Issue`; no GUID/direction/voucher_type/company; counts issue-returns and typo'd product stubs as consumption (doc 06: 2026-08-06) |
| Restore legacy `ITEMMONTHLYSUMMARY` monthly | Rejected | Total outward ≠ consumption; zero-fill; incompatible with `ALWAYS_CHUNK`; no traceability |
| Chunked `FETCH_XML` for vouchers | Rejected for vouchers | Date-range reports; chunk-key mismatch is the reason the legacy parser broke; Voucher Register already works per day (≈6–50 MB/day) |
| **New movement fact on daily VREG** | **Chosen** | Same export already carries `Firewood - Issue`, adjustments, purchases, returns, transfers, GUID, ALTERID, godown, direction |

## Principles
1. **Equal treatment** — RM/PM/IND share one extraction, one classifier, one UOM normaliser, one consumption view and one rate view (`v_inv_consumption_rate_v2`). Category-specific semantics live only in `inv_movement_class_rule` rows (e.g. fuel class `consumption_fuel`).
2. **Server authority** — the agent never classifies, maps items or converts UOM; it sends original quantity text, UOM, direction, godown, voucher type, entry mode, narration, ALTERID.
3. **Classification uses context** — voucher type + entry mode + direction + item category/group + narration regex + godown/destination. Unmatched lines become `unclassified` and are visible in `v_inv_movement_unclassified`; they never count as consumption.
4. **Verified zero ≠ missing** — coverage truth is `inv_movement_extract_batch` (one row per company/day: COMPLETE / FAILED / UNAVAILABLE). A month is rate-eligible only if **every** day is COMPLETE; the current partial month is excluded.
5. **No fabricated consumption** — consumption is only `consumption_sign × qty` of classified issue lines. Stock-equation residuals are reported (`v_inv_movement_reconciliation`), never converted to consumption.
6. **No redundant permanent facts** — purchases/sales/FG-transfer facts are untouched. Scope filter keeps RM/PM/IND-mapped lines plus *unmapped* lines except FG-dominated classes (sales, orders, transfers, production internals); drops are counted per class in the batch (`out_of_scope_by_class`).
7. **Compatibility** — no existing table/view/function is altered. Legacy consumers keep working until downstream migration is approved (doc 08).

## Source-of-truth map
| Fact | Authoritative source after migration | Legacy (kept until approved retirement) |
|---|---|---|
| Material issue / consumption (RM, PM, IND) | `inv_movement_line` where `consumption_sign<>0` | `tally_rm_pm_issues_snapshot`, `tally_consumables_monthly_snapshot` |
| Purchases / returns (stock-equation) | `inv_movement_line` (`purchase`, `purchase_return`, `receipt_note`) | `tally_purchases_vreg_snapshot` (unchanged; remains the procurement fact) |
| Adjustments / transfers / wastage | `inv_movement_line` | none |
| Closing stock | daily stock snapshots (unchanged) | — |
| Monthly consumption, rolling rate, MOS | `v_inv_consumption_month_v2`, `v_inv_consumption_rate_v2` (+ MOS v2 in doc 08) | `v_item_consumption_*`, `v_proc_item_*` |
| Reconciliation | `v_inv_movement_reconciliation`, `v_inv_rm_pm_issue_parity` | — |

## Storage / retention
Row ≈ 0.5 KB. Observed volume: 1,448–2,165 inventory lines/day *before* scope filter, of which the large majority are sales/order lines on FG items that the scope filter drops; RM/PM/IND-relevant volume is a few hundred lines/day (e.g. 175 snapshot rows on 2026-04-01) ⇒ ≈ 40–80 k rows/FY (estimate; legacy RM/PM table holds 46 k rows over 504 days) — to be measured after the pilot. Retention: keep all FYs (audit evidence). Indexes: `(company,voucher_date)`, partial `(inv_stock_item_id,voucher_date)`, partial `UNCLASSIFIED`, `(tally_item_name,voucher_date)`.

## Amendment / cancellation
Daily extraction is a **replace-by-day** inside one transaction (advisory lock per company/day): edited, deleted or cancelled vouchers vanish or change automatically; `alter_id` + `line_hash` + batch `source_hash` give change evidence. Evidence that this matters: the DB snapshot for 2026-08-06 holds 4 RM lines (49.5 Kg, 138 Ltr) that the retained XML fetched 2026-08-07 09:58 does not (late-posted vouchers). Therefore recent days (≥ 7 trailing) must be re-extracted daily.

## Decisions update (2026-12-05, owner)
Varali = IND/Fuel (existing group; C5). Wastage, RMS, UOM and Receipt-Note principles are in force as the design baseline (rules are data: `inv_movement_class_rule`, `inv_tally_uom_alias`, `inv_item_tally_uom_map`). Execution path changed: inventory jobs are dispatched through the existing FETCH_XML worker (fresh subprocess per job) — see doc 04 — so no agent restart is required. Server contract v2 (companies, receipts, evidence, per-company coverage, expected-month anchoring) is in doc 05.
