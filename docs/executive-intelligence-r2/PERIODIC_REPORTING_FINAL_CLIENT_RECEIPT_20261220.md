# Periodic Reporting — final client implementation receipt (PR #659)

Status: implementation and local regression complete; **awaiting owner approval of the exact protected-file blobs** (section 4). Nothing is registered, committed to the PR branch, pushed or deployed from this receipt. PR #659 is not merged; issue #641 stays open; no Electron release.

Server contract basis: all three server migrations are applied to production and independently reconciled (ledger `20261220144144`, `20261220144933`, `20261220151237`; see `PERIODIC_REPORTING_FINAL_SERVER_RECEIPT_20261220.md`, sections S and T). Accepted server checkpoint: PR #660 head `0df18ca9`.

## 1. Manufacturing Inventory Statement (screen, PDF, CSV from one document)

| Requirement | Result |
|---|---|
| Ten columns: No. · Stage · Product · Batch No. · Status · Quantity · UOM · Rate (₹) · Value (₹) · Remarks | Owner-approved revision of the nine-column layout |
| Continuous serial numbers across stages; subtotal and explanatory rows carry none | Screen, PDF and CSV |
| Stage repeated on every detail row | Screen, PDF and CSV |
| Subtotal directly after its stage; kept with its last detail row across a page break | PDF carry rule |
| Partial historical WIP (`AVAILABLE` / `PARTIAL` / not complete, no stage total) | Status "Partial"; quantity, rate and value blank, never zero; subtotal "Not established … not zero; not in any total"; no grand total; the observation / post-cutoff wording applies only to current captures |
| Incomplete-total reason | "work in process is a partial position, with quantity and value not established" |
| Issued raw material | Separate **Annexure 1** (screen, PDF, CSV): fully valued, partly valued, none recorded, output recorded; the server's two lower-bound subtotals shown separately and never added; excluded from every total; not residual WIP valuation |
| Refused as invalid | partial line with a quantity/estimate; partial stage with a total or marked complete; issued material in a total (row or summary); unknown state; value without a provisional class; malformed value |
| Leading-zero batch numbers, full CSV decimals | kept (`007`) |
| PDF | A4 landscape, repeated header (annexure pages use the annexure header), continuous "Page n of N"; the annexure follows the table without forcing a nearly empty page; 151-line November-sized statement = 8 pages |

## 2. Management reports (Daily, Weekly, Monthly)

- **Material priorities** (`material_priority_v1`): distinct-batch headline per kind (RM 248 of 295, PM 265 of 350 in the fixture of the 20 Dec read-back), recorded deficit versus competing demand, ranked materials with batches affected, never summed across materials. Always worded "Recorded in book stock; not a verified physical shortage". IND: "priority not established" with the server's reason; never ranked.
- **Stock records to correct** (`rm_stock_record_exceptions`) kept apart from requirement exceptions.
- **Requirement exceptions** (`requirement_exceptions`): missing recipe, missing packing basis, PM and RM categories with a plain corrective action each; "no action" categories are labelled as such; each kind's categories must equal the batches assessed or the block is refused whole.
- **Source freshness**: stale or missing sources named with their own date.
- **Activity state**: established zero reads "none recorded; source current"; unavailable reads "not available" and shows no zero (summary, detail, PDF, infographic, briefing card).
- **Unmapped sales value** disclosed on the briefing card, the infographic (PNG), the detail view and the PDF.
- Surfaces: briefing cards and infographic PNG, detail dialog, PDF. One shared reading (`priorityView`) feeds all of them. An older server (no new contracts) shows none of it and nothing breaks.

## 3. Regression evidence (local, Node 22, Chromium)

Complete client suite: `node --test scripts/periodic-reporting/client/*.test.mjs` — **209 tests, 209 pass, 0 fail** (baseline before this work: 186/186). No existing assertion was weakened; the existing statement tests were only moved by one column for "No." and strengthened where the stage now repeats.

New: `partial-wip.test.mjs` (7: partial rendering, stage/number on every row, leading zeros, annexure isolation, refusals, all seven stage selections with screen/CSV/PDF parity, earlier-contract fallback), `final-management.test.mjs` (priorities, exceptions, freshness, activity state, unmapped sales, refusal of inconsistent blocks, older server, Daily/Weekly/Monthly), `final-client-browser.test.mjs` (320, 390, 768 px: no page overflow, ten columns, numbering, annexure, priorities, stale source, unmapped sales).

Generated documents were rendered and inspected (statement PDF pages, management PDF materials pages, infographic PNG), not only the code.

## 4. Protected-file manifest (exact proposed blobs)

See the approval request. Previously approved blobs unchanged by this work: `final-c1-browser.test.mjs` `6ed9a4fe…`, `final-c1.test.mjs` `41f0a946…`, `refinement.test.mjs` `5ccb617d…`.

Cache and asset token: `20261220-pr21` → `20261220-pr23` in every module import, the dashboard HTML and `executive-mis-dashboard.js`.

## 5. Separately tracked operational obligations (not part of this receipt)

Authenticated 24 + 8 performance matrix; consumables validator installation and the Tally-side cause; December month-end capture and the 1 Jan 2027 capture and costing check; retention job 85 trend; the IND requirement basis.

## Delivery record (21 Dec 2026)

- Implementation head: `21df8c2338331401babc33f97b127b677fae2ae0` (client commit `e57bdc7a` plus the merge of `origin/main`). The merge touched no protected client file.
- Protected scope: 29 blobs registered in `EI_PERIODIC_C1_BLOBS` (26 owner-approved exact blobs plus 3 unchanged). Committed, pinned and working blobs were verified equal after the merge.
- Test 59 ("existing wiring is untouched") failed only because the branch lacked three newer `origin/main` db-stability migrations. The merge cleared it; the assertion is unchanged.
- Local regression on the final tree: 209 tests, 209 pass, 0 fail.
- Hosted CI at that head: client, reporting, isolated (16), isolated (17), integrated-pec, wp10-offline, header rules and redirect rules all success; Pages changed neutral.
- Preview: https://deploy-preview-659--sasv-utilities-hub.netlify.app, cache token `20261220-pr23`. The served client JS blobs equal the approved blobs.
- Still open and tracked separately: authenticated 24 + 8 performance matrix, consumables ETL correction, IND priority evidence, retention trends, December month-end and 1 Jan 2027 verification.
- PR #659 is unmerged pending owner acceptance. Issue #641 is open. No Electron release.
