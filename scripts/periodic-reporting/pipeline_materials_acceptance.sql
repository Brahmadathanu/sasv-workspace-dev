\set ON_ERROR_STOP on
-- Disposable cluster only. All scaffolding, candidate DDL and assertions roll back.
BEGIN;
ALTER TABLE public.priority_queue_snapshot_current_month ADD COLUMN rm_gate_status text, ADD COLUMN is_rm_ok_for_stage boolean, ADD COLUMN pm_gate_status text, ADD COLUMN is_pm_blocked boolean;
UPDATE public.priority_queue_snapshot_current_month SET rm_gate_status='RM_BLOCKED',is_rm_ok_for_stage=false,pm_gate_status='PM_BLOCKED',is_pm_blocked=true;
INSERT INTO public.priority_queue_snapshot_current_month VALUES(date_trunc('month',now()),23,'X','Powder',34,'WIP',now(),'RM_OK',true,'PM_OK',false);
INSERT INTO public.priority_queue_snapshot_current_month VALUES(date_trunc('month',now()),24,'D','Duplicate',35,'WIP',now(),'RM_BLOCKED',false,'PM_OK',false),(date_trunc('month',now()),24,'D','Duplicate',35,'WIP',now(),'RM_OK',true,'PM_OK',false);
CREATE OR REPLACE FUNCTION public.ei_production_performance(p_mode text, p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date, p_product_id bigint DEFAULT NULL::bigint, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0, p_export boolean DEFAULT false, p_search text DEFAULT NULL::text, p_filters jsonb DEFAULT '{}'::jsonb) RETURNS jsonb
 LANGUAGE sql STABLE AS $$ SELECT CASE WHEN p_mode='pipeline' THEN jsonb_build_object('export_scope','ALL_FILTERED','total_rows',5,'rows',
 '[{"product_id":22,"batch_number":"A","primary_state":"WIP"},{"product_id":23,"batch_number":"X","primary_state":"FG_BULK"},{"product_id":24,"batch_number":"D","primary_state":"WIP"},{"product_id":25,"batch_number":"Z","primary_state":"TRANSFERRED_ONLY"},{"product_id":99,"batch_number":"A","primary_state":"WIP"}]'::jsonb,'has_more',false)
 ELSE jsonb_build_object('export_scope','ALL_FILTERED','total_rows',1,'mode',p_mode,'period_from',p_from,'rows',jsonb_build_array(jsonb_build_object('product_id',22,'batch_number','A','sku_id',33)),'has_more',false) END $$;
CREATE FUNCTION app_private.ei_read_lens(k text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT coalesce((public.ei_capabilities()->'lenses'->k->>'view')::boolean,false) $$;
CREATE TABLE app_private.test_inv_scope(source_kind text,source_label text,category_code text,inv_stock_item_id bigint,code text,item_name text,qty_value numeric,avg_rate_value numeric,stock_value numeric,uom text,category_label text,subcategory_id bigint,subcategory_label text,group_id bigint,group_label text,subgroup_id bigint,subgroup_label text,f_negative boolean,f_zero boolean,f_missing_quantity boolean,f_no_usable_rate boolean,f_unclassified boolean,f_duplicate_identity boolean,f_missing_identity boolean);
INSERT INTO app_private.test_inv_scope(category_code,inv_stock_item_id,item_name,qty_value,stock_value,uom,f_negative,f_zero,f_missing_quantity,f_no_usable_rate,f_unclassified,f_duplicate_identity,f_missing_identity) VALUES
 ('RM',1,'RM positive',3,6,'Kg',false,false,false,false,false,false,false),
 ('PM',2,'PM zero',0,0,'Nos',false,true,false,false,false,false,false),
 ('IND',3,'IND zero',0,0,'Nos',false,true,false,false,false,false,false),
 ('IND',4,'IND positive',4,8,'Nos',false,false,false,false,false,false,false),
 ('IND',5,'IND uncertified',NULL,NULL,'Nos',false,false,true,true,false,false,false),
 ('IND',6,'IND negative',-2,-4,'Nos',true,false,false,false,false,false,false),
 ('RM',7,'Unclassified',2,4,'Nos',false,false,false,false,true,false,false);
CREATE FUNCTION app_private.ei_inventory_scope(p_source_kind text DEFAULT 'all',p_search text DEFAULT '',p_exception text DEFAULT 'all',p_subcategory_id bigint DEFAULT NULL,p_group_id bigint DEFAULT NULL,p_subgroup_id bigint DEFAULT NULL) RETURNS SETOF app_private.test_inv_scope LANGUAGE sql STABLE AS $$ SELECT * FROM app_private.test_inv_scope $$;
CREATE TABLE public.tally_rm_stock_snapshot(as_of_date date);
CREATE TABLE public.tally_plm_stock_snapshot(as_of_date date);
CREATE TABLE public.tally_consumables_stock_snapshot(as_of_date date);
CREATE TABLE public.tally_fuel_stock_snapshot(as_of_date date);
CREATE TABLE app_private.inv_c2_preview_control(singleton boolean,enabled boolean);
INSERT INTO app_private.inv_c2_preview_control VALUES(true,true);
CREATE TABLE app_private.inv_c2_serving_state(singleton boolean,serving_enabled boolean,status text,materialised_at timestamptz,max_age interval,row_count integer,fingerprint text);
INSERT INTO app_private.inv_c2_serving_state VALUES(true,true,'FRESH',now(),interval '6h',4,'fixture');
CREATE FUNCTION app_private.inv_c2_serving_fingerprint() RETURNS text LANGUAGE sql STABLE AS $$ SELECT 'fixture'::text $$;
CREATE FUNCTION public.inv_c2_stock_mos_preview(p_module text,p_item_ids bigint[] DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
BEGIN
 IF p_module<>'stock-purchase-explorer' OR NOT public.app_has_permission('module:inventory-c2-preview','view') THEN RAISE insufficient_privilege; END IF;
 RETURN jsonb_build_object('enabled',true,'source','SERVING','materialised_at',now(),'rows','[{"stock_item_id":3,"stock_status":"VERIFIED_ZERO_STOCK","rate_status_6m":"VALID","mos_status":"AVAILABLE","stock_qty":0,"avg_monthly_6m":5,"mos_months":0},{"stock_item_id":4,"stock_status":"VERIFIED_BOOK_STOCK","rate_status_6m":"VALID","mos_status":"AVAILABLE","stock_qty":4,"avg_monthly_6m":5,"mos_months":0.8},{"stock_item_id":5,"stock_status":"WITHHELD_NOT_CERTIFIED","rate_status_6m":"VALID","mos_status":"UNAVAILABLE_STOCK_UNCERTIFIED","stock_qty":0,"avg_monthly_6m":5,"mos_months":0},{"stock_item_id":6,"stock_status":"VERIFIED_BOOK_STOCK","rate_status_6m":"VALID","mos_status":"AVAILABLE","stock_qty":-2,"avg_monthly_6m":5,"mos_months":-0.4}]'::jsonb);
END $$;
-- Restore the exact deployed preimages in the disposable fixture before exercising the guarded candidate.
CREATE OR REPLACE FUNCTION periodic_private.section_v1(c jsonb, ops jsonb, k text, lim integer, offn integer, complete boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
 caps jsonb:=c->'capabilities'; kind text:=c->>'kind'; f date:=(c->>'from')::date;
 d date:=(c->>'to')::date; m date:=(c->>'mtd_from')::date; v jsonb; mode text;
 src text; reason text; s text:='PROVISIONAL'; scope text:='PERIOD_FLOW';
 lens text; a date; b date; prev date; last_day date; w periodic_private.wip_close; n int;
 envelope jsonb:=jsonb_build_object('contract_version',1,'report_id',c->>'report_id','section',k,
 'retrieved_at',statement_timestamp(),'limit',CASE WHEN NOT complete THEN lim END,'offset',offn);
BEGIN
 IF k IS NULL OR (kind='wip')<>(k='wip') THEN RAISE invalid_parameter_value; END IF;
 lens:=CASE
 WHEN k IN ('sales','sales_mtd','sales_fytd','sales_territory','sales_products','sales_skus',
 'sales_coverage','sales_refresh','sales_comparison','sales_daily') THEN 'sales'
 WHEN k IN ('production_summary','production_previous','production_prior_year','production_fytd',
 'production_prior_fytd','manufacturing','filling_packing','production_exceptions','production_daily',
 'pipeline','plan_attainment','production_value') THEN 'production'
 WHEN k IN ('finance','collections','payments','profitability','wip','kyc') THEN 'finance'
 WHEN k IN ('materials','procurement','material_shortages') THEN 'materials'
 WHEN k IN ('alerts','finished_goods') THEN k END;
 IF lens IS NULL THEN RAISE invalid_parameter_value; END IF;
 IF NOT coalesce((caps->'lenses'->lens->>'view')::boolean,false)
 OR (k='kyc' AND (caps#>>'{specialized,kyc,view}') IS DISTINCT FROM 'true')
 OR (k='plan_attainment' AND ops->>'supply-batch-plan' IS DISTINCT FROM 'true')
 OR (k='material_shortages' AND NOT (ops @> '{"production-execution-queue":true,"mrp-material-board":true}'
     AND caps @> '{"lenses":{"production":{"view":true}}}'))
 OR (k='procurement' AND NOT (ops @> '{"stock-purchase-explorer":true}' AND caps @> '{"lenses":{"finance":{"view":true}}}'))
 OR (k IN ('wip','profitability','production_value') AND ops->>'costing-control-center' IS DISTINCT FROM 'true')
 OR (k='wip' AND NOT (ops @> '{"wip-stock":true}' AND caps @> '{"lenses":{"production":{"view":true},"materials":{"view":true}}}'))
 THEN RETURN envelope||jsonb_build_object('status','WITHHELD','data',NULL); END IF;
 IF k IN ('production_daily','sales_daily') AND kind<>'weekly' THEN
   RETURN envelope||jsonb_build_object('status','NOT_APPLICABLE','data',NULL);
 END IF;
 CASE k
 WHEN 'sales','sales_mtd','sales_fytd' THEN
   src:='ei_sales_period_groups'; reason:='MAPPED_ONLY_NO_CERTIFIED_GROWTH';
   prev:=(c->>'previous_from')::date; last_day:=(c->>'previous_to')::date;
   a:=(c->>'prior_year_from')::date; b:=(c->>'prior_year_to')::date;
   IF k='sales_fytd' THEN
     f:=(c->>'fy_from')::date; a:=(c->>'prior_fy_from')::date; b:=(c->>'prior_fy_to')::date;
   ELSIF k='sales_mtd' THEN
     f:=m; prev:=(m-interval '1 month')::date; last_day:=CASE WHEN d=(m+interval '1 month')::date-1 THEN m-1 ELSE least(prev+(d-m),m-1) END;
     a:=(m-interval '1 year')::date; b:=(c->>'prior_fy_to')::date;
   END IF;
   v:=jsonb_build_object('current',periodic_private.sales(f,d),'prior_year',periodic_private.sales(a,b));
   IF k<>'sales_fytd' THEN v:=v||jsonb_build_object('previous',periodic_private.sales(prev,last_day)); END IF;
   IF EXISTS(SELECT FROM jsonb_each(v) x WHERE x.value->>'status'<>'PROVISIONAL') THEN s:='PARTIAL'; END IF;
   IF NOT EXISTS(SELECT FROM jsonb_each(v) x WHERE x.value->>'status'<>'UNAVAILABLE') THEN s:='UNAVAILABLE'; END IF;
 WHEN 'sales_daily' THEN
   src:='ei_sales_period_groups';
   SELECT jsonb_build_object('rows',jsonb_agg(periodic_private.sales(f+i,f+i) ORDER BY i)) INTO v FROM generate_series(0,6) i;
   IF EXISTS(SELECT FROM jsonb_array_elements(v->'rows') x WHERE x->>'status'<>'PROVISIONAL') THEN s:='PARTIAL'; END IF;
 WHEN 'sales_territory','sales_products','sales_skus' THEN
   src:='ei_sales_territory';
   v:=public.ei_sales_territory(p_from=>f,p_to=>d,p_group=>CASE k WHEN 'sales_products' THEN 'product'
      WHEN 'sales_skus' THEN 'sku' ELSE 'region' END,p_period=>'custom',p_limit=>lim,p_offset=>offn,p_export=>complete);
 WHEN 'sales_coverage' THEN src:='ei_sales_coverage'; scope:='ANCHOR_MONTH'; f:=m; v:=public.ei_sales_coverage(d);
 WHEN 'sales_comparison' THEN src:='ei_sales_comparison'; scope:='ANCHOR_MTD'; f:=m;
   BEGIN v:=public.ei_sales_comparison(d); EXCEPTION WHEN invalid_parameter_value THEN reason:='ANCHOR_NOT_AVAILABLE'; END;
 WHEN 'sales_refresh' THEN scope:='LATEST_POSITION'; src:='ei_sales_refresh_status'; v:=public.ei_sales_refresh_status();
   IF v->>'coverage'='NOT_CERTIFIED' THEN s:='PARTIAL'; reason:='NOT_CERTIFIED'; END IF;
 WHEN 'production_daily' THEN
   src:='ei_production_performance';
   SELECT jsonb_build_object('rows',jsonb_agg(public.ei_production_performance('summary',f+i,f+i) ORDER BY i))
   INTO v FROM generate_series(0,6) i;
 WHEN 'production_summary','production_previous','production_prior_year','production_fytd','production_prior_fytd',
      'manufacturing','filling_packing','production_exceptions','pipeline' THEN
   src:='ei_production_performance';
   mode:=CASE k WHEN 'manufacturing' THEN k WHEN 'pipeline' THEN k WHEN 'filling_packing' THEN 'filling-packing'
     WHEN 'production_exceptions' THEN 'exceptions' ELSE 'summary' END;
   IF k='production_previous' THEN f:=(c->>'previous_from')::date; d:=(c->>'previous_to')::date;
   ELSIF k='production_prior_year' THEN f:=(c->>'prior_year_from')::date; d:=(c->>'prior_year_to')::date;
   ELSIF k='production_fytd' THEN f:=(c->>'fy_from')::date;
   ELSIF k='production_prior_fytd' THEN f:=(c->>'prior_fy_from')::date; d:=(c->>'prior_fy_to')::date;
   ELSIF mode='pipeline' THEN scope:='CURRENT_POSITION'; f:=NULL; d:=NULL; END IF;
   v:=public.ei_production_performance(mode,f,d,p_limit=>lim,p_offset=>offn,p_export=>complete);
   IF mode='pipeline' AND jsonb_typeof(v->'rows')='array' THEN
     v:=jsonb_set(v,'{rows}',(SELECT coalesce(jsonb_agg(j||jsonb_build_object('past_due_days',
       CASE WHEN j->>'primary_state'='WIP' AND j->>'wip_due_date' IS NOT NULL
            THEN greatest(current_date-(j->>'wip_due_date')::date,0) END) ORDER BY i),'[]')
       FROM jsonb_array_elements(v->'rows') WITH ORDINALITY t(j,i)));
   END IF;
 WHEN 'plan_attainment' THEN src:='v_batch_plan_batches_status+ei_production_receipts'; scope:='CURRENT_APPLIED_COHORT_MTD';
   f:=m; v:=periodic_private.plan(m,d); reason:='OBSERVED_RECEIPT_NOT_COMPLETION'; s:='PARTIAL';
 WHEN 'material_shortages' THEN src:='priority_queue+rm_pm_status_snapshots'; scope:='CURRENT_POSITION';
   v:=periodic_private.constraints_v1(date_trunc('month',current_date)::date); reason:='LINE_EVIDENCE_NOT_ADDITIVE'; s:='PARTIAL';
 WHEN 'procurement' THEN src:='v_purchases_by_item'; v:=periodic_private.purchases(f,d); reason:='OBSERVED_VOUCHERS_ONLY'; s:='PARTIAL';
 WHEN 'production_value' THEN src:='get_mis_production_value_summary'; f:=m; v:=public.get_mis_production_value_summary(m,d);
   IF v->>'receipt_value_status'='PARTIAL_COVERAGE' THEN s:='PARTIAL'; reason:='PARTIAL_COVERAGE'; END IF;
 WHEN 'finance' THEN src:='get_mis_finance_ageing_summary'; scope:='LATEST_POSITION'; v:=public.get_mis_finance_ageing_summary();
 WHEN 'materials' THEN src:='get_mis_inventory_scope_analytics'; scope:='LATEST_POSITION'; v:=public.get_mis_inventory_scope_analytics();
 WHEN 'finished_goods' THEN src:='get_mis_finished_goods_scope_analytics'; scope:='LATEST_POSITION'; v:=public.get_mis_finished_goods_scope_analytics();
 WHEN 'kyc' THEN src:='ei_debtor_kyc_overview'; scope:='CURRENT_POSITION'; v:=public.ei_debtor_kyc_overview();
 WHEN 'alerts' THEN src:='ei_management_alerts'; scope:='CURRENT_POSITION'; v:=public.ei_management_alerts();
   IF (v->>'unavailable_checks')::int>0 OR v->>'partial_reason' IS NOT NULL THEN s:='PARTIAL'; END IF;
 WHEN 'wip' THEN src:='wip_close'; scope:='CLOSING_POSITION'; f:=d;
   SELECT * INTO w FROM periodic_private.wip_close WHERE period_end=d;
   IF FOUND THEN
     v:=periodic_private.value_wip(w.inputs,w.expected)||jsonb_build_object('cutoff',w.cutoff,'revision',w.source_revision);
     IF v->>'qualified'='true' AND w.finance_approval IS NOT NULL THEN s:='CERTIFIED';
     ELSE s:='PARTIAL'; reason:='PARITY_OR_APPROVAL_REQUIRED'; END IF;
   ELSE reason:='NO_CUTOFF_EVIDENCE'; END IF;
 WHEN 'collections','payments','profitability' THEN
   -- Check lenses first. Planned integrations never consult balances or cost estimates.
   RETURN envelope||jsonb_build_object('status','COMING_SOON','reason','SOURCE_INTEGRATION_PENDING',
     'scope',scope,'from',f,'to',d,'source',NULL,'data',NULL);
 END CASE;
 IF lens='sales' AND v->>'import_completeness'='NOT_CERTIFIED' THEN s:='PARTIAL'; reason:='NOT_CERTIFIED'; END IF;
 IF v IS NULL OR v='null'::jsonb THEN s:='UNAVAILABLE'; reason:=coalesce(reason,'NO_EVIDENCE'); END IF;
 IF scope IN ('CURRENT_POSITION','LATEST_POSITION') THEN f:=NULL; d:=NULL; END IF;
 IF complete AND k IN ('sales_products','sales_skus','sales_territory','manufacturing','filling_packing','pipeline','production_exceptions')
   AND v IS NOT NULL AND (v->>'export_scope' IS DISTINCT FROM 'ALL_FILTERED'
     OR jsonb_array_length(v->'rows') IS DISTINCT FROM coalesce(v->>'total_rows',v->>'total')::int) THEN
   RAISE EXCEPTION 'Source export did not reconcile' USING ERRCODE='54000';
 END IF;
 IF v->>'export_scope'='LIMIT_EXCEEDED' OR (complete AND (v->>'has_more')::boolean) THEN
   RAISE EXCEPTION 'Incomplete source export' USING ERRCODE='54000'; END IF;
 IF k IN ('material_shortages','plan_attainment','procurement','wip','production_daily','sales_daily') AND v IS NOT NULL THEN
   n:=jsonb_array_length(v->'rows');
   IF NOT complete THEN
     v:=jsonb_set(v,'{rows}',(SELECT coalesce(jsonb_agg(x ORDER BY i),'[]') FROM jsonb_array_elements(v->'rows')
       WITH ORDINALITY t(x,i) WHERE i>offn AND i<=offn+lim));
   END IF;
   v:=v||jsonb_build_object('total_rows',n,'has_more',NOT complete AND n>offn+lim);
 END IF;
 RETURN envelope||jsonb_build_object('status',s,'scope',scope,'from',f,'to',d,'source',src,'reason',reason,'data',v);
EXCEPTION WHEN insufficient_privilege THEN RETURN envelope||jsonb_build_object('status','WITHHELD','data',NULL);
END $function$;
CREATE OR REPLACE FUNCTION public.get_mis_inventory_scope_analytics(p_source_kind text DEFAULT 'all'::text, p_search text DEFAULT ''::text, p_exception text DEFAULT 'all'::text, p_subcategory_id bigint DEFAULT NULL::bigint, p_group_id bigint DEFAULT NULL::bigint, p_subgroup_id bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE r jsonb;
BEGIN
  IF NOT COALESCE((SELECT app_private.ei_read_lens('materials')),false) THEN RAISE EXCEPTION 'permission denied' USING ERRCODE = '42501'; END IF;
  WITH s AS MATERIALIZED (SELECT * FROM app_private.ei_inventory_scope(p_source_kind, p_search, p_exception, p_subcategory_id, p_group_id, p_subgroup_id)),
  dates(source_kind,d) AS (SELECT 'rm',max(as_of_date) FROM public.tally_rm_stock_snapshot UNION ALL SELECT 'plm',max(as_of_date) FROM public.tally_plm_stock_snapshot UNION ALL SELECT 'consumable',max(as_of_date) FROM public.tally_consumables_stock_snapshot UNION ALL SELECT 'fuel',max(as_of_date) FROM public.tally_fuel_stock_snapshot),
  dims AS MATERIALIZED (SELECT * FROM app_private.ei_inventory_scope())
  SELECT jsonb_build_object(
    'contract', 'inventory_scope_analytics_v1',
    'as_of', (SELECT CASE WHEN count(d)=4 AND min(d)=max(d) THEN min(d) END FROM dates),
    'source_dates', (SELECT jsonb_object_agg(source_kind,d) FROM dates),
    'report_date', current_date,
    'scope', (SELECT jsonb_build_object('rows', count(*), 'valued_rows', count(*) FILTER (WHERE stock_value IS NOT NULL), 'known_value', sum(stock_value),
                'zero_quantity', count(*) FILTER (WHERE f_zero), 'negative_quantity', count(*) FILTER (WHERE f_negative), 'missing_quantity', count(*) FILTER (WHERE f_missing_quantity),
                'no_usable_rate', count(*) FILTER (WHERE f_no_usable_rate), 'unclassified', count(*) FILTER (WHERE f_unclassified),
                'duplicate_identity_rows', count(*) FILTER (WHERE f_duplicate_identity), 'missing_identity_rows', count(*) FILTER (WHERE f_missing_identity)) FROM s),
    'by_category', (SELECT coalesce(jsonb_agg(jsonb_build_object('code', c.code, 'label', c.label, 'rows', coalesce(g.n, 0), 'known_value', g.v, 'no_usable_rate', coalesce(g.gap, 0)) ORDER BY c.ord), '[]'::jsonb)
                    FROM (VALUES ('RM','Raw Material',1),('PM','Packing Material',2),('IND','Indirect Materials & Utilities',3),('UNCLASSIFIED','Unclassified',4)) AS c(code,label,ord)
                    LEFT JOIN (SELECT CASE WHEN f_unclassified THEN 'UNCLASSIFIED' ELSE category_code END category_code, count(*) n, sum(stock_value) v, count(*) FILTER (WHERE f_no_usable_rate) gap FROM s GROUP BY 1) g ON g.category_code = c.code),
    'by_subcategory', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', subcategory_id, 'category_code', category_code, 'label', coalesce(subcategory_label,'Unclassified'), 'rows', n, 'known_value', v) ORDER BY v DESC NULLS LAST, subcategory_label), '[]'::jsonb)
                       FROM (SELECT subcategory_id, category_code, subcategory_label, count(*) n, sum(stock_value) v FROM s WHERE subcategory_id IS NOT NULL GROUP BY 1,2,3) x),
    'top', (SELECT coalesce(jsonb_agg(jsonb_build_object('inv_stock_item_id', inv_stock_item_id, 'code', code, 'item_name', item_name, 'category_label', category_label, 'source_label', source_label, 'stock_value', stock_value, 'uom', uom)
                 ORDER BY stock_value DESC, item_name, inv_stock_item_id), '[]'::jsonb)
            FROM (SELECT * FROM s WHERE stock_value > 0 ORDER BY stock_value DESC, item_name, inv_stock_item_id LIMIT 10) t),
    'dimensions', jsonb_build_object(
      'subcategories', (SELECT coalesce(jsonb_agg(DISTINCT jsonb_build_object('id', subcategory_id, 'category_code', category_code, 'name', subcategory_label)), '[]'::jsonb) FROM dims WHERE subcategory_id IS NOT NULL),
      'groups',        (SELECT coalesce(jsonb_agg(DISTINCT jsonb_build_object('id', group_id, 'subcategory_id', subcategory_id, 'name', group_label)), '[]'::jsonb) FROM dims WHERE group_id IS NOT NULL),
      'subgroups',     (SELECT coalesce(jsonb_agg(DISTINCT jsonb_build_object('id', subgroup_id, 'group_id', group_id, 'name', subgroup_label)), '[]'::jsonb) FROM dims WHERE subgroup_id IS NOT NULL))
  ) INTO r;
  RETURN r;
END;
$function$;
\ir ../../docs/executive-intelligence-r2/candidates/periodic-reporting/pipeline_materials_evidence_candidate.sql
SET LOCAL test.actor='00000000-0000-0000-0000-000000000001';
SET LOCAL test.entry='yes';
SET LOCAL "test.full"='yes';
SET LOCAL test.ops='yes';
SET LOCAL test.export='yes';
SET LOCAL test.finance_export='yes';
DO $test$
DECLARE c jsonb; ops jsonb; d jsonb; r jsonb; ind jsonb; x jsonb;
BEGIN
 c:=public.ei_periodic_report_context_v1('daily','2026-12-14'); ops:=periodic_private.access_v1();
 d:=periodic_private.section_v1(c,ops,'pipeline',100,0,true)->'data';
 ASSERT jsonb_array_length(d->'rows')=5;
 ASSERT d#>>'{rows,0,is_rm_ok_for_stage}'='false' AND d#>>'{rows,0,is_pm_blocked}'='true';
 ASSERT d#>>'{queue_gate_evidence,matched_rows}'='1';
 FOR x IN SELECT value FROM jsonb_array_elements(d->'rows') WITH ORDINALITY WHERE ordinality>1 LOOP
   ASSERT NOT (x ?| ARRAY['rm_gate_status','pm_gate_status','is_rm_ok_for_stage','is_pm_blocked']);
 END LOOP;
 d:=periodic_private.section_v1(c,ops||'{"production-execution-queue":false}'::jsonb,'pipeline',100,0,true)->'data';
 ASSERT NOT (d#>'{rows,0}' ? 'is_pm_blocked');
 d:=periodic_private.section_v1(c,ops,'materials',100,0,true)->'data';
 FOR r IN SELECT value FROM jsonb_array_elements(d->'by_category') LOOP
   ASSERT (r->>'rows')::int=(r->>'in_stock_rows')::int+(r->>'zero_rows')::int+(r->>'negative_rows')::int+(r->>'missing_quantity_rows')::int;
 END LOOP;
 SELECT value INTO ind FROM jsonb_array_elements(d->'by_category') WHERE value->>'code'='IND';
 ASSERT ind->>'rows'='4' AND ind->>'in_stock_rows'='1' AND ind->>'zero_rows'='1' AND ind->>'negative_rows'='1' AND ind->>'missing_quantity_rows'='1';
 ASSERT jsonb_array_length(ind->'priority_items')=2 AND ind#>>'{priority_items,0,item_id}'='3';
 d:=periodic_private.section_v1(c,ops||'{"stock-purchase-explorer":false}'::jsonb,'materials',100,0,true)->'data';
 SELECT value INTO ind FROM jsonb_array_elements(d->'by_category') WHERE value->>'code'='IND';
 ASSERT NOT (ind ? 'priority_items');
 UPDATE app_private.inv_c2_serving_state SET status='STALE';
 d:=periodic_private.section_v1(c,ops,'materials',100,0,true)->'data';
 SELECT value INTO ind FROM jsonb_array_elements(d->'by_category') WHERE value->>'code'='IND';
 ASSERT NOT (ind ? 'priority_items');
END $test$;
UPDATE app_private.inv_c2_serving_state SET status='FRESH';
SET LOCAL ROLE authenticated;
DO $$ DECLARE d jsonb; BEGIN
 d:=public.ei_periodic_report_document_v1('daily','2026-12-14');
 ASSERT d#>>'{sections,pipeline,data,rows,0,is_pm_blocked}'='true';
 ASSERT d#>>'{sections,materials,data,by_category,2,priority_items,0,item_id}'='3';
 ASSERT d->>'generation_state'='ON_DEMAND';
END $$;
RESET ROLE;
-- Supplemental canonical blocker evidence, after the tested prior migration and fixtures.
CREATE TABLE public.rm_blockers_snapshot_current_month(month_start date,product_id bigint,batch_number text,primary_state text,rm_stock_item_id bigint,rm_name text,rm_uom text,rm_blocker_class text);
CREATE TABLE public.pm_blockers_snapshot_current_month(month_start date,product_id bigint,batch_number text,primary_state text,pm_stock_item_id bigint,pm_name text,pm_uom text,pm_blocker_class text);
INSERT INTO public.priority_queue_snapshot_current_month VALUES(date_trunc('month',now()),26,'R','Second',37,'NOT_INITIATED',now(),'RM_BLOCKED',false,'PM_BLOCKED',true);
INSERT INTO public.rm_blockers_snapshot_current_month VALUES
 (date_trunc('month',now()),22,'A','WIP',31,'Seed','Kg','RM_SHORTAGE'),
 (date_trunc('month',now()),22,'A','WIP',31,'Seed','Kg','RM_UNASSIGNED_ISSUE'),
 (date_trunc('month',now()),26,'R','NOT_INITIATED',31,'Seed','Kg','RM_SHORTAGE'),
 (date_trunc('month',now()),22,'A','WIP',32,'Another','Kg','RM_SHORTAGE'),
 (date_trunc('month',now()),22,'A','FG_BULK',99,'Wrong stage','Kg','RM_SHORTAGE'),
 (date_trunc('month',now()),24,'D','WIP',98,'Duplicate gate','Kg','RM_SHORTAGE'),
 (date_trunc('month',now()),25,'Z','TRANSFERRED_ONLY',97,'No gate','Kg','RM_SHORTAGE'),
 (date_trunc('month',now()),23,'X','WIP',96,'Clear gate','Kg','RM_SHORTAGE');
INSERT INTO public.pm_blockers_snapshot_current_month VALUES
 (date_trunc('month',now()),22,'A','WIP',11,'Cap','Nos','MANDATORY'),
 (date_trunc('month',now()),22,'A','WIP',11,'Cap','Nos','LABEL_OR_OVERRIDE');
\ir ../../docs/executive-intelligence-r2/candidates/periodic-reporting/canonical_blocker_evidence_candidate.sql
DO $check$
DECLARE c jsonb; ops jsonb; d jsonb; r jsonb; p jsonb;
BEGIN
 c:=public.ei_periodic_report_context_v1('daily','2026-12-14'); ops:=periodic_private.access_v1();
 d:=periodic_private.section_v1(c,ops,'material_shortages',100,0,true)->'data';
 ASSERT d#>>'{blocker_evidence,contract}'='peq_material_blocker_evidence_v1';
 ASSERT d#>>'{blocker_evidence,rows_included}'='true' AND jsonb_array_length(d#>'{blocker_evidence,rows}')=6;
 SELECT value INTO r FROM jsonb_array_elements(d#>'{blocker_evidence,categories}') WHERE value->>'kind'='RM';
 SELECT value INTO p FROM jsonb_array_elements(d#>'{blocker_evidence,categories}') WHERE value->>'kind'='PM';
 ASSERT r->>'gate_blocked_batches'='2' AND r->>'explained_batches'='2' AND r->>'blocker_lines'='4';
 ASSERT r#>>'{priority_items,0,material_id}'='31' AND r#>>'{priority_items,0,affected_batches}'='2';
 ASSERT r#>>'{priority_items,0,shortage_class_batches}'='2' AND r#>>'{priority_items,0,unassigned_issue_batches}'='1';
 ASSERT r#>>'{priority_items,0,blocker_lines}'='3' AND r->>'evidence_state'='OBSERVED_COMPLETE';
 ASSERT p->>'gate_blocked_batches'='2' AND p->>'explained_batches'='1' AND p->>'unexplained_batches'='1' AND p->>'evidence_state'='PARTIAL';
 ASSERT p#>>'{priority_items,0,affected_batches}'='1' AND p#>>'{priority_items,0,mandatory_batches}'='1' AND p#>>'{priority_items,0,label_override_batches}'='1';
 d:=periodic_private.section_v1(c,ops,'material_shortages',1,0,false)->'data';
 ASSERT d#>>'{blocker_evidence,rows_included}'='false' AND d#>'{blocker_evidence,rows}'='null'::jsonb;
 d:=periodic_private.section_v1(c,ops||'{"production-execution-queue":false}'::jsonb,'material_shortages',100,0,true);
 ASSERT d->>'status'='WITHHELD' AND d->'data'='null'::jsonb;
END $check$;
SET LOCAL ROLE authenticated;
DO $authenticated$ DECLARE d jsonb; BEGIN
 d:=public.ei_periodic_report_document_v1('daily','2026-12-14');
 ASSERT d#>>'{sections,material_shortages,data,blocker_evidence,contract}'='peq_material_blocker_evidence_v1';
 ASSERT d->>'generation_state'='ON_DEMAND';
END $authenticated$;
RESET ROLE;
-- Additional isolated bank-close lifecycle tests; existing assertions above unchanged.
\ir bank-close-integration-acceptance.sql
\ir departmental-statement-acceptance.sql
\ir independent-material-report-acceptance.sql
\ir corrections-641-acceptance.sql
\ir valuation-641b-acceptance.sql
\if :{?bank_http_fixture}
DO $$ BEGIN ASSERT current_database()='bank_http_fixture'; END $$;
-- Restore the approved *synthetic* pointer after the revocation test for signed HTTP.
UPDATE costing.v_costing_period_run_status SET approved_run_id=160 WHERE period_start='2026-11-01';
COMMIT;
\else
ROLLBACK;
-- Run shared recipe tests in their own disposable transaction (no bank HTTP fixture mutation).
\ir shared-semi-root-bom-acceptance.sql
\set queue_snapshot_fixture 1
\ir priority-queue-snapshot-acceptance.sql
\unset queue_snapshot_fixture
\endif
