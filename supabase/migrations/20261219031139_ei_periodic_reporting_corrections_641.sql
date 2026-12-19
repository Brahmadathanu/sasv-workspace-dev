SET LOCAL lock_timeout='5s';
DO $guard$ BEGIN
 IF md5(pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure))<>'e69d0d9d568c1ca803acfc600e50ea01' THEN RAISE EXCEPTION 'Preimage drift: section_v1'; END IF;
 IF md5(pg_get_functiondef('periodic_private.render(jsonb,jsonb)'::regprocedure))<>'223ffe3093f7d518918f97304146339e' THEN RAISE EXCEPTION 'Preimage drift: render'; END IF;
 IF to_regprocedure('app_private.material_readiness_serving_v1(boolean)') IS NULL THEN RAISE EXCEPTION 'Serving layer missing'; END IF;
 IF (SELECT count(*) FROM cron.job WHERE jobid IN (36,37,38,39,44,80,81,82) AND active)<>8 THEN RAISE EXCEPTION 'Existing schedules drifted'; END IF;
END $guard$;
-- keep exact preimages for rollback
INSERT INTO app_private.material_readiness_rollback_defs(name,definition,definition_md5)
SELECT n||'_pre641',pg_get_functiondef(o::regprocedure),md5(pg_get_functiondef(o::regprocedure)) FROM (VALUES
 ('section_v1','periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'),
 ('sales','periodic_private.sales(date,date)'),('plan','periodic_private.plan(date,date)'),
 ('fingerprint','app_private.material_readiness_source_fingerprint()')) v(n,o);

CREATE OR REPLACE FUNCTION periodic_private.sales_availability(f date,t date) RETURNS jsonb
LANGUAGE sql STABLE SET search_path TO 'pg_catalog' AS $a$
 SELECT jsonb_build_object('requested_from',f,'requested_to',t,'latest_mapped_date',l.d,
  'state',CASE WHEN l.d IS NULL THEN 'NO_SALES_DATA' WHEN f>l.d THEN 'NOT_AVAILABLE_FOR_PERIOD' WHEN t>l.d THEN 'SOURCE_LAGS_REQUEST' ELSE 'AVAILABLE_THROUGH_REQUEST' END,
  'source_through',CASE WHEN l.d IS NULL OR f>l.d THEN NULL ELSE least(t,l.d) END)
 FROM (SELECT sales_date d FROM public.v_sales_daily_normalized WHERE sales_date IS NOT NULL ORDER BY sales_date DESC LIMIT 1) l
 UNION ALL SELECT jsonb_build_object('requested_from',f,'requested_to',t,'latest_mapped_date',NULL,'state','NO_SALES_DATA','source_through',NULL)
 WHERE NOT EXISTS(SELECT 1 FROM public.v_sales_daily_normalized WHERE sales_date IS NOT NULL)
$a$;
REVOKE ALL ON FUNCTION periodic_private.sales_availability(date,date) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION periodic_private.sales(a date, b date) RETURNS jsonb
LANGUAGE sql STABLE SET search_path TO 'pg_catalog' AS $s$
 SELECT jsonb_build_object('from',a,'to',b,'source_watermark',x.wm,'observed_mapped_amount',x.amt,'availability',av.j,
  'status',CASE WHEN x.n=0 THEN 'UNAVAILABLE'
   WHEN av.j->>'state'<>'AVAILABLE_THROUGH_REQUEST' THEN 'PARTIAL'
   WHEN x.ok THEN 'PROVISIONAL' ELSE 'PARTIAL' END,
  'unavailable_reason',CASE WHEN x.n>0 THEN NULL WHEN av.j->>'state' IN ('NO_SALES_DATA','NOT_AVAILABLE_FOR_PERIOD','SOURCE_LAGS_REQUEST') THEN 'SALES_NOT_YET_AVAILABLE' ELSE 'NO_TRANSACTIONS_RECORDED' END)
 FROM (SELECT periodic_private.sales_availability(a,b) j) av,
 LATERAL (SELECT count(*) n,max(source_max_inserted_at) wm,
   CASE WHEN bool_and(n_amb=0 AND billed_amount IS NOT NULL) THEN sum(billed_amount) END amt,
   coalesce(bool_and(n_amb=0 AND billed_amount IS NOT NULL),false) ok
   FROM public.ei_sales_period_groups(a,b)) x
$s$;

CREATE OR REPLACE FUNCTION periodic_private.plan(m date, d date) RETURNS jsonb
LANGUAGE sql STABLE SET search_path TO 'pg_catalog' AS $p$
WITH cohort AS MATERIALIZED (
 SELECT b.batch_id,b.header_id,b.product_id,b.product_name,b.bmr_id,b.mapped_bn,b.batch_size,
 b.mapped_uom,b.bmr_linked_at,b.chronology_status,b.commenced_on,h.updated_at plan_observed_at,
 count(*) OVER(PARTITION BY b.bmr_id) links
 FROM public.v_batch_plan_batches_status b JOIN public.batch_plan_headers h ON h.id=b.header_id
 WHERE b.month_start=m AND h.status='applied'
), evidence AS (
 SELECT c.batch_id,min(r.receipt_date) first_receipt
 FROM cohort c JOIN app_private.ei_production_receipts(d) r ON r.product_id=c.product_id AND r.bmr_id=c.bmr_id
 WHERE c.links=1 AND r.evidence_state='RECORDED' AND r.net_qty>0
 AND r.receipt_date BETWEEN greatest(m,c.bmr_linked_at::date) AND d AND c.bmr_linked_at IS NOT NULL
 GROUP BY c.batch_id
)
SELECT jsonb_build_object('month',m,'through',d,'applied_batches',count(*),
 'linked',count(bmr_id),'with_receipt',count(first_receipt),
 'observed_receipt_pct',100.0*count(first_receipt)/nullif(count(*),0),
 'commencement',jsonb_build_object('basis','COMMENCEMENT_LOG_DATED_ON_OR_BEFORE_CUTOFF_WITH_CHRONOLOGY_CHECK',
   'applied_batches',count(*),'linked',count(bmr_id),
   'commenced_by_cutoff',count(*) FILTER(WHERE c.commenced_on<=d),
   'commenced_valid',count(*) FILTER(WHERE c.commenced_on<=d AND c.chronology_status='VALID'),
   'chronology_conflict',count(*) FILTER(WHERE c.commenced_on<=d AND c.chronology_status='CONFLICT'),
   'same_day_review',count(*) FILTER(WHERE c.commenced_on<=d AND c.chronology_status='REVIEW_SAME_DAY'),
   'commenced_after_cutoff',count(*) FILTER(WHERE c.commenced_on>d),
   'no_commencement_evidence',count(*) FILTER(WHERE c.chronology_status='NO_COMMENCEMENT_EVIDENCE'),
   'not_mapped',count(*) FILTER(WHERE c.chronology_status='UNMAPPED'),
   'receipt_note','Receipts record output received, not completion. Commencement and chronology are reported separately.'),
 'rows',jsonb_agg((to_jsonb(c)-'links')||jsonb_build_object('first_receipt',e.first_receipt,
 'ambiguous_link',c.bmr_id IS NOT NULL AND links>1) ORDER BY c.header_id,c.batch_id))
FROM cohort c LEFT JOIN evidence e USING(batch_id) HAVING count(*)>0
$p$;

-- Cheap, reliable source revision: stage identity, per-item stock (offsetting edits), dependency table write counters.
CREATE OR REPLACE FUNCTION app_private.material_readiness_dependency_revision() RETURNS text
LANGUAGE sql STABLE SET search_path TO 'pg_catalog' AS $r$
 SELECT md5(coalesce(string_agg(c.oid::regclass::text||':'||s.n_tup_ins||'/'||s.n_tup_upd||'/'||s.n_tup_del,';' ORDER BY c.oid::regclass::text),''))
 FROM unnest(ARRAY['public.rm_bom_header','public.rm_bom_line','public.sp_bom_header','public.product_skus','public.products','public.bmr_details',
  'public.daily_work_log','public.activities','public.activity_kinds','public.fg_bulk_stock_ledger','public.packaging_events','public.event_skus','public.event_type_lkp',
  'public.sku_stock_snapshot','public.sku_aliases','public.tally_rm_pm_issues_snapshot','public.tally_rm_stock_snapshot','public.tally_plm_stock_snapshot',
  'public.tally_consumables_stock_snapshot','public.tally_fuel_stock_snapshot','public.tally_fg_transfer_snapshot','public.inv_stock_item','public.inv_stock_item_alias',
  'public.inv_stock_item_class_map','public.inv_tally_uom_alias','public.inv_uom','public.godowns','costing.sku_base_quantity_exception']) t(n)
 JOIN LATERAL (SELECT to_regclass(t.n) oid) c ON c.oid IS NOT NULL
 JOIN pg_stat_user_tables s ON s.relid=c.oid
$r$;
REVOKE ALL ON FUNCTION app_private.material_readiness_dependency_revision() FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION app_private.material_readiness_source_fingerprint() RETURNS jsonb
LANGUAGE sql STABLE SET search_path TO 'pg_catalog' SET "TimeZone" TO 'Asia/Kolkata' AS $f$
 SELECT jsonb_build_object(
  'assessment_date',(now() AT TIME ZONE 'Asia/Kolkata')::date,
  'pipeline',(SELECT md5(coalesce(string_agg(product_id||'|'||batch_number||'|'||primary_state,';' ORDER BY product_id,batch_number),''))
              FROM public.v_batch_canonical_in_process_keyed WHERE primary_state<>'TRANSFERRED_ONLY'),
  'stock',(SELECT md5(format('%s|%s|%s',count(*),coalesce(sum(qty_value),0),coalesce(sum(avg_rate_value),0))) FROM public.v_stock_current_by_item),
  'stock_items',(SELECT md5(coalesce(string_agg(coalesce(source_kind,'')||'|'||coalesce(inv_stock_item_id::text,'')||'|'||coalesce(code,'')||'|'||coalesce(qty_value::text,'')||'|'||coalesce(avg_rate_value::text,''),';' ORDER BY source_kind,inv_stock_item_id,code),'')) FROM public.v_stock_current_by_item),
  'dependencies',app_private.material_readiness_dependency_revision())
$f$;
REVOKE ALL ON FUNCTION app_private.material_readiness_source_fingerprint() FROM PUBLIC,anon,authenticated;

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
 lens text; ind_ids bigint[]; ind_preview jsonb; ind_evidence jsonb; blocker_evidence jsonb; av jsonb; lat date; terr_reasons jsonb; a date; b date; prev date; last_day date; w periodic_private.wip_close; n int;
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
   src:='ei_sales_territory'; av:=periodic_private.sales_availability(f,d); lat:=(av->>'latest_mapped_date')::date;
   IF av->>'state' IN ('NO_SALES_DATA','NOT_AVAILABLE_FOR_PERIOD') THEN
     v:=jsonb_build_object('source_availability',av); s:='UNAVAILABLE'; reason:='SALES_NOT_AVAILABLE_FOR_PERIOD';
   ELSE
     v:=public.ei_sales_territory(p_from=>f,p_to=>least(d,lat),p_group=>CASE k WHEN 'sales_products' THEN 'product'
        WHEN 'sales_skus' THEN 'sku' ELSE 'region' END,p_period=>'custom',p_limit=>lim,p_offset=>offn,p_export=>complete);
     SELECT coalesce(jsonb_agg(jsonb_build_object('status',x.key,'sales_value',x.value->'sales_value','parent_rows',x.value->'parent_rows',
       'source_ledgers',x.value->'source_ledgers','reason',CASE x.key
         WHEN 'CLASSIFICATION_MISSING' THEN 'Debtor classification is missing (draft debtor)'
         WHEN 'KYC_INCOMPLETE' THEN 'Debtor KYC is incomplete'
         WHEN 'IDENTITY_UNMAPPED' THEN 'Customer identity is not mapped to a debtor' ELSE 'Attribution status not classified' END) ORDER BY x.key),'[]'::jsonb)
       INTO terr_reasons
       FROM jsonb_each(coalesce((SELECT p->'scope_statuses' FROM jsonb_array_elements(coalesce(v->'periods','[]'::jsonb)) p WHERE p->>'key'='CURRENT' LIMIT 1),'{}'::jsonb)) x
       WHERE x.key<>'CLASSIFIED';
     v:=v||jsonb_build_object('source_availability',av,'unassigned_reasons',terr_reasons);
     IF av->>'state'='SOURCE_LAGS_REQUEST' THEN s:='PARTIAL'; reason:='SALES_SOURCE_LAGS_REQUESTED_PERIOD'; END IF;
   END IF;
 WHEN 'sales_coverage' THEN src:='ei_sales_coverage'; scope:='ANCHOR_MONTH'; f:=m; av:=periodic_private.sales_availability(m,d); lat:=(av->>'latest_mapped_date')::date;
   IF av->>'state' IN ('NO_SALES_DATA','NOT_AVAILABLE_FOR_PERIOD') THEN
     v:=jsonb_build_object('source_availability',av,'requested_anchor',d); s:='UNAVAILABLE'; reason:='SALES_NOT_AVAILABLE_FOR_PERIOD';
   ELSE
     v:=public.ei_sales_coverage(least(d,lat))||jsonb_build_object('source_availability',av,'requested_anchor',d,
        'days_not_yet_available',coalesce((SELECT jsonb_agg(g::date ORDER BY g) FROM generate_series(lat+1,d,interval '1 day') g WHERE d>lat),'[]'::jsonb));
     IF av->>'state'='SOURCE_LAGS_REQUEST' THEN s:='PARTIAL'; reason:='SALES_SOURCE_LAGS_REQUESTED_PERIOD'; END IF;
   END IF;
 WHEN 'sales_comparison' THEN src:='ei_sales_comparison'; scope:='ANCHOR_MTD'; f:=m;
   av:=periodic_private.sales_availability(m,d);
   IF av->>'state' IN ('NO_SALES_DATA','NOT_AVAILABLE_FOR_PERIOD','SOURCE_LAGS_REQUEST') THEN reason:='ANCHOR_NOT_AVAILABLE'; s:='UNAVAILABLE'; v:=jsonb_build_object('source_availability',av);
   ELSE v:=public.ei_sales_comparison(d)||jsonb_build_object('source_availability',av); END IF;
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
         CASE WHEN q.product_id IS NOT NULL THEN jsonb_build_object(
           'rm_gate_status',q.rm_gate_status,'is_rm_ok_for_stage',q.is_rm_ok_for_stage,
           'pm_gate_status',q.pm_gate_status,'is_pm_blocked',q.is_pm_blocked) ELSE '{}'::jsonb END
         || jsonb_strip_nulls(jsonb_build_object('gate_snapshot_refreshed_at',q.snapshot_refreshed_at)) gates
       FROM jsonb_array_elements(v->'rows') WITH ORDINALITY t(j,ord)
       LEFT JOIN q ON q.product_id::text=j->>'product_id' AND q.batch_number=j->>'batch_number'
                  AND q.primary_state=j->>'primary_state'
     )
     SELECT v||jsonb_build_object('rows',coalesce(jsonb_agg(j||gates ORDER BY ord),'[]'::jsonb),
        'queue_gate_evidence',jsonb_build_object('scope','CURRENT_MONTH_QUEUE','month_start',date_trunc('month',current_date)::date,
        'matched_rows',count(matched),'page_rows',count(*),'oldest_refresh',min(snapshot_refreshed_at),'newest_refresh',max(snapshot_refreshed_at)))
     INTO v FROM enriched;
     v:=v||jsonb_build_object('active_queue_coverage',periodic_private.active_queue_coverage());
   END IF;
 WHEN 'plan_attainment' THEN src:='v_batch_plan_batches_status+ei_production_receipts'; scope:='CURRENT_APPLIED_COHORT_MTD';
   f:=m; v:=periodic_private.plan(m,d); reason:='OBSERVED_RECEIPT_NOT_COMPLETION'; s:='PARTIAL';
 WHEN 'material_shortages' THEN src:='priority_queue+rm_pm_status_snapshots'; scope:='CURRENT_POSITION';
   v:=periodic_private.constraints_v1(date_trunc('month',current_date)::date); reason:='PLANNING_EVIDENCE_NOT_PHYSICAL_SHORTAGE'; s:='PARTIAL';
   -- Match canonical blocker details to the exact assessed current queue, not to a
   -- physical-shortage heuristic. Preserve the existing constraint rows separately.
   WITH queue_unique AS MATERIALIZED (
     SELECT product_id,batch_number,min(primary_state) primary_state,
       bool_and(is_rm_ok_for_stage) is_rm_ok_for_stage,bool_and(is_pm_blocked) is_pm_blocked,
       max(snapshot_refreshed_at) snapshot_refreshed_at
     FROM public.priority_queue_snapshot_current_month
     WHERE month_start=date_trunc('month',current_date)::date
       AND product_id IS NOT NULL AND batch_number IS NOT NULL
     GROUP BY product_id,batch_number HAVING count(*)=1
   ), active_unique AS MATERIALIZED (
     SELECT product_id,batch_number,min(primary_state) primary_state
     FROM public.v_batch_canonical_in_process_keyed
     WHERE primary_state<>'TRANSFERRED_ONLY'
     GROUP BY product_id,batch_number HAVING count(*)=1
   ), q AS MATERIALIZED (
     SELECT q.* FROM queue_unique q JOIN active_unique a USING(product_id,batch_number,primary_state)
   ), gates AS MATERIALIZED (
     SELECT 'RM' kind,product_id,batch_number,primary_state FROM q WHERE is_rm_ok_for_stage=false
     UNION ALL SELECT 'PM',product_id,batch_number,primary_state FROM q WHERE is_pm_blocked=true
   ), lines AS MATERIALIZED (
     SELECT 'RM' kind,b.product_id,b.batch_number,b.primary_state,b.rm_stock_item_id material_id,
       b.rm_name material,b.rm_uom uom,b.rm_blocker_class blocker_class
     FROM public.rm_blockers_snapshot_current_month b JOIN gates g
       ON g.kind='RM' AND g.product_id=b.product_id AND g.batch_number=b.batch_number AND g.primary_state=b.primary_state
     WHERE b.month_start=date_trunc('month',current_date)::date
     UNION ALL
     SELECT 'PM',b.product_id,b.batch_number,b.primary_state,b.pm_stock_item_id,b.pm_name,b.pm_uom,b.pm_blocker_class
     FROM public.pm_blockers_snapshot_current_month b JOIN gates g
       ON g.kind='PM' AND g.product_id=b.product_id AND g.batch_number=b.batch_number AND g.primary_state=b.primary_state
     WHERE b.month_start=date_trunc('month',current_date)::date
   ), material_counts AS (
     SELECT l.kind,l.material_id,min(l.material COLLATE "C") material,
       CASE WHEN count(DISTINCT uom)=1 THEN min(uom) END uom,
       count(*) blocker_lines,count(DISTINCT (product_id,batch_number)) affected_batches,
       count(DISTINCT (product_id,batch_number)) FILTER(WHERE blocker_class='RM_SHORTAGE') shortage_class_batches,
       count(DISTINCT (product_id,batch_number)) FILTER(WHERE blocker_class='RM_UNASSIGNED_ISSUE') unassigned_issue_batches,
       count(DISTINCT (product_id,batch_number)) FILTER(WHERE blocker_class='MANDATORY') mandatory_batches,
       count(DISTINCT (product_id,batch_number)) FILTER(WHERE blocker_class='LABEL_OR_OVERRIDE') label_override_batches
     FROM lines l WHERE l.material_id IS NOT NULL AND nullif(btrim(l.material),'') IS NOT NULL
     GROUP BY l.kind,l.material_id
   ), ranked AS MATERIALIZED (
     SELECT mc.*,row_number() OVER(PARTITION BY mc.kind ORDER BY mc.affected_batches DESC,mc.blocker_lines DESC,mc.material COLLATE "C",mc.material_id) rank
     FROM material_counts mc
   ), categories AS (
     SELECT k.kind,
       CASE k.kind WHEN 'RM' THEN (SELECT count(*) FROM q WHERE is_rm_ok_for_stage IS NOT NULL)
                   ELSE (SELECT count(*) FROM q WHERE is_pm_blocked IS NOT NULL) END assessed_batches,
       (SELECT count(*) FROM gates g WHERE g.kind=k.kind) gate_blocked_batches,
       (SELECT count(DISTINCT (product_id,batch_number)) FROM lines l WHERE l.kind=k.kind) explained_batches,
       (SELECT count(*) FROM lines l WHERE l.kind=k.kind) blocker_lines,
       (SELECT count(DISTINCT material_id) FROM lines l WHERE l.kind=k.kind AND material_id IS NOT NULL AND nullif(btrim(material),'') IS NOT NULL) named_materials,
       (SELECT coalesce(jsonb_agg(to_jsonb(reason_row) ORDER BY reason_row.blocker_class COLLATE "C"),'[]'::jsonb)
          FROM (SELECT coalesce(blocker_class,'UNCLASSIFIED') blocker_class,count(*) blocker_lines,
               count(DISTINCT (product_id,batch_number)) affected_batches FROM lines l WHERE l.kind=k.kind GROUP BY 1) reason_row) reason_breakdown,
       (SELECT coalesce(jsonb_agg(to_jsonb(r)-'kind' ORDER BY r.rank),'[]'::jsonb) FROM ranked r
          WHERE r.kind=k.kind AND (complete OR r.rank<=10)) priority_items
     FROM (VALUES ('RM'),('PM')) k(kind)
   )
   SELECT jsonb_build_object('contract','peq_material_blocker_evidence_v1','basis','CURRENT_QUEUE_STAGE_MATCHED_PLANNING_BLOCKERS_NOT_PHYSICAL_SHORTAGE',
      'month_start',date_trunc('month',current_date)::date,'queue_batch_count',(SELECT count(*) FROM q),
      'oldest_queue_refresh',(SELECT min(snapshot_refreshed_at) FROM q),'newest_queue_refresh',(SELECT max(snapshot_refreshed_at) FROM q),
      'categories',(SELECT jsonb_agg(jsonb_build_object('kind',cat.kind,'assessed_batches',assessed_batches,
        'gate_blocked_batches',CASE WHEN assessed_batches>0 THEN gate_blocked_batches END,
        'explained_batches',CASE WHEN assessed_batches>0 THEN explained_batches END,
        'unexplained_batches',CASE WHEN assessed_batches>0 THEN gate_blocked_batches-explained_batches END,
        'blocker_lines',CASE WHEN assessed_batches>0 THEN blocker_lines END,'named_materials',named_materials,
        'priority_items',priority_items,'reason_breakdown',reason_breakdown,
        'evidence_state',CASE WHEN assessed_batches=0 THEN 'UNASSESSED' WHEN assessed_batches<(SELECT count(*) FROM q) OR explained_batches<gate_blocked_batches THEN 'PARTIAL' ELSE 'OBSERVED_COMPLETE' END)
        ORDER BY cat.kind DESC) FROM categories cat),
      'rows',CASE WHEN complete THEN (SELECT coalesce(jsonb_agg(to_jsonb(l) ORDER BY l.kind,l.product_id,l.batch_number,l.material_id,l.blocker_class,l.material),'[]'::jsonb) FROM lines l) END,
      'rows_included',complete,'line_count',(SELECT count(*) FROM lines))
   INTO blocker_evidence;
   v:=coalesce(v,jsonb_build_object('rows','[]'::jsonb))||jsonb_build_object(
     'blocker_evidence',blocker_evidence,
     'independent_material_evidence',app_private.material_readiness_serving_v1(complete),
     'material_ranking',jsonb_build_object('state','NOT_ESTABLISHED','basis','BATCH_LEVEL_INDEPENDENT_EVIDENCE_ONLY',
       'limitation','The independent evidence is assessed per batch. Per-material stage-aware requirements are not established by the canonical source, so no material ranking or material total is made.',
       'queue_scope','QUEUE_ALLOCATION_DIAGNOSTIC_NOT_INDEPENDENT_SHORTAGE'));
   src:='independent_stage_material_evidence+queue_allocation_diagnostics';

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
   v:=periodic_private.read_bank_close(d,c->'bank_stages');
   IF v->>'qualified'='true' THEN s:='CERTIFIED';
   ELSE s:='PARTIAL'; reason:=coalesce(v->>'reason','APPROVED_CLOSE_REQUIRED'); END IF;
 WHEN 'collections','payments','profitability' THEN
   -- Check lenses first. Planned integrations never consult balances or cost estimates.
   RETURN envelope||jsonb_build_object('status','COMING_SOON','reason','SOURCE_INTEGRATION_PENDING',
     'scope',scope,'from',f,'to',d,'source',NULL,'data',NULL);
 END CASE;
 IF lens='sales' AND v->>'import_completeness'='NOT_CERTIFIED' THEN s:='PARTIAL'; reason:='NOT_CERTIFIED'; END IF;
 IF v IS NULL OR v='null'::jsonb THEN s:='UNAVAILABLE'; reason:=coalesce(reason,'NO_EVIDENCE'); END IF;
 IF scope IN ('CURRENT_POSITION','LATEST_POSITION') THEN f:=NULL; d:=NULL; END IF;
 IF complete AND k IN ('sales_products','sales_skus','sales_territory','manufacturing','filling_packing','pipeline','production_exceptions')
   AND v IS NOT NULL AND s<>'UNAVAILABLE' AND (v->>'export_scope' IS DISTINCT FROM 'ALL_FILTERED'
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
END $function$
;
REVOKE ALL ON FUNCTION periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION periodic_private.sales(date,date) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION periodic_private.plan(date,date) FROM PUBLIC,anon,authenticated;
