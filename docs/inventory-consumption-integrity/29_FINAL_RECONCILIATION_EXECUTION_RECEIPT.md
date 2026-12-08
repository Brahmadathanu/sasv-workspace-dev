# 29 — Reconciliation execution receipt, 8 December 2026

**Formal progress 10/14.** Milestones 07, 10, 13 and 14 remain open. This draft adds reproducible workbook processing, a digest-bound voucher diagnostic and an isolated book-stock/MOS gate. Production material decisions, Journal replay, complete ledger certification and planner execution cutover remain pending.

## A. Owner material decisions and qualification

The [decision register](receipts/POST_C1_OWNER_MATERIAL_DECISIONS.csv) covers all 36 identities and 47 source lines. It captures 19 historical PM masters, three separate RM masters, twelve outside-inventory-demand dispositions and two existing-item mappings. The exact registered carton label is `Cartons [Corrugated 450l 5 Ply]`, with a lowercase letter l. Live readback confirmed item 529 is Kurunthotti (D) in Kg, and item 852 is Sandal FS (Srilakshmi Perfumers) in L. Their historical lines 194823 and 36854 are unmapped and use Kg. No archived base-unit or Kg-to-L relationship for the Sandal source was established.

Production applied **0 masters, 0 aliases, 0 dispositions and 0 replay corrections**. The decision register records approved intent. Master creation and audited replay remain open. The existing scope taxonomy has a finished-goods disposition, which supplies no general disposition for owner-confirmed non-stock RM sources. Introduce a governed non-stock disposition and preserve its exact source line and master fingerprints. The historical PM identities must remain outside current procurement eligibility until separately established. The live baseline and observed end state were **1,396 / 74 / 72 qualified out of 2,620** at 3/6/12 months, with zero measured change.

## B. Journal recovery

The June stock item register shows 19 inward Journal rows on 8 June, 224,490 Kg and 1,430,755.25 of reported inward value. The day also shows 20 issue rows and 23,650 Kg outward. Net movement is 200,840 Kg. The next movement is 35,600 Kg outward across 24 lines on 11 June. Net through 12 June is 165,240 Kg. All six issue dates agree with canonical line counts and quantities, for 72 lines and 105,000 Kg total. June net and register closing are both 119,490 Kg. These reproduce the supplied boundaries numerically. The workbook supplies party descriptions but no godown column, voucher GUID or contra ledger details.

The 8 June canonical receipt is complete on parser v1.1. It saw 336 vouchers, 211 with inventory and 1,660 parsed lines, including 1,506 evidence-only lines. Source size was 39,031,889 bytes and SHA-256 was `0e726898165932b4f043d6b93ef6e0da4903ab7f0f381a7cf3674a8f4cf0826d`. The canonical movement and unmapped evidence queries returned zero exact Journal voucher-type rows. The retained storage index returned no Voucher Register XML for the date. The canonical worker requests Voucher Register without a voucher-type whitelist and only parses supported inventory containers immediately under a voucher. Extraction omission, nested inventory and downstream admission remain distinct possibilities until the source bytes are inspected.

The [archive audit](../../tools/tally-agent-canonical/scripts/journal_source_audit.py) verifies the archived XML digest against the extraction receipt and checks voucher numbers, parsed item quantities and the XML paths of inventory containers. It is read-only. Use the original 8 June file from the worker host or the authorised Tally route. A re-extraction with different bytes needs a separate extraction receipt and comparison. Positive Journal direction alone is insufficient to classify receipt, conversion, migration, adjustment or a financial counterpart. No stock posting or balancing adjustment was made. Accepted May zero, June 105,000 Kg and 3/6/12-month Fire Wood averages 38,483.333 / 48,525 / 36,871.083 Kg remain the consumption evidence.

## C. Opening and closing evidence

| Workbook company | Displayed period | Item rows | Rows with at least one quantity | Arithmetic exceptions |
| --- | --- | ---: | ---: | ---: |
| SASV 2024-2025 | 1 Apr 2024 to 31 Mar 2025 | 4,608 | 3,486 | 0 |
| SASV 2025-2026 | 1 Apr 2024 to 31 Mar 2026 | 4,729 | 3,361 | 0 |
| SASV 2026-2027 | 1 Apr 2024 to 8 Dec 2026 | 4,808 | 3,257 | 0 |

The 14,145 item rows exclude one Grand Total per report. Including those three report totals gives 14,148 rows. The same organization header and distinct fiscal company labels appear on the three company-wide exports. The carry-forward test finds 2,184 numeric exact-name matches and 2,401 blank/blank pairs at the first boundary. At the second it finds 2,211 matches and 2,504 blank/blank pairs. This supports FY-company openings despite the extended printed headings. The first boundary has one exact-name discrepancy, RM - Aaragvadhadi Choornam, blank closing to 4.5 opening. There are 22 preceding-only and 143 following-only names at the first boundary, and 14 preceding-only and 93 following-only at the second. Seven departures and arrivals each carry nonzero quantities at the first boundary, and two each at the second. These include possible renames such as the 5 x 6 Inch PP Cover/Pouch pair. A matching quantity establishes a review candidate. Exact identity, rename, current use and base UOM require separate corroboration.

Workbook Fire Wood openings and closings are 87,565 → 204,724 → 13 → 65,280 in the three company reports. Through the first fiscal year, canonical posted inward was absent and posted outward was 637,151 versus Tally 754,500 inward and 637,341 outward. Through the second, canonical posted inward was absent, outward was 501,641, and 16 rows were withheld on the Fire Wood source name. Tally inward was 296,930 and outward was 501,641. For the current FY, canonical through 7 December shows 8,537 posted inward, 304,850 posted outward and 11 withheld rows. The workbook closes on 8 December. Treat the day difference as an unresolved cutoff discrepancy and obtain an evidenced 8 December movement delta or an equivalent 7 December report before comparison. The missing historical inward quantities do not identify a single voucher type.

The [normalizer](../../tools/tally-agent-canonical/scripts/stock_summary_evidence.py) produces row-addressed JSON keyed by source SHA-256. It preserves null units, blank cells, original headings and exact-name exceptions. Workbook originals were read only. The local normalization is complete. Governed durable ingestion and a full eligible-item comparison against canonical postings remain open. No item was certified for book stock or physical stock.

| Source | SHA-256 |
| --- | --- |
| stock-summary-2024-2025.xlsx | `c56e3b74f3f295660f49fb1baee393b1b7100d70c5f0546aab4a839c44bbb132` |
| stock-summary-2025-2026.xlsx | `370a1c570198259aac547a9100a90c9b7bff843979139ff3a26d425ce42b9934` |
| stock-summary-2026-2027.xlsx | `5eaa996ae179064aa9acc6219b80bec75a257ed76a362a22e2c703778824899c` |
| SASV_Fire_Wood_June_2026.xlsx | `81762f466317b2f810039ee5c7a11f10b76c980e74b328698dca9904f257dc5c` |

## D. Isolated planner and MOS evidence

The [book-stock shadow gate](prepared/c2-book-stock-shadow.mjs) requires documented quantity precision, matching item/company/UOM/scope/cutoff, explicit evidence identifiers, complete coverage and separate inward and outward parity. It withholds MOS for an unqualified rate, preserves verified zero demand and returns neutral priority 50 when MOS is unavailable. The caller supplies the scope, cutoff and evidence validation. The test covers offsetting movement errors, unresolved stock and wrong rate units. Its output certifies a book balance only.

The existing S4, S5, JIT and CCF shadow HTTP contract tests passed. Their production execution and apply paths still require isolated migration and end-to-end tests for MRP preservation, commitments, MOQ, duplicate guards, approved quantities and frozen historical evidence. The existing browser test loaded Playwright after dependency setup, then Chromium aborted navigation to the local fixture on both attempts. Canonical agent tests passed with 38 successes and two skips. The shadow MOS and existing inventory consumer/session suite passed ten tests. No production calculation or retirement rollback was required. Reverting the draft commit removes the isolated code without a database rollback.

The audited legacy candidate is `PARSE_CONSUMABLES_MONTHLY` with `parse_item_monthly_consumption.py`. The live job search returned no retained matching execution. The current installed path and configuration on the Tally worker host remain unverified. Shared writers and readers remain active.

## E. Live operating evidence and readiness

Live scope coverage through 7 December was 365/365, 365/365, and 251/251 respectively. Each company reported zero failed coverage days, unavailable days and pending jobs. The live integrity view returned zero rows and canonical keys had zero duplicates and the projection queue had zero dirty months. The stale demand disposition query also returned zero. The 05:45 IST run on 8 December failed its recent-probe gate, the subsequent bounded retrospective slots succeeded, hourly recovery checks succeeded and the PWA entry point returned HTTP 200. This snapshot does not constitute the full seven-day observation.

C2 remains pending the retained voucher XML and worker configuration, same-cutoff book reconciliation with UOM and scope evidence, audited replay and isolated planner writer verification. Owner action is needed only if the existing route cannot provide the worker-host voucher archive and separately evidenced base units or cutoff. C2 publication and Approval D retirement require separate explicit approval after evidence and acceptance. No new material identity decision is requested.
