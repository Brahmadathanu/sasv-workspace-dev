# IND final server correction - production deployment attempt and rollback receipt (#641, PR #677)

> **Confidentiality note (26 December 2026):** live business figures and names tied to them have been withheld from this public copy. Technical decisions, pins, migration identifiers and outstanding work are unchanged. The originals are held privately by the owner.

Date: 2026-12-24. Pinned head: `3288c769b62a80644145a340141073ec40c9b738`. Migration `20261224100000_ind_final_planning_correction_641.sql` (git blob `f588fc8f16973543dade9529a21c9358fa20f628`, SHA-256 `e090c042ffcee73edca78ced6dd26bb0ebded71d85210c42378deecba749d65f`). Rollback `ind-final-correction-641-rollback.sql` (blob `fff36cb2334924e4e3e2224384077941c19caeb3`, SHA-256 `ee86fcb399570eaa473625a648f9bf351f51a71cb59b8abd95b77ce89e66b243`).

**Outcome: DEPLOYED, FAILED PRODUCTION-SCALE VERIFICATION, ROLLED BACK. Production is at its exact pre-deployment state. The PR was NOT merged. Issue #641 stays open.**

## Gate 1 - reconfirmation (passed)
Head equals origin; both hosted runs green on that head (periodic 51514286085 PG16 job 159202808231 and PG17 job 159202808787; inventory readiness 51514286095); blobs and checksums as above; protected-path guard 493/493.

## Gate 2 - read-only preflight (passed)
Ledger latest `20261223193000`; target version absent; 0 queued or in-progress jobs; 0 waiting locks; 0 long transactions; 14 connections; database 21 GB; all seven function hashes, three view hashes and options (`{security_barrier=true,security_invoker=t}` kept as text), the unchanged consumption view, alias count 2,234, 560 FY26-27 rows, cron job 86 active.

## Gate 3 - atomic apply (succeeded)
One transaction: queue check, the migration with its preimage guard intact, the ledger row, and a wrapper check of the seven installed function hashes and both triggers. Committed.

## Gate 4 - post-deployment verification (found a defect)
Catalog readback matched the pinned post-image exactly (all hashes, options, ACLs, 8 retired aliases, A5 mapped once, planner/enqueuer/cron 86 untouched, no queue activity). But production-scale execution failed: `app_private.ind_history_months_v1`, `v_item_consumption_ind_monthly`, therefore `ind_requirement_core_v1`, `ind_priority_v1` and the EI/PEC paths, exceeded the statement timeout (more than 55 s; the pre-correction function returns [withheld] rows in well under a second). Cause (EXPLAIN): the consumers filter with `NOT EXISTS (SELECT 1 FROM v_ind_item_month_evidence r WHERE r.item_id=... AND r.month_start_date=... AND r.review IS NOT NULL)`. The evidence view is an aggregate of 780 observed rows with per-row unit lookups; the planner, estimating one row, chose a nested-loop anti join that re-evaluates the aggregate view for every outer row (quadratic), and the view also carries a per-group sequential-scan subplan for the current-alias count. The CI fixtures (tens of rows) cannot expose this, so CI was green.

## Rollback (succeeded)
Because planning and reporting paths were unusable, the tested rollback ran atomically (post-image guard, exact restoration, alias flags/notes/timestamps, A5 removed as unchanged and undepended, column and objects dropped, the migration's ledger row removed as in `rollback-atomic-641.sql`). Readback: ledger latest `20261223193000`; views `3745ce17...`, `281ab2ae...`, `c9810a53...`; functions `9f5098de...`, `f35d3473...`, `5ba5bef1...`, `85f7bfe8...`, `672ad87c...`, `f6e18218...`, planner `16eee270...`; alias table back to 2,234 rows with only the five original triggers; the eight aliases back to their original notes and timestamps; 560 FY26-27 rows untouched; 0 active jobs; the history function responsive again. No data other than the migration's own alias/A5 changes was touched, and no acquisition, enqueue, role impersonation or client change occurred.

## Remaining objectives not met (6, 7 partly)
- Alias lifecycle, FY roster and missing-group production behaviour were verified in CI only; they were not exercised in production (the deployment was reverted before that was safe). The catalog state of the guard triggers and the function hashes was verified while deployed.
- No storage or recurring workload was introduced (no new table, no job, no cron change); this was re-checked and then moot after rollback.
- Carbon Paper 2811 remained a UOM review in all 8 months while deployed; no conversion factor was assumed; no prior-company enqueue occurred.

## Required forward fix (needs a new reviewed head and new authorisation)
1. Remove the correlated self-reference: compute the blocked-month flag inside the evidence view with a window (`bool_or(review IS NOT NULL) OVER (PARTITION BY item_id, month_start_date)`) and filter on it, or materialise the evidence once per call; replace the per-group alias-count subplan with a join to a pre-aggregated count.
2. Add a production-scale acceptance (for example 10,000+ observed rows and 100+ items) with a hard time bound on the history function, the consumption view, `ind_requirement_core_v1`, `ind_priority_v1` and `exception_diagnostics_v1`, run on PG16 and PG17 in CI.
3. Re-run the full CI, regenerate post-images and rollback checksums, then request a fresh authorisation; deployment preflight must additionally time these functions on production read-only before and immediately after apply.
