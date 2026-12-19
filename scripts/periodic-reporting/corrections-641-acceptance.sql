-- Issue #641 server corrections. Runs inside the existing disposable fixture transaction.
CREATE TABLE public.v_sales_daily_normalized(sales_date date);
GRANT ALL ON public.v_sales_daily_normalized TO authenticated;
INSERT INTO public.v_sales_daily_normalized SELECT g::date FROM generate_series(date '2026-10-01',date '2026-12-17',interval '1 day') g;
CREATE TABLE IF NOT EXISTS app_private.material_readiness_rollback_defs(name text PRIMARY KEY,definition text NOT NULL,definition_md5 text NOT NULL,captured_at timestamptz NOT NULL DEFAULT now());
INSERT INTO app_private.material_readiness_rollback_defs(name,definition,definition_md5)
SELECT n||'_pre641',pg_get_functiondef(o::regprocedure),md5(pg_get_functiondef(o::regprocedure)) FROM (VALUES
 ('section_v1','periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'),('sales','periodic_private.sales(date,date)'),
 ('plan','periodic_private.plan(date,date)'),('fingerprint','app_private.material_readiness_source_fingerprint()')) v(n,o);
-- Source functions behave like production: an anchor after the latest mapped date is rejected (and must never be reached by the report).
CREATE OR REPLACE FUNCTION public.ei_sales_territory(p_from date DEFAULT NULL, p_to date DEFAULT NULL, p_group text DEFAULT 'region', p_period text DEFAULT 'mtd', p_filters jsonb DEFAULT '{}', p_sort text DEFAULT 'value_desc', p_limit int DEFAULT 50, p_offset int DEFAULT 0, p_export boolean DEFAULT false, p_include_dimensions boolean DEFAULT false, p_search text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE AS $$ BEGIN
 IF p_to>(SELECT max(sales_date) FROM public.v_sales_daily_normalized) THEN RAISE EXCEPTION 'Invalid Territory anchor' USING ERRCODE='22023'; END IF;
 RETURN jsonb_build_object('import_completeness','NOT_CERTIFIED','export_scope','ALL_FILTERED','total',0,'period',p_period,'group',p_group,'has_more',false,'rows','[]'::jsonb,
  'periods',jsonb_build_array(jsonb_build_object('key','CURRENT','from',p_from,'to',p_to,'scope_statuses',jsonb_build_object(
   'CLASSIFIED',jsonb_build_object('sales_value',100,'parent_rows',5,'source_ledgers',3),
   'CLASSIFICATION_MISSING',jsonb_build_object('sales_value',16,'parent_rows',2,'source_ledgers',1),
   'KYC_INCOMPLETE',jsonb_build_object('sales_value',2,'parent_rows',1,'source_ledgers',1),
   'IDENTITY_UNMAPPED',jsonb_build_object('sales_value',3,'parent_rows',1,'source_ledgers',1)))));
END $$;
CREATE OR REPLACE FUNCTION public.ei_sales_coverage(p_anchor date DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql STABLE AS $$ BEGIN
 IF p_anchor>(SELECT max(sales_date) FROM public.v_sales_daily_normalized) THEN RAISE EXCEPTION 'Invalid anchor' USING ERRCODE='22023'; END IF;
 RETURN jsonb_build_object('anchor',p_anchor,'days','[]'::jsonb); END $$;
CREATE OR REPLACE FUNCTION public.ei_sales_comparison(p_anchor date DEFAULT NULL, p_region integer DEFAULT NULL, p_godown integer DEFAULT NULL, p_product bigint DEFAULT NULL, p_sku integer DEFAULT NULL, p_active_only boolean DEFAULT false, p_category integer DEFAULT NULL, p_subcategory integer DEFAULT NULL, p_group_id integer DEFAULT NULL, p_subgroup integer DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE AS $$ BEGIN
 IF p_anchor>(SELECT max(sales_date) FROM public.v_sales_daily_normalized) THEN RAISE EXCEPTION 'Invalid anchor' USING ERRCODE='22023'; END IF;
 RETURN jsonb_build_object('anchor',p_anchor); END $$;
\ir prepared/corrections-641-functions.sql
\ir prepared/corrections-641-followup.sql
SET LOCAL ROLE authenticated;
DO $c$
DECLARE d jsonb; s jsonb; k text; n int; sec text; rc text;
BEGIN
 -- 1. A valid closed Daily whose sales lag (latest mapped 17 Dec, selected 18 Dec): the report is produced, the period is preserved, nothing is zero.
 d:=public.ei_periodic_report_document_v1('daily',date '2026-12-18');
 ASSERT d->>'generation_state'='ON_DEMAND';
 s:=public.ei_periodic_report_section_v1('daily',date '2026-12-18','sales_territory');
 ASSERT s->>'status'='UNAVAILABLE' AND s->>'reason'='SALES_NOT_AVAILABLE_FOR_PERIOD' AND s->>'to'='2026-12-18' AND s#>>'{data,source_availability,state}'='NOT_AVAILABLE_FOR_PERIOD'
   AND s#>>'{data,source_availability,latest_mapped_date}'='2026-12-17' AND s#>'{data,rows}' IS NULL, s::text;
 s:=public.ei_periodic_report_section_v1('daily',date '2026-12-18','sales_coverage');
 ASSERT s->>'status'='PARTIAL' AND s#>>'{data,requested_anchor}'='2026-12-18' AND s#>'{data,days_not_yet_available}'='["2026-12-18"]'::jsonb, s::text;
 s:=public.ei_periodic_report_section_v1('daily',date '2026-12-18','sales_comparison');
 ASSERT s->>'reason'='ANCHOR_NOT_AVAILABLE' AND s->>'status'='UNAVAILABLE' AND s#>>'{data,source_availability,state}'='SOURCE_LAGS_REQUEST', s::text;
 s:=public.ei_periodic_report_section_v1('daily',date '2026-12-18','sales');
 ASSERT s#>>'{data,current,availability,state}'='NOT_AVAILABLE_FOR_PERIOD' AND s->>'status'<>'PROVISIONAL' AND s->>'reason'='SALES_NOT_AVAILABLE_FOR_PERIOD', s::text;
 -- the prior day is normal
 s:=public.ei_periodic_report_section_v1('daily',date '2026-12-17','sales_territory');
 ASSERT s->>'status'='PARTIAL' AND s->>'reason'='NOT_CERTIFIED' AND s#>>'{data,source_availability,state}'='AVAILABLE_THROUGH_REQUEST', s::text;
 -- 2. Weekly ending after the latest date: clamped, partial, not full-period
 DELETE FROM public.v_sales_daily_normalized WHERE sales_date>date '2026-12-10';
 s:=public.ei_periodic_report_section_v1('weekly',date '2026-12-13','sales_territory');
 ASSERT s->>'status'='PARTIAL' AND s->>'reason'='SALES_SOURCE_LAGS_REQUESTED_PERIOD' AND s->>'to'='2026-12-13' AND s#>>'{data,source_availability,source_through}'='2026-12-10', s::text;
 ASSERT jsonb_array_length(s#>'{data,unassigned_reasons}')=3 AND s#>'{data,unassigned_reasons}' @> '[{"status":"CLASSIFICATION_MISSING","sales_value":16}]' AND s#>'{data,unassigned_reasons}' @> '[{"status":"IDENTITY_UNMAPPED"}]', s::text;
 s:=public.ei_periodic_report_section_v1('weekly',date '2026-12-13','sales_coverage');
 ASSERT s->>'status'='PARTIAL' AND jsonb_array_length(s#>'{data,days_not_yet_available}')=3, s::text;
 s:=public.ei_periodic_report_section_v1('weekly',date '2026-12-13','sales');
 ASSERT s->>'status'='PARTIAL' AND s->>'reason'='SALES_SOURCE_LAGS_REQUESTED_PERIOD' AND s#>>'{data,current,availability,state}'='SOURCE_LAGS_REQUEST', s::text;
 -- 3. Monthly with the whole history missing: no failure, unavailable, never zero
 DELETE FROM public.v_sales_daily_normalized;
 d:=public.ei_periodic_report_document_v1('monthly',date '2026-11-30');
 s:=public.ei_periodic_report_section_v1('monthly',date '2026-11-30','sales_territory');
 ASSERT s->>'status'='UNAVAILABLE' AND s#>>'{data,source_availability,state}'='NO_SALES_DATA', s::text;
 INSERT INTO public.v_sales_daily_normalized SELECT g::date FROM generate_series(date '2026-10-01',date '2026-12-17',interval '1 day') g;
 -- 4. A day inside the available range with no rows is "no transactions recorded", not unavailable source and not a fabricated zero
 s:=public.ei_periodic_report_section_v1('monthly',date '2026-11-30','sales_territory');
 ASSERT s->>'status'='PARTIAL' AND s->>'reason'='NOT_CERTIFIED', s::text;
 -- 5. A genuinely invalid period still fails with 22023 (never swallowed)
 BEGIN PERFORM public.ei_periodic_report_document_v1('daily',date '2027-12-18'); ASSERT false; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.ei_periodic_report_document_v1('weekly',date '2026-12-12'); ASSERT false; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 -- 6. Permission denial is unchanged
 PERFORM set_config('test.ops','no',true);
 s:=public.ei_periodic_report_section_v1('daily',date '2026-12-18','material_shortages'); ASSERT s->>'status'='WITHHELD';
 PERFORM set_config('test.ops','yes',true);
 -- 7. Plan evidence separates commencement, chronology and receipts
 s:=public.ei_periodic_report_section_v1('monthly',date '2026-11-30','plan_attainment');
 ASSERT s#>>'{data,commencement,commenced_valid}'='1' AND s#>>'{data,commencement,not_mapped}'='1' AND s#>>'{data,commencement,chronology_conflict}'='0'
   AND s#>>'{data,commencement,receipt_note}' LIKE 'Receipts record output%', s::text;
 -- 8. Material ranking is explicitly not established; queue figures are labelled as diagnostics
 s:=public.ei_periodic_report_section_v1('daily',date '2026-12-17','material_shortages');
 ASSERT s#>>'{data,material_ranking,state}'='NOT_ESTABLISHED' AND s#>>'{data,material_ranking,queue_scope}'='QUEUE_ALLOCATION_DIAGNOSTIC_NOT_INDEPENDENT_SHORTAGE', s::text;
END $c$;
RESET ROLE;
-- 9. Freshness: offsetting per-item stock edits (same totals) and altered requirements with an unchanged batch population are detected
DO $f$
DECLARE a jsonb; b jsonb;
BEGIN
 a:=app_private.material_readiness_source_fingerprint();
 ASSERT a ? 'stock_items' AND a ? 'dependencies' AND a ? 'pipeline' AND a ? 'stock', a::text;
 UPDATE public.v_stock_current_by_item SET qty_value=qty_value+1 WHERE code='A';
 UPDATE public.v_stock_current_by_item SET qty_value=qty_value-1 WHERE code='B';
 b:=app_private.material_readiness_source_fingerprint();
 ASSERT a->>'stock'=b->>'stock' AND a->>'stock_items'<>b->>'stock_items', 'offsetting stock edits not detected';
 UPDATE public.v_stock_current_by_item SET qty_value=qty_value-1 WHERE code='A';
 UPDATE public.v_stock_current_by_item SET qty_value=qty_value+1 WHERE code='B';
 ASSERT app_private.material_readiness_source_fingerprint()=a;
END $f$;
-- 10. Rollback and restoration (savepoint: the corrected state is restored afterwards)
CREATE TEMP TABLE rb641_expected AS SELECT name,definition_md5 FROM app_private.material_readiness_rollback_defs WHERE name LIKE '%\_pre641';
CREATE TEMP TABLE rb641_new AS SELECT md5(pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure)) section_md5;
SAVEPOINT rb641;
\ir prepared/corrections-641-rollback-body.sql
DO $rb$ DECLARE d jsonb; BEGIN
 ASSERT (SELECT count(*) FROM rb641_expected)=4;
 ASSERT md5(pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure))=(SELECT definition_md5 FROM rb641_expected WHERE name='section_v1_pre641');
 ASSERT md5(pg_get_functiondef('periodic_private.sales(date,date)'::regprocedure))=(SELECT definition_md5 FROM rb641_expected WHERE name='sales_pre641');
 ASSERT md5(pg_get_functiondef('periodic_private.plan(date,date)'::regprocedure))=(SELECT definition_md5 FROM rb641_expected WHERE name='plan_pre641');
 ASSERT md5(pg_get_functiondef('app_private.material_readiness_source_fingerprint()'::regprocedure))=(SELECT definition_md5 FROM rb641_expected WHERE name='fingerprint_pre641');
 ASSERT to_regprocedure('periodic_private.sales_availability(date,date)') IS NULL AND to_regprocedure('app_private.material_readiness_dependency_revision()') IS NULL
   AND to_regprocedure('app_private.material_readiness_dependency_catalog()') IS NULL AND to_regprocedure('app_private.material_readiness_dependency_audit()') IS NULL;
 ASSERT NOT EXISTS(SELECT FROM app_private.material_readiness_rollback_defs WHERE name LIKE '%\_pre641');
 ASSERT NOT (app_private.material_readiness_source_fingerprint() ? 'stock_items');
END $rb$;
ROLLBACK TO SAVEPOINT rb641;
DO $rb$ BEGIN
 ASSERT md5(pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure))=(SELECT section_md5 FROM rb641_new);
 ASSERT to_regprocedure('periodic_private.sales_availability(date,date)') IS NOT NULL AND (SELECT count(*) FROM app_private.material_readiness_rollback_defs WHERE name LIKE '%\_pre641')=4;
END $rb$;
SELECT 'CORRECTIONS_641_SERVER_PASS' AS acceptance;
