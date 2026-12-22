# Periodic Reporting: operational acceptance receipt for PR #659 (22 Dec 2026)

Executed by Claude through browser automation in the owner's signed-in session (built-in browser, preview `https://deploy-preview-659--sasv-utilities-hub.netlify.app`), 22 Dec 2026, about 09:55 to 11:25 IST. No credentials were entered or read by Claude; the owner signed in. No production data was modified (report generation is read-only; database checks were read-only `SELECT`s). PR #659 is **not merged**; no Electron release.

**Verdict: not accepted as-is.** The performance and concurrency evidence is strong, but one acceptance criterion fails (finding F1), the 20 s target is not met in every run (F2), and three overlap pairs could not be run (F4). The merge decision stays with the owner.

## 1. Head and deployment
| Item | Observed |
| --- | --- |
| PR head | `71458186dd3889487368dba29712ec21a6031d06` (`claude/zealous-johnson-z0vbqk`), open |
| Hosted checks on that head | `reporting`, `client`, `integrated-pec`, `wp10-offline`, `isolated (16)`, `isolated (17)` and the Netlify header/redirect/deploy-preview checks all SUCCESS; "Pages changed" NEUTRAL |
| Preview | Netlify comment names the same commit; served `executive-mis-dashboard.js?...&pr=20261221-pr25` (the expected cache token) |
| Stale text in the repo | `PERIODIC_REPORTING_FINAL_CLIENT_RECEIPT_20261221.md` section 8 still names head `b4d9d6ee`; corrected in this change |

## 2. Reports and exports (daily, weekly, monthly)
PDF bytes and the PNG's source markup were captured inside the page (the browser sandbox did not allow writing files out), parsed, and compared with the on-screen document. Each export made **zero** report requests (`PRM.exportCheck` equivalent: request count unchanged).

| Check | Daily (21 Dec) | Weekly (14 to 20 Dec) | Monthly (Nov 2026) |
| --- | --- | --- | --- |
| PDF pages | 6, A4 portrait | 9 | 9 |
| Exporter footer on every PDF page | `Exported by: <owner e-mail> \| 22 Dec 2026, 09:57 AM IST \| Page n of 6` | same, 10:05 AM IST | same, 10:07 AM IST |
| Footer time vs clock at export | same minute | same minute | same minute |
| Screen figures present in PDF | all checked (sales ₹3.72 lakh, +263.1%, 4,014 SKU units, 369 active batches, finance balances) | 56 of 61 literal; remaining 5 are format differences or dialog text (e.g. 2.7 crore = 2,69,94,931.89; 87.54 lakh = 87,53,858.78; 15.36 lakh = 15,35,735.94) | 31 of 36 literal; 87.54 reconciles as for weekly; **62.6 and 2.82 not individually traced**; 1080 and 3146 are the PNG dialog size |
| Consumables stale ("last recorded 12 Dec 2026") | present | present | present |
| Indirect materials priority "not established" | present | present | present |
| Packing-material priority "not established" | absent | absent | absent |
| Blanket "no recorded mandatory requirement basis" | absent | **PRESENT in PDF** (absent on screen and PNG) | **PRESENT in PDF** (absent on screen and PNG) |
| PNG | 1080 x 3146 px, 606 KB | 1080 x 3146, 750 KB | 1080 x 3146, 742 KB |
| PNG footer (read from the PNG's source markup) | not re-read | matches | `Exported by: <owner e-mail> \| 22 Dec 2026, 11:21 AM IST` |

Limits: the browser pane was not painting while hidden, so PNG pixels and the grey-scale check (owner section B) were **not** viewed; the PNG footer was verified from the SVG markup that is rasterised, not from pixels. Stage colours were not compared visually.

## 3. November 2026 Manufacturing Inventory statement
Generated through the same document RPC in 2.5 s. Reconciled against the benchmark in `PERIODIC_REPORTING_OWNER_ACCEPTANCE_20261221.md` section C:
- Headers `No. | Stage | Product | Batch No. | Status | Quantity | UOM | Rate (₹) | Value (₹) | Remarks`; 149 detail rows (88 work in process, 50 finished bulk, 11 bottled); serials continuous 1 to 149. **Matches the benchmark.**
- WIP subtotals ₹4,14,267.26 (25 fully valued, "Issued cost") and ₹2,90,750.22 (18 partly valued, "Partial cost"), shown separately; 45 "Cost unavailable" rows have blank value (never 0). WIP row values sum to 7,05,017.52 = the two subtotals. **Matches.**
- FG: established 10,06,932.91 + provisional 12,44,331.47 = row sum 22,51,264.38. Bottled: 147.35 + 1,10,961.91 = 1,11,109.26 against a row sum of 1,11,109.27 (0.01 rounding). "Grand Total (A+B+C)" states that no complete total is shown; no combined number.
- **CSV**: 149 of 149 rows identical to the screen on number, stage, product, batch, status, UOM and remarks; quantity, rate and value agree numerically (CSV carries unrounded source figures, no ₹ or thousands separators); exporter line present.
- **PDF**: A4 landscape, 6 pages, table header on every page, all 149 products and values present, all six subtotal figures present, exporter footer on every page, `Exported by: <owner e-mail> | 22 Dec 2026, 11:20 AM IST`.
- Exports made zero extra requests. No statement PNG exists (as designed).
- PEQ (owner section E): Production Execution Queue renders PM Blocked, RM Blocked, Evidence review and All Batches with tooltips (about 50 titled elements), no script errors; "RM Receiving" currently has no rows.

## 4. Sequential matrix (24 + 1 extra) and overlap pairs
Raw rows: `periodic-reporting-client-evidence/PR659_SEQUENTIAL_MATRIX_20261222.csv` and `PR659_OVERLAP_PAIRS_20261222.csv`. Times are the browser's measured request-to-response time for `ei_periodic_report_document_v1` (all HTTP 200).

| Kind | Fresh x4 (ms) | Repeat x4 (ms) | Min / max (ms) |
| --- | --- | --- | --- |
| Daily | 13313, 14705, 11495, 11026 (+ 12810 extra) | 11228, 16704, 18731, 11342 | 11026 / 18731 |
| Weekly | 12738, 12836, 22557, 12659 | 21344, 13106, 18631, 12990 | 12659 / 22557 |
| Monthly | 16518, 16280, 16814, 15450 | 15040, 17931, 16127, 16189 | 15040 / 17931 |

- 25 of 25 successful, none near the 30 s ceiling (worst 22.6 s). **Over the 20 s target: W-F3 (22.6 s), W-R1 (21.3 s) and an overlap recovery (O2, 24.0 s)**; the render-to-screen time of M-F2 was 20.1 s. The target is therefore **not demonstrated for every run**.
- Response size 10.1 MB (daily), 10.9 MB (weekly), 11.9 MB (monthly) per report.
- Overlap (one account, two tabs): O1, O2, O3, O4, O7 each produced exactly one computation; the other request was refused with HTTP 409 `REPORT_GENERATION_BUSY` in 109, 296, 299, 82 and 197 ms, showed "Another report is being generated. Please try again shortly." with a manual Try again button, nothing retried by itself, and one manual Try again after the first finished succeeded (10.9, 24.0, 15.6, 15.3 and 17.0 s). Cross-kind (O3, O4) and statement-versus-report (O7) paths share the same gate. In O2, O3 and O7 the request that reached the server first was the second one clicked, so roles are swapped against the plan (still one winner, one fast refusal). Advisory lock class 641221 was observed held during a computation (O1, O2, O3) and was absent after every pair.
- **Not run:** O5, O6 (two separate authorised accounts) and O8 (restricted reader): no second account is available to this session and none was impersonated.

## 5. Database safety (read-only)
Baseline 22 Dec 04:26 UTC: postmaster started 21 Dec 06:32 UTC (uptime 21 h 54 min), 0 active sessions, 0 advisory locks, cumulative temp files 1,323 / 7.28 GB. After the last pair (05:50 UTC): same postmaster start time (**no restart**), 0 active sessions, 0 locks of class 641221, 2,037 temp files / 12.2 GB, so about 714 files and 4.9 GB of temporary-file spill across about 40 report computations (roughly 120 MB per computation, consistent with the known 150 MB monthly temp-disk item); cache hit ratio 99.6 %. Checks were taken before the matrix, after about every six runs, after each overlap pair and at the end. No timeout, restart or health deterioration occurred, so the stop rule never applied on server evidence.

## 6. Findings and discrepancies
- **F1 (acceptance criterion failed): the weekly and monthly PDFs state "no recorded mandatory requirement basis"** ("10 batches have a material requirement exception: no recorded mandatory requirement basis (raw material 2, packing material 10, both 2) ... These are record gaps"). The owner procedure (section A3) says no sentence may say this. Screen and PNG do not contain it. Cause: `requirementExceptionNote` in `public/shared/js/periodic-reporting-evidence.js` (line 228) falls back to the older sentence whenever the deployed requirement-exception contract is not `established`, which is the state of the live data while material evidence is stale/refreshing; the PDF reaches that branch and the other surfaces do not. The fixture test passes because its fixtures are in the established state. Needs an owner-reviewed fix (the file is branch-pinned in the protected-scope guard); not changed here.
- **F2:** 20 s target not met in 3 of 33 successful report computations; ceiling never reached.
- **F3 (observation):** the material-evidence section of the same period flips between "available" and "not available, a refresh is queued" across runs (e.g. weekly 10:04 versus 10:11) because a live refresh is queued; all other differences found between two weekly runs were that section only. Not a client defect, but it is the trigger for F1.
- **F4:** O5, O6, O8 not run (accounts).
- **F5 (procedure deviations, all disclosed):** the helper was re-implemented in behaviour-equivalent form rather than pasted verbatim (it additionally persists results across reloads and routes timers through a Web Worker, because the hidden browser pane throttled timers); one observation was aborted by my own page reload 398 ms in (client abort, not a server timeout) and is excluded; labels of two runs were corrected after helper mislabelling (D-R1, D-F3); spacing between runs was under two minutes in two places (D-F3 about 118 s after the previous run's start, M-R1 about 63 s after M-F2 ended) and O4 started 4 min 50 s after O3; one extra fresh daily load (D-X1) was added so that the last three daily repeats followed a fresh load; the three role swaps noted in section 4.
- **F6:** `PERIODIC_REPORTING_FINAL_CLIENT_RECEIPT_20261221.md` named a stale head (fixed).
- Not covered: PNG pixels, grey-scale view, phone acceptance, the request-state lock while generating (fixture-proven only), and the live statement export on production (this was the preview).

## 7. Still open
Issue #641 remains open; the PR is unmerged awaiting the owner's decision; separately tracked items (consumables ETL, December month-end capture on 1 Jan 2027, `user_staff_map` security review, DB stability) are unchanged.
