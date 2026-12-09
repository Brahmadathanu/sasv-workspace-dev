# Production product scope — server candidate, 9 December 2026

Status: candidate only; not installed. Keep local client changes independent until activation receipt.

Canonical RPC ei_production_performance extends existing seven arguments with optional p_search text and p_filters jsonb. Existing calls without these arguments continue to work; no overload remains. Search uses literal case-insensitive substring of canonical product name, trimmed, max 200 characters. Filters keys category_id, sub_category_id, group_id, sub_group_id; positive integer IDs or 0 for unclassified at the corresponding level; omitted key means All. Combined intersection, invalid types/keys rejected 22023. Empty search is unfiltered. Product master includes inactive historical identities, not a new catalogue table. No master match remains visible only unfiltered, not assigned a category. Classification is current master evidence, not historical reconstruction.

All modes apply filters before totals/paging/export. Pipeline remains date-independent. Product_name, classification IDs/names, sku_pack_size, sku_pack_uom and sku_name returned on applicable rows, null if unresolved. Tally book amount withheld under any product/search/classification scope, scope_reason ALL_PRODUCT_BOOK_SNAPSHOT_NOT_ATTRIBUTABLE; no filtered book estimate. Existing valuation/identity/permissions unchanged.

Lookup ei_production_product_lookup(p_search text default null,p_filters jsonb default {},p_limit int default 50,p_offset int default 0) returns total_rows, rows, hierarchy (all distinct master classification paths), search, filters. Use hierarchy for cascading selectors, no repeated lookup per keystroke necessary for main server search. Production permission required for both RPCs. No write permissions or source table grants. Rollback restores exact prior seven-argument RPC.

Acceptance: original PG regression, extended parity/combined filters/lookup/inactive/unclassified/ACL/page-export/alerts compatibility, exact rollback; hosted PG16/17, source pin gate and authenticated production smoke remain mandatory. No deployment yet.
