# SASV Periodic Reporting — production acceptance receipt (18 Dec 2026)

## Status
**Server: DEPLOYED to production (project `qhmoqtxpeasamtlxaoak`, 18 Dec 2026 ≈16:05–16:20 UTC).** **Client PWA: NOT yet deployed** — merging PR #640 to `main` (the Netlify production path) was refused by the harness's permission classifier, so the merge awaits the owner. No Electron release. Final closure is subject to the owner's iPhone PWA acceptance.

## Server changes applied (in order)
| Version (as applied) | Name | Effect |
|---|---|---|
| 20261218160406 | ei_departmental_manufacturing_statement | adds `periodic_private.departmental_statement`, `scheduled_month_end_capture`; `render()` patched (bank close first, else departmental statement, else previous 55000) |
| 20261218160500 | ei_priority_queue_gate_evidence_contract | 6 additive evidence columns; live refresh body kept as `refresh_priority_queue_snapshot_legacy()` (ACL revoked); wrapper restores legacy ACL `postgres, authenticated, service_role` (anon/PUBLIC revoked — corrected from the candidate, which left a default ACL) |
| cron jobid 80 `ei_periodic_month_end_capture` | `31,36,41 18 * * *` → `SELECT periodic_private.scheduled_month_end_capture();` | 00:01/00:06/00:11 IST, idempotent. The prepared script's command was invalid (`(timestamptz)` literal) and single-attempt; corrected before install |

Preflight immediately before: all 9 function preimages + ACLs, the evidence view, absence of new objects, jobs 36–39/44 active and idle — **passed**. Jobs 36, 37, 38, 39, 44 untouched (schedules and commands re-read after install).

## Controlled refresh (dependency order, direct calls)
| Step | Time |
|---|---|
| material status snapshots (job 44 fn) | 15.9 s |
| RM reservation (37) | 2.7 s |
| PM reservation (38) | first attempt hit the client's 60 s tool limit and was cancelled by statement timeout (no partial write); second run completed in 68.8 s (history: 15–25 s in cron; contention with my diagnostics) |
| production queue mv (36) | 13.4 s |
| **wrapped priority queue (39, new code)** | **13.8 s** (legacy-only history 4–6 s) |

## Reconciliation (after refresh)
- Independent active pipeline rows **372** = matched queue rows **356** + **16** explained absent (ABSENT_NONPOSITIVE_CANDIDATE_QTY 6, ABSENT_NO_MONTH_DEMAND_INPUT 10). Current-month queue rows 356 = mv rows 356; **356/356 carry `GATE_EVIDENCE_V1`**; historical months untouched (no evidence).
- Stage counts: BOTTLED 6, FG_BULK 47, MIXED 10, NOT_INITIATED 187, WIP 106.
- Evidence states: RM blocked 249, review 38, clear/NA 69; PM blocked 254, review 40, clear 62 (table-wide before the historical split; all current-month).
- Legacy vs evidence: no row that legacy marked blocked is evidence-clear; 6 rows legacy-OK are evidence BLOCKED/REVIEW (evidence is stricter, visible only to updated clients). Queue refresh timestamps fresh (16:15 UTC).
- Source dates: statement cutoffs are exclusive IST midnight; queue newest refresh 2026-12-18T16:15Z.

## Cron safety (item 4)
- Capture sources (`v_batch_canonical_in_process_keyed` → `daily_work_log`, ledgers, BMR tables) are **live tables**, not snapshots, so data committed before 00:00 IST is present at 00:01 IST. The only materialized dependency is the Tally FG-transfer snapshot, used for transfer-exception metadata, not quantities.
- Missed/failed capture cannot silently produce an incomplete close: a window miss raises (visible failed `cron.job_run_details`); three attempts; duplicate returns `ALREADY_CAPTURED`; one transaction (no partial row); and without a capture row WIP is `NOT_ESTABLISHED / NO_MONTH_END_CAPTURE` and no statement total is shown.
- Wrapper return values verified live: `NOT_MONTH_END`, `BEFORE_FIRST_PROSPECTIVE_PERIOD`. A live trial of the capture path was not run (writes a close row). **First production tick: today 18:31 UTC (00:01 IST, expect `NOT_MONTH_END`) — check `cron.job_run_details` for jobid 80; first real capture 1 Jan 2027 00:01 IST.**

## Authenticated production acceptance (SQL-level, authenticated role with the owner's JWT claims; HTTP/iPhone not run)
| Report | Time | Notes |
|---|---|---|
| Daily (2026-12-17) | 7.6 s | 23 sections, 10.2 MB |
| Weekly (2026-12-13) | 8.2 s | 10.8 MB |
| Monthly (2026-11-30) | **24.9 s** | 12.1 MB — under the 30 s function timeout but close; flag for monitoring |
| Departmental statement, Nov 2026, 7 stage combinations | 0.05–0.5 s each | `["WIP"]` alone → 55000 (nothing establishable); other 6 return; WIP `NOT_ESTABLISHED` everywhere (no capture before Dec 2026); no totals presented |

Valuation honesty (Nov 2026, draft costing run 158): FG_BULK 17 of 50 lines valued (32 `NO_RATE_FOR_PRODUCT_AT_CUTOFF`, 1 balance mismatch); BOTTLED 1 of 11 valued (7 no SKU rate, 3 balance mismatch). Result: **no stage or statement total is shown** — correct behaviour, but the November statement is mostly unvalued because run 158 lacks rates for most products. This is a costing-coverage gap, not altered.

## Bottled lineage (item 8)
Nine net-negative SKU/batch keys remain excluded and named in `stage_notes`; nothing modified: 328/6237/572 (−840); 439/6002/649 (−698); 959/4974/1231 (−683); 396/6259/636 (−446); 443/6031/651 (−326); 396/6111/636 (−293); 189/6396/1774 (−115); 752/4978/930 (−53); 118/6172/77 (−45). Live count confirmed `negative_recorded_keys = 9`.

## Not done / blockers
1. **Client PWA deploy** — merge of #638 (docs/scripts/migration records) and #640 blocked by the permission classifier; both hosted-CI green. Owner action: allow the merges (#638 first, then #640 after merging `main` into its branch), then verify the deployment version and cache invalidation (`20261218-pr15`).
2. Production **HTTP** acceptance with a real JWT, PDF/CSV from production data, and the iPhone checks below.
3. Monitor the 18:31 UTC first tick and the 25 s monthly report.

## iPhone acceptance checklist (after the client is deployed)
1. Open the PWA, pull to refresh; settings shows release `20261218-pr15` (or hard-reload / reopen).
2. Daily, Weekly, Monthly: each opens, infographic and PDF download work.
3. Manufacturing Inventory Statement: pick November; confirm stage selection (all three default); Generate.
4. Expect: WIP "not established" (no month-end capture yet), FG bulk and bottled shown with unvalued rows, **no total**, a note naming the nine excluded bottled keys, and a footer naming the draft costing run.
5. PDF and CSV: same rows, notes and footer as the screen; CSV opens in Numbers with numeric columns.
6. Layout: toolbar stacks (month → stages → Generate → PDF/CSV), no sideways scrolling except the table.
7. Production Execution Queue: opens; any unknown gate shows "Evidence review", never a physical shortage.
8. Wording: nothing says "stopped"/"shortage" as physical fact for planning constraints.

## Independent material reporting contract: activation HELD (performance gate failed)

Guarded migration `ei_independent_material_report_contract` (preimage guards, view optimisation, helper, constraints_v1, section_v1) was applied with an in-transaction gate (authenticated Monthly 2026-11-30 must be <= 26 s). It raised `GATE_FAIL monthly=46657 ms` and rolled back completely: production is unchanged (helper absent; section_v1 `c5592622...`, constraints_v1 `762a79bc...`, view `f0a6a21f...`, render `223ffe30...`, job 80 and jobs 36-39/44 intact).

Idle baseline Monthly without independent evidence: 20.6 s (17.6-24.9 s earlier). Independent evidence alone: about 9-15 s (view ~9 s; semijoin variant only ~5 % faster; enable_nestloop=off worse). The combined report cannot be shown to stay under the 30 s limit, so the contract is NOT retained. No timeout was raised and no semantics, permissions or sources were changed. Remaining options need an owner decision: a materialised evidence snapshot refreshed by schedule (new derived source), or serving the independent evidence as a separate on-demand section.
