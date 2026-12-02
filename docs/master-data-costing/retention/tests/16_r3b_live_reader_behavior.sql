-- Canonical reader bodies, synthetic run/permission data and narrow readiness leaf stubs.
\i lib.sql
BEGIN;
CREATE TABLE public.products(id bigint PRIMARY KEY,item text,status text,uom_base text,conversion_to_base numeric);
CREATE TABLE public.product_skus(id bigint PRIMARY KEY,product_id bigint,pack_size numeric,uom text,is_active boolean,is_sample boolean);
INSERT INTO public.products VALUES (1,'Fixture product','ACTIVE','EA',1);
INSERT INTO public.product_skus VALUES (1,1,1,'EA',true,false);
CREATE FUNCTION public.app_has_permission(text,text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT EXISTS(SELECT 1 FROM public.user_permissions_canonical WHERE user_id=auth.uid() AND target=$1 AND can_view)
$$;
CREATE FUNCTION costing.fn_product_process_route_readiness(date) RETURNS TABLE(product_id bigint)
LANGUAGE sql AS 'SELECT 1::bigint';
CREATE FUNCTION costing.fn_product_sku_readiness_shared_issues(date) RETURNS jsonb
LANGUAGE sql AS $$ SELECT '[]'::jsonb $$;
CREATE FUNCTION costing.fn_product_sku_readiness_live_core(bigint,date,date,bigint,jsonb,jsonb) RETURNS jsonb
LANGUAGE sql AS $$ SELECT jsonb_build_object('run',$4,'period',$2,'valuation',$3) $$;
CREATE FUNCTION costing.fn_route_family_onboarding_status(bigint,date,date,bigint) RETURNS jsonb
LANGUAGE sql AS $$ SELECT jsonb_build_object('run',$4) $$;
INSERT INTO public.user_permissions_canonical
SELECT '00000000-0000-0000-0000-000000000001', target, true, false
FROM unnest(ARRAY['module:production-route-manager','module:cost-sheet-review','module:cost-build-manager']) target;
GRANT SELECT ON costing.v_regional_marketing_evidence_review_queue TO authenticated;

DO $$ BEGIN
 ASSERT (SELECT count(*) FROM costing_retention.read_guard_receipt WHERE outcome='INSTALLED')=20;
 ASSERT (SELECT count(*) FROM costing_retention.read_guard_manifest WHERE status='INSTALL')=20;
 ASSERT NOT (SELECT prosecdef FROM pg_proc WHERE oid='public.rpc_get_regional_marketing_evidence_review_queue(bigint,text,bigint[])'::regprocedure);
 ASSERT NOT has_function_privilege('anon','public.rpc_assert_regional_run_details(bigint)','EXECUTE');
 ASSERT NOT has_function_privilege('authenticated','costing.fn_assert_run_details_not_purged(bigint)','EXECUTE');
END $$;

UPDATE costing.costing_run_retention_ledger SET detail_state='PURGE_IN_PROGRESS' WHERE refresh_run_id IN (80,150);
UPDATE costing.costing_run_retention_ledger SET detail_state='DETAILS_PURGED',details_purged_at=now(),
  purge_receipt_id=gen_random_uuid(),verification_digest='fixture' WHERE refresh_run_id=80;

-- Exercise every installed reader on both unavailable states under its ordinary caller role.
CREATE TEMP TABLE reader_calls AS
SELECT m.schema_name, m.function_name, format('SELECT * FROM %I.%I(%s)',m.schema_name,m.function_name,
 string_agg(CASE a.arg
  WHEN 'p_refresh_run_id' THEN 'RUN_ID'
  WHEN 'p_period_start' THEN quote_literal('2026-09-01')
  WHEN 'p_valuation_date' THEN quote_literal('2026-09-20')
  WHEN 'p_sku_id' THEN '1::bigint'
  WHEN 'p_region_code' THEN quote_literal('NORTH')
  WHEN 'p_sku_ids' THEN 'ARRAY[1]::bigint[]'
  WHEN 'p_context_type' THEN quote_literal('EXACT_RUN')
  ELSE 'NULL' END,',' ORDER BY a.position)) AS expression
FROM costing_retention.read_guard_manifest m
JOIN pg_namespace n ON n.nspname=m.schema_name
JOIN pg_proc p ON p.pronamespace=n.oid AND p.proname=m.function_name
CROSS JOIN LATERAL unnest(p.proargnames) WITH ORDINALITY a(arg,position)
WHERE a.position<=p.pronargs
GROUP BY m.schema_name,m.function_name;
GRANT SELECT ON reader_calls TO authenticated;

SELECT t.as_user('00000000-0000-0000-0000-000000000099');
SET ROLE authenticated;
DO $$ DECLARE c record; BEGIN
 FOR c IN SELECT * FROM reader_calls WHERE schema_name='public' LOOP
  PERFORM t.fails(replace(c.expression,'RUN_ID','80::bigint'),'[Pp]ermission denied');
 END LOOP;
END $$;
RESET ROLE;

SELECT t.as_user('00000000-0000-0000-0000-000000000001');
SET ROLE authenticated;
DO $$ DECLARE c record; BEGIN
 FOR c IN SELECT * FROM reader_calls WHERE schema_name='public' LOOP
  PERFORM t.fails(replace(c.expression,'RUN_ID','80::bigint'),'RUN_DETAILS_UNAVAILABLE.*DETAILS_PURGED');
  PERFORM t.fails(replace(c.expression,'RUN_ID','150::bigint'),'RUN_DETAILS_UNAVAILABLE.*PURGE_IN_PROGRESS');
 END LOOP;
 ASSERT (public.rpc_get_route_family_onboarding_status(1,NULL,NULL,NULL)->'run')='null'::jsonb;
 ASSERT (public.rpc_get_route_family_onboarding_status(1,'2026-09-01','2026-09-20',122)->>'run')='122';
 ASSERT (SELECT array_agg(refresh_run_id)
   FROM public.rpc_get_regional_marketing_evidence_review_queue(122,'IK',ARRAY[1]::bigint[]))=ARRAY[122::bigint];
 PERFORM t.fails($q$SELECT * FROM public.rpc_get_regional_marketing_evidence_review_queue(NULL,'NORTH',ARRAY[1]::bigint[])$q$,'Refresh run and region are required');
 PERFORM t.fails($q$SELECT * FROM public.rpc_get_monthly_allocation_driver_trace('2026-10-01','2026-09-20',122,1)$q$,'does not match refresh run');
 PERFORM t.fails($q$SELECT public.rpc_get_route_workload_management_explain_core('2026-10-01','2026-09-20',122,1)$q$,'Explain context does not match');
 PERFORM t.fails($q$SELECT public.rpc_get_product_sku_readiness(1,'2026-09-01','EXACT_RUN',NULL)$q$,'Refresh run ID is required');
END $$;
RESET ROLE;

-- Readiness LIVE_AS_OF follows its pre-existing selector even when its selected run is unavailable.
SET ROLE authenticated;
DO $$ BEGIN
 ASSERT public.rpc_get_product_sku_readiness(1,'2026-09-01',NULL,NULL)
   = '{"run":150,"period":"2026-09-01","valuation":"2026-09-20"}'::jsonb;
 PERFORM t.fails($q$SELECT public.rpc_get_product_sku_readiness(1,'2026-09-01','LIVE_AS_OF',150)$q$,'Refresh run ID is not accepted');
END $$;
RESET ROLE;

DO $$ DECLARE c record; picked bigint; BEGIN
 FOR c IN SELECT * FROM reader_calls WHERE schema_name='costing' LOOP
  PERFORM t.fails(replace(c.expression,'RUN_ID','80::bigint'),'RUN_DETAILS_UNAVAILABLE.*DETAILS_PURGED');
  PERFORM t.fails(replace(c.expression,'RUN_ID','150::bigint'),'RUN_DETAILS_UNAVAILABLE.*PURGE_IN_PROGRESS');
  EXECUTE format('SELECT refresh_run_id FROM costing.%I($1,NULL,NULL)',c.function_name)
     INTO picked USING '2026-09-01'::date;
  ASSERT picked=122;
  PERFORM t.fails(format('SELECT * FROM costing.%I(''2026-08-01'',NULL,NULL)',c.function_name),'RUN_DETAILS_UNAVAILABLE.*DETAILS_PURGED');
  PERFORM t.fails(format('SELECT * FROM costing.%I(''2026-09-01'',''2026-09-10'',122)',c.function_name),'[Nn]o governed successful');
 END LOOP;
END $$;

-- Historical run 152 differs from the latest run 153. Verify only exact-run rows.
INSERT INTO costing.costing_run_fingerprint(refresh_run_id,purpose,captured_by,fingerprint) VALUES (152,'RUN_SUCCESS','fixture','{}');
INSERT INTO costing.fp_stub VALUES (152,'test_snapshot',NULL);
INSERT INTO costing.v_sku_detailed_cost_sheet_t VALUES (153,1,'READY');
DO $$ BEGIN
 ASSERT (costing_retention.fn_verify_run_details(152,false)->>'reason') LIKE 'FINGERPRINT_DRIFT:%';
 UPDATE costing.fp_stub SET matches=true WHERE refresh_run_id=152;
 ASSERT (costing_retention.fn_verify_run_details(152,false)->>'reason')='cost sheet has no rows for this run';
 INSERT INTO costing.v_sku_detailed_cost_sheet_t VALUES (152,1,'READY');
 ASSERT (costing_retention.fn_verify_run_details(152,true)->>'verified')::boolean;
 ASSERT (SELECT detail_state FROM costing.costing_run_retention_ledger WHERE refresh_run_id=152)='DETAILS_AVAILABLE';
END $$;
ROLLBACK;
\echo PASS 16_r3b_live_reader_behavior
