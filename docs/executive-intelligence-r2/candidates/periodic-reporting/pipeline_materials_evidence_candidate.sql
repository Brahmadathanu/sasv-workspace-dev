-- SASV periodic reporting: additive queue and inventory evidence. No new tables, roles or RPCs.
SET LOCAL lock_timeout='5s';
DO $guard$ BEGIN
 IF md5(pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure)) <> 'c2a3af5647817a7b4a1768c353bbf4f3' OR md5(pg_get_functiondef('public.get_mis_inventory_scope_analytics(text,text,text,bigint,bigint,bigint)'::regprocedure)) <> 'f0bb5f2291011bbd77073ea31e4adc4a' THEN RAISE EXCEPTION 'Function preimage drift; review before applying'; END IF;
END $guard$;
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
    'by_category', (SELECT coalesce(jsonb_agg(jsonb_build_object('code', c.code, 'label', c.label, 'rows', coalesce(g.n, 0), 'known_value', g.v, 'no_usable_rate', coalesce(g.gap, 0), 'in_stock_rows', coalesce(g.in_stock,0), 'zero_rows', coalesce(g.zero_rows,0), 'negative_rows', coalesce(g.negative_rows,0), 'missing_quantity_rows', coalesce(g.missing_rows,0)) ORDER BY c.ord), '[]'::jsonb)
                    FROM (VALUES ('RM','Raw Material',1),('PM','Packing Material',2),('IND','Indirect Materials & Utilities',3),('UNCLASSIFIED','Unclassified',4)) AS c(code,label,ord)
                    LEFT JOIN (SELECT CASE WHEN f_unclassified THEN 'UNCLASSIFIED' ELSE category_code END category_code, count(*) n, sum(stock_value) v, count(*) FILTER (WHERE f_no_usable_rate) gap, count(*) FILTER (WHERE qty_value > 0) in_stock, count(*) FILTER (WHERE f_zero) zero_rows, count(*) FILTER (WHERE f_negative) negative_rows, count(*) FILTER (WHERE f_missing_quantity) missing_rows FROM s GROUP BY 1) g ON g.category_code = c.code),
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
 lens text; ind_ids bigint[]; ind_preview jsonb; ind_evidence jsonb; a date; b date; prev date; last_day date; w periodic_private.wip_close; n int;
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
   IF mode='pipeline' AND jsonb_typeof(v->'rows')='array'
      AND ops @> '{"production-execution-queue":true,"mrp-material-board":true}'
      AND caps @> '{"lenses":{"materials":{"view":true}}}' THEN
     -- Only exact current-month product/batch matches with a compatible stage.
     -- Unmatched/ambiguous/stage-mismatched rows have no gate fields.
     WITH q AS MATERIALIZED (
       SELECT product_id,batch_number,min(primary_state) primary_state,
              min(rm_gate_status) rm_gate_status,bool_and(is_rm_ok_for_stage) is_rm_ok_for_stage,
              min(pm_gate_status) pm_gate_status,bool_and(is_pm_blocked) is_pm_blocked,
              max(snapshot_refreshed_at) snapshot_refreshed_at
       FROM public.priority_queue_snapshot_current_month
       WHERE month_start=date_trunc('month',current_date)::date
       GROUP BY product_id,batch_number HAVING count(*)=1
     ), enriched AS (
       SELECT j,ord,q.product_id matched,q.snapshot_refreshed_at,
         CASE WHEN q.is_rm_ok_for_stage IS NOT NULL THEN jsonb_strip_nulls(jsonb_build_object(
           'rm_gate_status',q.rm_gate_status,'is_rm_ok_for_stage',q.is_rm_ok_for_stage)) ELSE '{}'::jsonb END
         || CASE WHEN q.is_pm_blocked IS NOT NULL THEN jsonb_strip_nulls(jsonb_build_object(
           'pm_gate_status',q.pm_gate_status,'is_pm_blocked',q.is_pm_blocked)) ELSE '{}'::jsonb END
         || jsonb_strip_nulls(jsonb_build_object('gate_snapshot_refreshed_at',q.snapshot_refreshed_at)) gates
       FROM jsonb_array_elements(v->'rows') WITH ORDINALITY t(j,ord)
       LEFT JOIN q ON q.product_id::text=j->>'product_id' AND q.batch_number=j->>'batch_number'
                  AND q.primary_state=j->>'primary_state'
     )
     SELECT v||jsonb_build_object('rows',coalesce(jsonb_agg(j||gates ORDER BY ord),'[]'::jsonb),
        'queue_gate_evidence',jsonb_build_object('scope','CURRENT_MONTH_QUEUE','month_start',date_trunc('month',current_date)::date,
        'matched_rows',count(matched),'page_rows',count(*),'oldest_refresh',min(snapshot_refreshed_at),'newest_refresh',max(snapshot_refreshed_at)))
     INTO v FROM enriched;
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
   -- Reuse the existing access-checked C2 preview. Do not read withheld stock/MOS or bypass freshness.
   IF v IS NOT NULL AND ops->>'stock-purchase-explorer'='true'
      AND coalesce(public.app_has_permission('module:inventory-c2-preview','view') OR public.app_has_permission('module:inventory-c2-preview','edit'),false)
      AND EXISTS(SELECT 1 FROM app_private.inv_c2_preview_control WHERE singleton AND enabled)
      AND EXISTS(SELECT 1 FROM app_private.inv_c2_serving_state st WHERE singleton AND serving_enabled AND status='FRESH'
         AND materialised_at IS NOT NULL AND now()-materialised_at<max_age AND row_count>0
         AND fingerprint IS NOT NULL AND fingerprint=app_private.inv_c2_serving_fingerprint())
   THEN
     SELECT array_agg(DISTINCT inv_stock_item_id) INTO ind_ids FROM app_private.ei_inventory_scope()
       WHERE category_code='IND' AND NOT f_unclassified AND NOT f_duplicate_identity AND NOT f_missing_identity AND inv_stock_item_id IS NOT NULL;
     IF cardinality(ind_ids) BETWEEN 1 AND 500 THEN
       BEGIN ind_preview:=public.inv_c2_stock_mos_preview('stock-purchase-explorer',ind_ids);
       EXCEPTION WHEN insufficient_privilege THEN ind_preview:=NULL; END;
       IF ind_preview->>'source'='SERVING' AND ind_preview->>'enabled'='true' THEN
         WITH names AS MATERIALIZED (
           SELECT inv_stock_item_id,item_name,uom FROM app_private.ei_inventory_scope()
           WHERE category_code='IND' AND NOT f_unclassified AND NOT f_duplicate_identity AND NOT f_missing_identity
             AND inv_stock_item_id=ANY(ind_ids)
         ), observed AS (
           SELECT n.*,x,(x->>'stock_qty')::numeric stock,(x->>'avg_monthly_6m')::numeric monthly,(x->>'mos_months')::numeric cover
           FROM jsonb_array_elements(ind_preview->'rows') x JOIN names n ON n.inv_stock_item_id::text=x->>'stock_item_id'
           WHERE x->>'stock_status' IN ('VERIFIED_BOOK_STOCK','VERIFIED_ZERO_STOCK')
             AND x->>'rate_status_6m'='VALID' AND x->>'mos_status'='AVAILABLE'
         ), ranked AS (
           SELECT *,row_number() OVER(ORDER BY cover,item_name COLLATE "C",inv_stock_item_id) rank
           FROM observed WHERE stock>=0 AND monthly>0 AND cover>=0 AND cover<1
         )
         SELECT jsonb_build_object('priority_items',coalesce((SELECT jsonb_agg(jsonb_build_object(
           'item_id',inv_stock_item_id,'name',item_name,'uom',uom,'stock_qty',stock,'monthly_consumption',monthly,
           'months_of_cover',cover,'rank',rank,'basis','CERTIFIED_OBSERVED_LOW_COVER',
           'stock_as_of_date',x->>'stock_as_of_date','certified_cutoff',x->>'certified_cutoff') ORDER BY rank)
           FROM ranked WHERE rank<=10),'[]'::jsonb),
           'priority_evidence',jsonb_build_object('basis','C2_CERTIFIED_OBSERVED_SCOPE','scope_items',cardinality(ind_ids),
           'assessed_items',(SELECT count(*) FROM observed),'low_cover_items',(SELECT count(*) FROM ranked),
           'materialised_at',ind_preview->>'materialised_at')) INTO ind_evidence;
         SELECT jsonb_set(v,'{by_category}',coalesce(jsonb_agg(CASE WHEN x->>'code'='IND' THEN x||ind_evidence ELSE x END ORDER BY ord),'[]'::jsonb))
         INTO v FROM jsonb_array_elements(v->'by_category') WITH ORDINALITY t(x,ord);
       END IF;
     END IF;
   END IF;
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
