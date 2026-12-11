-- Read-only evidence. Run on the authorized operator's session before
-- choosing retirement scope. Store the output in the controlled archive.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '30s';

WITH candidates AS (
  SELECT c.oid, c.oid::regclass AS relation, c.relkind, c.relacl
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND (
    c.relname LIKE 'v_item_consumption_monthly%' OR c.relname IN (
      'v_item_consumption_rm_pm_monthly', 'v_item_consumption_consumables_monthly',
      'v_proc_item_consumption_rate', 'v_item_supply_overview', 'v_proc_item_mos',
      'v_proc_indent_priority_system', 'tally_consumables_monthly_snapshot',
      'tally_rm_pm_issues_snapshot', 'tally_stock_by_name'
    )
  )
)
SELECT relation, relkind, relacl,
       CASE WHEN relkind IN ('v','m') THEN pg_get_viewdef(oid, true) END AS view_definition,
       (SELECT array_agg(DISTINCT r.ev_class::regclass)
        FROM pg_depend d JOIN pg_rewrite r ON r.oid = d.objid
        WHERE d.classid = 'pg_rewrite'::regclass AND d.refclassid = 'pg_class'::regclass
          AND d.refobjid = candidates.oid AND r.ev_class <> candidates.oid) AS catalog_readers
FROM candidates
ORDER BY relation;

SELECT p.oid::regprocedure AS routine, p.proacl, pg_get_functiondef(p.oid) AS definition
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname IN ('public','app_private') AND p.prokind = 'f'
  AND (p.proname IN ('inv_c2_stock_mos_preview', 'inv_operational_stock',
                     'enqueue_all_daily_heavy', 'enqueue_rm_pm_issues_missing_fy',
                     'proc_pec_ccf_pr_preview', 'proc_pec_jit_mrp_plan',
                     'proc_pec_s4_new_pr_plan', 'proc_pec_s5_unified_plan',
                     'proc_build_indent_priority_generation_internal')
       OR p.proname LIKE 'mrp_%_issue_lines_ingest_range'
       OR p.prosrc ~ '\m(tally_rm_pm_issues_snapshot|tally_consumables_monthly_snapshot|v_proc_item_mos|v_proc_item_consumption_rate)\M')
ORDER BY routine;

SELECT jobid, jobname, schedule, active
FROM cron.job
WHERE jobid IN (8,9,36,39,48,49,50,51,71,72,74,75,77,79)
   OR command ~* 'enqueue_all_daily_heavy|enqueue_rm_pm_issues_missing_fy|consumables_monthly'
ORDER BY jobid;

SELECT enabled AS restricted_preview_enabled
FROM app_private.inv_c2_preview_control WHERE singleton;
SELECT count(*) AS restricted_preview_grants
FROM public.user_permissions_canonical WHERE target = 'module:inventory-c2-preview';
ROLLBACK;
