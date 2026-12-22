# Periodic Reporting final client: owner acceptance procedure (PR #659)

Where: the PR #659 preview https://deploy-preview-659--sasv-utilities-hub.netlify.app (final head and cache token `20261221-pr25` are in the client receipt, section 8), signed in as yourself. Nothing here bypasses sign-in, the report admission control or the stop rules. Run sections A to E in order; **F (the matrix) is the only part that adds load: one run at a time, stop at the first timeout, restart or health problem.**

## Setup (once, 2 minutes)
1. Open the preview, sign in, open Executive Intelligence > Periodic Reporting. Hard-reload so the new cache token loads (DevTools > Application > Service Workers > Unregister if the old version persists).
2. Open DevTools > Console, paste the whole of `docs/executive-intelligence-r2/periodic-reporting-console-measure.js` (raw view on GitHub), press Enter. It is a passive recorder: it never calls the server, never reads your token and never presses a button. `PRM.help()` lists the commands.
3. Footer check value: in a second line, `PRM.footerNow()` prints the current time in the footer's format.

## A. Daily, Weekly, Monthly (screen, PDF, PNG)
For each kind: choose it, press Generate once, wait for the report.
1. `PRM.mark()`, then press **Share infographic** (save the PNG) and **Download PDF**, then `PRM.exportCheck()` must print PASS (no report request caused by exporting).
2. Screen vs PDF vs PNG, same figures on all three: sales value, previous period and change, unmapped sales (₹ and share), active batches by stage (Not initiated, WIP, FG bulk, Bottled, Mixed) with the same colours, requirement exceptions, "Indirect materials priority not established", "Consumables stock is stale: last recorded 12 Dec 2026", finance balances.
3. No sentence says packing-material priority is "not established" or that exceptions have "no recorded mandatory requirement basis"; a partly observed sales period says how many days were observed and is never called complete.
4. Footer of PDF and PNG: `Exported by: <your verified e-mail> | <date, time IST>`; the time is within a minute of `PRM.footerNow()` taken at export (it is the export time, not the report time). No technical text; the PDF page number is separate.

## B. Stage colours and grey-scale
Print or view the PDF in black and white: the five stages (Planned, Not initiated, WIP, FG bulk, Bottled) are distinguishable by lightness and match the PNG and the screen.

## C. November 2026 Manufacturing Inventory statement
1. Choose Manufacturing Statement, month November 2026, all three stages, Generate.
2. `PRM.statementFacts()` prints the facts to check against the benchmark: headers `No. | Stage | Product | Batch No. | Status | Quantity | UOM | Rate (₹) | Value (₹) | Remarks`; `serialsContinuous: true`; 149 detail rows (88 work in process, 50 finished bulk, 11 bottled); WIP subtotals ₹4,14,267.26 (25 fully valued) and ₹2,90,750.22 (18 partly valued) shown separately from the FG and bottled totals; no combined grand total; unavailable figures blank (never 0); status wording only "Issued cost", "Partial cost", "Cost unavailable" (and the established stock status for FG and bottled). These counts are the agreed benchmark; if production data differ, record the differences rather than treating them as defects.
3. Spot-check inline WIP: Quantity, UOM, Rate and Value on a fully valued row; a partly valued row; a no-evidence row (blank). Long product names wrap without hiding columns.
4. Download PDF (A4 landscape): header repeated on each page, stage on every row, right-aligned numbers, centred cells, exporter footer on every page. Download CSV: same rows, machine-readable numbers (no ₹ or commas), exporter line. PDF and CSV row for row identical to the screen. Confirm `PRM.mark()` / `PRM.exportCheck()` PASS for both. There is no statement PNG.

## D. Request states
1. While a report is generating, the page shows the loading state, the controls are locked and a second click does nothing.
2. Busy: this appears in the overlap runs (section F); the message is "Another report is being generated. Please try again shortly.", your selections and any earlier report stay, and nothing retries by itself.

## E. PEQ and exporter identity
1. Open Production Execution Queue (current month): rows with blocked/receiving/review statuses render with their tooltip (the #667 fix is in the preview).
2. The exporter shown in every footer is your own verified e-mail (decision for this release).

## F. Performance matrix: 24 sequential and 8 controlled overlap
Tables, expected results and stop rules: `PERIODIC_REPORTING_PERFORMANCE_MATRIX_PROCEDURE_20261221.md`. With the helper:
- Sequential: `PRM.next()` tells you the run; for a "fresh" run reload the page, paste the helper again, press Generate; for a "repeat" press Generate again. Two minutes between runs. Order D-F1..4, D-R1..4, W-F1..4, W-R1..4, M-F1..4, M-R1..4 (the helper labels them in that order).
- Overlap: `PRM.overlap('O1')`, press Generate for A, then B within about two seconds (second tab or second account where the table says so; run the helper in each tab you use), wait for A to finish, then press **Try again** once on B (recovery). `PRM.overlapEnd()`, wait five minutes, next pair.
- **STOP** is automatic: on a 5xx, a network failure/timeout or any request reaching 30 s the helper prints STOP and disables the Generate buttons. Do not continue; send the table.
- At any time `PRM.table()` shows the results (status, ms, render time, busy), `PRM.verdict()` the summary and `PRM.copy()` puts the CSV on the clipboard for you to paste back. Targets: under 20 s per run; busy answer in well under one second; one computation at a time.
- Database-side checks stay with the engineer (read-only): baseline health before, no restart, no advisory lock (class 641221) left after each pair.

## G. Decision
Accept, or list the failing step. PR #659 is merged only after your explicit acceptance; no Electron release; issue #641 stays open; separately tracked obligations remain open. The `user_staff_map` finding is a separate security-review item (`SECURITY_REVIEW_USER_STAFF_MAP_20261221.md`).
