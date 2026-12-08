# Production Performance and Management Alerts server handover

Draft PR #584, branch `chatgpt/ei-r8-production-alerts-server`. The contract below is verified against the isolated PG17 fixture. Production activation is gated by the execution receipt. Base client remains at the accepted Materials/FG and Sales baseline.

## Production Performance

Call `ei_production_performance(p_mode text, p_from date, p_to date, p_product_id bigint, p_limit integer, p_offset integer, p_export boolean)` with named PostgREST parameters. Only `p_mode` is required. Production capability is `role:ei-lens-production`. A denied request raises SQLSTATE `42501`, and invalid scope or page raises `22023`.

Send inclusive IST dates for historical ranges. Defaults are current month start and today. Pipeline accepts the product and page controls and uses today's snapshot. The page size defaults to 50 and is bounded at 200. Offset defaults to 0 and is bounded at 20,000. Rows have stable `row_key` values and are returned in server order. Preserve the current scope and send `p_export=true` for full export. Export succeeds with `ALL_FILTERED` up to 20,000 rows and returns `LIMIT_EXCEEDED` with an empty row array above the cap. Display null measurements as unavailable. For period requests, audit observations lacking a date remain visible in the exception scope.

| Mode | Server evidence |
| --- | --- |
| `summary` | `receipt_quantities` grouped by UOM, `identified_batch_count`, `sku_operations` with separate filling and transfer counts, planned header status and timestamp, qualified bulk reference subtotal and evidence counts. `tally_transfer` holds a separate dated book snapshot, with reconciliation explicitly unchecked by the book total. Its scope is all products. |
| `manufacturing` | One row per receipt lineage key, with operational and evidence dates, qualified recorded quantity, canonical BMR identity, current and as-of corrected BMR size, receipt reference value, current plan mapping evidence and a qualified loss standard. `actual_manufacturing_yield_pct` uses cumulative qualifying receipts through the cutoff and can exceed 100%. Batch fields repeat across a batch's receipts. Group by BMR before displaying cumulative quantity, batch sizing or yield. `completion_status` is `NOT_CERTIFIED`. |
| `filling-packing` | One row per event and SKU line, plus explicit missing evidence. `measure` is `FILLING`, `FG_TRANSFER`, `OTHER` or `UNCLASSIFIED`. Later labelling and cartoning stay in `OTHER`. A filling row without bulk evidence carries `BULK_RECEIPT_UNVERIFIED`. Use the audited prior count where a governed change postdates the cutoff. |
| `pipeline` | One row per canonical product and batch, including the `MIXED` state. The server resolves `bmr_id` from the unique product and batch pair, including governed renames of the same BMR. Missing or ambiguous identity leaves BMR-derived fields unavailable. Keep bulk and bottled stock measures separate. `remaining_bulk_reference_value` is bulk only. `packed_stock_reference` is a qualified SKU prime-cost subtotal with its own coverage. `material_issue_reference` has separate RM and PM objects and uses gross recorded issues. |
| `exceptions` | Manufacturing receipt lineage, BMR and UOM findings plus SKU classification, date, missing event or line findings and filling records with unverified bulk evidence. Rows expose `evidence_state` and applicable `manufacturing_coverage`. |

`cost_reference` exposes `run_id`, `period_start`, `valuation_date` and `approved_at`. Its cutoff is the response's `as_of_date`. Show the date next to INR amounts. Historical selection uses Costing designations through the cutoff and available exact-run detail. `plan_achievement_pct` remains null pending a comparable frozen target. `status_as_of=UNVERIFIED_AS_OF` means the current header's status timestamp postdates the reporting cutoff. `plan_status_observed_at` is a header status observation, so an applied header alone does not establish frozen target authority.

Material issue values use qualified gross lines × approved rates. Show amounts only where supplied, with `qualified_count`, `observed_count`, `issue_codes` and reference metadata. Render `PARTIAL` as “Partially reconciled” with covered subtotal, `UNAVAILABLE` as “Reconciliation pending” with reason, `RECONCILED` as “Reconciled” and `NOT_APPLICABLE` as “Not applicable.” Current source evidence supports the first two statuses. Fully reconciled and verified-zero net values require affirmative evidence from the deferred canonical issue producer. Keep issued-material amounts, bulk quantity values, packed-stock values and Tally book amounts distinct.

## Management Alerts

Call existing `ei_management_alerts()` once. It requires `role:ei-lens-alerts`, with row inclusion controlled by the underlying lens capability. The result retains `coverage=PARTIAL_CATALOGUE`, and every row has `severity=REVIEW_ONLY`. Render `findings=null` as unavailable, `findings>0` as review, and an observed zero as clear in the checked scope. `evidence_date` carries source evidence when available. Use typed `deep_link` objects with the existing lens guards and map only supported destinations. KYC has a separate capability for its deep link.

The new server rows include `production.evidence_gaps`, `sales.net_returns` and `fg.transfer_breakdown_mismatch`. The Sales row reads the existing net-returns exception contract. When switching Alerts to this contract, remove the client duplicate for net returns. Keep Sales exception and Data Health navigation permission-gated. The server catalogue continues to be partial. Preserve the seven existing alert keys and their review-only meaning.

## Client delivery

Implement the five Production modes and the Management Alerts lens as one Claude cloud package after server activation confirmation. Preserve accepted lenses and UI conventions. Use the existing EI authorization model and maintain scope through paging, export and drills. The legacy production valuation RPC remains callable during the transition. Use the new production RPC as the source for the new lens rather than loading both. Keep the work server-neutral and run the focused EI client acceptance suite before handoff.

## Live activation checkpoint
Installed migration 20261208161725 (same approved SQL). All five modes and alerts executed successfully under authenticated EI permissions. See execution receipt for actual scope, timings, limitations and denial checks. Client branch starts only from merged server main, not candidate history.
