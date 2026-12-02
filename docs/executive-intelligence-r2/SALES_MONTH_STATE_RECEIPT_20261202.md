# Sales month state: request-architecture correction (2 December 2026)

Status: **deployed and active in production; authenticated acceptance pending.** PR #564 must not merge before it passes.

## Why the architecture changed

The comprehensive reader (every measure, every group, entry grain, per request) failed authenticated acceptance
(`SALES_AUTHENTICATED_ACCEPTANCE_FAILURE_20261202.md`). Production is I/O- and CPU-slower than the local benchmark by 2-3.4x, and
the annual cost is dominated by touching entry-grain rows (and their TOAST) per request, plus exact DISTINCT sorting. Tuning that
reader further could not reach the ceilings. What the client views actually consume differs per view, so the work was moved
out of the request:

* Summary, leaderboards, Territory and History need additive measures, growth, observed days and period-level exact customer
  counts. None of them needs entry-grain recomputation.
* Exports, the status (Data Health) group and any filtered request keep the exact legacy reader.

## Design

* `app_private.ei_sales_month_cell` (month, item, depot): additive measures with non-null counts, entry and parent-level
  (carrier) aggregates, and a day bitmask. Scope eligibility is baked in. 61,772 cells.
* `app_private.ei_sales_month_party` (month, ledger): additive measures, purchase counts and attributed absolute value, restricted
  to alias-eligible and scope-eligible rows. 32,147 cells. Current KYC, status and territory attributes are applied at request
  time, never stored.
* Both are derived from `ei_sales_fact` (itself derived from the authoritative Tally snapshot). Maintenance: the fact capture
  triggers refresh the touched months in the same transaction (advisory-locked per month, idempotent); a delete trigger covers
  cascades; scope, alias and godown/SKU master edits rebuild all months. 45 months x about 1.4k cells, about 20 MB in total.
* `app_private.ei_sales_territory_fast`: a period is whole months (read from the cells) plus partial-month edges (read from the fact
  through the same cell builders). Exact for item dimensions (rows, observed days, parent rows, all sums), exact per-row customer
  counts for territory dimensions, exact period-level customer counts, status split, audit and zero-residual reconciliation. It
  omits only measures that need a grain the state does not hold: customer counts on item-dimension rows, parent/day counts on
  territory-dimension rows, and parent/day counts inside the status partition.
* `app_private.ei_sales_territory` is now a small dispatcher: unfiltered, non-export requests of item or territory dimensions use the
  fast reader; filtered, status-group, export, invalid or not-ready requests use the renamed exact legacy reader
  (`ei_sales_territory_legacy`, no direct grants). If the fast reader fails unexpectedly it logs a warning and falls back to the
  legacy reader; validation, permission and timeout errors propagate unchanged.
* `public.ei_sales_verified_months` (History months) is served from the cells; the exact original is kept as
  `ei_sales_verified_months_legacy`. RPC signatures, grants and the JSON contract are unchanged.

## Evidence

Isolated (PostgreSQL 16.15 locally; hosted CI `isolated-postgres` 16 and 17 green on the month-state commit):

* Regression suite 9/9: 84+ fast/legacy parity shapes (four anchors incl. mid-month, seven item and six territory groups, custom
  window, paging, search, dimensions), byte-equality for ineligible shapes, History and verified months byte-identical to the
  legacy, identical errors, role isolation, maintenance after insert / update / date move / delete / new ledger / KYC / scope /
  alias edits (state equals a recomputation after each), exact rollback of definitions and ACLs, removal.
* Volume (440,431 parents) under concurrent day replacement, p95 ms (ceilings 2000/5000):

| Shape | Comprehensive fact reader | Month state |
|---|---:|---:|
| MTD all / product / selling godown | 331 / 420 / 352 | 126 / 145 / 123 |
| YTD product / selling godown / all | 2698 / 2440 / 2228 | 275 / 191 / 205 |
| Rolling product / selling godown / all | 2703 / 2300 / 2466 | 198 / 176 / 165 |
| Monthly history | 357 | 521 |

  Peak sampled temp 15 MiB (was 82). Ingestion per day replacement 172 ms p50 (was 52 ms), 2.5 MB WAL (was 0.76 MB): the cost of
  keeping the state exact.

Production verification before activation:

* State built in 45 months (about 10 s total over 6 calls); full recomputation from the fact vs the stored state: 0 differing rows in
  both tables; item cube vs party cube agree exactly on rows, signed and absolute sums in all 45 months (the reconciliation identity).
* Production component timing (hardware-faithful): 20-month aggregation over the cells with materialised maps 80-139 ms; partial
  edges 4-68 ms; party cells 4-8 ms. These replace the 2-8 s annual cost that failed acceptance.

## Deployment record

* Migrations registered: `20261202125702_ei_sales_month_state_stage`, `20261202130120_ei_sales_month_state_activate`
  (after the reader recovery `20261202122409`/`20261202122511` and the fact `20261202114023`).
* Activation was one DDL-only transaction; no analytical request ran under the source lock. Triggers enabled, state `ready`, anon,
  authenticated and service_role have no access to the state, the fast reader or the legacy reader, no waiting locks.
* Rollback (scripted and exercised in the suite): `candidates/sales-month-state/03_rollback.sql` restores the exact legacy names,
  bodies and ACLs (production hashes before activation: territory 545d99b3..., verified months ae492f7c...), then
  `04_remove.sql` removes the state, its triggers and the helper objects; the fact and its capture triggers remain.

## Authenticated acceptance (owner)

Paste `candidates/sales-month-state/authenticated-acceptance.js` in the console of the signed-in PWA. It uses the app's own
request builders and default anchor plus the 30 November anchor, three runs per request, and fails any request that errors, exceeds
its ceiling (2000 ms for MTD, History and Data Health; 5000 ms for YTD and rolling) or lacks a present, zero reconciliation residual.
It prints `ACCEPTANCE_RESULT {...}`.
