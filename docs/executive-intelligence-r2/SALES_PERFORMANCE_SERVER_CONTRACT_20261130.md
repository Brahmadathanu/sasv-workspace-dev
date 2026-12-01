# R8 Sales Performance server contract

| View | Server contract |
|---|---|
| Summary | Keep ei_sales_comparison and ei_sales_window_totals. For matched Territory scope totals and growth, use ei_sales_territory with p_group=all. |
| Products | ei_sales_mtd_product_page and ei_sales_mtd_product_export. |
| History | ei_sales_history, including scope_total and complete filtered export. Keep the existing line chart. |
| Territory | ei_sales_territory for grouped values, comparisons, classifications, reconciliation and cascading lookups. |
| Exceptions | ei_sales_exceptions for SKU activity and eligibility. Request Territory group=status for aggregate attribution exceptions. |
| Data Health | Keep ei_sales_coverage, ei_facility_sales_scope and ei_sales_refresh_status. Add Territory scope_statuses, coverage_pct and residual. Facility and eligible product totals have different scopes. |

Every endpoint uses Executive Intelligence Sales authorization. The Product page retains its existing empty-array response for an authenticated caller without Sales access. Other changed endpoints return SQLSTATE 42501. Invalid options checked by the RPC return 22023. Pin the resolved anchor across pages. Each export uses one statement snapshot. A live ingestion or KYC edit between separate page requests can still move rows. Export output is limited to 20,000 matching groups or products. LIMIT_EXCEEDED returns no rows, so the user can narrow the selection.

## Territory

Public RPC **ei_sales_territory** returns one JSON object.

| Input | Type | Default and permitted values |
|---|---|---|
| p_from | date | Null. Required for custom dates only. |
| p_to | date | Null resolves to latest normalized sale date. Required for custom dates. |
| p_group | text | region. Also assigned_godown, state, district, area, debtor_type, selling_region, selling_godown, category, subcategory, group, subgroup, product, sku, status, month, all. |
| p_period | text | mtd. Also ytd, custom, rolling_12. |
| p_filters | jsonb | {}. Use grouping keys other than status, month and all, with positive integer IDs. active_only accepts boolean and uses current SKU activity. Omit unused keys. |
| p_sort | text | value_desc. Also value_asc, key. Nulls last and dimension key tie-break in C collation. |
| p_limit, p_offset | integer | 50 and 0. Range 1–200 and 0–20,000. |
| p_export | boolean | False. True returns the complete matching set in sort order up to the cap. |
| p_search | text | Null. Case-insensitive label or key search, at most 120 characters. Search affects rows, row count and export. Period aggregate totals retain the filters before search. |
| p_include_dimensions | boolean | False. True includes canonical master lookups. Request once per session or when refreshing master data. |

Date endpoints are inclusive. The current window has at most 366 dates and ends no later than the latest normalized sale. MTD starts on the first day of the month. The preceding MTD starts on the first day of the previous month and uses the same elapsed day capped at month end. YTD starts 1 April. Rolling 12 includes the anchor month and 11 earlier calendar months, ending at the anchor. The preceding YTD, custom and rolling 12 windows immediately precede the current window and use the same number of dates. Year-ago shifts both endpoints one calendar year and clamps leap dates. Period observations do not certify completeness. Calendar comparisons can span different date counts at month end. Month grouping returns current-period points only. Overall windows appear in periods.

Assigned classifications use current valid active KYC. KYC edits can move historical sales among Territory groups. Selling geography comes from the transaction. Assigned dimension filters apply only to classified entries. Unresolved entries remain in scope and scope_statuses. Unknown or incompatible hierarchy IDs return an error. Dimensions contain regions, godowns (region_id), states (region_id), districts (state_id), areas (district_id), debtor_types, and godown_districts edges (godown_id, district_id). Each named item has id and name. Debtor Type is independent. Use current Sales product lookups for product filters.

- Envelope fields are anchor, group, period, filters, search, classification_basis, comparison_basis, contribution_basis, import_completeness, dimensions, total, has_more, export_scope, rows and periods. When no date can resolve, coverage=NO_MAPPED_DATA and rows=[].
- Each group row carries key, label, current, preceding, year_ago, contribution_pct, preceding_delta, year_ago_delta, preceding_growth_pct, year_ago_growth_pct, asp_actual_package and asp_billed_package. A null key denotes unresolved or missing dimension. A null period measure means no observations. Growth requires a positive signed baseline and both observations. Contribution is signed and uses the positive current eligible-scope signed value before assigned filters. ASP requires positive net packages.
- Measure objects have sales_value (signed), absolute_sales_value (source absolute billed amount), actual_packages, billed_packages, analytical_rows, customer_entries, parent_rows, observed_days, source_ledgers, mapped_customers and purchasing_customers. Counts of parents, days, source aliases and canonical customers are distinct within each measure object. Purchasing counts require a positive actual or billed quantity or signed value on at least one customer entry. Use server-level distinct counts. Missing financial measures remain null.
- Each period carries key (CURRENT, PRECEDING, YEAR_AGO), from, to, scope, selection, attribution, coverage_pct, scope_statuses, statuses and residual. Scope holds the four financial measures, parent_rows, attributed_parent_rows, observed_days and source_max_inserted_at. Selection uses the group measures schema for all matched entries. Attribution holds customer_entries, mapped_entries, classified_entries, source_ledgers, mapped_ledgers, attributed_absolute, mapped_absolute and classified_absolute. Coverage percentages are parents_attributed, source_ledgers_mapped, absolute_sales_attributed, absolute_sales_mapped and absolute_sales_classified. Null means an undefined denominator. Residuals subtract all attribution partitions from authoritative parent amounts for the four measures. Zero means exact reconciliation and null means unknown.
- Status maps use ATTRIBUTION_UNAVAILABLE, IDENTITY_MISSING, IDENTITY_UNMAPPED, ALIAS_INACTIVE, CLASSIFICATION_MISSING, CLASSIFICATION_INVALID, KYC_INCOMPLETE and CLASSIFIED. Missing map keys mean no matching entries. Scope_statuses reports analytical_rows, customer_entries, mapped_customers and the four financial measures per status across eligible parents. Statuses uses the group measure schema and applies assigned filters. Customer identities and source JSON are private.

Example request and abbreviated response.

```json
{"p_to":"2026-11-25","p_period":"mtd","p_group":"assigned_godown","p_filters":{"selling_region":1},"p_include_dimensions":true}
```

```json
{"anchor":"2026-11-25","classification_basis":"CURRENT_VALID_ACTIVE_KYC","total":1,"has_more":false,"export_scope":"CURRENT_PAGE","rows":[{"key":"11","label":"Central Warehouse","current":{"sales_value":120},"preceding":{"sales_value":0},"year_ago":null,"preceding_delta":120,"preceding_growth_pct":null,"contribution_pct":75}]}
```

## Products, History and Exceptions

All existing caller arguments and result fields are preserved. Unused optional arguments can be omitted. Selling filters here refer to the transaction. Product hierarchy filters use existing Sales master IDs.

- **ei_sales_mtd_product_page** takes p_search text='', p_limit integer=25, p_offset integer=0, p_anchor date=null, p_region integer=null, p_godown integer=null, p_category integer=null, p_subcategory integer=null, p_group_id integer=null, p_subgroup integer=null, p_active_only boolean=false, p_sort text=value_desc, p_export boolean=false. Anchor defaults to latest normalized sales date. Sort values are value_desc, value_asc, name with name/ID tie-break. Page size clamps to 1–100, offset to 0–20,000. Row fields are report_date, month_start, month_upto_date, product_id, product_name, sku_count, sales_value, sales_units, billed_units, latest_day_sales_value, latest_day_sales_units, average_daily_sales_value and total_rows. Daily average uses dates with recorded product rows under the current filters.
- **ei_sales_mtd_product_export** accepts the same arguments except p_limit, p_offset and p_export. It returns total, export_scope and rows. Example `{"total":1,"export_scope":"ALL_FILTERED","rows":[{"product_id":19,"product_name":"Example Product","sales_value":125,"total_rows":1}]}`. Use this JSON endpoint for complete Product exports through the Data API.
- **ei_sales_history** takes p_anchor date=null, p_months integer=12, p_group text=month, p_region integer=null, p_godown integer=null, p_product bigint=null, p_sku integer=null, p_active_only boolean=false, p_search text=null, p_sort text=value_desc, p_limit integer=50, p_offset integer=0, p_category integer=null, p_subcategory integer=null, p_group_id integer=null, p_subgroup integer=null, p_export boolean=false. Months 1–12 include the anchor month. Groups are month, region, godown, product, sku, category, subcategory, group, subgroup and the named dimensions with _month suffix. Sort by value_desc, value_asc, key. Scope totals apply search and all data filters before paging. Scope totals include source_groups, ambiguous_amount_groups, sales_value, source_reported_amount, actual_packages and billed_packages. Example `{"anchor":"2026-11-25","total":1,"scope_total":{"source_groups":18,"sales_value":125},"has_more":false,"rows":[{"dimension_id":"19","dimension_name":"Example Product","sales_value":125,"ordinal":1}]}`.
- **ei_sales_exceptions** takes p_anchor date=null, p_region integer=null, p_godown integer=null, p_search text=null, p_limit integer=50, p_offset integer=0, p_category integer=null, p_subcategory integer=null, p_group_id integer=null, p_subgroup integer=null, p_eligibility text=null, p_activity text=null and p_export boolean=false. It uses MTD and sorts by product name and SKU ID. Eligibility values are INACTIVE_CURRENT_MASTER, CURRENT_ELIGIBLE, NOT_CURRENTLY_LISTED, ELIGIBILITY_UNKNOWN. Activity values are NO_RECORDED_SALES_COVERAGE_UNCERTIFIED, MISSING_MEASURES, BILLED_SALES_OFFSET_BY_RETURNS, ZERO_NET_BILLED_OTHER_ACTIVITY, NET_RETURNS and NET_POSITIVE_BILLED. Null activity preserves the exception-only default. Both state counts apply all filters. Example `{"anchor":"2026-11-25","total":1,"eligibility_counts":{"CURRENT_ELIGIBLE":1},"activity_counts":{"NET_RETURNS":1},"has_more":false,"rows":[{"sku_id":91,"eligibility":"CURRENT_ELIGIBLE","activity_state":"NET_RETURNS","ordinal":1}]}`.
- History and Exceptions return total, limit, offset, has_more, export_scope and rows alongside established period and provenance fields. Search max is 120 characters, page size 1–200 and offset 0–20,000. Set p_export=true for the full matching set. Consume ALL_FILTERED or handle LIMIT_EXCEEDED.

History returns anchor, start_date, latest_mapped_date, quantity_basis, import_completeness and historical_measure_basis. Row fields are dimension_id, dimension_name, month, source_groups, historical_groups, ambiguous_amount_groups, missing_actual_groups, missing_billed_groups, sales_value, source_reported_amount, actual_packages, billed_packages, source_max_inserted_at, asp_actual_package, asp_billed_package, coverage and ordinal. Prior months use bounded canonical daily-source monthly groups. The anchor month stops at the selected date.

Exceptions returns anchor, start_date, import_completeness and eligibility_basis beside counts and paging metadata. Row fields are sku_id, product_id, product_name, pack_size, uom, is_active, price_list_ik, price_list_ok, recorded_rows, net_billed, positive_rows, return_rows, missing_rows, eligibility, activity_state and ordinal. Empty-anchor responses can omit provenance and return coverage=NO_MAPPED_DATA.

## Claude client implementation prompt

> From current main after the R8 Sales server package is merged and deployed, implement one focused Sales Performance client PR. Read this contract, the Sales design and previous implementation receipt, and the shared EI model and dashboard. Keep Summary, Products, History, Territory, Exceptions and Data Health under the existing Sales lens. Preserve the shared HOME control, typography, compact layout, filter → sort → search, filter drawers, infinite scroll, phone cards, modal behavior, overflow safeguards and History line chart. Preserve accepted Finance, Overview, Debtor KYC and access behavior.
>
> Wire new Products filters, sort and JSON export. Use History's scope total and complete filtered export. Add eligibility and activity filters, counts and export to Exceptions. Switch Territory from History to ei_sales_territory with canonical cascading Region/Godown/State/District/Area and independent Debtor Type, independent selling filters, and product filters. Render signed/absolute values, packages, purchasing customers, contribution, deltas and nullable growth from the server. Present current KYC classification basis, matched dates and every unresolved partition. In Data Health show eligible scope coverage and reconciliation beside existing freshness and product-scope evidence. Show missing and undefined values explicitly. Include the group, filters, anchor and period bounds in export context. Respect export caps and preserve sort. Keep identity resolution and financial calculations on the server.
>
> Run the EI client suite on Chromium and WebKit. Check 320px and desktop layouts, partial attribution, denied access, and filter/export parity. Open one draft PR with results, screenshots and remaining limitations. Follow the established owner acceptance workflow for merge and release.
