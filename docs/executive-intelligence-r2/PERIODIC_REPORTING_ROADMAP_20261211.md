# Executive Intelligence — periodic reporting and management communication
Owner-directed backlog, 11 December 2026. Separate extension after Supply Batch Plan WIP chronology correction; do not reopen accepted EI R8 or mix migrations. Continue previously recorded source-certification backlog; investigate omitted reporting requirements and dependencies before engineering.

## Deliverables
- Daily Management Brief: previous day, preferably next morning after source readiness; 1–2 mobile-readable pages.
- Weekly Management Review: Saturday evening or Monday morning, subject to completed period and ETL readiness; proposed 3–5 pages.
- Monthly Executive Performance Report: after month-end reconciliation/costing verification; proposed 6–10 pages.
- Separate monthly consolidated WIP statement for finance/email/bank, preserving prescribed columns and valuation stages.
Timing and page counts are proposals, not approved schedules. No automatic external sending until recipients, access, cutoffs and owner approval are confirmed.

## Coverage and design
Use canonical existing EI and operational contracts, not duplicate calculations. Sales, collections/receivables, payables, manufacturing, filling/packing, plan attainment, WIP, materials and FG, procurement, valuation, costing/profitability where qualified, and management alerts. Daily emphasis on exceptions and actionable changes; weekly trends and priorities; monthly comparisons, financial-year results and reconciled finance details. Audit missing source coverage, periods, zero vs unavailable, comparability, stale data, and access restrictions. Reuse common report data snapshot with IST period boundaries, source watermark, generation timestamp, report ID, reconciliation and publication state. Never certify preliminary values as month-end final. Investigate gaps in accepted EI including historical Sales identity and coverage, sparse FG stock, projection refresh, finance and PM provenance. 
WhatsApp: mobile-readable portrait PNG executive summary plus detailed printable A4 PDF when useful; concise caption, restrained charts, prominent figures, short actionable text, no decorative noise. Email: finance/bank statement PDF plus spreadsheet if needed. No vendor/customer-sensitive details in broad group without audience review. Prototype with real qualified data and owner approval before finalizing visual design. No new paid infrastructure without approval.

## Existing WIP source — read-only inspection
Workbook: https://docs.google.com/spreadsheets/d/1LNwoVEkfT1JCbiTS_G3bpw0ObbjCaplTr2_GhEqOjeo/edit
Tabs: RM RATES; PRODUCT PRICE AT DIFFERENT STAGES; WIP MEDICINES; FG AND BOTTLED STOCK; SIDDHA WIP; MONTHLY CONSOLIDATED WIP REPORT; Sheet7.
Prescribed output: SN, ITEM, UOM, then QTY/RATE/VALUE for WITHOUT PACKING (FG BULK & BOTTLED STOCK), PROCESSING FINAL STAGE (WIP ITEMS WITH NO RM ISSUE PENDING), WORK IN PROCESS (WIP ITEMS WITH RM ISSUE PENDING), TOTAL VALUE. Preserve categories, units, stage-specific rates and item-level reconciliation; no change in valuation policy without finance/owner acceptance. Currently displayed DEC 2026 total INR 12,631,398.21; stage totals 8,227,642.43 / 3,731,255.43 / 672,500.34, displayed rounded sum differs by INR 0.01; inspect underlying numeric precision. Not certified month-end, no workbook edits. WIP MEDICINES diagnostic column O visible #VALUE! errors; trace formulas and actual impact, do not assume final report invalid. Audit pending RM deduction, stage rates and costing basis, Siddha WIP classification, FG bulk/bottled conversion, UOM and identity, no double-counting, source lineage, period cutoff, rounding and month-end reconciliation. Professional bank layout with repeated headers, totals, page numbers, statement date, authorized sign-off as required. Keep bank report distinct from management infographic. Preserve original workbook until replacement parity and owner acceptance.

## Sequence
1. Complete existing WIP chronology server and client workflow first.
2. Audit EI coverage and workbook formula/source lineage; map metrics and finance policy, identify necessary server changes.
3. Server-first canonical snapshot/report contracts and permissions, migration/rollback, regression and reconciliation; owner activation gate.
4. Prototype daily/weekly/monthly and bank statement outputs with genuine data; owner accepts formats, cadence and audience.
5. One consolidated Claude client package (generation, preview, export, report history/approval, responsive UI) after server acceptance.
6. Controlled scheduling, readiness and failure handling, idempotency, audit trail, no duplicate dispatch; test generation before external delivery; approved recipients only. PWA acceptance and documentation closure.
No report scheduling, database changes, email, WhatsApp dispatch or source workbook edits authorized by this documentation commit.
