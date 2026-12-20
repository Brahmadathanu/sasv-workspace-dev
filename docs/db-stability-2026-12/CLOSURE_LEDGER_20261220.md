# SASV database stability — execution and closure ledger
**Project:** qhmoqtxpeasamtlxaoak | **Owner:** SASV | **Primary implementation:** ChatGPT | **Optional independent review:** Claude (maximum 1–2 consolidated runs; preserve e-Aushadhi allowance).
**Target:** complete safe active corrections 20 Dec 2026 IST. This is an execution target, not permission to bypass acceptance gates. Automated observation follows the final change for 72 hours; it does not require continuous owner involvement.
**Last verified:** 20 Dec 2026, 11:44 IST. Canonical draft PR [#656](https://github.com/Brahmadathanu/sasv-workspace-dev/pull/656). This ledger supersedes older status statements in PR descriptions/checkpoints; historical findings remain in their original documents.

## Progress — 3/12 implementation/acceptance gates verified (25%)
Equal gate count, not estimated effort/time. OPEN includes partial and blocked gates. Observation and external support are tracked separately. Never count code merely prepared as applied or scheduled jobs not yet run as successful.

| ID | Work package | Status | Acceptance / evidence | Owner / next |
|---|---|---|---|---|
| 01 | Stock/purchase valuation job 48 | VERIFIED | canonical item grain; migration 20261219092854; earlier A1–A10 and source reconciliation; two real scheduled successes 20 Dec 04:20 and 08:20 IST (1.52s / 1.31s) | preserve old MV rollback; no more changes |
| 02 | Serving MV MAINTAIN grant | VERIFIED | migration 20261219092911; live anon/authenticated MAINTAIN=false | no more changes |
| 03 | Lab RPC ACL | VERIFIED (server) | migration 20261220042735; all 7 ACL/fingerprint checks pass; repo #654 aligned | UI smoke in gate 12 |
| 04 | Batched ETL maintenance | APPLIED / PARTIAL ACCEPTANCE | migration 20261220021133; prior regression passed; actual job 7 run 20 Dec 10:00 IST deleted 2,000 in 4.1904s; 131,255 eligible remaining; night job 83 first run still pending | verify first night batch and protected rows, 21 Dec 01:42 IST onward |
| 05 | Inventory probe retry | APPLIED / SCHEDULED ACCEPTANCE | migration 20261220022653; active job 84 at 07:45 IST; prior rollback idempotency test passed | check first scheduled retry 21 Dec, preserve probe guard |
| 06 | E-Aushadhi explicit anon EXECUTE | REVIEW / OWNER DECISION | 13 functions, all explicit anon grants; reviewed 11 permission-helper calls and 2 auth.uid()+module-permission predicates; no demonstrated bypass; prior SEC-01 explicitly preserved anon on 10 of those 13 | prepare narrow plan; no change until explicit superseding approval; do not interrupt e-Aushadhi development |
| 07 | Public cleanup-raw Edge Function | OPEN — SECURITY | deployed v6 verify_jwt=false and no handler auth; service role lists/deletes retention-eligible storage; cron 15 calls publicly; no destructive probes | design supported authenticating scheduler without leaking reusable secrets through pg_net; retain nightly retention semantics; obtain deployment approval |
| 08 | Cron coordination | OPEN | inventory collected live; 02:00/22:00 UTC dense clusters, plus recurring workers; keep same frequencies and dependency order; no job disabled | map dependency/freshness order, propose exact schedule, approve and deploy off-hours; verify next executions |
| 09 | Query optimisation jobs 40 & 41 | IN REVIEW | job 40 ~120s timeout; job 41 ~88s; both write same PM priority, RM priority, RM unassigned snapshot tables from expensive source views (see findings below) | profile isolated and preserve raw source multiplicity, freshness timestamps, outputs and ACLs; stage guarded migration/rollback |
| 10 | Query optimisation job 79 | IN REVIEW | C2 serving refresh ~53s max; prior temp spill/read evidence; existing fingerprint, locks and generation guard must remain | inspect source view graph and plans; test semantic equivalence before deployment |
| 11 | Monitoring containment and observation path | PARTIAL / CONTAINED | monitor functions deployed, monitor_ro NOLOGIN verified; external workflow must remain inert due pg_net platform PUBLIC privileges | use native dashboard/read-only connector monitoring; no credential creation until resolved; schedule observation checks after final deployment |
| 12 | Integrated acceptance / repo alignment | OPEN | #645/#651/#652/#654 open; production versions verified below; stale PR metadata must be reconciled; UI smoke and no unapproved merges | exact migration/file alignment, tests, CI, owner UI smoke if needed; consolidated review |

## Execution order (scope frozen)
1. Reconcile evidence and ledger, PR status and closure criteria. **Done in this update.**
2. Security containment: keep monitoring role disabled. Resolve cleanup-raw secure invocation first (higher exposure), prepare e-Aushadhi ACL decision without changing business logic. No reusable secret in pg_net. Obtain specific approval before disruptive changes or reversing previous ACL decision.
3. Performance: inspect current stored functions and view dependency graphs read-only. Start with shared 40/41 duplicate work. Inspect 79 independently; no costly EXPLAIN ANALYZE in busy hours. Prefer EXPLAIN without ANALYZE during business hours; actual measurements only one at a time in a quiet window with safety checks (cron load, active query/ETL, memory/swap).
4. Cron coordination: map upstream reservation/priority/snapshot dependencies and report freshness; propose UTC and IST schedules, explicit old/new, preserved frequency and exact rollback. No merely cosmetic time shifts, no timeout/work_mem increase as substitute.
5. Prepare each SQL change with preimage hash, exact expected object names, lock/statement budget, transactional guard, regression test and rollback. Apply through normal migration mechanism after authorisation; if tool is blocked, provide exact SQL editor script *only if user chooses* and verify effective state/migration provenance. Do not bypass declined/expired confirmation prompts.
6. One consolidated review by Claude if needed after allowance resets (19:30 IST). Do not repeat audit; do not consume allowance for routine SQL. All PRs remain unmerged until acceptance and approval.
7. End active implementation as soon as gates are met; if a target cannot be safely achieved today, report the exact blocker, containment and next decision. Revisit compute only with post-optimisation evidence/Support findings, no paid upgrade authorised.
8. Start 72-hour observation after final production change; checks on uptime, real cron failures/overlap, temp spill, freshness, ETL integrity, app usability, resource utilisation. Escalate regressions, do not silently restart observation. Closure report lists unresolved external items. Do not auto-drop retained rollback MV.

## Live evidence 20 Dec 10:17 IST
- PostgreSQL started 19 Dec 17:58:54 IST (additional start time beyond earlier 07:36/12:36 incident timeline; host cause unestablished). Need Support to reconcile all restart evidence, no causal claim.
- Job 48 scheduled runs both succeeded, per cron.job_run_details. Prior source total 1,220,400.42 and item 1122 reconciled by Claude; latest check here verifies cron status, not a new full valuation reconciliation.
- ETL weekly job 7 wrote log row at 10:00:04 IST: DELETED, 2,000 rows, 131,255 eligible remaining, 4190.4ms. Do not confuse with job 83 night drain. Protect active/error/unvalidated/current FY VREG records as per existing predicate/test.
- Active job 84 uses stored job 72 command and skips if success within four hours; next run tomorrow. No guard bypass.
- Actual schedules UTC: 40=0 2,22; 41=5 2,22; 79=55 0,1,3-21,23; 83=12,22,32,42,52 20-21; 84=15 2. No schedule altered.
- Job 40 definition populates detailed PM/RM blockers then deletes/reinserts three aggregate issue-priority/unassigned snapshots from live views. Job 41 independently executes the same three aggregate live views and upserts including refreshed_at. Those aggregate views depend on the PM/RM blocker views, so repeated upstream evaluation is real. Candidate: materialize the **raw, non-deduplicated** PM/RM source once per coordinated refresh and derive identical aggregates; never derive aggregates from the deduplicated detail snapshot without multiset equivalence proof. Investigate consumers and independent job 41 contract before changing either. This is a design candidate, not benchmarked or deployed.
- Job 79 reads public.v_inv_c2_stock_mos_shadow into a temporary stage, checks fingerprint twice and atomically publishes generation. Do not sacrifice generation/fingerprint/freshness to make it faster.

## Existing packages / migrations
| PR | Branch | Production evidence |
|---|---|---|
| #645 | claude/festive-galileo-qcocgx | 20261219092854, 20261219092911, 20261220021133 present |
| #651 | claude/db-stability-wp08-monitoring-1797733229 | 20261220022120, 20261220022245 present; NOLOGIN live (verify latter migration stamp separately) |
| #652 | claude/db-stability-job72-retry-1797733635 | 20261220022653 present; cron 84 active |
| #654 | claude/db-stability-sec-hardening-1797734109 | 20261220042735 present; tests 7/7, explicit ACL |

External support track (not an implementation gate): submit existing Support draft with unclean restart timelines, pg_net privilege issue, host-level CPU/RAM/IO/OOM and pooling evidence. No confirmed cause, no upgrade. External monitor cannot be enabled until safe privilege model accepted or supported alternative; native route remains available.

## Update protocol
Every substantive response in this workflow must first update this file with the date/time IST, exact gate changes, test results, migration/commit identifiers, remaining blockers and next step; report verified count/12 in user response. No silent scope creep. Branch/PR is the canonical ledger until merged; update that same file, not a competing copy.
No claim of unattended monitoring until an actual supported schedule is created. Existing Claude scheduled checks are not assumed to execute while its allowance is exhausted.

## Execution log
- 20 Dec 10:17 IST — ChatGPT took over. Revalidated live migration presence, uptime, both job 48 runs, MAINTAIN grant and monitor_ro disabled, discovered successful weekly ETL batch and shared 40/41 snapshot computations. Read-only catalogue checks only; no production change. Established single closure ledger and eight-step execution workflow. Next: security decision and profiling/coordination, prioritising actual impact.
- 20 Dec — Opened documentation-only draft PR #656; corrected stale #645 description (ETL applied, both job 48 successes) and #651 description (NOLOGIN; no password/secret/workflow enablement). No merges or production changes. Gate count remains 3/12. 

- 20 Dec 11:44 IST — Independently fetched deployed cleanup-raw v6 source: verify_jwt=false, no handler authentication, service-role storage list/remove, up to 365 dated folders; job 15 at 19:00 UTC has neither Vault reference nor authorization header. No destructive endpoint invocation. Uptime unchanged since 19 Dec 17:58:54 IST; no failed cron runs in preceding 90 minutes; one active SQL session. Gate 07 confirmed exposure, not remediated. Next: supported authenticated scheduler design with no reusable privileged credentials in pg_net, and read-only performance profiling. No production changes; 3/12 gates verified. Existing schedule retained pending safe replacement.

- 20 Dec, subsequent checkpoint — Live three-day cron baseline: job 40 failed 4/6, max 133.32s; 41 failed 1/6, max 88.49s; 79 failed 0/65, max 62.82s. Job 38 max 57.75s, 39 max 67.19s, 42 max 70.05s. Active schedule confirms jobs 40/41 currently precede RM/PM reservation refreshes 37/38 and production priority MV 36 within both twice-daily cycles. This is a sequencing concern, not yet proof of stale results; inspect dependencies before rescheduling. Job 40 performs five expensive source evaluations (PM/RM detail plus three summaries), job 41 performs three more. Candidate raw staging reduces job 40 to two source evaluations, preserving raw multiplicity and existing deduplication for detail; job 41 independent contract retained until validated. Job 85 cron-history retention now active, separate periodic-reporting package; avoid duplicate cleanup. No production changes or benchmark executed. Gate count remains 3/12. Next: guarded candidate SQL and equivalence test; cleanup authentication remains unresolved.
