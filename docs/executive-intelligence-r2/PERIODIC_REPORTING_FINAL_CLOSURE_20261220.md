# Periodic Reporting — final implementation and closure package, 20 Dec 2026

Follows PRs #648–#655 (pr19) and server hardening PR #657. Issue #641 is the reference. This is the implemented baseline, not final unattended-operation sign-off. See [final handoff](PERIODIC_REPORTING_FINAL_HANDOFF_20261220.md) for remaining work and [hardening receipt](PERIODIC_REPORTING_FINAL_HARDENING_RECEIPT_20261220.md) for deployed #657. No Electron release, cron or schedule change, costing or master-data change.

## 1. Server reconciliation (PR #653)
- `periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)` already carried `sales_coverage.data.report_period_raw_unmapped` (applied through the SQL editor; md5 c3154720…, ACL `{postgres=X/postgres}` unchanged).
- Migration `20261220090000_ei_periodic_reporting_641d_report_period_unmapped.sql` is idempotent: it does nothing when the field exists, otherwise applies the same targeted replacement and asserts the ACL is unchanged. The acceptance chain runs it twice and asserts a single occurrence.
- `raw_unmapped` stays month-to-date. The report-period field covers the report context's from-date through least(d, latest available date) and is NULL when no period applies.
- Live check (authenticated): daily 18 Dec = 335 raw / 5 unmapped / ₹8,228.99; weekly 7–13 Dec = 2,244 / 45 / ₹70,750.32. These are reference figures from the server, not values in the application.

## 2. Manufacturing Inventory Statement
- One column order on screen, PDF and CSV: Stage | Product | Batch No. | Status | Quantity | UOM | Rate (₹) | Value (₹) | Remarks. No Detail column; bottled pack size sits in the product description; quantity, rate and value cells hold numbers only (blank when unavailable); remarks use plain wording. CSV carries the exact source tokens.
- Subtotals are integrated: Subtotal (A/B/C) per selected stage (lettering follows the selection), separately labelled provisional subtotal rows, and Grand Total (A+B+C). A grand value is shown only when the server says the statement is complete; otherwise the row says it is incomplete and the available established and provisional amounts are shown separately. WIP standard-cost estimates are never in a total. Subtotals add values only, never unlike units.
- A4 landscape, repeated header, continuous page numbers; rows wrap rather than truncate; subtotal groups and the notes travel with the last stock line.
- All seven stage selections verified in earlier signed-HTTP acceptance and on production (six selections return November documents; WIP-only refused 55000 because no capture/eligible close is established). A valid prospective departmental WIP capture can support a labelled estimate without Finance approval; #657 validates capture checksum, cutoff and source revision. Never interpret WIP-only as an evidenced inventory grand total.

## 3. Management report refinements
- Daily and weekly unmapped-sales use the report-period field (monthly may use its month field); the period dates are printed.
- The unassigned-territory group is never described as leading the ranking; the unassigned proportion and reasons are stated once per surface.
- Stock-record exceptions sit beside the material requirement exceptions with live counts.
- "Planning evidence only" is replaced by "based on recorded stock and the recorded requirement of each batch, not a physical count".
- The reporting-basis block no longer forces a near-empty page.

## 4. December capture — operational verification due 1 Jan 2027 (no new mechanism)
Existing job 80 (`ei_periodic_month_end_capture`, 00:01/06/11 IST) and costing jobs 66/67/68 stay as they are. On 1 Jan 2027, check read-only:
1. Capture manifest exists for 2026-12-31 and its checksum matches the stored rows.
2. Stage reconciliation: WIP, finished bulk and bottled stage quantities agree with the ledgers.
3. Mixed-stage quantities: the 17 mixed-stage residual allocations are explained as full-batch or allocated, none missing quantity or UOM.
4. The costing run used for the statement has valuation date 2026-12-31 (a capture-time draft is not used).
5. Valuation coverage: counts of established, provisional and unavailable lines. Capture does not cure cost gaps, so December will not be fully valued unless costing inputs are reviewed.
November's missing historical WIP capture is not fabricated; the WIP-only November selection stays refused.

## Remaining operational items
Owner shared successful live PWA PDF/CSV exports after #655; usable baseline accepted, final polish and reliability review requested. #657 is live, tested on PG16/17 and merged. The cost-gap and late-entry decisions for the unavailable lines remain owner-governed. The December capture is not yet verified. Remaining engineering gates: precise cutoff/monitoring, legacy and cron-history housekeeping, measured query optimisation, one bounded client package, operational acceptance. Follow the [final handoff](PERIODIC_REPORTING_FINAL_HANDOFF_20261220.md).
