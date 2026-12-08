# 30 — Production reconciliation execution receipt

This continues [receipt 29](29_FINAL_RECONCILIATION_EXECUTION_RECEIPT.md) at commit `984350b`. Receipt 29 preserves all eight workbook fingerprints and evidence references. Formal tracker stays **10/14** pending closure of the existing open milestones. Material reconciliation and opening ingestion have been executed.

## Production mutations and readback

- Created **three RM masters** and **19 inactive historical PM masters**. Mapped **24 exact Tally aliases** across those masters and the two approved existing items, Kurunthotti (D) 529 and Sandal FS 852. No existing master was deactivated. The historical PM masters are available for history, while active-item procurement filters exclude them.
- Re-derived **139 retained movements** through `inv_movement_resolve_line`, holding the canonical per-company/day advisory locks and recording before and after derived fields against each unchanged source hash in `inv_movement_derivation_receipt`. All 139 resolved to one of 24 targets. The two Sandal lines are mapped to item 852 and remain `NO_CONVERSION` with null normalized quantities.
- Applied **34 line-bound NON_STOCK dispositions** across all twelve excluded source identities. The decisions use the current source line fingerprint and v2 master fingerprint. These rows retain their original stock and voucher evidence and cease to apply a replenishment demand hold to unrelated items.
- The first readback flagged **26 superseded category dispositions** after exact mapping. The follow-up migration preserved the previous disposition JSON in the fingerprint audit and superseded each category with its already-resolved item, without changing voucher source data. The live integrity exception view subsequently returned zero rows.
- Ran the existing month projection refresh. It published **87,186 rows** at revision **201** in a full rebuild. After the follow-up disposition migration, scheduled refresh cleared the dirty-month queue.

| Qualified rate population | Items | 3 months | 6 months | 12 months |
| --- | ---: | ---: | ---: | ---: |
| Before on the pre-existing population | 2,620 | 1,396 | 74 | 72 |
| After on the same population | 2,620 | 2,542 | 2,525 | 2,477 |
| Net gain on the same population | | **1,146** | **2,451** | **2,405** |
| New RM masters | 3 | 3 | 3 | 3 |
| Historical PM masters, analytical only | 19 | 19 | 19 | 19 |
| After across all analytical rows | 2,642 | **2,564** | **2,547** | **2,499** |

These counts measure qualified rates, including verified-zero rates. They are not a count of active procurement candidates.

| Applied migration | Live version |
| --- | --- |
| Append-only opening source and row evidence | `20261208164712` |
| Owner material decisions and audited movement replay | `20261208165058` |
| Supersede resolved material-category dispositions | `20261208165632` |

Database migration history and read-only invariants verified the applied versions, the 22 new masters, 24 mapped aliases, 139 audited derivations, 34 non-stock dispositions and 26 supersession receipts. A production correction, if needed, must be a new audited forward change using the derivation receipts and prior scope JSON. Retain the opening evidence and historical master references. The isolated planner code can be reverted separately from production data.

## Opening evidence

Inserted three immutable source pairs and **14,145 rows** into `app_private.sasv_opening_evidence_source` and `app_private.sasv_opening_evidence`. The schema enforces private access and retains alternate evidence without editing a prior receipt. Each row carries source hashes, row coordinates, exact Tally identity, source UOM and both opening cells. The parent binds company, fiscal date, report cutoff and company-wide scope. The load is repeatable in batches and exact row keys prevent duplicates.

| Company | Ingested | Corroborated | Corroborated blank | Explicit zero | Held name differences |
| --- | ---: | ---: | ---: | ---: | ---: |
| SASV 2024-2025 | 4,608 | 4,608 | 2,364 | 0 | 0 |
| SASV 2025-2026 | 4,729 | 4,726 | 2,537 | 0 | 3 |
| SASV 2026-2027 | 4,808 | 4,800 | 2,595 | 0 | 8 |

The [isolated C2 opening input](prepared/SASV_C2_BOOK_OPENING_INPUT.sql) read back **4,223** explicit opening rows with one canonical identity and a matching base UOM. It reports the remaining rows by item and cause, including 8,090 identity reviews, 1,736 blank openings, 61 base-unit reviews, 24 overlapping source identities and 11 source-name reviews. This is an opening gate. Closing parity, location coverage and stock-affecting exceptions still gate book stock and MOS. No physical count was certified.

## Journal recovery and cutoff

The authorised `FETCH_XML` census job `aac7004e-1184-4eb0-97a5-c0ca2b6074fa` completed under run key `receipt30-journal-census-20261208`. The distinct successful receipt reports SHA-256 `27396518b7d3fcb3aa70a48fb3d44b905962764591098fb8db873fbf6abbd492`. Receipt 1181 names worker ASUS-PN41 and parser v1.1. It returned 336 vouchers, 211 with inventory and 1,660 lines, matching the original receipt counts. None of the 23 parsed type/mode/direction combinations is an exact Journal type. The current canonical tables also have no exact Journal voucher-type lines across the three FYs. These observations establish the omission at or before canonical admission. They do not distinguish Tally export structure from parser admission and do not characterise the missing quantities for other items.

The retained storage lookup found no original Voucher Register XML for that date. The census route returns aggregate parser results and a digest. Retrieving the raw original or fresh XML and voucher accounting counterparts requires access to the authorised Tally worker host or its secured file export. The owner-supplied daily register remains the evidence for the 19 inwards and 224,490 Kg. No Journal movements or adjustments were inserted.

The latest complete canonical extraction observed was **7 December**, with **251/251** current-FY expected dates, zero failed dates, zero unavailable dates and no pending movement jobs. The **8 December** scheduled evidence was unavailable for a same-cutoff comparison. Live checks observed zero duplicate canonical keys and zero remaining integrity exceptions after supersession. Probe, retrospective, hourly recovery and projection cron observations continue. Full seven-day acceptance is pending.

## Isolated planner execution

The repository contains actual PostgreSQL planner and writer paths in the `inv_planner_isolated` schema, with no execute grants to application roles. They use the existing writer contracts in a disposable fixture database. JIT preserves the current MRP-led calculator and overlays only its canonical comparison. S4 and CCF gate consumption calculations on all twelve valid completed months. S5 routes to the isolated S4/JIT calculators and admits qualified canonical history for its own JIT consumption-only and IND branches. Withheld history remains null. Open indent commitments, MOQ and source gates remain in the calculation. CCF keeps the audited manual-delta writer and its locked draft check.

The PGlite PostgreSQL fixture ran the actual JIT and S4 generators, S5 review/signature and generator, and CCF apply code. It exercised independent MRP, a separate IND operational plan, commitment netting, MOQ, duplicate prevention, frozen evidence, stale signature and floor rejection, withheld rates, verified zero, and protection of active PRs. This is fixture execution evidence. Full production-data parity is pending. No planning route, writer or C2 publication was switched.

Reproduce from the repository root with the [fixture runner](prepared/run-isolated-planner-fixtures.mjs) and PGlite 0.3.15. Set `SASV_TEST_PGLITE_MODULE` to the PGlite module file URL if installed outside the checkout. The Python agent suite passed 41 tests with two skips. The focused JavaScript C2 and JIT contract suite passed nine tests.

## Remaining indispensable dependencies

The raw 8 June worker XML and accounting counterparts are needed for the Journal correction and broader omission census. The scheduled 8 December extraction is needed for the workbook cutoff comparison. Sandal still needs an evidenced item-specific conversion if its historical quantities are to qualify. The remaining book-stock checks and production-equivalent planner parity are required before C2 publication, and the full monitoring period and installed legacy writer verification are required before retirement. Publication and retirement require separate explicit approval. The 36 approved identity decisions require no further owner decision.
