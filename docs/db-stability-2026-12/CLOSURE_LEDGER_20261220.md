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
| 09 | Query optimisation jobs 40 & 41 | APPLIED / PRODUCTION ACCEPTANCE PENDING (migration 20261220100257) | job 40 ~120s timeout; job 41 ~88s; both write same PM priority, RM priority, RM unassigned snapshot tables from expensive source views (see findings below) | profile isolated and preserve raw source multiplicity, freshness timestamps, outputs and ACLs; stage guarded migration/rollback |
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

## 20 Dec 2026 ~15:30-16:00 IST — Claude server package run (S1 only; INCIDENT OPEN)
**Verified gate count stays 3/12.** Gate 09 is deployed but NOT accepted: production-scale parity, post-deploy runtime and first scheduled run are outstanding.
- **Deployed:** migration `20261220100257_db_stability_wp03_blockers_staged_refresh` (file `supabase/migrations/20261220100257_db_stability_wp03_blockers_staged_refresh.sql`). Live preimage guards passed on production (function md5 d89f5438.../b0cce548..., three aggregate-view md5s, owners). Live postimage md5 4419500d44fbe4a71c5e626db61d726d (job 40) and 7760afadb8f3ad9dc0d3f557c1146f99 (job 41) equal the fixture build of the same file. Owner, SECURITY DEFINER flag, search_path and ACL unchanged.
- **Design changes vs the prepared candidate:** (1) added a shared advisory lock `sasv.blocker_aggregate_publication`, taken after each function's own try-lock and before any staging, 60 s bounded wait, fixed order (no deadlock), so jobs 40 and 41 cannot interleave aggregate publication and a waiting writer recomputes from fresh data; (2) own-key skip contracts retained (job 40 silent, job 41 NOTICE); (3) transaction-level locks replace the original session locks and the unlock/exception handler (cannot leak); (4) owner guard and postimage attribute assertion added.
- **Fixture evidence (PostgreSQL 16.15, isolated):** `supabase/tests/db_stability/run_wp03_local.sh` 109 assertions PASS / 0 FAIL: R01 contract, symmetric EXCEPT ALL parity of all five outputs (random x12 seeds, exact duplicates, null/zero/negative, high precision, unassigned only, empty + stale rows, next-month rows, non-current-month calls, changed-view fallback), grain, lifecycle, repeated calls, injected failure at last publication step (no partial publication), NOT NULL failure, spoofing with decoy public/temp relations and functions. Source evaluations: job 40 PM/RM 2/3 -> 1/1; job 41 1/2 -> 1/1. `run_wp03_concurrency.sh` all PASS (job 41 waits behind job 40; second job 40 skips in ~35 ms; newest-source ordering; 20 simultaneous launches no error/deadlock; 60 s lock timeout fails cleanly, snapshot untouched). The rollback script reproduces the exact live preimage md5s.
- **Production measurements:** one PM source evaluation 13.0 s exec (0.6 s plan). ORIGINAL job 40 measured in rolled-back transaction 111.65 s, temp blocks read 65,582 / written 99,947 (~781 MB), against a 2 min statement timeout (cron history 109-133 s, 4/6 failed). The replacement's own production timing was NOT obtained.
- **Incident:** two heavy rolled-back validation calls were issued through the SQL tool (first one cancelled client-side at 85 s after the original finished; second, the new job 40 plus comparisons, timed out at 60 s). After the second, the database stopped accepting connections (project status reported ACTIVE_HEALTHY; connection timeouts for >10 min). Cause unproven; my validation call is the leading suspect (Micro instance). No further production queries issued. Not yet known whether the deployed functions or any scheduled job were affected.
- **Not done in this run:** S2 cron coordination (design only, below), S3 job 79, S4/R15-R18 acceptance queries, S5 cleanup-raw design, production-scale R02-R06, R12 replacement timing, R14, R19 repo/CI alignment, R20 CI. No cron schedule changed. No PR opened.
- **Rollback (S1):** `supabase/rollback-evidence/db-stability-20261220/wp03_blockers_staged_rollback.sql` (verified to reproduce exact preimage md5s on a clean database; run inside one transaction).
- **S2 design note (unapplied):** dependencies confirmed in gate 08 audit; proposed order 36 -> 37 -> 38 -> 44 -> 39 -> 40 -> 41 -> 42 -> 43 (27 upstream if transitive dependency is confirmed). Needs a success-gated design and an exact UTC/IST schedule table that I have not produced; do not treat as ready.

## 20 Dec 2026 ~15:50 IST (10:20 UTC) — INCIDENT CONTAINMENT MODE (owner-directed)
Scope frozen: no S2-S5, no client work, no further production queries beyond lightweight checks, no manual job 40/41, **no S1 rollback until recovery evidence is reviewed**. Gate count 3/12 unchanged.
**Evidence (platform logs only, no heavy DB queries):**
- Last postgres_logs entry 10:03:31 UTC; last edge_logs entry 10:03:56 UTC; no log of any source since (checked 10:20 UTC). Every source stops together, so this is a whole-project silence (host/DB down or log pipeline stalled), not a single stuck session.
- Last successful query: 10:03:03 UTC (migration provenance check, fingerprints 4419500d.../7760afad..., 0 advisory locks, migration 20261220100257 present). pg_cron launcher session start still 19 Dec 12:28:54 UTC at the last log line, i.e. no restart visible before the silence.
- The validation call (new job 40 in a rolled-back transaction) was sent shortly after 10:03:03 and timed out client-side at 60 s; it is NOT established that it began executing before the platform went silent, nor that it caused the outage. No log line shows its start, because logging stops at ~10:04. Cause therefore unproven; my call remains a possible but unconfirmed contributor.
- Project API status reports ACTIVE_HEALTHY and get_issues(health) returns no findings, but both are control-plane views; SQL connections time out (probes at ~10:08, 10:12, 10:16, 10:21 UTC). No infrastructure-metrics tool is available to me.
- Timed-out validation backend: cannot be inspected while connectivity is down. A client disconnect or a restart ends it; the 80 s statement_timeout it carried also bounds it. Verify with pg_stat_activity once reachable.
**Recovery checklist (lightweight only, when connectivity returns):** SELECT now(), pg_postmaster_start_time(); count of non-idle sessions and any session older than 2 min; pg_locks advisory count; schema_migrations row for 20261220100257; md5 of the two function definitions (expect 4419500d44fbe4a71c5e626db61d726d / 7760afadb8f3ad9dc0d3f557c1146f99; ownership/ACL/secdef unchanged); last cron run status for 36-44/79. No EXPLAIN ANALYZE, no job execution.
**Recommendation on S1 (for owner review, before the 22:00 UTC / 03:30 IST job 40 run):**
- Retain S1 if ALL hold at ~21:30 UTC: database reachable with no unexplained restart after 10:03 UTC; function md5s match the values above; no leftover validation backend/advisory locks; no other cause for the outage found. Rationale: S1 is inert until job 40 runs; a failure inside job 40 is atomic (fixture-proven) and leaves the previous snapshot, which is the same failure mode the original already shows (4 of 6 recent runs timed out at 120 s while using ~111 s and ~781 MB temp); the replacement removes 3 of 5 source evaluations. Let the scheduled 22:00 UTC run be the first production measurement; do not run it manually.
- Roll back S1 (supabase/rollback-evidence/db-stability-20261220/wp03_blockers_staged_rollback.sql, one transaction) if ANY of: the platform restarted or recovered through crash recovery and the cause is not clearly independent of S1; fingerprints differ or cannot be read by 21:30 UTC; an advisory lock or validation backend persists; or the owner prefers zero change during an unexplained outage. Rollback is DDL-only and restores md5 d89f5438.../b0cce548... exactly (fixture-verified), but needs a working connection, so decide early.
- Either way, run the 72-hour observation only after a clean post-recovery state; if the database is still down at 21:30 UTC, S1 cannot be changed by me and the scheduled run will not happen either.

## 20 Dec 2026 — owner decision: S1 RETAINED PROVISIONALLY
Owner instruction: retain S1 (migration 20261220100257) subject to recovery verification. Containment continues: no heavy production queries, manual refreshes or further migrations; S2-S5 suspended until stability is established; no client work, compute upgrade or rollback without further approval; no repeated connectivity probes. Last known state: database unreachable at 10:22 UTC; recovery NOT yet verified. Gate count 3/12.
- A restart alone does not trigger rollback. Rollback is considered only if evidence specifically implicates S1 (e.g. fingerprints differ, locks persist, or failure traced to the new functions) and then only with approval; fingerprints differing, persistent locks or continuing instability = stop and report first.
- Pre-run gate for the 22:00 UTC (03:30 IST) cron cycle: (1) lightweight checks only: uptime/postmaster start, non-idle sessions, advisory locks, migration row, function md5 (4419500d44fbe4a71c5e626db61d726d / 7760afadb8f3ad9dc0d3f557c1146f99), last cron outcomes; (2) health/resource assessment: no leftover backend, no session older than 2 min, cron history shows no run in progress. If safe, the scheduled run proceeds under observation (observe job 40 at 22:00 and 41 at 22:05; record duration against the 2 min limit, status, temp I/O, snapshot freshness). If safe execution cannot be shown, ask the owner to approve temporary containment of cron 40 and 41 (and only those), with documented freshness impact (blocker/priority snapshots keep the last good rows, stale until restored; consumers: periodic reporting section reads, leverage jobs 42/43 read blocker views) and restoration plan (re-enable the same schedules 0 and 5 past 2,22 UTC; verify first run). No cron job is paused without that approval.
- Support escalation drafted: docs/db-stability-2026-12/SUPPORT_ESCALATION_DRAFT_20261220.md (includes previous restarts and simultaneous cessation of all logs). NOT submitted: submission is by the project owner.
- Monitoring: there is NO unattended monitoring active. Nothing in this session will wake itself at 21:30 UTC unless a scheduled check is explicitly created; the pre-run gate above needs a human or a new session to run it.

## 20 Dec 2026 16:05 IST (10:35 UTC) — pre-run reminder registered
- Owner approved a one-time reminder for 21 Dec 2026 03:00 IST (20 Dec 21:30 UTC), 30 minutes before the 22:00 UTC job 40 run. Registered as scheduled task `trig_01FDSwTehzkxpff9hTWS1nHV` (enabled, run_once_at 2026-12-20T21:30:00Z, bound to this session `session_018KJKkxy1Dq5rmR1M6iCTdx`; read back with get_trigger after creation).
- Scope of its prompt: lightweight pre-run assessment only (one light query, fingerprints, locks, sessions, cron outcomes, platform logs). No rollback, cron suspension, heavy regression, migration or manual job 40/41. If safe: record that the scheduled run may proceed under observation. If unsafe or unestablishable: report evidence and ask the owner for approval to suspend cron 40 and 41 only; nothing is suspended without approval.
- Limitation: registration is confirmed; EXECUTION is not yet proven. The reminder is delivered into this same session (not an independent fresh session), the session's container may be reclaimed beforehand, and the tool states delivery survives restarts but I cannot verify that it will actually fire or be acted on. If the session is not live at 21:30 UTC, the assessment may not run. Treat it as best-effort, not as monitoring. Next check should be confirmed by the owner (e.g. look for the ledger update after 21:30 UTC).
- Status unchanged: S1 retained provisionally; database last known unreachable (10:22 UTC); S2-S5 and client work suspended; 3/12 verified.

## 21 Dec 2026 03:01 IST (20 Dec 21:30-21:33 UTC) — scheduled pre-run safety assessment: SAFE
Reminder `trig_01FDSwTehzkxpff9hTWS1nHV` DID fire (21:30:23 UTC) and was delivered to this session, so delivery to the live session is now demonstrated. Light checks only; nothing executed, changed or suspended.
- Database reachable. Postmaster start 19 Dec 12:28:54 UTC, UNCHANGED: no restart occurred at any point, including the outage window.
- Non-idle sessions 0, sessions older than 2 min 0, advisory locks 0, cron jobs running 0.
- Migration `20261220100257 db_stability_wp03_blockers_staged_refresh` present. Function md5: job 40 `4419500d44fbe4a71c5e626db61d726d`, job 41 `7760afadb8f3ad9dc0d3f557c1146f99` = expected.
- Last cron outcomes before the 22:00 cycle: 36,37,38,39,41,42,43,44 succeeded; 40 failed (the 02:00 UTC run, pre-S1 original code, 120 s timeout); 79 succeeded 20:55 UTC. Job 79 also ran normally every hour from 10:55 UTC.
- Outage window revised: logs show a single GAP from about 10:10 to 10:30 UTC for both postgres_logs and edge_logs (10-minute buckets: none in 10:20; 6 postgres entries in 10:10; both resume in the 10:30 bucket and continue at normal volume through 21:30). SQL connections failed from about 10:08 and were next successful at 21:30; I did not probe between ~10:22 and 21:30 (containment), so recovery time after 10:30 is not known precisely. This replaces the earlier "silent since 10:04" reading.
- S1 implication: `pg_stat_statements` holds no entry for the new-job-40 validation call (`wp03_n40_b`); only the original-job measurement (`wp03_o40_a`, 111.65 s, 99,947 temp blocks written) exists. No completed execution of the new functions has occurred, so the new code has not run in production at all. No evidence implicates S1 in the outage: no restart, no residual backend or lock, and the outage covered all platform log sources, not only the database. It cannot be excluded that my cancelled validation call began executing; if it did, it was bounded by its 80 s timeout and left nothing behind.
- Decision: SAFE. The scheduled job 40 run at 22:00 UTC (03:30 IST) and job 41 at 22:05 UTC may proceed under observation. NOT run manually. No cron suspension requested.
- Observation required after the run (lightweight, no re-execution): cron.job_run_details for 40 and 41 (status, duration vs 120 s limit), row counts/refreshed_at of the five snapshot tables, advisory locks 0, non-idle sessions, function md5 unchanged. Not yet performed; no further scheduled check exists, so this needs a human or a new approved reminder. S1 remains provisionally retained until that run is reviewed. If job 40 fails or times out, report before any change.
- S2-S5 and client work remain suspended; unexplained 10:04-10:30 UTC outage remains OPEN for Support (draft updated). Gate count 3/12.

