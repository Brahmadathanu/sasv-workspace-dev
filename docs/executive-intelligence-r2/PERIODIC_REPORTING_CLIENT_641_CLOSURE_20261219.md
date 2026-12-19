# Periodic Reporting: issue 641 client refinement and closure receipt (19 Dec 2026)

Server (merged): PR 642 (squash `0512d035`). Gates 1 to 6 are recorded in `PERIODIC_REPORTING_CORRECTIONS_641_SERVER_DEPLOYMENT_20261219.md`.
Cron jobs 36, 37, 38, 39, 44, 80, 81, 82, their schedules, role timeouts and source data are unchanged. No Electron release.

## Client changes
- Management wording: "No basis" and queue diagnostics removed from screen, PDF and infographic; "material requirement exceptions" used throughout.
- PDF Annexure A: every batch-level material requirement exception (product, batch, stage, reason, corrective action); header repeats on each page, no clipped cells.
- Reconciliation: stated in rupees; a difference is called display rounding only when the unrounded sums agree within half a paisa.
- Sales: seven calendar days always shown ("No transactions recorded" or "Unavailable", never a zero); lagging-source notice; raw versus mapped coverage; unassigned-territory reasons come from the server.
- Plan performance: commencement, receipts and chronology shown separately.
- Materials: independent evidence, procurement shown under Materials, RM/PM/fuel/consumables/FG/Finance source dates kept; "coming soon" removed.
- Rupee glyph now carries a text equivalent (extracts as the rupee sign).
- Departmental Manufacturing Inventory Statement untouched (one combined table, PDF and CSV only).

## Verification
Full client, PEQ, PWA, WP10 and MIS G7 suites: 410 of 410 pass at the head. PDF text extraction and render checked for Daily, Weekly and Monthly; mobile capture (390 px) checked.

## Owner acceptance checklist (iPhone)
1. Open Periodic Reporting, Weekly, week of 7 Dec: all seven days appear; no day shows a made-up zero.
2. A Daily report for a date after the sales source ends: a notice explains it, the headline reads "Not yet available".
3. Download the PDF: Annexure A lists every exception with the header repeated; rupee signs copy as text.
4. Materials shows Purchases; Finance does not.
5. Sales by territory explains why value is unassigned.
6. The Manufacturing Inventory Statement still produces PDF and CSV.
