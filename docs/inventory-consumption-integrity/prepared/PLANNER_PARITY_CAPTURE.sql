\set ON_ERROR_STOP on
\pset tuples_only on
\pset format unaligned
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '10min';
SELECT set_config('request.jwt.claim.sub', :'viewer', true) AS auth_context \gset

-- One comparable input snapshot. Both readers run under the same existing
-- module identity and as-of date. All parameters are logged in the receipt.
WITH args AS (
  SELECT :'from_month'::date AS start_month, :'to_month'::date AS end_month,
         :'class_id'::integer AS class_id, :'scope'::text AS scope,
         :'method'::text AS method, :'pr_id'::bigint AS pr_id
), baseline AS MATERIALIZED (
  SELECT 'JIT' AS path, to_jsonb(p) AS row FROM args a
    CROSS JOIN LATERAL public.proc_pec_jit_mrp_plan(a.start_month,a.end_month,true) p
  UNION ALL
  SELECT 'S4', to_jsonb(p) FROM args a
    CROSS JOIN LATERAL public.proc_pec_s4_new_pr_plan(a.start_month,a.end_month,a.class_id,a.scope) p
  UNION ALL
  SELECT 'S5', to_jsonb(p) FROM args a
    CROSS JOIN LATERAL public.proc_pec_s5_unified_plan(a.start_month,a.end_month,a.class_id,a.scope,a.method,true) p
  UNION ALL
  SELECT 'CCF', to_jsonb(p) FROM args a
    CROSS JOIN LATERAL public.proc_pec_ccf_pr_preview(a.pr_id) p
), candidate AS MATERIALIZED (
  SELECT 'JIT' AS path, to_jsonb(p) AS row FROM args a
    CROSS JOIN LATERAL inv_planner_isolated.jit_mrp_plan(a.start_month,a.end_month,true) p
  UNION ALL
  SELECT 'S4', to_jsonb(p) FROM args a
    CROSS JOIN LATERAL inv_planner_isolated.s4_plan(a.start_month,a.end_month,a.class_id,a.scope) p
  UNION ALL
  SELECT 'S5', to_jsonb(p) FROM args a
    CROSS JOIN LATERAL inv_planner_isolated.s5_plan(a.start_month,a.end_month,a.class_id,a.scope,a.method,true) p
  UNION ALL
  SELECT 'CCF', to_jsonb(p) FROM args a
    CROSS JOIN LATERAL public.proc_pec_ccf_pr_canonical_preview(a.pr_id) p
), before_only AS (
  SELECT * FROM baseline EXCEPT ALL SELECT * FROM candidate
), after_only AS (
  SELECT * FROM candidate EXCEPT ALL SELECT * FROM baseline
), paths(path) AS (
  VALUES ('JIT'), ('S4'), ('S5'), ('CCF')
), comparisons AS (
  SELECT path,
    (SELECT count(*) FROM baseline b WHERE b.path=paths.path) AS baseline_rows,
    (SELECT count(*) FROM candidate c WHERE c.path=paths.path) AS candidate_rows,
    (SELECT count(*) FROM before_only b WHERE b.path=paths.path) AS baseline_diff_rows,
    (SELECT count(*) FROM after_only c WHERE c.path=paths.path) AS candidate_diff_rows,
    coalesce((SELECT jsonb_agg(b.row ORDER BY b.row) FROM before_only b WHERE b.path=paths.path),'[]') AS baseline_diff,
    coalesce((SELECT jsonb_agg(c.row ORDER BY c.row) FROM after_only c WHERE c.path=paths.path),'[]') AS candidate_diff
  FROM paths
)
SELECT jsonb_build_object(
  'captured_at', statement_timestamp(),
  'business_date', (statement_timestamp() AT TIME ZONE 'Asia/Kolkata')::date,
  'git_commit', :'commit', 'scenario', :'scenario', 'parameters', to_jsonb(args),
  'comparisons', (SELECT jsonb_agg(to_jsonb(c) ORDER BY path) FROM comparisons c)
)
FROM args;
ROLLBACK;
