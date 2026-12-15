-- Run against the disposable harness only. Any unexpected success is fatal.
BEGIN;
CREATE FUNCTION pg_temp.expect_denial() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    PERFORM public.calc_fill_plan(247,240,'[]'::jsonb,'[]'::jsonb);
    RAISE EXCEPTION 'structured RPC unexpectedly allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM * FROM public.calc_fill_plan(247,240);
    RAISE EXCEPTION 'legacy RPC unexpectedly allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END;
$$;
SET LOCAL ROLE anon;
SELECT pg_temp.expect_denial();
RESET ROLE;
SET LOCAL ROLE authenticated;
SET LOCAL test.uid='00000000-0000-0000-0000-000000000001';
SELECT pg_temp.expect_denial();
SET LOCAL test.uid='00000000-0000-0000-0000-000000000002';
SELECT pg_temp.expect_denial();
SET LOCAL test.uid='00000000-0000-0000-0000-000000000004';
SELECT pg_temp.expect_denial();
DO $$ BEGIN
 IF EXISTS(SELECT FROM public.sku_forecast_monthly_base) THEN RAISE EXCEPTION 'reviewer read'; END IF;
END $$;
SET LOCAL test.uid='00000000-0000-0000-0000-000000000003';
SET LOCAL test.jwt='{"is_anonymous":true}';
SELECT pg_temp.expect_denial();
DO $$ BEGIN IF EXISTS(SELECT FROM public.sku_forecast_monthly_base) THEN RAISE EXCEPTION 'anonymous read'; END IF; END $$;
SET LOCAL test.jwt='{}';
DO $$ BEGIN
 IF EXISTS(SELECT FROM public.forecast_marketing_monthly_target) THEN RAISE EXCEPTION 'console visibility'; END IF;
 IF has_function_privilege('app_private.fill_allocate(jsonb,numeric)','execute')
 OR has_function_privilege('public.mrp_plm_fill_plan_rebuild_range_fast(date,date,bigint[],boolean,boolean)','execute')
 OR has_function_privilege('public.forecast_upsert_monthly_base(jsonb,bigint)','execute')
 OR has_table_privilege('public.mrp_plm_fill_plan_monthly','insert,update,delete')
 OR has_table_privilege('public.sku_forecast_monthly_base','insert,update,delete')
 THEN RAISE EXCEPTION 'unexpected authenticated grant'; END IF;
END $$;
CREATE TEMP TABLE accepted AS SELECT public.calc_fill_plan(247,240,'[]'::jsonb,'[]'::jsonb)-'calculated_at' a;
GRANT SELECT ON accepted TO service_role;
DO $$ BEGIN
 IF (SELECT a#>>'{rows,0,effective}' FROM accepted)::numeric IS DISTINCT FROM 224
 OR (SELECT sum(used_base_qty) FROM public.calc_fill_plan(247,240)) IS DISTINCT FROM 239.967
 THEN RAISE EXCEPTION 'incomplete planner'; END IF;
END $$;
SET LOCAL test.uid='00000000-0000-0000-0000-000000000005';
DO $$ BEGIN
 IF NOT EXISTS(SELECT FROM public.forecast_marketing_monthly_target)
 OR (SELECT a FROM accepted) IS DISTINCT FROM public.calc_fill_plan(247,240,'[]'::jsonb,'[]'::jsonb)-'calculated_at'
 THEN RAISE EXCEPTION 'admin drift'; END IF;
END $$;
RESET ROLE;
SET LOCAL test.uid='';
SET LOCAL ROLE service_role;
DO $$ BEGIN
 IF (SELECT a FROM accepted) IS DISTINCT FROM public.calc_fill_plan(247,240,'[]'::jsonb,'[]'::jsonb)-'calculated_at'
 OR NOT has_function_privilege('public.mrp_plm_fill_plan_rebuild_range_fast(date,date,bigint[],boolean,boolean)','execute')
 OR NOT has_function_privilege('public.forecast_upsert_monthly_base(jsonb,bigint)','execute')
 OR NOT has_table_privilege('public.mrp_plm_fill_plan_monthly','insert')
 OR NOT has_table_privilege('public.sku_forecast_monthly_base','insert')
 THEN RAISE EXCEPTION 'job drift'; END IF;
END $$;
SET LOCAL test.uid='00000000-0000-0000-0000-000000000001';
SELECT pg_temp.expect_denial();
ROLLBACK;

DO $$
DECLARE f record;
BEGIN
  SELECT proowner::regrole::text AS owner_name,prosecdef,proconfig,proacl INTO STRICT f
    FROM pg_proc WHERE oid='app_private.fill_result(bigint,numeric,jsonb,jsonb)'::regprocedure;
  IF f.owner_name<>'postgres' OR NOT f.prosecdef
    OR f.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, pg_temp']
    OR has_function_privilege('anon','app_private.fill_result(bigint,numeric,jsonb,jsonb)','execute')
    OR EXISTS (SELECT FROM aclexplode(f.proacl) WHERE grantee=0)
    OR EXISTS (SELECT FROM pg_proc WHERE oid IN (
       'public.calc_fill_plan(bigint,numeric,jsonb,jsonb)'::regprocedure,
       'public.calc_fill_plan(bigint,numeric,boolean,boolean)'::regprocedure,
       'app_private.fill_allocate(jsonb,numeric)'::regprocedure)
       AND (prosecdef OR proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog']))
  THEN RAISE EXCEPTION 'Owner, path or privilege mismatch'; END IF;
END $$;
