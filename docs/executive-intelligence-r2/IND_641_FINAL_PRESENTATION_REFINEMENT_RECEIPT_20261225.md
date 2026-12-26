# Issue #641: final Periodic Reporting presentation refinement receipt (25 December 2026)

Client presentation only. No database change, migration, publication, merge or release. PR #682 remains draft; issue #641 remains open.

- **Release token / preview commit:** `b367883151fffbd80d4c9e935c3c088f4e92bc4e` (includes `main` as merged on 25 December, up to PR #687).
- **Preview:** https://deploy-preview-682--sasv-utilities-hub.netlify.app/shared/executive-mis-dashboard.html#periodic
- **Hosted checks:** all pass. Two jobs failed on the first run and passed unchanged on re-run: one EI test was skipped because the runner had no PostgreSQL binaries, and one readiness SQL assertion hit the refresh throttle.
- **Local tests:** periodic-reporting client suite 297 of 297. Four WP10 guard files need PostgreSQL, skip locally and passed in CI.

## What changed
- **Screen:** balanced card columns (the blank area beside Materials Inventory is gone); compact Materials card with RM, PM and IND columns, collapsible on phones; production footnotes folded; the three date scopes shown above the cards.
- **Records to complete:** summary counts, then grouped worklist (recipe and packing; stock and issue; indirect materials; queue evidence; residual bulk). Each group states the server's corrective action; long lists expand on request.
- **Infographic:** compact dashboard with a category matrix and short priority tables; qualifications stated once.
- **PDF:** date scopes and assessment time on page 1; a table of every priority material still to procure; status-by-stage and reading tables moved into Annexure A; duplicate daily-sales table removed.

## Consistency findings
| Finding | Cause | Correction |
|---|---|---|
| "Breakdown by cause is unavailable" beside exact causes in Annexure A | The server labels its current assessment `PLANNING_EVIDENCE_ONLY`; the client did not accept that label | Accepted when the evidence is current and identities reconcile |
| 24 December activity "unavailable" | The work log ended on 24 December, so the server cannot yet confirm the day as complete | Shown as "not available yet (work log recorded up to ...)", never as zero |
| Zero additional procurement beside zero stock | Open indents cover the monthly requirement | "On open indents" and "to procure" shown separately; materials with a positive quantity are listed by name |

No server defect was found.

## Measurements: same test data, before and after
Heights in pixels. "Main" is PDF pages before Annexure A.

| | Daily | Weekly | Monthly |
|---|---|---|---|
| Screen, desktop 1280 | 2016 to 1215 | 2246 to 1312 | 2246 to 1311 |
| Screen, mobile 390 | 3244 to 2421 | 3610 to 2823 | 3591 to 2787 |
| Infographic (1080 wide) | 3868 to 2678 | 4038 to 2750 | 4038 to 2750 |
| PDF pages, total | 14 to 13 | 15 to 15 | 14 to 14 |
| PDF pages, main | 7 to 5 | 8 to 7 | 7 to 6 |

Export times are unchanged (infographic about 0.35 s; PDF about 0.8 s).

## Measurements: preview with live data (no comparable "before")
| | Daily (24 Dec) | Weekly (14–20 Dec) | Monthly (Nov) |
|---|---|---|---|
| Screen card area, desktop | 1013 | 1101 | 1119 |
| Infographic (1080 wide) | 2876 | 3010 | 3072 |
| PDF pages, total | 9 | 10 | 10 |
| PDF pages, main | 7 | 8 | 8 |

## Design targets not met
- **Infographic:** about 1:2.7 to 1:2.8, not the 4:5 to 2:3 aimed for. The three priority tables and category matrix account for much of the height; reaching the target would mean removing requested content or shrinking text.
- **PDF main pages with live data:** 7, 8 and 8, against 3–4, 4–5 and 5–7. The remaining length is the retained schedules (sales, plan, materials).

## Not verified
- Records-to-complete on a phone with live data (verified on phone width with test data).
- The exports were not opened on a physical phone or through WhatsApp.

## Owner acceptance checklist
1. Daily, weekly and monthly screens on desktop and phone: no blank card areas; category details open.
2. Records to complete: each entry says what is wrong and what to do.
3. Share the infographic to WhatsApp and read it on a phone.
4. PDF: page 1 overview, the additional-procurement table, Annexure A.
5. Confirm the dates: activity period, current position, procurement month.

The P1 ETL observation (26 December) remains a separate closure gate.
