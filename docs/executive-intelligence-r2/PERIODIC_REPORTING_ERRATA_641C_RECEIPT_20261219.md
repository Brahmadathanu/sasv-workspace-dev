# Periodic Reporting: final acceptance errata (Issue 641, comment 7867290092) — completion receipt, 19 Dec 2026

Scope kept to the errata. No costing policy, snapshot, schedule, cron, bank function or master-data change. No Electron release.

## Server (PR #648, #649; applied to production)
- Bulk quantity unit now comes from the canonical product base UOM, independent of any rate. A provisional rate is used only when its unit equals that unit; otherwise the line is Unavailable (UOM_INCONSISTENT).
- A provisional bottled rate additionally requires the costing pack size and UOM to equal the SKU master (SKU_PACK_SIZE_OR_UOM_MISMATCH). Bottled rows keep PACK.
- Verified on production (November, run 158): every bulk stock line with a quantity now has a unit; 61 lines unchanged at 18 established, 29 provisional, 14 unavailable. The one bulk line without a unit has no quantity (late-balance discrepancy, deliberately not resolved). Eight cron jobs (36,37,38,39,44,80,81,82) unchanged, md5 faf7a76e…

## Client (PWA, cache token 20261219-pr18)
- "No value yet" counts use the server's unavailable count (14), not every non-established line (was 43). Applies to screen, PDF and CSV note.
- PDF: stage bands, Product / Batch / Pack size (bottled) / UOM / Quantity / Rate / Value / Status; short status words; counts line; separately labelled totals marked "not a complete statement total"; one plain exception summary; wrapped footnotes (no truncation); totals kept together; no orphan page at actual size. CSV columns and tokens unchanged.
- Infographic: the unassigned-sales percentage is printed once; the stock-record exception batch count is shown from the server's reconciled RM priority block. Plan counts were already shown; nothing else added.
- Tests: focused actual-sized fixture (61 lines), infographic binding, updated expectations; pins and cache token recomputed.

## December capture readiness (read-only)
- Job 80 (ei_periodic_month_end_capture) active at 18:31/36/41 UTC; costing jobs 66/67/68 active. No schedule was changed.
- The statement uses a draft costing run only when its valuation date equals the cutoff date, never a capture-time draft.
- Capture does not cure cost gaps: December will show the same classes of unavailable lines unless costing inputs are reviewed. Checksum/manifest and reconciliation are to be checked after 1 Jan.

## Still open
Owner confirmation on the phone. The workflow is not declared closed.
