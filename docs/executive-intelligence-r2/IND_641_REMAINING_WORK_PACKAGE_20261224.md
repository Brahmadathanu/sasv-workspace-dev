# Issue #641, IND workflow: remaining-work package (2026-12-24)

Companion of `IND_641_AUTHORITATIVE_WORKFLOW_STATUS.md`. Nothing here is authorised yet; each item needs its own owner instruction. Issue #641 stays open until item 7 is signed off.

| # | Work item | Current state | Needed to close | Owner decision / authority | Verification |
|---|---|---|---|---|---|
| 1 | **Tally agent acceptance** | `v5.14-ind641` and the `ind-canonical-641-blank-zero` parsers are installed on PN41 and acquiring (hash-verified UP_TO_DATE at install). The changeset files are in PR #677 but not independently accepted | Independent review of both changesets and their tests (145 pass, 3 pre-existing failures to be named and triaged); record the installed file hashes against the repository blobs; confirm the daily schedule and heartbeat | Owner approves the changeset as the canonical agent source; merge of the files is not an installation | Heartbeat `agent_ver`, `--verify` all entries UP_TO_DATE, one full recurring-acquisition cycle with 0 rejected |
| 2 | **Historical consumption recovery** | FY 2026-27 months Apr to Nov 2026: 70 of 70 items observed. FY 2025-26 (Dec 2025 to Mar 2026) is not acquired; diagnostics shows 4 missing months | Decide whether the older year is wanted. If yes: owner confirms the `SASV 2025-2026` company is open and reachable in Tally; then a controlled, bounded enqueue (1 to 10 items per call, exact company name, one month first) | Owner (company reachability) | `ind_monthly_coverage_v1` per month; evidence view reviews stay empty |
| 3 | **Financial-year closure** | `ind_fy_close_readiness_v1` reports FY 2025-26 as `NOT_ASSESSABLE` (not acquired); FY 2026-27 will report `FY_CLOSE_PENDING` from 2027-04-01 | Before 2027-04-01: confirm the recurring closed-month cron covers March 2027 and the company `SASV 2026-2027` stays reachable; rehearse the close on the date boundary with the owner | Owner confirms Tally company handling at year end | Readiness state moves to `READY` once 70 of 70 March 2027 items are observed |
| 4 | **Carbon Paper UOM (item 2811)** | 8 item-months withheld as `UOM_MISMATCH` (2.000 outward in the last 12 months); no conversion factor assumed | Owner states the correct unit and factor (or corrects the unit in Tally / the item master); then a reviewed mapping change | Owner | Evidence view shows 0 review rows; 12-month totals reconcile with the raw source |
| 5 | **EI client implementation** | Server contracts are live. Client work not accepted: provisional-priority basis text, FY-close card, retired-name and evidence-conflict groups, Management Alerts R8 and the #675 traded-product client | Separate client acceptance with its own review, protected-file guard approval and release decision; no release with the server PRs | Owner approves client stream and any Electron release separately | Client regression workflows; owner walkthrough on live data |
| 6 | **Cosmetic code `IND_IND_DEMAND_SOURCE_REVIEW`** | Left unchanged by decision (see status page, section 4) | Optional paired migration plus test and client change | Owner, only if wanted | Both acceptance suites updated in the same commit |
| 7 | **Final operational acceptance** | Server accepted; operations pending | Items 1 to 4 resolved or explicitly waived; one month of recurring acquisition observed healthy; owner signs off | Owner | Closing receipt; then close #641 |

## Standing constraints (unchanged)

No automatic enqueue of any prior-year company; no agent install, Electron release, cron change or unrelated database change without an explicit instruction; no `supabase db push` and no migration-ledger repair; the e-Aushadhi migration `20261223210000` belongs to another workstream and stays untouched.

## Update 2026-12-24 (Option A)

- EI client: **done on draft PR #681**, awaiting owner acceptance. Checklist and review in `IND_641_CLIENT_ACCEPTANCE_PACKAGE_20261224.md`.
- Correction: Netlify configuration is `public/netlify.toml` (static publish of `public`, no build). The production branch must still be confirmed in the Netlify dashboard.
- Unchanged: ledger discrepancies are a separate workstream; the Tally agent is separately gated; `IND_IND_DEMAND_SOURCE_REVIEW` is kept as is.
