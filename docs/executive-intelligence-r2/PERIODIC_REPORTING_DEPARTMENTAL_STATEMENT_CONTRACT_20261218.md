# Manufacturing Inventory Statement — departmental contract request for server PR #638
18 December 2026. **Request only: no server SQL is written, merged or deployed by the client package.** Owner scope (PR #640 comments, 18 Dec): Production prepares the statement for **Finance**, who consolidate, reconcile, approve and submit to the bank. Finance approval is not a prerequisite for preparing it. Existing bank-issue safeguards stay exactly as they are.

## What the client does today (PR #640 continuation)
One departmental flow in Executive Intelligence → Periodic Reporting → Manufacturing Statement: month, stages (seven non-empty combinations, all three by default), one combined table, A4 PDF, CSV with source figures. Daily, Weekly and Monthly reports and their infographic/PDF are unchanged. The client **never** computes, looks up, converts or sums a figure; it renders what `ei_periodic_report_document_v1(p_kind:'wip', p_end, p_stages)` returns in `sections.wip.data`, and refuses anything it cannot validate.

Accepted payloads:
1. `BANK_MANUFACTURING_CLOSE_V1` — the existing server close (unchanged contract, qualified and bank-issuable). Rendered as the same table; no bank wording or approval metadata is shown.
2. `DEPARTMENTAL_MANUFACTURING_STATEMENT_V1` — **requested below**. Until the server returns it, a month with no approved close answers `55000` and the client says only "The server has no manufacturing inventory statement for this month yet." No substitute calculation exists on the client.

## Requested contract `DEPARTMENTAL_MANUFACTURING_STATEMENT_V1`
Same RPC, same arguments, same permission and export gates; the `wip` section carries `data`:

| field | rule |
|---|---|
| `contract` | `"DEPARTMENTAL_MANUFACTURING_STATEMENT_V1"` |
| `selected_stages`, `excluded_stages` | exactly the requested set, canonical order `WIP, FG_BULK, BOTTLED`; together all three, no repeats |
| `period_end`, `cutoff` | closing date and the historical valuation cutoff instant used. **Month-end evidence only**: a current observation is never returned for a past month |
| `source_revision` | stock/source revision the figures were read at (shown as a small footer line only) |
| `bank_issue_allowed` | `false`. `bank_total` and `bank_total_exact` absent/null. The client refuses the payload otherwise |
| `rows[]` | one per stock line: `row_key` (stable, unique), `stage`, `substage`, `product_id`, `product_name`, `sku_id`, `sku_name`, `batch_number`, `uom`, `quantity`, `rate`, `rate_basis`, `value_exact`, `unvalued_reason` — exact decimal tokens as bare JSON numbers (lossless), canonical product/SKU/batch identity |
| missing figures | `quantity`, `rate` or `value_exact` is `null` **with** `unvalued_reason` (e.g. `NO_RATE_FOR_PRODUCT_AT_CUTOFF`); never `0`, never a current rate for a historical month, never a whole-BOM quantity. A `value_exact` is allowed only with both `quantity` and `rate` |
| `stage_totals`, `statement_total` | server-computed exact tokens, supplied **only when** `totals_complete` is `true` (every line valued); otherwise `null`. The client shows "No total is shown" and counts unvalued lines; it never sums |
| `totals_complete` | boolean, required |

Server-side obligations that remain unchanged and must not be relaxed by this contract: historical cutoff integrity, source reconciliation, non-double-counting of FG transfers, permission and export gates, the Finance approval and bank gate of `BANK_MANUFACTURING_CLOSE_V1`, and the approved-run designation. The departmental statement is not a bank document and must not populate bank issue evidence.

Open server decisions (owner/server, not the client): (a) which approved or draft rate run is used per line and what `rate_basis` token names it; (b) whether a month with no approved close may return departmental rows at all (needs the historical-cutoff quantity source — the 17 Dec bank-WIP source audit still governs); (c) latency under the existing 30 s budget.

## Client behaviour pinned by tests (`scripts/periodic-reporting/client/statement.test.mjs`, `integration.test.mjs`)
Exact requested-selection match; unknown/duplicate stages, duplicate or unkeyed lines, malformed numbers, bank fields on the departmental payload, totals claimed complete over unvalued lines — each refused with a reason. PDF text and CSV cells are compared with the on-screen table cell by cell.
