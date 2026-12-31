# Periodic Reporting: management refinement (30 December 2026)

Status: **accepted and published.** Merged on 31 December 2026 as pull request 735 (merge commit `b690ea5a`), with the owner's approval. The live PWA serves release token `20261230-pr42`; all 22 changed public files matched `main` byte for byte. Both migrations are applied to production with the owner's approval: `20261231090000` on 30 December and `20261231100000` on 31 December 2026. Every figure below comes from synthetic fixtures.

The daily, weekly and monthly reports keep one reading, `managementView`, for the screen, the infographic and the PDF. This work changes which indicators lead, how they are defined and how they look. It does not change any safeguard on access, export, sales evidence or material readiness.

## Indicators

| Indicator | Definition | Source |
|---|---|---|
| Sales | Period value, change on the previous period and on last year, period to date, purchasing customers. | Existing sales sections |
| Leading product | Highest sales value in the period, with its share. | `sales_products` |
| Leading district | Highest sales value by the customer's district, with its share. "(mapped sales)" is added when the unmapped sales are larger than the lead over the next district. If the server sends no districts, or they do not cover the same sales as the region list, the region is shown and named as a region. | `sales_territory.districts`, else `sales_territory` |
| Unmapped sales | Sales without a district (or region), as one figure with its causes: incomplete debtor KYC, customer not linked to a debtor, debtor not yet classified, none recorded. Hidden under 0.05% of sales. Never ranked as a territory. | `sales_territory.unassigned_reasons` |
| Active batches | Current batches by stage. A snapshot, kept apart from the period's activity. | `pipeline` |
| Bottling/packing completed | Packs filled in the period, across the distinct SKUs on the FILLING lines. "Completed" is supported: the server writes these lines only from work-log entries marked Done, on their completion date, and removes them if the entry leaves Done. Final packing and labelling-only steps after bottling are not counted again. | `production_summary`, `filling_packing` |
| Transferred to FG stores | Packs in the period, across the distinct SKUs on the transfer lines. The SKU count is shown only when those lines are complete and add up to the packs; the same rule applies to the packing count. The two activities are separate and need not match in a period. | `production_summary`, `filling_packing` |
| Materials stock value | Total at known rates, split into Raw Materials (RM), Packing Materials (PM) and Indirect Materials & Utilities (IND). A share is shown only when the parts make up the total. | `materials` |
| Priority RM and PM shortages | See below. | `material_shortages`, `material_quantities` |
| Finished goods by godown | Value and share at each godown, as one bar and one row each. No stock-out count is given for a godown. | `finished_goods.by_godown`, else the value only |
| Priority SKU shortages | A SKU with the same MRP inside and outside Kerala is kept at one godown and moved when needed, so its stock and forecast demand are taken over all godowns together. A SKU with a separate Outside Kerala MRP is judged there on its own, and Head Office Inside Kerala with Kozhikode together. A SKU without both MRPs is judged over all godowns. The measure is MOS exactly as Stock Checker defines it (stock divided by the monthly forecast); Inside Kerala with Kozhikode is Fill Planner's IK region. Out of stock: MOS zero. Low: stock above zero and MOS under one. Traded products have no MOS there and are not listed. Order: largest shortfall against one month of demand, in packs. SKUs are counted once. Negative stock and missing evidence are counted apart. Batches in production are not counted. | `finished_goods.priority_skus` (proposed), else "not available" |
| Finance position | Net payables, net receivables, receivables as a percentage of payables, and which is higher by how much, from the exact balances. No percentage when payables are not above zero or receivables are negative. It says nothing about cash. | `finance` |

### Priority RM and PM shortages

The totals cover every raw and packing material that the server records as short for the batch queue. "Priority" is the order only. There is no cut-off, no second calculation, and no material is classified as critical. The order is:

1. batches short that are already in production;
2. all batches short;
3. batches whose own need exceeds the recorded stock;
4. open requirement lines;
5. the server's impact rank, then the name.

A material short only for batches not yet started keeps its place. "Below need" means the stock is under one batch's own need. "Shared" means it would do for one batch, but other batches claim it. Queue allocation flags are a planning status and are not counted.

**Quantity.** Four quantities are kept apart:

| Quantity | Meaning | Where |
|---|---|---|
| Short quantity | What the queued batches need beyond recorded stock, before any indents. Not a purchase quantity. | Every format |
| Approved indents | Approved and not recorded as received. Approval does not confirm an order or a receipt. | Details, Annexure A |
| Not covered by indents | Short quantity less those indents, never below zero. | Details, Annexure A |
| Further indents | The whole month's plan, separate from the queue. | Details, PDF |

The infographic shows the first three of each class (material, batches affected, short quantity). The screen shows five and adds batches in production. The details panel and Annexure A show every one. A reader without procurement access sees no quantity.

**Not assessed.** Materials whose stock record cannot be used (not linked, not in the latest load, negative, or in another unit) are never counted as short or as adequate. The infographic says how many require stock-record verification; the details and the PDF give the causes and the materials.

### Indirect Materials & Utilities (IND)

The value is shown everywhere. An IND item is named as a shortage only when the server has an established requirement for it (12 months of recorded use, or an operator plan) that exceeds stock and open indents. Zero stock, low cover and provisional readings are never shown as a shortage. An item can stand at zero because its use has stopped or moved to another pack size. The lowest recorded cover appears only in the details, as an observation. The limitation (no agreed minimum levels are recorded) is stated in the details and the PDF, not in the infographic.

"Consumables" is no longer used in the periodic reports. Server codes and database names are unchanged.

## Presentation

The Materials card gives the total value, one stacked bar and one row for each class, then the RM shortages and the PM shortages as separate full-width tables. Values and units never wrap apart.

Five cards with light fills: Sales, Production, Materials, Finished Goods, Finance Position. Red and amber mark adverse figures only. Stages use one teal scale that darkens as a batch advances, with mixed stages in violet, on all formats. Indent coverage, stock cover over six months, ageing and unmatched payments moved to the details and the PDF. The dark headline band and the earlier card styles were removed.

Synthetic infographics are 2,612 px (daily), 2,658 px (weekly) and 2,654 px (monthly) high at 1,080 px wide. Main PDF pages: 3, 4 and 4, within the limits of 3, 4 and 5.

The release token is `20261230-pr42`, so an installed app cannot serve older files.

## Second server package (applied 31 December 2026)

| File | SHA-256 (LF) |
| --- | --- |
| `supabase/migrations/20261231100000_periodic_fg_priority_skus.sql` | `1f2542b981fe1f76b12efb5aefcefed0f13fc64ade5b6f841ae21b5cdbd0ebfb` |
| `scripts/periodic-reporting/fg-priority-rollback.sql` | `55a9c316b3d1e2f1915129fd4b65f89688b0c67541139df02e57d072914a3759` |

It adds one key, `priority_skus`, to the same read-only function. It adds no request, table, index, grant or timeout, and every existing key keeps its value. Both files check the function's fingerprint before and after. The acceptance requires the list, its stock, demand and MOS to equal `v_stock_checker` row for row, and covers second apply, rollback, re-apply, and rollback in the wrong order. On 650 synthetic SKUs the function took 100 and 102 ms before and 110 and 111 ms after.

### Checked against what already existed

| Existing | Why it does not replace the list |
| --- | --- |
| Stock Checker MOS (`v_stock_checker`) | The measure is the same and is reused. Its view has its own module permission and a screen of its own; the report cannot read it for every report reader. |
| Fill Planner (`fill_result`) | Plans one product at a time, with adjusted demand. |
| Finished Goods SKU page (`get_mis_finished_goods_sku_page`) | A paged screen list. It would need another request, and has no order by shortfall and no Kerala total. |
| Critical stock item (alerts `zero_demand_stock`, `low_demand_cover`) | Judges one SKU at one godown, and names one SKU while stock evidence is partial. This list replaces it in the report; the Alerts screen is unchanged. |

## First server package (applied 30 December 2026)

| File | SHA-256 |
|---|---|
| `supabase/migrations/20261231090000_periodic_management_indicators.sql` | `698554cc07a7177eb01f7c9298bee49a34010e2e74435eadeb142498009d2e8c` |
| `scripts/periodic-reporting/management-indicators-rollback.sql` | `0f8d133dcc3779e7be458561d35f1740c4e1881312a95a117ecb82a5a17f0668` |

It added one key to each of two read-only functions and one private helper. It refuses to run on any definition other than the reviewed one. Existing keys, grants, timeouts and the admission lock are unchanged. The client works with or without it.

Acceptance: `scripts/periodic-reporting/management-indicators-run.sh` (apply, 17 checks, second apply refused, rollback to the exact earlier definitions, re-apply, cost). It runs on PostgreSQL 16 and 17 in the hosted workflow.

### Cost, synthetic, PostgreSQL 16

| Read | Before | After or added |
|---|---|---|
| Finished goods, 650 SKUs at three godowns, two alternating runs | 99 and 101 ms | 86 and 83 ms: the stock evidence is now read once, not three times |
| Districts, daily report | region read 74 ms | adds 99 ms |
| Districts, weekly report | region read 184 ms | adds 166 ms |
| Districts, monthly report | region read 607 ms | adds 167 ms |

The district figures use 240 districts that all sold, more than the reader's page of 200. `management-indicators-sales-cost.mjs` repeats that measurement. The client makes no new request, and rendering takes the same time as before on a queue of 206 short materials (screen and infographic about 27 ms, PDF about 135 ms).

## Limits and separate follow-ups

- After the second package was applied, the installed function had the reviewed fingerprint and its grants were unchanged. The list's counts and all 30 rows equalled `v_stock_checker`. One read of the function took about 0.7 seconds; no repeated timing was run on production.
- With more than 200 selling districts in a period, the unmapped figure comes from the region list.
- The monthly region read could use the faster reader the districts use (about 160 ms in place of 610 ms), but it would lose two evidence fields. Left unchanged.
- **IND:** decide which items are stock-maintained, which are consumed on purchase and which are managed otherwise; then agree monitoring and replenishment rules. No minimum level, mapping or replenishment assumption was added here.
- The Monthly Manufacturing Statement is a separate later package.
