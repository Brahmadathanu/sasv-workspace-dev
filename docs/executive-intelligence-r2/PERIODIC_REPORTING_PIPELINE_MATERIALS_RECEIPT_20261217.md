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

## Final refinement package (cache token `20261217-pr11`)

Bounded refinement after owner review of the live Daily brief and PDF; architecture and design unchanged. No server, migration, service-worker, Electron or workflow change; no new export or persistence.

**Sales.** Percentage changes against the previous period and the same period last year, and month-to-date (financial year to date for monthly) against last year, are computed from the unrounded authoritative amounts (`pctChange`); a zero, negative or unavailable base gives no percentage (the PDF says n/a). The infographic territory statement is now "N% of sales value awaits territory mapping"; the PDF keeps the full explanation. Billed versus actual SKU units use the existing governed definition (billed = invoiced, actual = supplied, they can differ). Infographic shows both. The PDF territory chart uses a common 0–100% scale.

**Production.** Infographic: "N of M assessed batches are material-blocked" (unique, no double counting), the pipeline position date, stage bar unchanged. PDF separates the current pipeline position, material assessment coverage and period activity, explains the RM/PM overlap, and states that units transferred in a period are not necessarily packed in the same period. Transferred-only history is no longer mentioned in management text (records and reconciliation unchanged).

**Finished goods.** Distinct SKUs (the seven cover statuses) are distinguished from SKU–godown combinations (alerts). Weekly/monthly add stock cover over six months (SKUs, value, proportions of SKUs and of stock value), explicitly not a finding of obsolete stock. Daily infographic unchanged in size.

**Materials.** PDF names three separate measures (active-pipeline RM/PM counts, full queue blocker assessment, physical shortages), no longer repeats overall blocked counts from a different population, and uses the stock source dates where the document carries them.

**Finance (periodic).** Weekly/monthly show balances over 90 days and their share of each outstanding balance from the canonical ageing bands (only where 90 is a band bound; undated balances excluded). Collections, payments and realised profitability remain "coming soon".

**Finance ageing drill-down defect (EI lens).** Root cause: the party bill drill-down appended bill cards to the first `<ul>` and bill rows to the first `<tbody>` of the dialog, which were the band chips and band table, so a bill card overlapped the last chip. Fixed at the cause (bill lists are addressed by their own classes) and the band chips are replaced by one compact summary table (band, amount, share, bills; share hidden below 520px). The breakdown figures are a quiet label/value list. Regression tests (`executive-mis-c1.test.mjs`) reproduce the original overlap at 375, 768 and 1280px with a very long party name and large amounts. Before/after captures: `periodic-reporting-refinement-evidence/finance-ageing-drilldown/`. Calculations, filters, access and other Finance features are untouched.

**PDF.** Position-at-a-glance carries figures per area (no generic markers); production and finished-goods narrative paragraphs removed where tables already say it; sub-headings are never left alone at a page foot; the reporting basis separates period activity from dated current positions. Reconciliation is still computed and reported compactly.

**Fixture results (not live).** Infographic 1080×2674 daily, 1080×2844 weekly and monthly (weekly/monthly carry the added changes, high-cover and aged-finance lines). PDFs: daily 5 pages (74,450 bytes), weekly 6 (85,583), monthly 6 (85,301).

**Remaining limitations.** No server evidence was missing for this package. Pipeline and full-queue blocker populations/dates can still differ and are reported, not forced to agree. Evidence is fixture-based; live PDF length will be somewhat higher.

## Infographic modal lifecycle correction (cache token `20261217-pr12`)

**Owner acceptance.** The owner confirmed PWA acceptance, including the Finance ageing correction and the periodic management reports, subject to this one minor modal correction.

**Defect.** In the infographic preview, clicking outside did not dismiss it and Escape worked inconsistently.

**Root causes** (`public/shared/js/periodic-reporting.js`, `openDialog`/`closeDialog`): (1) no backdrop handler existed; (2) Escape was a `keydown` listener on the dialog element itself, so it only fired while focus was inside it, and focus left after a click on the image or the backdrop; (3) no focus restore, and the app stayed scrollable behind the overlay; (4) the app is made inert while an export runs, so the opening control had already lost focus when the dialog opened.

**Fix** (no redesign, no report, calculation or server change): the existing Executive Intelligence modal conventions are followed. Backdrop dismissal needs the press and the release both on the backdrop, so a drag that starts inside never closes, and a click inside never closes. One capture-phase Escape listener exists per open dialog and is removed on close, so the topmost dialog closes once. Opening a dialog closes any previous one without losing the original opener. `body.ei-sheet-open` locks page scrolling while open and is removed on close. Focus returns to the control that started the export (the originating control is recorded before the app goes inert; if it was re-rendered, the same-action control is found). The report document is never touched, so its content is intact after closing. Share and Save/download are unchanged. The error and fallback infographic dialogs share the same lifecycle.

**Tests** (`integration.test.mjs`): desktop and a 390 px touch viewport, each across daily, weekly and monthly: a click inside does not dismiss; Escape closes with focus on the image and with focus outside; backdrop click/tap closes; three repeated open/close cycles leave zero overlays and no scroll lock; focus returns to Share infographic; report HTML is identical before and after; Share/Save present. Plus a static check that the Escape listener is added and removed symmetrically. The desktop test was confirmed to fail on the previous code.

**Not done.** No Electron release was initiated; the PR is not merged.

**Merge note.** Main advanced during this package (#635 added the HOME-navigation block to `public/sw.js`). On merging it, the WP10 safeguard normaliser stripped that block from the Service Worker even when the base already contained it, so the byte-identity check failed regardless of this PR. `wp11-approved-delta.mjs` now normalises only when the base lacks the block; `public/sw.js` itself is untouched by this PR.

## Owner acceptance and merge closure — 17 December 2026

The owner confirmed live PWA acceptance of the three management reports and the Finance ageing correction, followed by explicit acceptance of the final infographic modal dismissal fix. The accepted head `776564a0e48a51f8678c7ca3e05f341262700b7d` passed all four GitHub Actions workflows and the Netlify deploy-preview status. PR #632 was squash-merged into main as `26abfe1915655a9d109d9196993745acbed89f1c` on 17 December 2026; GitHub confirmed it merged and closed. This supersedes earlier pending acceptance and unmerged statements in this receipt. No new server change, scheduling, automated external distribution, or Electron release was authorised or initiated by this closure. Production deployment status is to be verified separately from preview acceptance.

Daily Management Brief, Weekly Management Review and Monthly Executive Performance Report are accepted at the PWA preview gate. The next distinct work item is Monthly Consolidated WIP Statement, subject to its independent Finance valuation and cutoff approval; the consolidated Electron release remains deferred until the relevant acceptance gates are completed.
