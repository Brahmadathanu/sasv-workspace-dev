# Periodic Reporting — final client implementation (PR #659), 21 Dec 2026

Status: implemented on the PR #659 branch `claude/zealous-johnson-z0vbqk`; **not merged**. Issue #641 stays open. No Electron release. No migration, RPC, database function, canonical data, cron or setting was touched. Cache token: `20261221-pr25`.

## 1. What changed (client only)
- **Manufacturing inventory statement.** Ten columns (No. | Stage | Product | Batch No. | Status | Quantity | UOM | Rate | Value | Remarks). Stage on every row, continuous serials on detail rows only, deterministic stage/product/batch order, numeric cells right-aligned, cells vertically centred, detail rows regular weight, header repeated on A4 landscape pages. The WIP annexure is removed; WIP shows inline from `incurred_material` (`batch_quantity`, `batch_uom`, `rate_per_batch_unit`, `value`). Status wording: Issued cost / Partial cost / Cost unavailable. Unavailable figures are blank. WIP subtotals are separate from FG and bottled totals; there is no combined grand total. Exact decimals and Indian grouping are preserved. Short accounting notes.
- **Export footer** (PDF, PNG, CSV): `Exported by: <verified signed-in user> | <export time, IST>`. The name comes from `auth.getUser()` at export time (display name, else verified e-mail, only for the expected user); otherwise "name not verified". Nothing is hardcoded. Technical footer text is removed; page numbers are separate.
- **Management reports.** Requirement-exception categories and the packing-material priority sentence no longer contradict the evidence; sales evidence states observed-day coverage and never calls a partial period complete; stale-source warnings appear on every variant. One shared stage palette (`STAGE_HEX` in the model) is used by screen, infographic/PNG and PDF, with grey-scale lightness steps of at least 20.
- **One payload.** All exports use the displayed document; export never re-reads the server. Statement PDF and CSV come from the same payload. CSV numerics are machine-readable. No statement PNG.
- **Request lifecycle.** One in-flight generation, locked controls while loading, stale-response protection. HTTP 409 `REPORT_GENERATION_BUSY` reads "Another report is being generated. Please try again shortly." with a manual "Try again" only (no polling, no auto-retry); selections and any previously valid report are kept. Busy, permission, invalid input, timeout, network and unexpected are distinct; raw database text is never shown; `WITHHELD` and `NOT_APPLICABLE` are not failures. The permission-restricted preview reads sections one at a time and stops on busy/timeout.

## 2. Tests (fixture evidence only)
- Client suite: 216 + 7 new (`final-lifecycle.test.mjs`) pass locally; November benchmark fixture (`november-benchmark.mjs`, 4 tests) reconciles 149 rows (88 WIP / 50 FG bulk / 11 bottled), established ₹10,07,080.27, provisional ₹13,55,293.38, 14 unavailable, 25 fully valued WIP ₹4,14,267.26, 18 partly valued ₹2,90,750.22, 37 no issue evidence, 8 output recorded, 20 post-cutoff lines excluded, 88/88 batch quantities (62 Kg, 18 Nos, 8 L), 43 rates, ₹7,05,017.48 reported separately.
- Guard suites (`wp10-g2-safeguards`, `mis-g7-reporting`): 262/262 locally. Protected-file pins re-registered for 35 exact blobs in `EI_PERIODIC_C1_BLOBS` (branch-scoped, no wildcard).
- The November figures above are **synthetic fixture** reconciliation, not production evidence.

## 3. Owner-assisted performance matrix (not run by Claude)
Needs a real signed-in owner/issuer session; Claude must not impersonate it. Proposed composition (the server receipt names "24 + 8" without a table, so confirm before running): **24 sequential** = daily, weekly and monthly, 8 runs each across distinct closed periods, one at a time; **8 controlled overlap** = two sessions pressing Generate within one second, expecting one 200 and one immediate 409 (the 409 must show the friendly message, with no automatic retry). Rules: confirm no import/month-end job is running; one Generate per run, no extra tabs; record status and total time from the network panel; target under 20 s; **stop at the first timeout, restart or health deterioration**; do not repeat Option A. Report results in a table (run, kind, period, status, ms).

## 4. Owner acceptance checklist
1. Open the preview of PR #659 on a phone and a desktop; confirm the cache token `20261221-pr25`.
2. Generate the November 2026 manufacturing statement; compare screen, PDF and CSV; confirm ten columns, inline WIP, no annexure, blank (not zero) for unavailable.
3. Confirm the footer carries your own name and the export time in IST on PDF, PNG and CSV.
4. Generate daily, weekly, monthly; confirm stage colours match across screen, PNG and PDF, and sales completeness wording.
5. Provoke the busy state (second session) and confirm the message and manual retry.
6. Run the 24 + 8 matrix above.
7. Approve or reject merge explicitly.

## 5. Still open (tracked separately, none closed)
Consumables ETL; IND priority evidence; December month-end capture; job 85 retention; DB stability; monthly temp-disk (~150 MB); `user_presence` permission errors; the 24 + 8 matrix; production signed-in acceptance.
