# Periodic Reporting · usability, presentation and completeness refinement · 16 December 2026

## Starting point
Production PWA acceptance recorded for the merged PRs #621, #625 and #622 (Periodic Reporting on `origin/main`, merge base `7c98753`).
This refinement is client-only. Periodic Reporting stays the eighth EI lens on the single on-demand, non-persistent RPC `ei_periodic_report_document_v1`.
No saved reports, snapshots, scheduling, new module or second reporting path. `public/sw.js`, `supabase/`, `electron/` and `.github/` are untouched.
The Monthly Consolidated WIP Statement contract, formal presentation and Finance approval gate are unchanged.

## What changed (daily, weekly and monthly share one model and renderers)
- **Production.** Two groups. *Current position*: batches in process; past due as a subset of those in process; past due short of raw material; past due short of packing material (RM and PM may overlap and are never added; overlap is stated). *Activity in the period*: bulk received with units, packages filled, packages transferred to finished goods. No "Of which" next to a bulk quantity.
- **Finished goods.** Actionable conditions first: zero-stock SKUs, SKUs under one month of cover, negative stock, stock-outs with demand. All seven exclusive statuses (`statuses` is an array of `{key, skus, stock_value}`) are kept in the overlay and the reconciliation. A named critical SKU is shown only when the document carries entity evidence; it is called "most critical" only when the source ranks it, otherwise "example".
- **Materials.** Stock value at known rates, recorded material lines (labelled as such), physical shortage lines, distinct materials short, the most production-constraining material and distinct affected batches. Ranking: affected past-due batches, then batches, then lines, then name, then id. Units are never mixed; a count of rows is never presented as positive-stock lines.
- **Markers.** Evidence-driven markers on the five-card infographic (sales direction, production overdue, FG urgency, materials urgency, finance position date). Missing evidence is shown as unknown, never as positive. Management Alerts stay outside the infographic.
- **Finance and dates.** Finance ends with a standalone sentence such as "As at 16 December 2026." from the real `as_of`. FG and materials carry their own source dates (materials per source, differing dates stated). No common stock cutoff is invented.
- **Sales quantities.** `rankRows()` keeps billed and actual package counts for the current, preceding and year-ago periods, average selling price per package and purchasing customers (current). Territory, product and SKU tables, overlays, on-screen annexures and PDF annexures show them. Signs are preserved, null is distinct from zero, customers are never summed. The PDF annexure splits into two coordinated tables that repeat the identifier column; no row is truncated.
- **Reconciliation.** Package counts are proven against the authoritative totals (`periods[].selection/scope`) for every ranking, period and measure, beside the money proof that stays exact to the paisa. A row with no observation yields "Not compared", not a false agreement.
- **Cache token** advanced `20261217-pr4` → `20261217-pr5` → `20261217-pr6` (correction pass) across every import and asset.

## Server dependency (not implemented here)
The deployed document has no named-SKU evidence for FG urgency: `fg.zero_demand_stock` and `fg.low_demand_cover` return counts only. Smallest canonical enhancement: add `affected_entities` (top N, deterministic order, `sku_name`, godown, `stock_packs`, `monthly_packs`, `months_of_cover`, optional numeric `rank`) to those two rules, as the sales and debtor rules already do. The client consumes it when present and shows the explicit note "no named SKU in this document" meanwhile.

## Verification
- `scripts/periodic-reporting/client`: 68 tests (client, integration, new `refinement.test.mjs`) pass, including deployed-shape fixtures, RM/PM overlap, long names, source dates differing from the report date, restricted-preview behaviour, desktop and narrow layouts, and full PNG and PDF generation for all three report kinds.
- MIS C1, MIS G7 and WP10 protected-scope suites: see the PR receipt.
- Rendered evidence (simulated fixtures, not production data): infographic PNG 1080 px wide, 3094 / 3152 / 3218 px high for daily / weekly / monthly (baseline 2212 / 2272 / 2336; the growth is the added package, marker, date and priority content). Vector PDFs generated for all three kinds.

## Limitations
- Named FG critical SKU awaits the server enhancement above.
- The infographic is taller than before; explanatory sub-lines are kept on screen and in the PDF only.
- Results come from a simulated mock, not production.

## Correction pass after independent review of `2e0b7cc` (PR #628)
1. **Infographic compactness.** The infographic is now a concise selection drawn from the same canonical model (`infographicCards()`); screen and PDF keep every supporting figure. Related figures sit in compact horizontal cells, the marker shares the title row and carries a number-free phrase (the figure appears once), internal group headings and explanatory sub-lines are gone, and the priority item is one block. Typography is unchanged except the report title (27 → 25 px) so the monthly title fits one line. No name is truncated.
2. **Production.** "Past due: 98 of 116", "Past due with RM shortage", "Past due with PM shortage", then "Bulk received during the day/week/month" under a caption; the phrase "a subset of those in process" is removed everywhere. The RM/PM overlap explanation stays on screen, in the detail view and in the PDF.
3. **Canonical batch identity.** `batchKey()` used the name key even when a product id existed. Replaced by `batchResolver()`: product id + batch number first; normalised name + batch only as a fallback when it names exactly one pipeline batch; two different ids are never joined by name; a renamed product with one id counts once. `dueShortage()`, `shortageInsight()`, the annexure (`rowKeys`) and the PDF proofs all use it.
4. **Incomplete evidence.** Partial FG coverage, unavailable cover, incomplete constraint rows or paging (`has_more`, rows below the total, rows without a batch or material) can no longer produce "No stock-outs or low cover" or "No physical shortage lines"; a zero with incomplete evidence reads "not established"; observed shortages are labelled partial; "Priority SKU" requires server ranks and a fully assessed coverage population, otherwise "Listed SKU".
5. **FG and materials priority blocks.** Priority SKU (name, status or cover, godown) and Priority material (name, batches affected, overdue) in a dedicated block. The CSS rule that hid sub-lines was removed. No named SKU appears until the server supplies it (the dependency above is unchanged; no database change here).
6. **Tests.** `refinement.test.mjs` gains identity (identical names with different ids, renamed same id, missing ids, RM/PM overlap), annexure/PDF identity, incomplete-evidence, priority SKU/material and compact-infographic tests.

### Infographic height (1080 px wide)
| Report | Original baseline | PR #628 at `2e0b7cc` | This pass |
|---|---|---|---|
| Daily | 2212 | 3094 | 2498 |
| Weekly | 2272 | 3152 | 2498 |
| Monthly | 2336 | 3218 | 2498 |

### Rendered evidence (synthetic fixtures only)
`docs/executive-intelligence-r2/periodic-reporting-refinement-evidence/`: three infographics, desktop and mobile screens, production / finished-goods / materials details, priority cards (named SKU ranked and unranked, very long names, incomplete evidence), PDF summary pages and two annexure pages.
