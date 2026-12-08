# Materials Inventory and Finished Goods R8: installed vs proposed contract matrix

Status: **PROPOSAL for ChatGPT's review. Nothing here is applied to production and the client never calls a proposed object unless it exists.**
The client detects the proposed contract by the presence of the new RPCs (PostgREST `PGRST202` means absent). With the installed contract the lenses
still work, show only what the installed objects can honestly supply, and say plainly what needs the server extension.

Files in this folder
| File | Purpose |
|---|---|
| `candidate_migration.sql` | One migration: two canonical scope functions in `app_private`, the two paged RPCs evolved in place (same names, same first four arguments, same defaults, every old column kept, new trailing optional arguments and appended columns), two scope-analytics RPCs. Not applied. |
| `preflight.sql` | Read-only checks to run first: signatures, the `[VERIFY]` view columns, definitions to capture for rollback, FG status reconciliation, dependants. |
| `rollback.sql` | Drops the new objects and restores the 4-argument functions from the definitions captured by preflight. |
| `test_stub_schema.sql`, `regression_fixtures.sql` | Scratch-database stubs and 40+ assertions. Executed locally on PostgreSQL 16 against stub views only (see the receipt). They prove the SQL logic, **not** the live column names. |

## Principles
1. One canonical scope per lens (`app_private.ei_inventory_scope`, `app_private.ei_fg_scope`) feeds both the page and the analytics RPC, so a filtered total can never disagree with its rows (asserted).
2. No second pipeline: same source views, same lens guard `app_private.ei_read_lens('materials'|'finished-goods')`, same grants pattern. Pages keep the installed silent-empty denial; analytics raise `42501` so denial never reads as "no stock".
3. Current stock positions only. No movement, consumption, ageing, turnover or historical selector (asserted by a definition scan). Approval C and the inventory recovery are untouched.
4. Missing is never zero: unavailable values stay NULL; zero quantity is `0` value; stock without a usable rate has NULL value and is counted as a gap; the `as_of` is NULL because the source records no as-at time.

## Matrix
| # | Capability | Installed (today) | Client with installed | Proposed addition | Client with proposed |
|---|---|---|---|---|---|
| M1 | Materials whole-scope totals | `v_mis_inventory_tab_summary` (canonical fields), whole business only | KPI strip, category tiles, coverage; only unfiltered scope | `get_mis_inventory_scope_analytics(...)` `scope`, `by_category`, `by_subcategory` for the **filtered** scope | Figures follow search, category, review and hierarchy filters |
| M2 | Materials sort | none (server order) | no sort control | `p_sort` (`value_desc,value_asc,qty_desc,qty_asc,rate_desc,name_asc`) | Sort select; request returns to page 1 |
| M3 | Materials exception lists and counts | row flags only on loaded rows | exception counts shown only if the summary reports them, otherwise "Not reported" | `p_exception` + scope counts (`negative_quantity,zero_quantity,missing_quantity,no_usable_rate,unclassified,duplicate_identity,missing_identity`) | Exceptions mode with whole-scope counts and drill to the filtered register |
| M4 | Materials hierarchy filter | none | not offered | `p_subcategory_id,p_group_id,p_subgroup_id` + `dimensions` | Cascading Subcategory, Group, Subgroup |
| M5 | Materials top-N concentration | none; but the installed page RPC orders by stock value (desc, nulls last, then name, id, source), so the first 10 rows are the exact top 10 | Analysis mode makes ONE bounded `p_limit=10` request (whole business or one category) and shows the top-10 share of the known total; filters beyond category are not offered there | `top` (exact top 10 of the **filtered** scope, positive values only) | Top-10 share and cumulative share for any filtered scope |
| M6 | Materials unit and category code | not returned | unit shown as "Not reported" | `uom`, `category_code` appended | Quantity with unit; category chip |
| M7 | Complete CSV export | none | no export | `p_export` -> `export_scope = ALL_FILTERED`, cap 5000 rows, `LIMIT_EXCEEDED` beyond | Export enabled only when `export_scope = ALL_FILTERED` and `rows == total_rows`; never built from loaded pages |
| F1 | FG whole-scope totals | `v_mis_finished_goods_tab_summary` (counts, value; status counts overlap with NORMAL) | SKUs, value, zero stock, below-1-month; whole business only | `get_mis_finished_goods_scope_analytics(...)` filtered `scope` incl. units, forecast and value by location | Filtered KPIs and location comparison |
| F2 | FG cover status | `mos_status`: NORMAL also holds non-zero stock with **unknown** cover; no 3-6 or negative status | server value shown; NORMAL without a cover figure is annotated "Normal · no cover figure" | `cover_status` (7 exclusive statuses) + new filter values `three_to_six_months,cover_unavailable,negative_stock`; installed `mos_status` unchanged | Coverage mode with seven exclusive bands that sum to the scope; drill to register |
| F3 | FG sort | priority only | none | `p_sort` (`priority,value_desc,stock_desc,forecast_desc,mos_asc,mos_desc,name_asc`) | Sort select |
| F4 | FG location filter | none | location comparison only from loaded rows, labelled as such | `p_location` (`ik,kkd,ok`: stock above zero) | "Stock held in" filter; Distribution heatmap |
| F5 | FG complete export | none | none | `p_export`, same rules as M7 | Same |

Installed-world boundary behaviours (kept visible in the UI): IK, KKD and OK are as reported by the stock source; IK is not all of Kerala. Cover bands: below 1; 1 to 3 inclusive; above 3 to 6 inclusive; above 6. Zero stock is its own status. A SKU with stock but no forecast has no cover figure (never "0 months"). Shares are drawn only against a verified positive denominator.

## Compatibility
* Installed clients call the four-argument forms; they keep working (asserted: positional call returns the same row counts). PostgREST resolves the new defaults, so an installed bundle needs no change.
* The migration drops and recreates the two page functions because the return type gains columns (PostgreSQL cannot change `RETURNS TABLE` in place). `preflight.sql` section 5 lists dependants; grants are re-issued.
* **Follow-up for acceptance (not done here):** the EI access-governance fingerprint pins for the two replaced functions and the repository allow-list for `get_mis_*` names must be re-pinned by the reviewing party. The R8 client guard test already lists the two new RPC names.

## `[VERIFY]` assumptions in the SQL
`v_stock_current_by_item` exposes `uom`, `subcategory_id`, `group_id`, `subgroup_id` (and the labels already used by the installed page RPC); `v_stock_checker` exposes the 24 columns listed in `preflight.sql`. If a column differs, only the two `app_private` scope functions change.

## Risks for the reviewer
1. Row counts: `count(*)` is run once per page request (same as the installed `total_rows`), fine at ~1.8k materials / ~0.6k SKUs; revisit before 10x growth.
2. `dimensions` is returned unfiltered by design (the whole hierarchy for the drawer) and is about 100 to 200 small objects.
3. `ei_inventory_scope` defines "unclassified" as `category_code NOT IN ('RM','PM','IND')`; confirm that matches the canonical summary's `unclassified_item_count` (preflight can compare).


## Addendum (client integration with the corrected candidate, 8 Dec)
* **Export and the API response limit.** The candidate `p_export` branch returns up to 5,000 rows in ONE set, but PostgREST `max-rows` (commonly 1,000) cuts any response silently, so a one-call export of the ~1,800 materials would be truncated even though the SQL export passes. The client therefore **does not use `p_export`**. It reads the entire frozen scope as ordered pages (`p_limit=100`, deterministic tie-breaks already in the candidate) and accepts the file only if: every page states the same `total_rows`, all pages but the last are full, identities are unique, the row count equals the total, the scope analytics (snapshot dates, row count, known value) are identical before and after, and the exported value total equals the server's known value. Otherwise no file. **No server change is required.**
* Optional hardening for ChatGPT (not needed for correctness, not prepared as SQL): a `p_offset`-honouring export window or a single-call `jsonb` export would remove the ~20 round trips and give true single-transaction snapshot consistency. Until then consistency is verified, not guaranteed.
* The client reads from the corrected contract: `uom`, `source_dates` (never merged into an invented common date), `scope.missing_stock_cells` / `missing_forecast_cells`, NULL aggregates (never shown as totals), `statuses`, and `whole_business_stock_evidence`. The whole-business active value comes from a separate unfiltered `get_mis_finished_goods_scope_analytics` call (defaults), only when the register is filtered; the evidence object itself is filter-independent.
* `reconciliation difference` = `raw_value` - (active + inactive + other-unit + unclassified), shown only when all three godowns are `coverage=true`, `raw_value` and every component are known (a NULL sum with zero rows is a known zero). Other-unit stock is never treated as missing SKU mapping.
