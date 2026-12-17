# Periodic Reporting — pipeline matrix, RM/PM/IND materials, SKU units and infographic redesign (receipt, 2026-12-17)

Client-only change. No migration, RPC, permission or `public/sw.js` change. The report stays on demand and non-persistent
(`ei_periodic_report_document_v1`); screen, infographic and PDF still share one canonical client model.
Cache token `20261217-pr9`. Evidence: `periodic-reporting-refinement-evidence/` (replaced, not accumulated).

## What changed

| Area | Change |
|---|---|
| Sales | Card unchanged. "Packages billed / Actual packages" are now **SKU units billed / Actual SKU units** on screen, infographic, PDF tables, annexures and reconciliation proofs. Quantities sold stay distinct from the number of distinct SKUs. Calculations and reconciliation unchanged. |
| Production | The entire overdue-batch concept is removed (counts, classification, pills, overdue-based material priority, narrative, charts, PDF, annexures; overdue alert rows are filtered at document load by `withoutOverdueAlerts`). The WIP-only headline is replaced by a compact **pipeline matrix**: Not initiated, Work in process, Finished bulk, Bottled stock, Mixed stages, Transferred (and any extra status the server returns) with distinct batches, RM-blocked and PM-blocked. Blocked counts come from the Production Execution Queue gate fields, never from shortage lines; a batch blocked by both is counted once in the unique total. Identity is product id + batch number. Current position is separate from period activity (bulk received, **units packed**, **units transferred**). |
| Finished goods | "Listed SKU" → **Critical stock item**, from the deployed named-SKU evidence (migration 20261217041404): name with pack size, status or cover, quantity, demand, godown. Never called "most critical" and no single-SKU claim is made. Seven coverage statuses preserved. |
| Materials | RM / PM / IND (+ Unclassified, shown only when it holds rows) comparison matrix: stock value, items in stock, out of stock, items to review, shortage lines. One priority material per category. RM and PM: demonstrated production constraints (batches held up, then lines, then name, then id). IND: governed consumption/stock/cover evidence only, never batch shortages. Unavailable figures show "—"/"Evidence not available", never zero. |
| Infographic | Full-width stacked cards, **no card-level pills or badges**, Inter, lighter weights, aligned numeric matrices, warning colour only on individual metrics, tagged RM/PM/IND priorities, critical item on one line, no repeated figures, names never truncated. |
| PDF | Pipeline matrix section, classified RM/PM/IND section with category priorities, critical stock item, SKU-unit tables/annexures, new proofs (distinct batches, RM-blocked, PM-blocked, unique blocked, stock value across categories), annexure H carries RM/PM gate columns and no overdue column. Finance keeps its "As at" sentence. |
| Unchanged | Monthly Consolidated WIP Statement workflow, on-demand architecture, exact-blob/branch safeguards (pins recomputed only), EI and PEQ modules. |

## Server dependencies — specification for ChatGPT/Codex (nothing deployed here)

The client consumes these fields when present and shows "—" / "not available" when absent. Until then the pipeline matrix shows
batch counts with dashes in the RM/PM columns and the production marker reads "RM and PM blocking not fully assessed".

1. **PEQ gate fields on pipeline rows** (`pipeline` section of `ei_periodic_report_document_v1`, joined on `product_id` + `batch_number`
   from `priority_queue_snapshot_current_month`): `rm_gate_status` (`RM_OK|RM_BLOCKED|RM_RECEIVING`), `is_rm_ok_for_stage`,
   `pm_gate_status`, `is_pm_blocked`; plus the snapshot refresh time in the section source dates. Semantics used by the client:
   RM blocked = `is_rm_ok_for_stage === false` (or `rm_gate_status = RM_BLOCKED`); PM blocked = `is_pm_blocked === true`.
   Rows outside the snapshot must omit the fields (never default to "clear").
2. **Per-category counts** in `by_category[]` of the materials scope: `in_stock_rows`, `zero_rows`, `negative_rows`, `missing_quantity_rows`.
3. **Category priority items** `priority_items[]` per category (needed for IND): `item_id`, `name`, `uom`, `stock_qty`,
   `monthly_consumption`, `months_of_cover`, `rank`, `basis` (governed consumption, stock and coverage evidence; not production batches).
   RM/PM priority is derived client-side from the constraint lines.
4. Optional: add `UNCLASSIFIED` to `by_category` when any row is unclassified (already honoured).

## Test and acceptance status

* Periodic Reporting client suites: 82/82 (fixtures for every pipeline status, gate overlap, identity/deduplication, none/partial/full gate evidence,
  three categories + unclassified, category priority selection, named/unnamed/ranked critical item, long names, sales reconciliation, no overdue wording,
  no pills, consistency across screen/infographic/PDF/annexures, permissions, on-demand with no persistence).
* **Fixture acceptance only.** The gate fields, per-category counts and IND priority items are *synthetic* fixtures labelled in
  `scripts/periodic-reporting/client/fixtures.mjs`; live generation was not possible in this container, so live production acceptance is pending
  the server items above (and a signed-in live generation).
* Infographic export (Chromium, 1080 px wide): **1080 × 2696** with full synthetic evidence, **1080 × 2590** in the deployed shape (before: 1080 × 2320 on main,
  which carried far less content). The ~2320 target was a design target; the extra height is the complete pipeline and RM/PM/IND matrices.
* WebKit is not installed locally; the four `webkit:` G7 tests run on the hosted runner.

## Limitations

* RM/PM blocked columns and IND priority stay unavailable in live output until the server enhancement above ships.
* The PDF remains a long vector document (the pipeline and material annexures print every row, by design).


## Live-acceptance correction (2026-12-17, same PR)

Server evidence now deployed: PR #633 (queue gate fields, per-category counts, certified IND priorities) and migration `20261217072142`
(`sections.material_shortages.data.blocker_evidence`, contract `peq_material_blocker_evidence_v1`, receipt
`PERIODIC_REPORTING_CANONICAL_BLOCKER_RECEIPT_20261217.md`). The client consumes them as deployed; the earlier "server specification" above is now satisfied.

* **Active pipeline.** `TRANSFERRED_ONLY` (historical positions back to 2025) is excluded from the active total and from every blockage denominator; it is
  kept as a separate historical record in the PDF (own table, proof) and in Annexure H. Period activity (bulk received, units packed, units transferred in the
  period) is unchanged and never mixed with it. Assessment coverage is one statement ("Material constraints assessed for N of M active batches"); unassessed is
  "—", partial is marked, and a genuine zero is a zero.
* **Blocker evidence.** RM and PM priority materials use the returned `priority_items[]` rank (distinct batches, then lines, then name, id); physical-shortage
  lines are no longer the selector (they remain, labelled, as separate book evidence and as the fallback only when no blocker evidence exists). Categories,
  reasons (overlapping, never added), unresolved batches and the authorised trace rows (new Annexure "Canonical RM and PM blockers — queue trace") are shown in
  the screen overlay, narrative and PDF with proofs (blocker lines, batches with a named blocker, top-material batches recomputed from trace rows). Inconsistent
  units show no unit and no quantity.
* **Infographic.** No tables: a segmented active-pipeline bar with stage lines and RM/PM blocked indicators, and three tinted category bands (stock value,
  in/out of stock, negative and missing-quantity counts only when present, one priority material with its key metric). The "Shortage lines" row is gone from
  the infographic. Critical stock item cover is stated in days below one month ("Less than 1 day of cover"); only a true zero is a stock-out.
* **Verification.** Fixture-based: the fixtures follow the deployed shapes (gate fields, `by_category` counts, IND `priority_items`, `affected_entities`,
  `blocker_evidence` with trace rows, preview and partial variants). A signed-in live PWA generation was not possible from this container, so live acceptance
  remains with the owner. Live figures quoted in the server receipts (for example 359 assessed queue batches, 2,686 trace rows) were not reproduced here.
* **Exported infographic:** 1080 × 2646 (all three reports; before this correction 1080 × 2696, on main before #632 1080 × 2320). Before/after images are in the
  evidence folder.

## Concise management PDF package (cache token `20261217-pr10`)

The PDF was rebuilt as a concise, designed management report. The two exports are unchanged (Share infographic, Download PDF); no Excel, CSV, ZIP, saved copy or archive was added. The server document, the on-demand RPC and the on-screen Annexures tab are untouched.

**PDF structure.** Title (organisation, report, period, prepared time) with headline KPI tiles and a position-at-a-glance list; Sales (tiles for value, SKU units billed, actual SKU units and purchasing customers; comparison table; territory share bars; weekly by-day bars; selected leading territories, products and SKUs with SKU units; significant movements); Production (stacked active-pipeline bar, stage table, RM-blocked, PM-blocked and unique blocked-by-either with the overlap, assessed versus total, source dates, period activity kept apart, plan performance); Finished Goods (seven coverage statuses, selected critical positions); Materials (category table, priority materials with RM/PM/IND, leading RM/PM queue blockers, physical shortages, an explicit note that blockers and shortages are different evidence with their own date and population); Finance (payables, receivables, ageing, selected procurement, "As at" date, "coming soon" integrations); a short Reporting basis note. Running header, "Page i of N" footer; no technical report id.

**Removed from the PDF.** Exhaustive annexures, the transferred-only listing, every pipeline record, every material assessment line, the full RM/PM trace, every product and SKU record, the alerts chapter and the proof table. The internal reconciliation is still computed; the PDF reports a count and lists only genuine differences or incomplete comparisons. No ledger certification is implied. The screen no longer has a standalone Management Alerts card.

**Wording.** Territory note is generated from the actual unmapped share ("Most sales" only above 50%). Infographic: "Same day/week/month last year", "Stock cover under 1 month", IND stock-out "Out of stock · Monthly consumption: N units".

**Before / after (fixture, live-shaped).**

| Report | PDF before | PDF after | Infographic |
|---|---|---|---|
| Daily | 323 pages, 9,423,256 bytes | 5 pages, 75,103 bytes | 1080×2646 (unchanged) |
| Weekly | 355 pages, 10,494,694 bytes | 6 pages, 84,986 bytes | 1080×2646 |
| Monthly | 354 pages, 10,496,683 bytes | 6 pages, 84,697 bytes | 1080×2646 |

The owner's live daily report was 415 pages. The fixture is smaller than live data, so live page counts are expected to be somewhat higher; list lengths scale by report kind (6/8/10 entries). Evidence (labelled fixture, not live): `periodic-reporting-refinement-evidence/` holds desktop, mobile, detail, infographic and PDF page renders for all three reports plus the three fixture PDFs.
