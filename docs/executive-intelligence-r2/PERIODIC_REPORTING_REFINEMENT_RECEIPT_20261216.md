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
- **Cache token** advanced `20261217-pr4` → `20261217-pr5` across every import and asset.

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
