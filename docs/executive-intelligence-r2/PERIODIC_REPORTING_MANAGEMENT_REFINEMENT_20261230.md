# Periodic Reporting: management refinement (30 December 2026)

Status: **draft for owner acceptance.** Nothing here is merged, published or applied to production. Every figure below comes from synthetic fixtures.

The daily, weekly and monthly reports keep one reading, `managementView`, for the screen, the infographic and the PDF. This work changes which indicators lead, how they are defined and how they look. It does not change any safeguard on access, export, sales evidence or material readiness.

## Indicators

| Indicator | Definition | Source |
|---|---|---|
| Sales | Period value, change on the previous period and on last year, period to date, purchasing customers. | Existing sales sections |
| Leading product | Highest sales value in the period, with its share. | `sales_products` |
| Leading district | Highest sales value by the customer's district, with its share. "(mapped sales)" is added when the unmapped sales are larger than the lead over the next district. If the server sends no districts, or they do not cover the same sales as the region list, the region is shown and named as a region. | `sales_territory.districts` (proposed), else `sales_territory` |
| Unmapped sales | Sales without a district (or region), as one figure with its causes: incomplete debtor KYC, customer not linked to a debtor, debtor not yet classified, none recorded. Hidden under 0.05% of sales. Never ranked as a territory. | `sales_territory.unassigned_reasons` |
| Active batches | Current batches by stage. A snapshot, kept apart from the period's activity. | `pipeline` |
| Transferred to FG stores | Packs in the period, across the distinct SKUs on the transfer lines. The SKU count is shown only when those lines are complete and add up to the packs. | `production_summary`, `filling_packing` |
| Materials stock value | Total at known rates, split into raw, packing and consumables. A share is shown only when the parts make up the total. | `materials` |
| Critical shortages | See below. | `material_shortages`, `material_quantities` |
| Finished goods by godown | Value and share at each godown; SKUs out of stock; SKUs low. Only SKUs with forecast demand at that godown count. Low is under one month of cover and excludes out of stock. Negative stock and missing evidence are counted apart. | `finished_goods.by_godown` (proposed), else the value only |
| Finance position | Net payables, net receivables, receivables as a percentage of payables, and which is higher by how much, from the exact balances. No percentage when payables are not above zero or receivables are negative. It says nothing about cash. | `finance` |

### Critical shortages

All raw and packing materials that the server records as short for the batch queue. There is no cut-off and no second calculation. The order is:

1. batches short that are already in production;
2. all batches short;
3. batches whose own need exceeds the recorded stock;
4. open requirement lines;
5. the server's impact rank, then the name.

A material short only for batches not yet started keeps its place. "Below need" means the stock is under one batch's own need. "Shared" means it would do for one batch, but other batches claim it. Queue allocation flags are a planning status and are not counted. Materials without usable stock evidence are listed apart as not assessed.

The infographic shows the first two of each class, the screen four, the PDF four to six, and Annexure A and the details panel every one. The screen, details and PDF state the meaning and the order.

### Consumables

The value is shown everywhere. An item is named as short only on the server's certified low cover. The limitation (no agreed minimum levels are recorded) is stated in the details and the PDF, not in the infographic.

## Presentation

Five cards with light fills: Sales, Production, Materials, Finished Goods, Finance Position. Red and amber mark adverse figures only. Stages use one teal scale that darkens as a batch advances, with mixed stages in violet, on all formats. Indent coverage, stock cover over six months, ageing and unmatched payments moved to the details and the PDF. The dark headline band and the earlier card styles were removed.

Synthetic infographics are 1,922 px (daily), 1,970 px (weekly) and 1,964 px (monthly) high at 1,080 px wide. Main PDF pages: 3, 4 and 4, within the limits of 3, 4 and 5.

The release token is `20261230-pr39`, so an installed app cannot serve older files.

## Server package (proposed, not applied)

| File | SHA-256 |
|---|---|
| `supabase/migrations/20261231090000_periodic_management_indicators.sql` | `698554cc07a7177eb01f7c9298bee49a34010e2e74435eadeb142498009d2e8c` |
| `scripts/periodic-reporting/management-indicators-rollback.sql` | `0f8d133dcc3779e7be458561d35f1740c4e1881312a95a117ecb82a5a17f0668` |

It adds one key to each of two read-only functions and one private helper. It refuses to run on any definition other than the reviewed one. Existing keys, grants, timeouts and the admission lock are unchanged. The client works with or without it.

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

- Production cost of the additions is not measured. That needs the approved deployment.
- With more than 200 selling districts in a period, the unmapped figure comes from the region list.
- The monthly region read could use the faster reader the districts use (about 160 ms in place of 610 ms), but it would lose two evidence fields. Left unchanged.
- **Consumables:** decide which items are stock-maintained, which are consumed on purchase and which are managed otherwise; then agree monitoring and replenishment rules. No minimum level, mapping or replenishment assumption was added here.
- The Monthly Manufacturing Statement is a separate later package.
