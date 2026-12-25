# IND #641 · PR #682 refinement and acceptance package (25 Dec 2026)

Preview: https://deploy-preview-682--sasv-utilities-hub.netlify.app/utilities-hub/ (release token `20261225-pr30`). No production change was made in this round. No merge, `db push`, ledger repair, Tally agent install or Electron release.

## A. Actionable material priority matrix
* **Canonical sources.** Indirect: `ind_requirement_priority.items[]` from `ind_priority_v1` (gross `demand_qty`, `stock_qty`, `outstanding_indent_qty`, `net_requirement_qty`, `evidence_state`). RM/PM procurement: the PEC S5 planner over `v_mrp_procurement_plan` and `v_proc_indent_line_balance` (stock netted once, open indents are requested minus FIFO-allocated). RM/PM queue conflicts: the reservation snapshots (allocation against book stock; not a procurement requirement). Details: `IND_641_R3_SERVER_PROPOSALS_20261225.md` P2.
* **Client.** One model (`periodic-reporting-matrix.js`) feeds screen, PDF and infographic. IND now shows gross requirement, in stock, on open indents and still needed, early-indication rows labelled, units on every row, basis stated. RM/PM keep affected, deficit and competing batch counts and gain the four quantity columns **only when the server supplies a reconciling `requirement_quantities` block**; otherwise the table says plainly that quantities are not supplied yet. A missing value is a dash, never zero. The client does no arithmetic on quantities (a test enforces it).
* **Infographic:** the leading three per category, one compact line each. **PDF and screen detail:** up to 10 rows per category with full columns.
* **Gap:** RM/PM quantities need the server contract in P2 (proposal, not applied).

## B. Readiness and freshness
* **Root cause** (P1 in the proposals): content-blind dependency fingerprint flipped by the daily ETL wave (about 295 snapshot jobs, 05:50–09:19 IST, every day) plus a 30-minute source-changed throttle. The scheduler is healthy (tick 1,800 runs; scheduled refresh 04:25 and 10:25 IST). Normal temporary processing, made too frequent and long by design. Not a missing record.
* **Readiness check:** the deployed `ei_material_readiness_status_v1` (about 17 ms, 2.7 KB) is the lightweight authoritative check; `ei_material_readiness_request_refresh_v1` is an explicit, rate-limited user action. No new RPC.
* **Client:** one reading (`periodic-reporting-readiness.js`): current, updating, queued, running (when the server says so), new day, failed, failing repeatedly, aged, scheduler stalled, never assessed, unknown. Same wording in the headline strip, detail view, PDF, infographic and requirement-exception-cause note. The strip says wait or act, offers **Check again** (status read only, 20-second cooldown, no automatic polling, the report is never re-read) and **Refresh now**. A now-current answer asks for a new report; it never edits the one on screen.
* **Policy:** exports are never blocked and unaffected sections are untouched; stale or incomplete evidence is always stated where it matters (PDF headline and materials section, infographic caption, screen strip). Evidence is never shown as current when it is not.

## C. Records to complete
All diagnostic groups concern materials or their planning records, so they are a compact **Records to complete** button at the end of the Materials Inventory card, opening an accessible dialog (centred on desktop, full-screen sheet below 700 px): role dialog, labelled, focus moves in and returns to the button, Tab is trapped, Escape, the top-right cross and the backdrop close it, the page behind does not scroll. "Still being updated (no action needed)" is separated from genuine gaps; the button counts genuine gaps only. Screen only; never in the PDF or infographic.

## D. Performance
Measured findings and proposals are in P3. No server payload change is made without approval; no timeout was raised. Rendering cost is dominated by the server and network; no client change is justified yet.

## Verification
`r3-refinements.test.mjs` (7), `r3-refinements-browser.test.mjs` (390/1280), `ind-client-641*.test.mjs` (320/390/768/1280), plus the existing client, final-lifecycle, integration, refinement, reconciliation, live-export, adversarial, management, C1 and benchmark suites. Hosted CI result is recorded in the PR.
