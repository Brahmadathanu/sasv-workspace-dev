# SASV database stability — execution and closure ledger
**Project:** qhmoqtxpeasamtlxaoak | **Owner:** SASV | **Primary implementation:** ChatGPT | **Optional independent review:** Claude (maximum 1–2 consolidated runs; preserve e-Aushadhi allowance).
**Target:** complete safe active corrections 20 Dec 2026 IST. This is an execution target, not permission to bypass acceptance gates. Automated observation follows the final change for 72 hours; it does not require continuous owner involvement.
**Last verified:** 21 Dec 2026, 09:04:36 IST. Canonical draft PR [#656](https://github.com/Brahmadathanu/sasv-workspace-dev/pull/656). This ledger supersedes older status statements in PR descriptions/checkpoints; historical findings remain in their original documents.

## Progress — 4/12 implementation/acceptance gates verified (33.3%)
Equal gate count, not estimated effort/time. OPEN includes partial and blocked gates. Observation and external support are tracked separately. Never count code merely prepared as applied or scheduled jobs not yet run as successful.

| ID | Work package | Status | Acceptance / evidence | Owner / next |
|---|---|---|---|---|
| 01 | Stock/purchase valuation job 48 | VERIFIED | canonical item grain; migration 20261219092854; earlier A1–A10 and source reconciliation; two real scheduled successes 20 Dec 04:20 and 08:20 IST (1.52s / 1.31s) | preserve old MV rollback; no more changes |
| 02 | Serving MV MAINTAIN grant | VERIFIED | migration 20261219092911; live anon/authenticated MAINTAIN=false | no more changes |
| 03 | Lab RPC ACL | VERIFIED (server) | migration 20261220042735; all 7 ACL/fingerprint checks pass; repo #654 aligned | UI smoke in gate 12 |
| 04 | Batched ETL maintenance | APPLIED / PARTIAL ACCEPTANCE | migration 20261220021133; prior regression passed; actual job 7 run 20 Dec 10:00 IST deleted 2,000 in 4.1904s; 131,255 eligible remaining; night job83 ten successful batches, 20,000 deleted, 111,255 eligible remaining | protected-row post-run integrity still pending |
| 05 | Inventory probe retry | VERIFIED | migration 20261220022653; prior rollback idempotency test passed; 21 Dec job72 05:45 IST success 0.107s, job84 07:45 success 0.607s; live command skips recent success within 4h | preserve probe guard; actual failed-primary retry branch previously fixture/rollback tested, not triggered tonight |
| 06 | E-Aushadhi explicit anon EXECUTE | REVIEW / OWNER DECISION | 13 functions, all explicit anon grants; reviewed 11 permission-helper calls and 2 auth.uid()+module-permission predicates; no demonstrated bypass; prior SEC-01 explicitly preserved anon on 10 of those 13 | prepare narrow plan; no change until explicit superseding approval; do not interrupt e-Aushadhi development |
| 07 | Public cleanup-raw Edge Function | OPEN — SECURITY | deployed v6 verify_jwt=false and no handler auth; service role lists/deletes retention-eligible storage; cron 15 calls publicly; no destructive probes | design supported authenticating scheduler without leaking reusable secrets through pg_net; retain nightly retention semantics; obtain deployment approval |
| 08 | Cron coordination | OPEN | inventory collected live; 02:00/22:00 UTC dense clusters, plus recurring workers; keep same frequencies and dependency order; no job disabled | map dependency/freshness order, propose exact schedule, approve and deploy off-hours; verify next executions |
| 09 | Query optimisation jobs 40 & 41 | APPLIED / SCHEDULED PERFORMANCE PASS / FULL REGRESSION PENDING | job 40 ~120s timeout; job 41 ~88s; both write same PM priority, RM priority, RM unassigned snapshot tables from expensive source views (see findings below) | profile isolated and preserve raw source multiplicity, freshness timestamps, outputs and ACLs; stage guarded migration/rollback |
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

## Gate 09 — prepared equivalence test (not executed)
Extracted all three live aggregate view definitions. Candidate changes only source relation references to raw temporary tables, preserving every expression and raw multiplicity. Run sequentially in a quiet window, not during business load; each difference count must be zero. This is a test, not deployment. Transaction rollback removes temporary objects; it does not eliminate resource cost. The full function rewrite and timing acceptance remain pending.
```sql
BEGIN ISOLATION LEVEL REPEATABLE READ;
SET LOCAL statement_timeout='120s';
SET LOCAL lock_timeout='2s';
CREATE TEMP TABLE sasv_pm_raw ON COMMIT DROP AS SELECT * FROM public.v_pm_blockers_priority_batches_current_month;
CREATE TEMP TABLE sasv_rm_raw ON COMMIT DROP AS SELECT * FROM public.v_rm_blockers_priority_batches_current_month;
CREATE TEMP TABLE test_v_pm_issue_priority_current_month ON COMMIT DROP AS  WITH params AS (
         SELECT date_trunc('month'::text, CURRENT_DATE::timestamp with time zone)::date AS month_start
        ), blockers AS (
         SELECT sasv_pm_raw.month_start,
            sasv_pm_raw.priority_rank,
            sasv_pm_raw.queue_lane,
            sasv_pm_raw.product_id,
            sasv_pm_raw.batch_number,
            sasv_pm_raw.primary_state,
            sasv_pm_raw.pm_gate_status,
            sasv_pm_raw.stage_rank,
            sasv_pm_raw.total_risk_reduction_units,
            sasv_pm_raw.top_region,
            sasv_pm_raw.top_sku_id,
            sasv_pm_raw.top_risk_reduction_units,
            sasv_pm_raw.pm_stock_item_id,
            sasv_pm_raw.pm_name,
            sasv_pm_raw.pm_uom,
            sasv_pm_raw.planned_pm_qty,
            sasv_pm_raw.issued_pm_qty,
            sasv_pm_raw.remaining_pm_qty,
            sasv_pm_raw.over_issued_qty,
            sasv_pm_raw.is_optional_pm,
            sasv_pm_raw.is_override_pm,
            sasv_pm_raw.pm_blocker_class,
            sasv_pm_raw.allocation_approx_present,
            sasv_pm_raw.first_issue_date,
            sasv_pm_raw.last_issue_date,
            sasv_pm_raw.issue_vouchers,
            sasv_pm_raw.issue_source_keys
           FROM sasv_pm_raw
          WHERE sasv_pm_raw.month_start = (( SELECT params.month_start
                   FROM params))
        )
 SELECT month_start,
    pm_stock_item_id,
    pm_name,
    pm_uom,
    count(DISTINCT (product_id::text || '|'::text) || batch_number) AS blocked_batch_count,
    sum(remaining_pm_qty) AS total_remaining_pm_qty,
    sum(total_risk_reduction_units) AS total_risk_unlocked_units,
    sum(total_risk_reduction_units) / NULLIF(sum(remaining_pm_qty), 0::numeric) AS risk_per_pm_qty
   FROM blockers
  WHERE COALESCE(remaining_pm_qty, 0::numeric) > 0::numeric
  GROUP BY month_start, pm_stock_item_id, pm_name, pm_uom;
SELECT 'v_pm_issue_priority_current_month' AS check_name, count(*) AS differences FROM ((SELECT * FROM public.v_pm_issue_priority_current_month EXCEPT ALL SELECT * FROM test_v_pm_issue_priority_current_month) UNION ALL (SELECT * FROM test_v_pm_issue_priority_current_month EXCEPT ALL SELECT * FROM public.v_pm_issue_priority_current_month)) d;
CREATE TEMP TABLE test_v_rm_issue_priority_current_month ON COMMIT DROP AS  WITH params AS (
         SELECT date_trunc('month'::text, CURRENT_DATE::timestamp with time zone)::date AS month_start
        ), shortage_lines AS (
         SELECT b.month_start,
            b.product_id,
            b.batch_number,
            b.rm_stock_item_id,
            b.rm_name,
            b.rm_uom,
            b.remaining_rm_qty,
            b.total_risk_reduction_units
           FROM sasv_rm_raw b
          WHERE b.month_start = (( SELECT params.month_start
                   FROM params)) AND b.rm_blocker_class = 'RM_SHORTAGE'::text AND COALESCE(b.remaining_rm_qty, 0::numeric) > 0::numeric
        ), batch_shortage_counts AS (
         SELECT s.month_start,
            s.product_id,
            s.batch_number,
            count(*) AS rm_shortage_line_count
           FROM shortage_lines s
          GROUP BY s.month_start, s.product_id, s.batch_number
        ), scored AS (
         SELECT l.month_start,
            l.rm_stock_item_id,
            l.rm_name,
            l.rm_uom,
            l.product_id,
            l.batch_number,
            l.remaining_rm_qty,
            l.total_risk_reduction_units,
            c.rm_shortage_line_count,
            l.total_risk_reduction_units / NULLIF(c.rm_shortage_line_count::numeric, 0::numeric) AS risk_share_units
           FROM shortage_lines l
             JOIN batch_shortage_counts c ON c.month_start = l.month_start AND c.product_id = l.product_id AND c.batch_number = l.batch_number
        )
 SELECT month_start,
    rm_stock_item_id,
    rm_name,
    rm_uom,
    count(DISTINCT ROW(product_id, batch_number)) AS blocked_batch_count,
    sum(remaining_rm_qty) AS total_remaining_rm_qty,
    sum(risk_share_units) AS total_risk_share_units,
    sum(risk_share_units) / NULLIF(sum(remaining_rm_qty), 0::numeric) AS risk_share_per_rm_qty
   FROM scored
  GROUP BY month_start, rm_stock_item_id, rm_name, rm_uom;
SELECT 'v_rm_issue_priority_current_month' AS check_name, count(*) AS differences FROM ((SELECT * FROM public.v_rm_issue_priority_current_month EXCEPT ALL SELECT * FROM test_v_rm_issue_priority_current_month) UNION ALL (SELECT * FROM test_v_rm_issue_priority_current_month EXCEPT ALL SELECT * FROM public.v_rm_issue_priority_current_month)) d;
CREATE TEMP TABLE test_v_rm_unassigned_issues_current_month ON COMMIT DROP AS  WITH params AS (
         SELECT date_trunc('month'::text, CURRENT_DATE::timestamp with time zone)::date AS month_start
        )
 SELECT month_start,
    rm_stock_item_id,
    max(rm_name) AS rm_name,
    max(rm_uom) AS rm_uom,
    count(DISTINCT ROW(product_id, batch_number)) AS affected_batches,
    sum(COALESCE(total_risk_reduction_units, 0::numeric)) AS total_risk_locked_units,
    max(last_issue_voucher_date) AS last_issue_voucher_date
   FROM sasv_rm_raw b
  WHERE month_start = (( SELECT params.month_start
           FROM params)) AND rm_blocker_class = 'RM_UNASSIGNED_ISSUE'::text
  GROUP BY month_start, rm_stock_item_id;
SELECT 'v_rm_unassigned_issues_current_month' AS check_name, count(*) AS differences FROM ((SELECT * FROM public.v_rm_unassigned_issues_current_month EXCEPT ALL SELECT * FROM test_v_rm_unassigned_issues_current_month) UNION ALL (SELECT * FROM test_v_rm_unassigned_issues_current_month EXCEPT ALL SELECT * FROM public.v_rm_unassigned_issues_current_month)) d;
ROLLBACK;
```
- 20 Dec — Gate 09 exact aggregate equivalence SQL prepared from live definitions. No production mutation or heavy execution. 3/12 verified. Next: execute in safe window and construct guarded function migration only on zero differences.

- 20 Dec 11:50 IST — No other active SQL sessions at sample. Non-executing EXPLAIN of PM priority view shows estimated total cost 107,402,793.44 (planner units, not seconds), estimated output one row; nested joins and sort. A quiet instant does not establish memory headroom. Owner offered SQL Editor assistance; first bounded PM-only equivalence test may be run with 90s statement timeout and 2s lock timeout, in quiet conditions. Do not run all three heavy comparisons together. No production changes; 3/12 verified.

- 20 Dec — Owner executed bounded PM equivalence test in SQL Editor: raw_rows=640, original_rows=71, candidate_rows=71, difference_count=0. PM aggregate equivalence passes for tested snapshot; no timing evidence or permanent changes. Next: RM shortage and unassigned aggregate equivalence using shared raw RM stage, bounded execution, then full function migration and performance acceptance. Gate 09 remains partial; 3/12 verified.

- 20 Dec 12:18 IST — Owner reported SQL Editor unable to reach server during combined RM test; no result obtained. Direct SQL health check succeeded, postmaster start unchanged (19 Dec 17:58:54 IST), zero other active queries and zero active RM test queries at sample. Cause of editor interruption unproven. Do not repeat combined test; split into single RM source baseline and separate comparisons with bounded timeouts. No permanent change; 3/12 verified.

- 20 Dec — Owner SQL Editor bounded RM source diagnostic succeeded: RM_SHORTAGE 1203, RM_STOCK_EVIDENCE_REVIEW 294, RM_UNASSIGNED_ISSUE 919; total 2416 raw records, not unique batches. Source accessibility confirmed, aggregate equivalence still pending. Next test unassigned aggregate only, two source evaluations, then shortage aggregate separately. No permanent changes; 3/12 verified.

- 20 Dec 12:23 IST — RM unassigned-only comparison also returned SQL Editor unable to reach server. Direct health query succeeded; postmaster unchanged 19 Dec 17:58:54 IST, zero other active queries at sample. Stop repeated multi-evaluation tests during business hours. Single source diagnostic succeeded previously; editor failure cause remains unknown. Next use isolated quiet-window tests or one raw materialization with independently evaluated aggregate logic on the same staged rows, followed by live parity acceptance before deployment. No permanent changes; 3/12 verified.

- 20 Dec — Execution plan consolidated: ChatGPT/server package to prepare guarded job40 raw-stage rewrite, preserve job41 independent fallback pending parity, inspect dependency ordering and job79, prepare rollback and address security decisions; one consolidated Claude review/quiet-window acceptance package thereafter. No repeated RM editor tests. Keep Micro, monitor NOLOGIN, no unsupported pg_net grant changes, no eAushadhi anon revocation contrary to prior owner decision. Scheduled ETL/retry acceptance and 72h observation remain separate from same-day implementation target. 3/12 verified; no production mutation in this checkpoint.

## Gate 09 — full candidate and rollback (review only)
Generated mechanically from live function and exact aggregate views; preserves detail deduplication, writes, lock and exception handling. Raw stages evaluated once each. Existing job41 remains unchanged. Candidate is not applied; requires syntax, parity, concurrency and timing review. Existing session advisory lock behavior retained. Preimage guard prevents overwriting concurrent changes.
### Candidate SQL
```sql
BEGIN;
SET LOCAL lock_timeout='2s';
DO $guard$ BEGIN IF md5(pg_get_functiondef('public.refresh_blocker_snapshots_current_month()'::regprocedure)) IS DISTINCT FROM 'd89f5438b938d1b2bf005d6f52e29ba8' THEN RAISE EXCEPTION 'Unexpected function preimage'; END IF; END $guard$;
CREATE OR REPLACE FUNCTION public.refresh_blocker_snapshots_current_month()
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'public', 'pg_temp'
AS $function$
DECLARE
  v_month_start date := date_trunc('month', current_date)::date;
  v_lock_ok boolean;
BEGIN
  v_lock_ok := pg_try_advisory_lock(hashtext('refresh_blocker_snapshots_current_month'));

  IF NOT v_lock_ok THEN
    RETURN;
  END IF;

  -- =========================
  -- PM SOURCE (deduplicated)
  -- =========================
  DROP TABLE IF EXISTS tmp_pm_blockers_snapshot_src;

  DROP TABLE IF EXISTS pg_temp.sasv_pm_raw_stage;
  CREATE TEMP TABLE sasv_pm_raw_stage ON COMMIT DROP AS
  SELECT * FROM public.v_pm_blockers_priority_batches_current_month WHERE month_start = v_month_start;

  CREATE TEMP TABLE tmp_pm_blockers_snapshot_src ON COMMIT DROP AS
  WITH ranked AS (
    SELECT
      month_start,
      priority_rank,
      queue_lane,
      product_id,
      batch_number,
      primary_state,
      pm_gate_status,
      stage_rank,
      total_risk_reduction_units,
      top_region,
      top_sku_id,
      top_risk_reduction_units,
      pm_stock_item_id,
      pm_name,
      pm_uom,
      planned_pm_qty,
      issued_pm_qty,
      remaining_pm_qty,
      over_issued_qty,
      is_optional_pm,
      is_override_pm,
      pm_blocker_class,
      allocation_approx_present,
      first_issue_date,
      last_issue_date,
      issue_vouchers,
      issue_source_keys,
      stock_qty,
      row_number() OVER (
        PARTITION BY month_start, product_id, batch_number, pm_stock_item_id
        ORDER BY
          last_issue_date DESC NULLS LAST,
          first_issue_date DESC NULLS LAST,
          priority_rank NULLS LAST
      ) AS rn
    FROM pg_temp.sasv_pm_raw_stage
    WHERE month_start = v_month_start
  )
  SELECT
    month_start,
    priority_rank,
    queue_lane,
    product_id,
    batch_number,
    primary_state,
    pm_gate_status,
    stage_rank,
    total_risk_reduction_units,
    top_region,
    top_sku_id,
    top_risk_reduction_units,
    pm_stock_item_id,
    pm_name,
    pm_uom,
    planned_pm_qty,
    issued_pm_qty,
    remaining_pm_qty,
    over_issued_qty,
    is_optional_pm,
    is_override_pm,
    pm_blocker_class,
    allocation_approx_present,
    first_issue_date,
    last_issue_date,
    issue_vouchers,
    issue_source_keys,
    stock_qty
  FROM ranked
  WHERE rn = 1;

  INSERT INTO public.pm_blockers_snapshot_current_month (
    month_start,
    priority_rank,
    queue_lane,
    product_id,
    batch_number,
    primary_state,
    pm_gate_status,
    stage_rank,
    total_risk_reduction_units,
    top_region,
    top_sku_id,
    top_risk_reduction_units,
    pm_stock_item_id,
    pm_name,
    pm_uom,
    planned_pm_qty,
    issued_pm_qty,
    remaining_pm_qty,
    over_issued_qty,
    is_optional_pm,
    is_override_pm,
    pm_blocker_class,
    allocation_approx_present,
    first_issue_date,
    last_issue_date,
    issue_vouchers,
    issue_source_keys,
    stock_qty
  )
  SELECT
    month_start,
    priority_rank,
    queue_lane,
    product_id,
    batch_number,
    primary_state,
    pm_gate_status,
    stage_rank,
    total_risk_reduction_units,
    top_region,
    top_sku_id,
    top_risk_reduction_units,
    pm_stock_item_id,
    pm_name,
    pm_uom,
    planned_pm_qty,
    issued_pm_qty,
    remaining_pm_qty,
    over_issued_qty,
    is_optional_pm,
    is_override_pm,
    pm_blocker_class,
    allocation_approx_present,
    first_issue_date,
    last_issue_date,
    issue_vouchers,
    issue_source_keys,
    stock_qty
  FROM tmp_pm_blockers_snapshot_src
  ON CONFLICT (month_start, product_id, batch_number, pm_stock_item_id)
  DO UPDATE SET
    priority_rank = EXCLUDED.priority_rank,
    queue_lane = EXCLUDED.queue_lane,
    primary_state = EXCLUDED.primary_state,
    pm_gate_status = EXCLUDED.pm_gate_status,
    stage_rank = EXCLUDED.stage_rank,
    total_risk_reduction_units = EXCLUDED.total_risk_reduction_units,
    top_region = EXCLUDED.top_region,
    top_sku_id = EXCLUDED.top_sku_id,
    top_risk_reduction_units = EXCLUDED.top_risk_reduction_units,
    pm_name = EXCLUDED.pm_name,
    pm_uom = EXCLUDED.pm_uom,
    planned_pm_qty = EXCLUDED.planned_pm_qty,
    issued_pm_qty = EXCLUDED.issued_pm_qty,
    remaining_pm_qty = EXCLUDED.remaining_pm_qty,
    over_issued_qty = EXCLUDED.over_issued_qty,
    is_optional_pm = EXCLUDED.is_optional_pm,
    is_override_pm = EXCLUDED.is_override_pm,
    pm_blocker_class = EXCLUDED.pm_blocker_class,
    allocation_approx_present = EXCLUDED.allocation_approx_present,
    first_issue_date = EXCLUDED.first_issue_date,
    last_issue_date = EXCLUDED.last_issue_date,
    issue_vouchers = EXCLUDED.issue_vouchers,
    issue_source_keys = EXCLUDED.issue_source_keys,
    stock_qty = EXCLUDED.stock_qty;

  DELETE FROM public.pm_blockers_snapshot_current_month t
  WHERE t.month_start = v_month_start
    AND NOT EXISTS (
      SELECT 1
      FROM tmp_pm_blockers_snapshot_src s
      WHERE s.month_start = t.month_start
        AND s.product_id = t.product_id
        AND s.batch_number = t.batch_number
        AND s.pm_stock_item_id = t.pm_stock_item_id
    );

  -- =========================
  -- RM SOURCE (deduplicated)
  -- =========================
  DROP TABLE IF EXISTS tmp_rm_blockers_snapshot_src;

  DROP TABLE IF EXISTS pg_temp.sasv_rm_raw_stage;
  CREATE TEMP TABLE sasv_rm_raw_stage ON COMMIT DROP AS
  SELECT * FROM public.v_rm_blockers_priority_batches_current_month WHERE month_start = v_month_start;

  CREATE TEMP TABLE tmp_rm_blockers_snapshot_src ON COMMIT DROP AS
  WITH ranked AS (
    SELECT
      month_start,
      priority_rank,
      queue_lane,
      product_id,
      batch_number,
      primary_state,
      stage_rank,
      rm_gate_status,
      rm_pending_lines,
      pm_gate_status,
      total_risk_reduction_units,
      batch_id,
      rm_stock_item_id,
      rm_name,
      rm_uom,
      planned_rm_qty,
      issued_rm_qty,
      remaining_rm_qty,
      over_issued_qty,
      allocation_approx,
      has_unassigned_issues,
      last_issue_voucher_date,
      issue_vouchers,
      rm_trace_path,
      rm_blocker_class,
      is_optional_rm,
      rm_procurement_mode,
      row_number() OVER (
        PARTITION BY
          month_start,
          product_id,
          batch_number,
          rm_stock_item_id,
          rm_blocker_class
        ORDER BY
          last_issue_voucher_date DESC NULLS LAST,
          priority_rank NULLS LAST,
          batch_id DESC NULLS LAST
      ) AS rn
    FROM pg_temp.sasv_rm_raw_stage
    WHERE month_start = v_month_start
  )
  SELECT
    month_start,
    priority_rank,
    queue_lane,
    product_id,
    batch_number,
    primary_state,
    stage_rank,
    rm_gate_status,
    rm_pending_lines,
    pm_gate_status,
    total_risk_reduction_units,
    batch_id,
    rm_stock_item_id,
    rm_name,
    rm_uom,
    planned_rm_qty,
    issued_rm_qty,
    remaining_rm_qty,
    over_issued_qty,
    allocation_approx,
    has_unassigned_issues,
    last_issue_voucher_date,
    issue_vouchers,
    rm_trace_path,
    rm_blocker_class,
    is_optional_rm,
    rm_procurement_mode
  FROM ranked
  WHERE rn = 1;

  INSERT INTO public.rm_blockers_snapshot_current_month (
    month_start,
    priority_rank,
    queue_lane,
    product_id,
    batch_number,
    primary_state,
    stage_rank,
    rm_gate_status,
    rm_pending_lines,
    pm_gate_status,
    total_risk_reduction_units,
    batch_id,
    rm_stock_item_id,
    rm_name,
    rm_uom,
    planned_rm_qty,
    issued_rm_qty,
    remaining_rm_qty,
    over_issued_qty,
    allocation_approx,
    has_unassigned_issues,
    last_issue_voucher_date,
    issue_vouchers,
    rm_trace_path,
    rm_blocker_class,
    is_optional_rm,
    rm_procurement_mode
  )
  SELECT
    month_start,
    priority_rank,
    queue_lane,
    product_id,
    batch_number,
    primary_state,
    stage_rank,
    rm_gate_status,
    rm_pending_lines,
    pm_gate_status,
    total_risk_reduction_units,
    batch_id,
    rm_stock_item_id,
    rm_name,
    rm_uom,
    planned_rm_qty,
    issued_rm_qty,
    remaining_rm_qty,
    over_issued_qty,
    allocation_approx,
    has_unassigned_issues,
    last_issue_voucher_date,
    issue_vouchers,
    rm_trace_path,
    rm_blocker_class,
    is_optional_rm,
    rm_procurement_mode
  FROM tmp_rm_blockers_snapshot_src
  ON CONFLICT (
    month_start,
    product_id,
    batch_number,
    rm_stock_item_id,
    rm_blocker_class
  )
  DO UPDATE SET
    priority_rank = EXCLUDED.priority_rank,
    queue_lane = EXCLUDED.queue_lane,
    primary_state = EXCLUDED.primary_state,
    stage_rank = EXCLUDED.stage_rank,
    rm_gate_status = EXCLUDED.rm_gate_status,
    rm_pending_lines = EXCLUDED.rm_pending_lines,
    pm_gate_status = EXCLUDED.pm_gate_status,
    total_risk_reduction_units = EXCLUDED.total_risk_reduction_units,
    batch_id = EXCLUDED.batch_id,
    rm_name = EXCLUDED.rm_name,
    rm_uom = EXCLUDED.rm_uom,
    planned_rm_qty = EXCLUDED.planned_rm_qty,
    issued_rm_qty = EXCLUDED.issued_rm_qty,
    remaining_rm_qty = EXCLUDED.remaining_rm_qty,
    over_issued_qty = EXCLUDED.over_issued_qty,
    allocation_approx = EXCLUDED.allocation_approx,
    has_unassigned_issues = EXCLUDED.has_unassigned_issues,
    last_issue_voucher_date = EXCLUDED.last_issue_voucher_date,
    issue_vouchers = EXCLUDED.issue_vouchers,
    rm_trace_path = EXCLUDED.rm_trace_path,
    is_optional_rm = EXCLUDED.is_optional_rm,
    rm_procurement_mode = EXCLUDED.rm_procurement_mode;

  DELETE FROM public.rm_blockers_snapshot_current_month t
  WHERE t.month_start = v_month_start
    AND NOT EXISTS (
      SELECT 1
      FROM tmp_rm_blockers_snapshot_src s
      WHERE s.month_start = t.month_start
        AND s.product_id = t.product_id
        AND s.batch_number = t.batch_number
        AND s.rm_stock_item_id = t.rm_stock_item_id
        AND s.rm_blocker_class = t.rm_blocker_class
    );

  -- =========================
  -- ACTION PRIORITY SNAPSHOTS
  -- =========================

  DELETE FROM public.pm_issue_priority_snapshot_current_month
  WHERE month_start = v_month_start;

  INSERT INTO public.pm_issue_priority_snapshot_current_month
  SELECT * FROM (
 WITH params AS (
         SELECT date_trunc('month'::text, CURRENT_DATE::timestamp with time zone)::date AS month_start
        ), blockers AS (
         SELECT pg_temp.sasv_pm_raw_stage.month_start,
            pg_temp.sasv_pm_raw_stage.priority_rank,
            pg_temp.sasv_pm_raw_stage.queue_lane,
            pg_temp.sasv_pm_raw_stage.product_id,
            pg_temp.sasv_pm_raw_stage.batch_number,
            pg_temp.sasv_pm_raw_stage.primary_state,
            pg_temp.sasv_pm_raw_stage.pm_gate_status,
            pg_temp.sasv_pm_raw_stage.stage_rank,
            pg_temp.sasv_pm_raw_stage.total_risk_reduction_units,
            pg_temp.sasv_pm_raw_stage.top_region,
            pg_temp.sasv_pm_raw_stage.top_sku_id,
            pg_temp.sasv_pm_raw_stage.top_risk_reduction_units,
            pg_temp.sasv_pm_raw_stage.pm_stock_item_id,
            pg_temp.sasv_pm_raw_stage.pm_name,
            pg_temp.sasv_pm_raw_stage.pm_uom,
            pg_temp.sasv_pm_raw_stage.planned_pm_qty,
            pg_temp.sasv_pm_raw_stage.issued_pm_qty,
            pg_temp.sasv_pm_raw_stage.remaining_pm_qty,
            pg_temp.sasv_pm_raw_stage.over_issued_qty,
            pg_temp.sasv_pm_raw_stage.is_optional_pm,
            pg_temp.sasv_pm_raw_stage.is_override_pm,
            pg_temp.sasv_pm_raw_stage.pm_blocker_class,
            pg_temp.sasv_pm_raw_stage.allocation_approx_present,
            pg_temp.sasv_pm_raw_stage.first_issue_date,
            pg_temp.sasv_pm_raw_stage.last_issue_date,
            pg_temp.sasv_pm_raw_stage.issue_vouchers,
            pg_temp.sasv_pm_raw_stage.issue_source_keys
           FROM pg_temp.sasv_pm_raw_stage
          WHERE pg_temp.sasv_pm_raw_stage.month_start = (( SELECT params.month_start
                   FROM params))
        )
 SELECT month_start,
    pm_stock_item_id,
    pm_name,
    pm_uom,
    count(DISTINCT (product_id::text || '|'::text) || batch_number) AS blocked_batch_count,
    sum(remaining_pm_qty) AS total_remaining_pm_qty,
    sum(total_risk_reduction_units) AS total_risk_unlocked_units,
    sum(total_risk_reduction_units) / NULLIF(sum(remaining_pm_qty), 0::numeric) AS risk_per_pm_qty
   FROM blockers
  WHERE COALESCE(remaining_pm_qty, 0::numeric) > 0::numeric
  GROUP BY month_start, pm_stock_item_id, pm_name, pm_uom
) staged_aggregate WHERE month_start = v_month_start;


  DELETE FROM public.rm_issue_priority_snapshot_current_month
  WHERE month_start = v_month_start;

  INSERT INTO public.rm_issue_priority_snapshot_current_month
  SELECT * FROM (
 WITH params AS (
         SELECT date_trunc('month'::text, CURRENT_DATE::timestamp with time zone)::date AS month_start
        ), shortage_lines AS (
         SELECT b.month_start,
            b.product_id,
            b.batch_number,
            b.rm_stock_item_id,
            b.rm_name,
            b.rm_uom,
            b.remaining_rm_qty,
            b.total_risk_reduction_units
           FROM pg_temp.sasv_rm_raw_stage b
          WHERE b.month_start = (( SELECT params.month_start
                   FROM params)) AND b.rm_blocker_class = 'RM_SHORTAGE'::text AND COALESCE(b.remaining_rm_qty, 0::numeric) > 0::numeric
        ), batch_shortage_counts AS (
         SELECT s.month_start,
            s.product_id,
            s.batch_number,
            count(*) AS rm_shortage_line_count
           FROM shortage_lines s
          GROUP BY s.month_start, s.product_id, s.batch_number
        ), scored AS (
         SELECT l.month_start,
            l.rm_stock_item_id,
            l.rm_name,
            l.rm_uom,
            l.product_id,
            l.batch_number,
            l.remaining_rm_qty,
            l.total_risk_reduction_units,
            c.rm_shortage_line_count,
            l.total_risk_reduction_units / NULLIF(c.rm_shortage_line_count::numeric, 0::numeric) AS risk_share_units
           FROM shortage_lines l
             JOIN batch_shortage_counts c ON c.month_start = l.month_start AND c.product_id = l.product_id AND c.batch_number = l.batch_number
        )
 SELECT month_start,
    rm_stock_item_id,
    rm_name,
    rm_uom,
    count(DISTINCT ROW(product_id, batch_number)) AS blocked_batch_count,
    sum(remaining_rm_qty) AS total_remaining_rm_qty,
    sum(risk_share_units) AS total_risk_share_units,
    sum(risk_share_units) / NULLIF(sum(remaining_rm_qty), 0::numeric) AS risk_share_per_rm_qty
   FROM scored
  GROUP BY month_start, rm_stock_item_id, rm_name, rm_uom
) staged_aggregate WHERE month_start = v_month_start;


  DELETE FROM public.rm_unassigned_issues_snapshot_current_month
  WHERE month_start = v_month_start;

  INSERT INTO public.rm_unassigned_issues_snapshot_current_month
  SELECT * FROM (
 WITH params AS (
         SELECT date_trunc('month'::text, CURRENT_DATE::timestamp with time zone)::date AS month_start
        )
 SELECT month_start,
    rm_stock_item_id,
    max(rm_name) AS rm_name,
    max(rm_uom) AS rm_uom,
    count(DISTINCT ROW(product_id, batch_number)) AS affected_batches,
    sum(COALESCE(total_risk_reduction_units, 0::numeric)) AS total_risk_locked_units,
    max(last_issue_voucher_date) AS last_issue_voucher_date
   FROM pg_temp.sasv_rm_raw_stage b
  WHERE month_start = (( SELECT params.month_start
           FROM params)) AND rm_blocker_class = 'RM_UNASSIGNED_ISSUE'::text
  GROUP BY month_start, rm_stock_item_id
) staged_aggregate WHERE month_start = v_month_start;

  PERFORM pg_advisory_unlock(hashtext('refresh_blocker_snapshots_current_month'));

EXCEPTION
  WHEN OTHERS THEN
    PERFORM pg_advisory_unlock(hashtext('refresh_blocker_snapshots_current_month'));
    RAISE;
END;
$function$

COMMIT;
```
### Original definition for rollback (verify candidate preimage before executing)
```sql
CREATE OR REPLACE FUNCTION public.refresh_blocker_snapshots_current_month()
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'public', 'pg_temp'
AS $function$
DECLARE
  v_month_start date := date_trunc('month', current_date)::date;
  v_lock_ok boolean;
BEGIN
  v_lock_ok := pg_try_advisory_lock(hashtext('refresh_blocker_snapshots_current_month'));

  IF NOT v_lock_ok THEN
    RETURN;
  END IF;

  -- =========================
  -- PM SOURCE (deduplicated)
  -- =========================
  DROP TABLE IF EXISTS tmp_pm_blockers_snapshot_src;

  CREATE TEMP TABLE tmp_pm_blockers_snapshot_src ON COMMIT DROP AS
  WITH ranked AS (
    SELECT
      month_start,
      priority_rank,
      queue_lane,
      product_id,
      batch_number,
      primary_state,
      pm_gate_status,
      stage_rank,
      total_risk_reduction_units,
      top_region,
      top_sku_id,
      top_risk_reduction_units,
      pm_stock_item_id,
      pm_name,
      pm_uom,
      planned_pm_qty,
      issued_pm_qty,
      remaining_pm_qty,
      over_issued_qty,
      is_optional_pm,
      is_override_pm,
      pm_blocker_class,
      allocation_approx_present,
      first_issue_date,
      last_issue_date,
      issue_vouchers,
      issue_source_keys,
      stock_qty,
      row_number() OVER (
        PARTITION BY month_start, product_id, batch_number, pm_stock_item_id
        ORDER BY
          last_issue_date DESC NULLS LAST,
          first_issue_date DESC NULLS LAST,
          priority_rank NULLS LAST
      ) AS rn
    FROM public.v_pm_blockers_priority_batches_current_month
    WHERE month_start = v_month_start
  )
  SELECT
    month_start,
    priority_rank,
    queue_lane,
    product_id,
    batch_number,
    primary_state,
    pm_gate_status,
    stage_rank,
    total_risk_reduction_units,
    top_region,
    top_sku_id,
    top_risk_reduction_units,
    pm_stock_item_id,
    pm_name,
    pm_uom,
    planned_pm_qty,
    issued_pm_qty,
    remaining_pm_qty,
    over_issued_qty,
    is_optional_pm,
    is_override_pm,
    pm_blocker_class,
    allocation_approx_present,
    first_issue_date,
    last_issue_date,
    issue_vouchers,
    issue_source_keys,
    stock_qty
  FROM ranked
  WHERE rn = 1;

  INSERT INTO public.pm_blockers_snapshot_current_month (
    month_start,
    priority_rank,
    queue_lane,
    product_id,
    batch_number,
    primary_state,
    pm_gate_status,
    stage_rank,
    total_risk_reduction_units,
    top_region,
    top_sku_id,
    top_risk_reduction_units,
    pm_stock_item_id,
    pm_name,
    pm_uom,
    planned_pm_qty,
    issued_pm_qty,
    remaining_pm_qty,
    over_issued_qty,
    is_optional_pm,
    is_override_pm,
    pm_blocker_class,
    allocation_approx_present,
    first_issue_date,
    last_issue_date,
    issue_vouchers,
    issue_source_keys,
    stock_qty
  )
  SELECT
    month_start,
    priority_rank,
    queue_lane,
    product_id,
    batch_number,
    primary_state,
    pm_gate_status,
    stage_rank,
    total_risk_reduction_units,
    top_region,
    top_sku_id,
    top_risk_reduction_units,
    pm_stock_item_id,
    pm_name,
    pm_uom,
    planned_pm_qty,
    issued_pm_qty,
    remaining_pm_qty,
    over_issued_qty,
    is_optional_pm,
    is_override_pm,
    pm_blocker_class,
    allocation_approx_present,
    first_issue_date,
    last_issue_date,
    issue_vouchers,
    issue_source_keys,
    stock_qty
  FROM tmp_pm_blockers_snapshot_src
  ON CONFLICT (month_start, product_id, batch_number, pm_stock_item_id)
  DO UPDATE SET
    priority_rank = EXCLUDED.priority_rank,
    queue_lane = EXCLUDED.queue_lane,
    primary_state = EXCLUDED.primary_state,
    pm_gate_status = EXCLUDED.pm_gate_status,
    stage_rank = EXCLUDED.stage_rank,
    total_risk_reduction_units = EXCLUDED.total_risk_reduction_units,
    top_region = EXCLUDED.top_region,
    top_sku_id = EXCLUDED.top_sku_id,
    top_risk_reduction_units = EXCLUDED.top_risk_reduction_units,
    pm_name = EXCLUDED.pm_name,
    pm_uom = EXCLUDED.pm_uom,
    planned_pm_qty = EXCLUDED.planned_pm_qty,
    issued_pm_qty = EXCLUDED.issued_pm_qty,
    remaining_pm_qty = EXCLUDED.remaining_pm_qty,
    over_issued_qty = EXCLUDED.over_issued_qty,
    is_optional_pm = EXCLUDED.is_optional_pm,
    is_override_pm = EXCLUDED.is_override_pm,
    pm_blocker_class = EXCLUDED.pm_blocker_class,
    allocation_approx_present = EXCLUDED.allocation_approx_present,
    first_issue_date = EXCLUDED.first_issue_date,
    last_issue_date = EXCLUDED.last_issue_date,
    issue_vouchers = EXCLUDED.issue_vouchers,
    issue_source_keys = EXCLUDED.issue_source_keys,
    stock_qty = EXCLUDED.stock_qty;

  DELETE FROM public.pm_blockers_snapshot_current_month t
  WHERE t.month_start = v_month_start
    AND NOT EXISTS (
      SELECT 1
      FROM tmp_pm_blockers_snapshot_src s
      WHERE s.month_start = t.month_start
        AND s.product_id = t.product_id
        AND s.batch_number = t.batch_number
        AND s.pm_stock_item_id = t.pm_stock_item_id
    );

  -- =========================
  -- RM SOURCE (deduplicated)
  -- =========================
  DROP TABLE IF EXISTS tmp_rm_blockers_snapshot_src;

  CREATE TEMP TABLE tmp_rm_blockers_snapshot_src ON COMMIT DROP AS
  WITH ranked AS (
    SELECT
      month_start,
      priority_rank,
      queue_lane,
      product_id,
      batch_number,
      primary_state,
      stage_rank,
      rm_gate_status,
      rm_pending_lines,
      pm_gate_status,
      total_risk_reduction_units,
      batch_id,
      rm_stock_item_id,
      rm_name,
      rm_uom,
      planned_rm_qty,
      issued_rm_qty,
      remaining_rm_qty,
      over_issued_qty,
      allocation_approx,
      has_unassigned_issues,
      last_issue_voucher_date,
      issue_vouchers,
      rm_trace_path,
      rm_blocker_class,
      is_optional_rm,
      rm_procurement_mode,
      row_number() OVER (
        PARTITION BY
          month_start,
          product_id,
          batch_number,
          rm_stock_item_id,
          rm_blocker_class
        ORDER BY
          last_issue_voucher_date DESC NULLS LAST,
          priority_rank NULLS LAST,
          batch_id DESC NULLS LAST
      ) AS rn
    FROM public.v_rm_blockers_priority_batches_current_month
    WHERE month_start = v_month_start
  )
  SELECT
    month_start,
    priority_rank,
    queue_lane,
    product_id,
    batch_number,
    primary_state,
    stage_rank,
    rm_gate_status,
    rm_pending_lines,
    pm_gate_status,
    total_risk_reduction_units,
    batch_id,
    rm_stock_item_id,
    rm_name,
    rm_uom,
    planned_rm_qty,
    issued_rm_qty,
    remaining_rm_qty,
    over_issued_qty,
    allocation_approx,
    has_unassigned_issues,
    last_issue_voucher_date,
    issue_vouchers,
    rm_trace_path,
    rm_blocker_class,
    is_optional_rm,
    rm_procurement_mode
  FROM ranked
  WHERE rn = 1;

  INSERT INTO public.rm_blockers_snapshot_current_month (
    month_start,
    priority_rank,
    queue_lane,
    product_id,
    batch_number,
    primary_state,
    stage_rank,
    rm_gate_status,
    rm_pending_lines,
    pm_gate_status,
    total_risk_reduction_units,
    batch_id,
    rm_stock_item_id,
    rm_name,
    rm_uom,
    planned_rm_qty,
    issued_rm_qty,
    remaining_rm_qty,
    over_issued_qty,
    allocation_approx,
    has_unassigned_issues,
    last_issue_voucher_date,
    issue_vouchers,
    rm_trace_path,
    rm_blocker_class,
    is_optional_rm,
    rm_procurement_mode
  )
  SELECT
    month_start,
    priority_rank,
    queue_lane,
    product_id,
    batch_number,
    primary_state,
    stage_rank,
    rm_gate_status,
    rm_pending_lines,
    pm_gate_status,
    total_risk_reduction_units,
    batch_id,
    rm_stock_item_id,
    rm_name,
    rm_uom,
    planned_rm_qty,
    issued_rm_qty,
    remaining_rm_qty,
    over_issued_qty,
    allocation_approx,
    has_unassigned_issues,
    last_issue_voucher_date,
    issue_vouchers,
    rm_trace_path,
    rm_blocker_class,
    is_optional_rm,
    rm_procurement_mode
  FROM tmp_rm_blockers_snapshot_src
  ON CONFLICT (
    month_start,
    product_id,
    batch_number,
    rm_stock_item_id,
    rm_blocker_class
  )
  DO UPDATE SET
    priority_rank = EXCLUDED.priority_rank,
    queue_lane = EXCLUDED.queue_lane,
    primary_state = EXCLUDED.primary_state,
    stage_rank = EXCLUDED.stage_rank,
    rm_gate_status = EXCLUDED.rm_gate_status,
    rm_pending_lines = EXCLUDED.rm_pending_lines,
    pm_gate_status = EXCLUDED.pm_gate_status,
    total_risk_reduction_units = EXCLUDED.total_risk_reduction_units,
    batch_id = EXCLUDED.batch_id,
    rm_name = EXCLUDED.rm_name,
    rm_uom = EXCLUDED.rm_uom,
    planned_rm_qty = EXCLUDED.planned_rm_qty,
    issued_rm_qty = EXCLUDED.issued_rm_qty,
    remaining_rm_qty = EXCLUDED.remaining_rm_qty,
    over_issued_qty = EXCLUDED.over_issued_qty,
    allocation_approx = EXCLUDED.allocation_approx,
    has_unassigned_issues = EXCLUDED.has_unassigned_issues,
    last_issue_voucher_date = EXCLUDED.last_issue_voucher_date,
    issue_vouchers = EXCLUDED.issue_vouchers,
    rm_trace_path = EXCLUDED.rm_trace_path,
    is_optional_rm = EXCLUDED.is_optional_rm,
    rm_procurement_mode = EXCLUDED.rm_procurement_mode;

  DELETE FROM public.rm_blockers_snapshot_current_month t
  WHERE t.month_start = v_month_start
    AND NOT EXISTS (
      SELECT 1
      FROM tmp_rm_blockers_snapshot_src s
      WHERE s.month_start = t.month_start
        AND s.product_id = t.product_id
        AND s.batch_number = t.batch_number
        AND s.rm_stock_item_id = t.rm_stock_item_id
        AND s.rm_blocker_class = t.rm_blocker_class
    );

  -- =========================
  -- ACTION PRIORITY SNAPSHOTS
  -- =========================

  DELETE FROM public.pm_issue_priority_snapshot_current_month
  WHERE month_start = v_month_start;

  INSERT INTO public.pm_issue_priority_snapshot_current_month
  SELECT *
  FROM public.v_pm_issue_priority_current_month
  WHERE month_start = v_month_start;


  DELETE FROM public.rm_issue_priority_snapshot_current_month
  WHERE month_start = v_month_start;

  INSERT INTO public.rm_issue_priority_snapshot_current_month
  SELECT *
  FROM public.v_rm_issue_priority_current_month
  WHERE month_start = v_month_start;


  DELETE FROM public.rm_unassigned_issues_snapshot_current_month
  WHERE month_start = v_month_start;

  INSERT INTO public.rm_unassigned_issues_snapshot_current_month
  SELECT *
  FROM public.v_rm_unassigned_issues_current_month
  WHERE month_start = v_month_start;

  PERFORM pg_advisory_unlock(hashtext('refresh_blocker_snapshots_current_month'));

EXCEPTION
  WHEN OTHERS THEN
    PERFORM pg_advisory_unlock(hashtext('refresh_blocker_snapshots_current_month'));
    RAISE;
END;
$function$

```
- 20 Dec — Full job40 candidate and exact original definition prepared; no production changes. 3/12 verified.

## Gate 08 — direct dependency audit
Live definitions confirm RM reservation (37) reads priority MV (36); PM reservation (38) reads live priority view; blockers (40), execution gates (41), leverage (42/43) read blocker views using reservation snapshots; material status (44) reads reservations; priority snapshot (39) reads MV, reservations and material status. Current 37 before 36 and 40/41 before 37/38 are direct sequencing defects within each cycle. Candidate topological order: 36 → 37 → 38 → 44 → 39 → 40 → 41 → 42 → 43, with 27 preceding if transitive dependency confirms. This is not yet a schedule: verify transitive dependencies/cycles, other callers, morning/night timing and freshness; prefer success-gated coordination rather than assuming fixed offsets guarantee success. Preserve separate daytime 39 refresh and independent 41 fallback. No cron edits applied. 3/12 verified.


## 20 Dec 2026 15:09 IST — owner-directed server handoff
Owner changes implementation responsibility: ChatGPT maintains this ledger and specifies packages only; Claude implements server changes in one consolidated run where feasible. This supersedes earlier assignment of implementation responsibility, not any safety, approval, scope, rollback, acceptance or observation rule. No client package until server regression passes; fresh chat thereafter.
- Gate 09: PM live comparison 640 raw / 71 aggregate / zero differences. RM single-source live sample 2,416 raw, 131 priority, 273 unassigned, zero ambiguous dedup ties, zero duplicate priority keys; independent aggregate formulations on same raw sample both zero differences (14.029s connector elapsed, not isolated database runtime). Not full function parity or production deployment.
- Candidate and rollback committed to docs/db-stability-2026-12/WP03_BLOCKERS_STAGED_CANDIDATE.sql (9664b01598cb8d15b0025cde58de0c7d2e4c5a1a), WP03_BLOCKERS_STAGED_ROLLBACK.sql (5ba6f526543aa9dad9d1867f118b4d2479f68d3f), WP03_RM_SINGLE_SOURCE_ACCEPTANCE.sql (77d314b23a27eb5f39721a163b9ab60375c4df4e). These are review inputs, not applied migrations. Validate actual live preimages, temp relation security, lock coordination between both writers, timestamp and non-current-month behavior, and exact rollback before deployment. No production changes claimed.
- Server package scope: gates 08–10, verification of 01–05 and 11–12 server portions; gate 07 secure scheduler design/implementation only with deployment approval, gate 06 prior anon-preservation decision remains binding. Keep monitor NOLOGIN; no credentials in pg_net. No client edits, compute upgrade, blind migration replay, unapproved merge or new unrelated work.
- Allowed writes: new narrowly scoped supabase/migrations/*_db_stability_*.sql, supabase/tests/db_stability/**, supabase/rollback-evidence/db-stability-20261220/**, docs/db-stability-2026-12/**; supabase/functions/cleanup-raw/** only for separately approved security package. Existing migrations immutable. All other files off limits unless owner explicitly expands scope.
- Mandatory regressions: symmetric EXCEPT ALL for all five snapshot outputs against original same-input baseline, exact columns/types/keys/ACL/owner/signatures/defaults, null/zero/duplicate/tie/empty and month rollover cases, stale-row removal and other-month isolation, timestamp semantics, repeated/concurrent calls and failure rollback, temp schema spoofing prevention, measured isolated runtime/temp IO improvement without raising resource limits, C2 fingerprint/generation atomicity and failure preservation, cron dependency success/frequency/freshness and rollback, existing job48/ETL/probe/lab/monitor guards, existing relevant server CI. Scheduled acceptance and 72h observation remain separate from code regression. Record exact commands/results and blockers; no invented passes.
- Progress remains 3/12 verified (25%); candidate readiness is not gate completion. No client package generated.

## S1 incident checkpoint — 20 Dec 2026 IST (receipt supplied by owner; exact incident time pending)
Claude reports migration 20261220100257_db_stability_wp03_blockers_staged_refresh deployed, guarded preimages/postimages matched, shared bounded publication lock and transaction-level locks implemented. Branch claude/peaceful-mendel-l6w5mm commit 8afa0fc, no PR yet. PG16.15 fixture 109 assertions passed, parallel concurrency passed; R01–R11 fixture only, R12 incomplete, R13–R20 not run. Original production job40 111.65s, 99,947 temp blocks (~781 MiB); candidate runtime and live parity unknown. Heavy validation calls timed out, database reportedly unreachable >10 minutes despite ACTIVE_HEALTHY platform status. Cause unproven; no independent live check in this documentation update. SERVER REGRESSION FAIL. S2–S5 not completed, no schedule changes reported. Gate09 deployed/unaccepted, 3/12 verified. Preserve existing migration immutability; unrelated CRLF change excluded by Claude.
Containment recommendation: no immediate rollback or heavy retries; stop further implementation, inspect platform logs/metrics, once connectivity returns use lightweight uptime/session/lock/provenance/fingerprint checks, identify lingering validation backend. Review retention versus guarded rollback before next job40 at 22:00 UTC (21 Dec 03:30 IST); if recovery or safe execution cannot be established, seek owner approval for temporary containment of affected schedules with explicit freshness impact and restoration plan. Do not leave risk unattended. No production changes by ChatGPT, no client package. All existing approval and observation rules retained. Exact recovery decision remains with owner.

## Incident recovery receipt — 20 Dec 2026 10:22 UTC / 15:52 IST (Claude-reported)
Claude branch claude/peaceful-mendel-l6w5mm commit 2ab7373 reports database still unreachable, postgres logs last 10:03:31 UTC, gateway last 10:03:56 UTC, all log sources silent thereafter; control plane ACTIVE_HEALTHY, no health findings, no infrastructure metrics access. Last logged session start 19 Dec 12:28:54 UTC predates outage. Validation call carried 80s statement timeout; backend status unknown. Cause unproven; no heavy retries, migrations or rollback reported. Expected S1 fingerprint prefixes job40 4419500d and job41 7760afad; verify full hashes against migration. ChatGPT recommendation (not owner approval): retain provisionally, no automatic rollback on unexplained restart alone. On recovery check uptime, sessions, locks, migration, full fingerprints, ACL and cron results using lightweight queries only. Before 21:30 UTC / 21 Dec 03:00 IST review safety for 22:00 UTC / 03:30 IST scheduled job40; if unsafe or unverified seek owner approval for temporary affected-job containment with freshness impact and restoration plan. No manual refresh. Escalate outage to Supabase Support; no assumption that monitoring or scheduled checks will execute. S2–S5 suspended, no client package, no upgrade. Existing migration CRLF discrepancy untouched. 3/12 verified, server regression FAIL. No independent live check or production change by ChatGPT in this update.

## Containment checkpoint — 20 Dec 2026 IST
Claude receipt commit 4cceb7f: no probes since 10:22 UTC; last state unreachable. S1 provisionally retained, S2–S5 suspended, no rollback/compute/client changes. Support draft docs/db-stability-2026-12/SUPPORT_ESCALATION_DRAFT_20261220.md on Claude branch; submission pending. Pre-run gate 21:30 UTC / 21 Dec 03:00 IST; job40 22:00 UTC and job41 five minutes later. If gate passes observe scheduled execution only; otherwise seek explicit owner approval to pause only 40/41, preserve last good snapshots and restore exact schedules after recovery. ChatGPT recommends owner authorise one-time reminder and earlier evening recovery assessment; reminder not created or verified by ChatGPT. No assumption of unattended monitoring. No production queries or changes in this update. 3/12 verified, server regression FAIL. Existing rules retained.

## Reminder registration checkpoint — 20 Dec 2026 IST
Claude receipt commit 28893e2 reports enabled one-time task trig_01FDSwTehzkxpff9hTWS1nHV, bound to session_018KJKkxy1Dq5rmR1M6iCTdx, scheduled 20 Dec 21:30 UTC / 21 Dec 03:00 IST. Registration read back by Claude; independent execution and delivery not verified. Best-effort only, not monitoring. If no receipt by 21:45 UTC / 03:15 IST, owner/new session must perform lightweight pre-run assessment; if safety cannot be established seek explicit approval for temporary 40/41 containment. No automatic rollback, pause, heavy refresh or migration. Last known database state unreachable at 10:22 UTC; no newer probes reported. Support submission pending. S1 provisionally retained, S2–S5 and client suspended, unrelated existing migration line endings untouched. 3/12 verified; server regression FAIL. No production changes or independent checks by ChatGPT. Existing safeguards retained.


## Independent recovery verification — 20 Dec 2026 16:06–16:08 IST
- SQL connectivity restored. PostgreSQL start remains 19 Dec 17:58:54 IST (no additional restart detected). At 16:06:27 IST: zero other active/long queries, ungranted locks or running cron jobs. Five client backends vs max_connections 60 in subsequent sample; point-in-time only.
- Actual cron history confirms interruption: 65, 68, 76 and 82 started 10:05:01 UTC, ended 10:34:32 UTC with job startup timeout; 78 started 10:04 UTC and ended 10:34:32 with statement timeout in ei_alerts_reporting_signals via app_private.ei_alerts_dispatch. ~29–30 min stall, cause unproven; no proof S1 caused it. Workers resumed 10:35/10:36 UTC. Add interval and errors to Support escalation; no heavy probes.
- S1 verified live: migration 20261220100257_db_stability_wp03_blockers_staged_refresh; job40 hash 4419500d44fbe4a71c5e626db61d726d, job41 7760afadb8f3ad9dc0d3f557c1146f99, ACLs postgres/authenticated/service_role EXECUTE unchanged, invoker/definer unchanged. Remote migration statement matches Claude branch claude/peaceful-mendel-l6w5mm file after trailing newline/line-ending normalization (blob 5aaf60afa7b5b098218be91c2ffeeb477de20ec5). Do not replay or duplicate in #656. No additional production DDL or rollback in recovery check.
- Jobs 40/41 remain active, no post-S1 scheduled run yet. Last 40 pre-S1 failed 120.1s; 41 succeeded 88.5s. C2 FRESH generation 70, 2618 rows, refresh 50.807s, no error, materialized 14:25 IST. Job48 morning succeeded, 83/84 first scheduled acceptance pending, monitor_ro NOLOGIN verified.
- Gate08 prior candidate topological order superseded: transitive catalog graph shows priority queue and its serving MV depend on both RM/PM reservation snapshots, while 37 reads priority MV and 38 reads live priority view. Feedback cycle, not a DAG; preserve sequence until confirmed business semantics. Blocker source graph does not include the five S1 target tables. Do not reorder merely to eliminate apparent direct inversion.
- Independent ChatGPT finite read-only overnight task saved successfully: 21 Dec 03:00 IST pre-run safety and 09:00 IST post-night/morning scheduled acceptance, two occurrences then ends. Separate task hit account five-task limit and was consolidated. Existing Claude reminder remains as reported, delivery not yet verified. No automatic DDL, pause or rollback; if unsafe notify owner and obtain explicit approval for affected-job containment. No further implementation until stability evidence; S2–S5 suspended. Support submission pending. Micro retained, no upgrade, no client changes/merge. 72h observation not started.
- **3/12 fully verified (25%); S1 applied but full live server regression remains incomplete/FAIL.** Recovery check passed; actual runtime and parity unverified. Owner can conserve Claude allowance and focus on e-Aushadhi while awaiting finite evidence.

## Overnight pre-run safety assessment — 21 Dec 2026 03:04:46 IST (20 Dec 21:34:46 UTC)
Independent bounded read-only SQL succeeded (8s statement timeout, 1s lock timeout). Postmaster start unchanged 19 Dec 12:28:54 UTC / 17:58:54 IST; 5 client backends of 60, no other active or idle-in-transaction sessions, zero ungranted locks and advisory locks. S1 migration 20261220100257 present; exact job40 hash 4419500d44fbe4a71c5e626db61d726d and job41 7760afadb8f3ad9dc0d3f557c1146f99 match, invoker/definer respectively unchanged. Jobs40/41 active at 0 2,22 and 5 2,22 UTC; next 03:30/03:35 IST. Last 30 minutes: job65 30 runs max 0.085s, 68 6 max 11.710s, 76 6 max 0.047s, 78 30 max 3.904s, 82 30 max 2.992s, 83 3 max 1.603s; all zero failures. No failed cron records in preceding two hours. Job48/79/84 active, schedules unchanged. Job83 scheduled execution success observed but deletion/protected-row metrics not yet verified. No live host memory/swap/IO metrics in this SQL sample. Pre-run catalog/state gate passes at sample; no evidence requiring temporary containment now. Retain S1 provisionally, allow normal scheduled execution, no manual refresh. This is not assurance of future resource headroom or full live parity; next 09:00 IST scheduled acceptance checks. 3/12 verified, server regression remains incomplete/FAIL; S2–S5 suspended. No production mutations, no rollback, no cron pause, no compute change, no merge. Support escalation remains pending confirmation.

## 21 Dec 2026 07:33 IST — PM profiling receipt and scope recommendation
Claude reports isolated PM source profiling on branch claude/db-stability-wp03-profiling-1797813434, no PR: 1,412 output rows, ~571,000 buffer accesses (~4.36 GiB cumulative block activity, not necessarily physical reads), ~157 MB temp writes, 5,681 plan lines, repeated shared subqueries; runtime not captured. Pre/post safety checks reportedly clean; no independent verification in this update. RM, job41 and job79 unprofiled. Proposed shared-result rewrite is not implemented; 10x buffer reduction and near-zero temp writes are proposed targets, not proven or binding acceptance. Claude reports job72 success at 00:15 UTC, retry check planned 02:20 UTC; actual job84 outcome pending. Recommend defer further heavy profiling and source-view implementation until 09:00 IST scheduled acceptance of S1 and review of actual job40/41 outcomes. Retain monitor_ro NOLOGIN; defer e-Aushadhi anon changes; lab correction recommended for acceptance subject to CI and migration alignment and owner merge approval. No new production changes or owner approval inferred. Existing CRLF immutability, Micro compute, security and observation rules retained. Gate count 3/12 pending actual scheduled evidence; server regression not accepted. Client package deferred.

## 21 Dec 2026 — Claude profiling closure checkpoint
Claude reports only 45 filtered lines of 5681-line PM plan preserved in docs/db-stability-2026-12/evidence/PM_BLOCKERS_VIEW_PROFILE_2026-12-21.md on claude/db-stability-wp03-profiling-1797813434; full plan and elapsed runtime absent. Round 2 cancelled; no rewrite implemented. Do NOT recapture plan at 09:00 IST: finite acceptance task is lightweight read-only only; separate approval and safe window needed for profiling. Job84 outcome pending. Claude reports PR654 aligned to live migration 20261220042735, ACL postgres/authenticated/service_role, anon and monitor_ro denied, clean mergeable with sole Netlify preview success; preview is not comprehensive server regression evidence. Prior ChatGPT lab server verification remains valid; no merge authorised. monitor_ro NOLOGIN, pg_net risk not accepted, e-Aushadhi anon changes deferred, Micro retained. Claude branch WORKFLOW_LEDGER.md records proposal and queue. Canonical ledger remains authoritative for closure. No new production checks or changes by ChatGPT in this update. 3/12 verified pending scheduled acceptance, client deferred, 72h closure not started. Preserve all prior safeguards.

## 21 Dec 2026 09:04:36 IST — finite morning acceptance receipt
Bounded read-only SQL (8s statement/1s lock timeout) succeeded. Postmaster start unchanged 19 Dec 12:28:54 UTC; zero other active queries, lock waits, advisory locks. Both S1 hashes exact match. Actual scheduled runs IST: job40 03:30 34.889s, 07:30 33.589s; job41 03:35 26.019s, 07:35 26.405s; all succeeded. Job40 ~69–70% shorter than 111.65s original validation baseline (different workload/time, not controlled benchmark), job41 ~70% shorter than prior 88.49s maximum. Job48 04:20 1.657s, 08:20 1.274s both success. Three aggregate snapshots all refreshed 07:35 IST: PM71, RM131, unassigned273 rows; not full multiset parity. Job83 ten successes, each 2000 deleted, total 20000; eligible 131255→111255, logged elapsed 316.8–4811.7ms; protected-row post-run integrity not independently revalidated, gate04 remains partial. Job72 05:45 success 0.107s, job84 07:45 success 0.607s; live retry command returns on primary success within 4h, hence expected no-op branch corroborated; prior rollback retry/idempotency tests plus scheduled success satisfy gate05, no actual failed-primary retry triggered tonight. C2 FRESH gen75, 2618 rows, materialised 06:25 IST, refresh57.33222s, no error; job79 five successful runs, two full 54.012/57.384s, three <0.1s; optimisation remains open. Since 03:00 IST workers65/68/76/78/82 respectively 365/73/73/365/365 runs, zero failures, maxima 0.147/0.399/28.927/19.815/32.101s; no failed cron record across any job in window. No host metrics or per-run temp IO measured. Supabase skill URI unavailable and skill list empty; direct bounded SQL connector succeeded. Gate05 advanced, 4/12 verified (33.3%); gate09 scheduled performance passed but full regression remains incomplete, gate04 partial. Retain S1, no containment/rollback/upgrade recommended now. Defer further PM rewrite/profiling until separate approval and controlled safe window; prioritise repository alignment, outstanding security design and full regression plan; preserve feedback cycle, no automatic cron reorder. S2–S5 implementation and client remain deferred pending owner decision. No production mutations, no merges, no 72h closure. Finite two-check task complete.

## 21 Dec 2026 11:01:39 IST — new restart and server package receipt
Owner reports unhealthy then healthy. Independent bounded read-only SQL confirms new postmaster start 05:25:45.711887 UTC (10:55:45 IST), checked 05:31:39 UTC, zero other active queries, lock waits or advisory locks. Recent limited cron sample shows job82 completed 05:25:22 UTC (21.72s), job76 completed 05:25:01 UTC, both before restart; workers82/76 subsequently succeeded. No causal attribution; host metrics and restart reason unknown. Support escalation urgent. Retain S1 provisionally, suspend heavy production profiling and new production changes; reassess compute after Support evidence, no upgrade authorised. Observation not started/closed. Claude reports draft PR662 additive S1 migration and evidence, PG16.15 108 assertions and 15 concurrency checks passed (earlier 109 counted closing line), PG17 blocked, R12/R13/R20 outstanding; R14 is cron coordination, not PG17. R15 job48, R16 ETL, R17 retry, R18 security guards, R19 provenance/rollback, R20 PG16/17 existing CI. Claude reports gate04 protected integrity checks passed, 111685 eligible, 26 queued/1 in-progress/2 error intact, ten batches 20000 deleted; gate count 5/12 per Claude receipt, not independently revalidated here. Job84 no-op 0.61s, eight daily jobs zero duplicates; 37 retro jobs separate job74 key. PR645 merged per Claude, 651/652/654/656/662 not approved for blanket merge. Claude's claimed canonical update not visible on this branch before append; reconcile branch-specific receipt. Recommend official PG17 isolated binaries only, no third-party binary workaround; cleanup-raw isolated design/test subject to owner scope approval, deployment separate. No client package, no production mutation, no merge. Preserve migration bytes; local skip-worktree is not a repository fix. Full server acceptance remains incomplete.

## 21 Dec 2026 — owner dashboard evidence, 10:25–11:25 IST
Owner supplied three screenshots covering confirmed 10:55:45 IST restart. Dashboard summary CPU avg12%, RAM avg37%, disk avg57%, peak DB connections17/60. Physical RAM line 953.67 MB; memory commitment marked SEVERE, visually ~1.8–2.1 GB before restart repeatedly near/above threshold lines, falls to ~1.2–1.4 GB around restart; swap occupancy visually ~700–950 MB before restart then sharp drop and later partial recovery. Values approximate from chart, not exported samples. Swap occupancy is not swap activity, committed memory not resident RAM, no OOM proof. No sustained CPU/IOPS/throughput saturation visible; disk usage22.53 GB of displayed39.3 GB; database21.36 GB of provisioned40 GB. Four largest costing snapshot objects 4.1+3.38+2.98+1.56=12.02 GB (~56.3% database); no deletion authorised, retention/consumer audit separately. Memory pressure leading hypothesis, Support root cause needed; request Postgres logs around 10:50–11:00 IST and host OOM/cgroup/restart reason. Reconsider Small compute as mitigation after owner approval; no upgrade or production mutation. S1 retained, heavy profiling deferred, 5/12 reported verified unchanged; full stability unaccepted.

## 21 Dec 2026 — owner PostgreSQL log exports independently inspected
Files supabase_logs (1).csv (3 rows) and supabase_logs (2).csv (2 rows), four unique IDs. UTC messages: 05:25:45.716 database system was interrupted; last known up at 2026-12-21 05:22:34 UTC; 05:25:45.912 database system was not properly shut down; automatic recovery in progress; 05:25:45.964 checkpoint starting: end-of-recovery immediate wait; 05:25:46.041 database system is ready to accept connections. Confirms unclean shutdown and crash recovery, not actual outage duration or OOM cause. Dashboard severe commitment and swap occupancy strengthen memory pressure hypothesis; host termination reason requires Support. Recommend Small compute as mitigation subject to owner approval, preserve optimisation and no heavy profiling. No production change or merge. 5/12 reported verified unchanged, stability not accepted.

## 21 Dec 2026 — owner compute upgrade and initial acceptance
Owner reports Micro to Small upgrade completed. Read-only verification at 06:34:16 UTC (12:04:16 IST): ACTIVE_HEALTHY, PostgreSQL 17.4.1.45, postmaster start 06:32:42.366723 UTC (12:02:42 IST), max_connections 90 (previous 60), five client connections, zero lock waits. Six post-start cron runs (65/78/82 at 06:33 and 06:34 UTC) succeeded. Compute SKU owner-reported, not independently exposed by project API. Initial recovery PASS; sustained stability, ETL, signed-in app, memory/swap telemetry and heavy scheduled cycle acceptance pending. Begin compute-only 72h observation from restart, not final integrated acceptance. Support draft remains unsent per owner receipt. No further production changes, heavy profiling or merges performed. Preserve existing schedules and S1; 5/12 reported verified unchanged. Reassess compute after 2–4 weeks of evidence and optimisation, not automatic downgrade.

## 22 Dec 2026 — post-upgrade morning observation
Read-only checks 02:52:48 UTC (08:22:48 IST): ACTIVE_HEALTHY, postmaster unchanged 2026-12-21 06:32:42.366723 UTC, uptime 20h20m, 6/90 client connections, zero lock waits. All 4,267 recorded cron runs since upgrade succeeded, zero other statuses. Job counts/max seconds: 40 2/27.087 (mean26.457), 41 2/22.456 (mean22.346), 48 2/1.184, 65 1220/2.313, 68 244/0.051, 76 244/9.750, 78 1220/16.516, 79 19/41.094, 81 1/23.293, 82 1220/26.043, 83 10/3.321, 84 1/2.659. Job72 success 0.046s. Compared with pre-upgrade S1 scheduled means 34.239 and 26.212s, jobs40/41 now ~23%/~15% faster, uncontrolled comparison. ETL: 354 done created since upgrade, latest finish 02:52:57 UTC; 394 queued oldest 02:20 UTC, one in_progress created 02:30 UTC, zero running >1h and zero queued due >1h; two historical errors last finish Dec20 00:00 UTC. Fresh processing, queue not drained; no evidence of stranded work under one-hour criterion. Host memory commitment/swap telemetry unavailable via current connector, no inference of improvement; request dashboard 24h screenshots. Supabase skill unavailable in current runtime (empty skill list), bounded read-only checks succeeded. Interim observation PASS for database/cron, continue observation until at least Dec24 06:32:42 UTC; no final stability acceptance. Existing gate count unchanged by this check; no production changes, profiling or merges.
