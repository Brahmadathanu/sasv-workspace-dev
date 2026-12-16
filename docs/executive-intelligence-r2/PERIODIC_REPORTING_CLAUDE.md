# Claude client implementation package · SASV periodic reporting v1

> **16 December 2026 owner refinement:** the production [on-demand reporting contract and client handover](PERIODIC_REPORTING_ON_DEMAND.md) supersedes the normal snapshot-generation, archive and publication UI described below. Use the non-persistent complete document RPC for routine generation and exports. Preserve the prior RPCs for compatibility only; all existing source and permission semantics remain in force.

Server v1 is deployed to Supabase project `qhmoqtxpeasamtlxaoak` at migration `20261215174138`. Client implementation and distribution require separate authorization. Use authenticated Supabase RPC calls with the active session. Never use service credentials. Reports are factual publications issued by Production. Readers include Management, Finance, Marketing, Production and Materials. No assignment, acknowledgment, contact lists, dispatch or scheduling.

## RPC and loading contract

| Public RPC and named arguments | Return |
|---|---|
| ei_periodic_report_context_v1(p_kind text, p_end date) | Context JSON |
| ei_periodic_report_section_v1(p_kind text, p_end date, p_section text, p_limit integer = 50, p_offset integer = 0) | Live Section JSON |
| ei_periodic_generate_v1(p_kind text, p_end date) | UUID for a new frozen draft |
| ei_periodic_retrieve_v1(p_snapshot uuid) | Entire frozen Document JSON |
| ei_periodic_page_v1(p_snapshot uuid, p_section text = null, p_limit integer = 100, p_offset integer = 0) | Manifest when section omitted, otherwise frozen page |
| ei_periodic_publish_v1(p_snapshot uuid) | Timestamp with zone, idempotent local publication |

Choose daily for yesterday IST, weekly for the last completed Monday through Sunday, monthly or wip for the last closed calendar month. Archival selections start in 2000. Reject today and open periods. All date pairs are inclusive. Use start_inclusive and end_exclusive for timestamp ranges. Fiscal year starts April 1. Weekly prior year is 364 days earlier. Month-end comparisons include leap days. Anchor MTD compares elapsed days capped at the previous month end. Complete months compare complete months.

Start with context, then load visible sections on demand. Discard stale responses on identity, access or period change. Live pages may change between requests. Limit 1–200 and offset 0–20,000 for previews. Generate once on explicit issuer request. Allow for the 30-second generation statement budget plus network time. Keep a visible pending state. Persist the returned UUID with the issuer session and report identity. Generation is version-creating, so never retry blindly. Retrieve in a subsequent request. For large outputs get the manifest then each section in page order until page_more is false. Only page_more controls frozen paging. Validate cumulative length against page_total where provided. Reject incomplete exports. Publish only after issuer review. Show the returned issue timestamp without implying delivery.

SQLSTATE 42501 clears sensitive state. 22023 requires corrected parameters. 55000 means no approved reconciled WIP. 54000 means incomplete source export. For timeout, network failure or unknown schema show an explicit error and manual retry of reads. Preserve last issued documents separately from live drafts. Never combine multiple UUIDs.

## Access

EI entry and a non-anonymous, non-external session are required. Each lens controls its sections. KYC also requires Finance and KYC access. Production value needs costing. Plan needs Supply Batch Plan. Constraints need production, materials, execution queue and MRP board. Purchases need Finance, materials and Stock Purchase Explorer. WIP needs Finance, production, materials, WIP stock and costing. Alerts retain the EI-filtered catalogue. Issuing requires entry edit and export, Finance export for Finance holders and debtor export where KYC could be included in monthly or alert content. Every frozen read checks the same issuer and unchanged capabilities and operational grants. No recipient sharing is authorized. Suppress disallowed sections and never infer withheld numbers from totals or other lenses.

## Wire schema

Dates are ISO strings and instants include an offset. Identifiers may be numeric or text inside accepted EI data. Preserve exact decimal tokens for WIP with a lossless JSON reader. Never round intermediate quantities. The adjacent [monthly fixture capture](PERIODIC_REPORTING_FIXTURE.json) is a real PostgreSQL result using synthetic EI sources. Its source stubs are intentionally sparse. The fields below describe installed EI payloads.

- Context contains contract_version 1, kind, report_id (sasv plus kind and end date), generated_at, timezone Asia/Kolkata, from, to, start_inclusive, end_exclusive, previous_from, previous_to, mtd_from, fy_from, prior_year_from, prior_year_to, prior_fy_from, prior_fy_to, publication_state DRAFT and capabilities. Capabilities carries entry, lenses and specialized view/edit flags plus scope, controls and allowed_source_sections.
- Section always contains contract_version, report_id, section, retrieved_at, limit (nullable), offset, status and data (nullable). Authorized applicable sections add source, reason, scope, from and to. CURRENT_POSITION and LATEST_POSITION have null flow dates. CLOSING_POSITION uses the close date. PERIOD_FLOW, ANCHOR_MTD, ANCHOR_MONTH and CURRENT_APPLIED_COHORT_MTD use their own dates. Generation is not evidence time. Preserve every source watermark, as_of, evidence date, source_dates and refresh lease.
- Document is Context without capabilities plus snapshot_id UUID, generation_state FROZEN, audience ISSUER_ONLY, published_at nullable, publication_state DRAFT or PUBLISHED and sections keyed by section name. Manifest removes data from each section. Frozen section pages add snapshot_id, page_total (nullable) and page_more. Only data.rows is sliced. Other arrays are complete.
### Status handling and acceptance

Use the section status before interpreting data. A null payload alone never selects a display state. Preserve stricter nested EI qualifications. Zero requires explicit evidence. Keep labels and evidence dates in printed copies.

| Server status | Reader label | Handling |
|---|---|---|
| COMING_SOON | Coming soon | Planned integration. Show a neutral label without an amount, chart, error, warning or retry. |
| UNAVAILABLE | Unavailable | An existing source cannot provide qualified information. Show the source qualification. |
| PROVISIONAL | Provisional | Evidence exists and awaits final certification. |
| WITHHELD | Withheld | Permissions restrict access. Suppress restricted content and do not infer the reason. |
| CERTIFIED | Certified | Fully qualified under the applicable rules. WIP requires parity and Finance approval. |
| PARTIAL | Partial | Use only the supported subset and disclose its coverage. |
| NOT_APPLICABLE | Not applicable | The section does not apply to this report. |

**Collections, payments and realized profitability** use the existing v1 keys `collections`, `payments` and `profitability`. Authorized previews, frozen sections and page responses return this fragment while source integration is pending.

```json
{"status":"COMING_SOON","reason":"SOURCE_INTEGRATION_PENDING","data":null,"source":null}
```

Use **Coming soon** in all applicable formats, including mobile and A4. Keep these sections out of totals, growth calculations, failed check counts and release gates. Never estimate these figures from balances, balance changes, sales, receipts or cost references. The manifest omits data by design. When a source arrives, follow the returned status instead of hardcoding the label by key. Historical snapshots keep their original qualification.

Confirm all three management reports can generate, display, export and record publication with these placeholders and without a certified WIP close. Confirm an unauthorized viewer receives WITHHELD without a pending reason. Profitability additionally requires costing access. Confirm a missing WIP close still returns UNAVAILABLE and prevents WIP generation only. Management acceptance and Finance acceptance are independent.

## Section inventory and measures

Daily includes sales, sales_mtd, sales_territory, sales_products, sales_skus, sales_coverage, sales_refresh, sales_comparison, production_summary, production_previous, manufacturing, filling_packing, pipeline, production_exceptions, plan_attainment, material_shortages, finance, collections, payments, materials, finished_goods, procurement and alerts. Weekly adds sales_daily and production_daily as seven ordered rows. Monthly adds sales_fytd, production_prior_year, production_fytd, production_prior_fytd, kyc, production_value and profitability. WIP contains only wip.

- sales and sales_mtd return current, previous and prior_year. sales_fytd omits previous. Each has from, to, source_watermark, observed_mapped_amount (INR or null) and status. sales_daily.rows uses that same shape. Growth is not certified. Territory, product and SKU use EI custom dates. Display key/label, current/preceding/year_ago with their own scopes. Use the server's comparison and contribution denominators. Never add territory and product views.
- Production summary and all comparison and daily summary objects use EI summary. receipt_quantities is recorded_qty by uom. sku_operations contains recorded_packs by measure FILLING or FG_TRANSFER. Never total incompatible units. Manufacturing separates corrected declared size, planned size, standard finished output and net recorded yield. Actual yield percent uses cumulative qualified receipts divided by corrected standard output. A receipt does not certify completion. Use event, product, SKU and batch keys for operations. Never present log counts as performance.
- Pipeline includes NOT_INITIATED, WIP, FG_BULK, BOTTLED, MIXED and TRANSFERRED_ONLY. past_due_days is the nonnegative IST difference for WIP with a due date only. Retain state_sources, stock UOM and cost qualifications. Show PLANNED via the applied cohort. Plan has month, through, applied_batches, linked, with_receipt, observed_receipt_pct and rows (batch_id, header_id, product_id, product_name, bmr_id, mapped_bn, batch_size, mapped_uom, bmr_linked_at, chronology_status, commenced_on, plan_observed_at, first_receipt, ambiguous_link). Numerator counts uniquely linked applied batches with positive recorded receipts during the month through cutoff on or after mapping. Denominator is all currently applied batches for that month. Display chronology warnings.
- material_shortages contains oldest_refresh, newest_refresh, rows (kind RM/PM, product_id, product_name, batch_number, top_sku_id, primary_state, material_id, material, uom, required, ready, receiving, available, shortage, source_class, refreshed_at, snapshot_refreshed_at, assessment). top_sku_id is queue context. PHYSICAL_SHORTAGE requires a quantity gap. STOCK_GAP_RECEIVING_UNKNOWN uses recorded stock without receiving proof. RECEIVING_BACKED still needs preprocessing. ISSUE_PENDING_STOCK_AVAILABLE requires stock and reservation coverage. REVIEW and RESERVATION_OR_EVIDENCE_REVIEW are unresolved. Never add competing reservations.
- procurement contains observed_inr, last_voucher and rows by source_kind, inv_stock_item_id, name, last_voucher, observed_inr. Finance uses bill-date ageing and supplied bounds. Collections, payments and realized profitability follow the planned integration rules above. Production cost is a covered reference, never realized profit. KYC is the aggregate overview. Respect sparse FG evidence and materials source dates.
- Alerts use rows sorted by rank. Keep REVIEW, CLEAR, UNAVAILABLE separate from publication refresh. Display published evidence only. Never reconstruct expired findings. Avoid workflow controls or instructions to individual departments.
- Custom row containers include total_rows and has_more. Native EI data retains its own metadata. Treat extra fields as optional and unknown enum values conservatively.

### Installed EI field inventory from authenticated reads

- **summary** — mode, rows, plans, search, filters, coverage, currency, has_more, as_of_date, product_id, total_rows, period_from, export_scope, cost_reference, sku_operations, tally_transfer, observed_sku_rows, receipt_quantities, plan_achievement_pct, identified_batch_count, observed_receipt_groups, receipt_reference_basis, receipt_reference_value, receipt_reference_status, receipt_reference_valued_count, receipt_reference_observed_count.
- **manufacturing** — mode, rows, search, filters, coverage, currency, has_more, as_of_date, product_id, total_rows, period_from, export_scope, cost_reference, plan_achievement_pct. Row fields include uom, bmr_id, bmr_uom, net_qty, row_key, group_id, sku_name, source_id, group_name, product_id, category_id, plan_status, yield_basis, batch_number, product_name, receipt_date, recorded_qty, sku_pack_uom, sub_group_id, bmr_linked_at, category_name, evidence_date, sku_pack_size, evidence_state, plan_header_id, sub_group_name, sub_category_id, lifecycle_status, process_loss_pct, completion_status, sub_category_name, planned_batch_size, batch_plan_batch_id, corrected_batch_size, standard_finished_qty, planned_standard_basis, cumulative_recorded_qty, plan_status_observed_at, receipt_reference_value, current_corrected_batch_size, planned_standard_finished_qty, actual_manufacturing_yield_pct.
- **filling-packing** — mode, rows, search, filters, coverage, currency, has_more, as_of_date, product_id, total_rows, period_from, export_scope, cost_reference, plan_achievement_pct. Row fields include packs, sku_id, measure, row_key, event_id, group_id, sku_name, event_type, group_name, product_id, category_id, work_log_id, batch_number, event_sku_id, product_name, sku_pack_uom, sub_group_id, category_name, sku_pack_size, evidence_state, sub_group_name, sub_category_id, operational_date, sub_category_name, manufacturing_coverage.
- **exceptions** — mode, rows, search, filters, coverage, currency, has_more, as_of_date, product_id, total_rows, period_from, export_scope, cost_reference, observed_sku_rows, plan_achievement_pct, observed_receipt_groups. Row fields include packs, sku_id, measure, row_key, event_id, group_id, sku_name, event_type, group_name, product_id, category_id, work_log_id, batch_number, event_sku_id, product_name, sku_pack_uom, sub_group_id, category_name, sku_pack_size, evidence_state, sub_group_name, sub_category_id, operational_date, sub_category_name, manufacturing_coverage.
- **pipeline** — mode, rows, search, filters, coverage, currency, has_more, as_of_date, product_id, total_rows, period_from, export_scope, cost_reference, plan_achievement_pct. Row fields include bmr_id, bmr_uom, row_key, group_id, sku_name, group_name, product_id, category_id, batch_number, product_name, sku_pack_uom, sub_group_id, wip_due_date, base_uom_code, category_name, primary_state, sku_pack_size, state_sources, sub_group_name, wip_started_on, sub_category_id, sub_category_name, last_transfer_date, corrected_batch_size, last_fg_bulk_updated, bottled_on_hand_units, packed_stock_reference, bottled_on_hand_base_qty, fg_bulk_on_hand_base_qty, material_issue_reference, remaining_bulk_reference_value.
- **region** — rows, group, total, anchor, period, search, filters, periods, has_more, dimensions, export_scope, comparison_basis, contribution_basis, import_completeness, classification_basis. Row fields include key, label, current, year_ago, preceding, year_ago_delta, preceding_delta, contribution_pct, asp_actual_package, asp_billed_package, year_ago_growth_pct, preceding_growth_pct.
- **product** — rows, group, total, anchor, period, search, filters, periods, has_more, dimensions, export_scope, comparison_basis, contribution_basis, import_completeness, classification_basis. Row fields include key, label, current, year_ago, preceding, year_ago_delta, preceding_delta, contribution_pct, asp_actual_package, asp_billed_package, year_ago_growth_pct, preceding_growth_pct.
- **sku** — rows, group, total, anchor, period, search, filters, periods, has_more, dimensions, export_scope, comparison_basis, contribution_basis, import_completeness, classification_basis. Row fields include key, label, current, year_ago, preceding, year_ago_delta, preceding_delta, contribution_pct, asp_actual_package, asp_billed_package, year_ago_growth_pct, preceding_growth_pct.
- **ei_management_alerts** — rows, coverage, catalogue, served_at, generated_at, partial_reason, checks_assessed, expected_checks, unavailable_checks.
- **get_mis_finance_ageing_summary** — as_of, basis, bounds, groups.
- **get_mis_inventory_scope_analytics** — top, as_of, scope, contract, dimensions, by_category, report_date, source_dates, by_subcategory.
- **get_mis_finished_goods_scope_analytics** — as_of, scope, contract, statuses, report_date, source_limitations, whole_business_stock_evidence.
- **ei_sales_comparison** — anchor, mom_pct, periods, yoy_pct, quantity_basis, comparison_basis, latest_mapped_date, active_filter_basis, import_completeness.
- **ei_sales_refresh_status** — coverage, refresh_job, amount_difference, refresh_job_status, monthly_latest_month, daily_reported_amount, monthly_reported_amount, daily_last_date_in_month, daily_source_max_inserted_at, monthly_source_max_inserted_at.
- **ei_sales_coverage** — days, anchor, latest_raw_date, latest_mapped_date, observed_raw_dates, import_completeness, observed_mapped_dates.
- **get_mis_production_value_summary** — status, as_of_date, plan_status, report_month, comparability, cost_reference, completed_status, component_policy, receipt_event_count, transfer_line_count, approved_cost_run_id, cost_reference_basis, plan_achievement_pct, receipt_value_status, tally_snapshot_as_of, planned_product_count, planned_unvalued_count, receipt_unvalued_count, completed_reference_value, approved_cost_valuation_date, tally_fg_transfer_book_value, transfer_missing_amount_lines, receipt_correction_event_count, transfer_reconciliation_status, planned_reference_covered_value, receipt_reference_covered_value.

The KYC overview additionally provides summary counts (registered, active, active_verified, pending, draft, inactive, missing profile, classification and verification coverage, agency network) and groups by commercial dimensions with id, name, code, parent_id, master_active and counts. Use registered as the population denominator and do not sum across dimensions.

## Formal WIP

Use the prescribed 13 cells in each row. SN, Item, UOM, then Quantity/Rate/Value for Without Packing (bulk plus converted bottled stock), Processing Final Stage (no RM issue pending), Work in Process (RM pending), then Total Value. Rates are INR per reported UOM and values INR. Keep the header groups merged in spreadsheet and PDF. Use exact numeric cells and visible totals. The body carries cutoff, revision, rows, items, matched, qualified, totals [without packing, final, pending, combined], observed_subtotals, review_items, missing_rates, missing_deductions, unit_conflicts, repeated_keys, first_rate_delta, abs_effect and excluded_siddha. Diagnostic subtotals can omit unresolved amounts. Prohibit financial issue unless status is CERTIFIED. No client rate lookup, ABS adjustment, conversion or summation.

## Production RPC examples

These section responses were captured from the deployed functions under authenticated database roles. The keys daily, planned and wip below group three separate calls. Do not infer a zero for the unavailable comparison dates. A user without costing permission receives WITHHELD instead of the profitability example.

```json
{
  "planned": {
    "to": "2026-11-30",
    "data": null,
    "from": "2026-11-01",
    "limit": 50,
    "scope": "PERIOD_FLOW",
    "offset": 0,
    "reason": "SOURCE_INTEGRATION_PENDING",
    "source": null,
    "status": "COMING_SOON",
    "section": "profitability",
    "report_id": "sasv:monthly:2026-11-30",
    "retrieved_at": "2026-12-15T23:13:45.58466+05:30",
    "contract_version": 1
  },
  "wip": {
    "to": "2026-11-30",
    "data": null,
    "from": "2026-11-30",
    "limit": 50,
    "scope": "CLOSING_POSITION",
    "offset": 0,
    "reason": "NO_CUTOFF_EVIDENCE",
    "source": "wip_close",
    "status": "UNAVAILABLE",
    "section": "wip",
    "report_id": "sasv:wip:2026-11-30",
    "retrieved_at": "2026-12-15T23:13:45.58466+05:30",
    "contract_version": 1
  },
  "daily": {
    "to": "2026-12-14",
    "data": {
      "current": {
        "to": "2026-12-14",
        "from": "2026-12-14",
        "status": "PROVISIONAL",
        "source_watermark": "2026-12-15T11:44:55.688731+05:30",
        "observed_mapped_amount": 697234.34
      },
      "previous": {
        "to": "2026-12-13",
        "from": "2026-12-13",
        "status": "UNAVAILABLE",
        "source_watermark": null,
        "observed_mapped_amount": null
      },
      "prior_year": {
        "to": "2025-12-14",
        "from": "2025-12-14",
        "status": "UNAVAILABLE",
        "source_watermark": null,
        "observed_mapped_amount": null
      }
    },
    "from": "2026-12-14",
    "limit": 50,
    "scope": "PERIOD_FLOW",
    "offset": 0,
    "reason": "MAPPED_ONLY_NO_CERTIFIED_GROWTH",
    "source": "ei_sales_period_groups",
    "status": "PARTIAL",
    "section": "sales",
    "report_id": "sasv:daily:2026-12-14",
    "retrieved_at": "2026-12-15T23:13:45.58466+05:30",
    "contract_version": 1
  }
}
```

The measured monthly document took 11.50 seconds to generate and occupied 7,270,195 bytes before HTTP encoding. Use the manifest and server pages for large documents. The RPC has a 30-second generation budget. Signed PostgREST testing passed on hosted disposable fixtures. Confirm production HTTP timeout behavior with a signed-in issuer before client rollout. Do not automatically retry generation on timeout. No scheduler or recipient workflow is authorized.

## Representative evidence and acceptance

These are real source excerpts, not responses from a deployed periodic API.

```json
{
  "daily": {
    "f": "2026-12-14",
    "d": "2026-12-14",
    "observations": "472",
    "ambiguous": "0",
    "amount": "697234.34",
    "watermark": "2026-12-15 11:44:55.688731+05:30"
  },
  "weekly": {
    "f": "2026-12-07",
    "d": "2026-12-13",
    "observations": "2199",
    "ambiguous": "0",
    "amount": "3372072.23",
    "watermark": "2026-12-15 11:52:29.848629+05:30"
  },
  "november_receipts": [
    {
      "uom": "Kg",
      "recorded_qty": 9123.41,
      "receipt_count": 97,
      "identified_batch_count": 72
    },
    {
      "uom": "L",
      "recorded_qty": 6395.2,
      "receipt_count": 5,
      "identified_batch_count": 4
    },
    {
      "uom": "Nos",
      "recorded_qty": 75000,
      "receipt_count": 2,
      "identified_batch_count": 2
    }
  ],
  "november_operations": [
    {
      "measure": "FG_TRANSFER",
      "recorded_packs": 110170,
      "sku_line_count": 185
    },
    {
      "measure": "FILLING",
      "recorded_packs": 115578,
      "sku_line_count": 191
    }
  ],
  "fytd": [
    {
      "f": "2026-04-01",
      "d": "2026-11-30",
      "observations": "71906",
      "ambiguous": "0",
      "amount": "134026364.33",
      "watermark": "2026-12-15 11:51:16.23111+05:30"
    },
    {
      "f": "2025-04-01",
      "d": "2025-11-30",
      "observations": "73399",
      "ambiguous": "0",
      "amount": "135688815.25",
      "watermark": "2026-12-01 18:21:11.400039+05:30"
    }
  ],
  "workbook_row": [
    1,
    "Abhayarishtam",
    "L",
    0,
    0,
    0,
    2000,
    45.186848771929824,
    90373.69754385964,
    0,
    0,
    0,
    90373.69754385964
  ]
}
```

Verify dates and amounts against the engineering receipt, including the previous FYTD. Test denied, revoked, partial, empty and explicitly zero cases, multi-page exports, identical repeated frozen reads and failure to issue unapproved WIP. For management reports support readable mobile portrait images suitable for WhatsApp and printable A4, with units, period, qualifications, page order and report identity preserved. Use professional, information-dense visual storytelling. Claude owns typography, color, charts, illustrations, hierarchy and composition. No prototype is a template. Keep the formal Finance PDF and spreadsheet separate.
