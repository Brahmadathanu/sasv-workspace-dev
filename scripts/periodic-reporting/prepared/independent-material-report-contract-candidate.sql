-- Prepared contract only; no production execution. Preserve existing section permission boundary.
CREATE OR REPLACE FUNCTION periodic_private.independent_material_evidence(include_rows boolean)
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'pg_catalog'
AS $function$
WITH e AS MATERIALIZED (
 SELECT * FROM periodic_private.v_independent_stage_material_evidence
), pipeline AS MATERIALIZED (
 SELECT product_id,batch_number,primary_state FROM public.v_batch_canonical_in_process_keyed
 WHERE primary_state<>'TRANSFERRED_ONLY'
), reconciliation AS (
 SELECT
 (SELECT count(*) FROM pipeline) pipeline_rows,
 (SELECT count(*) FROM e) evidence_rows,
 (SELECT count(DISTINCT (product_id,batch_number)) FROM e) evidence_keys,
 (SELECT count(*) FROM e WHERE product_id IS NULL OR nullif(btrim(batch_number),'') IS NULL OR primary_state IS NULL OR rm_planning_status IS NULL OR pm_planning_status IS NULL) invalid_rows,
 (SELECT count(*) FROM ((SELECT product_id,batch_number,primary_state FROM pipeline EXCEPT ALL SELECT product_id,batch_number,primary_state FROM e) UNION ALL
 (SELECT product_id,batch_number,primary_state FROM e EXCEPT ALL SELECT product_id,batch_number,primary_state FROM pipeline)) mismatch) mismatched_rows,
 (SELECT count(*) FROM e WHERE confirmed_physical_shortage IS NOT NULL OR confirmed_work_stoppage IS NOT NULL) unsupported_claim_rows
), stages AS (
 SELECT primary_state,count(*) batches,
 count(*) FILTER(WHERE coalesce(mandatory_bom_lines,0)=0) missing_rm_basis,
 count(*) FILTER(WHERE coalesce(pm_mandatory_lines,0)=0) missing_pm_basis,
 count(*) FILTER(WHERE coalesce(mandatory_bom_lines,0)=0 AND coalesce(pm_mandatory_lines,0)=0) missing_both_basis,
 count(*) FILTER(WHERE coalesce(mandatory_bom_lines,0)=0 OR coalesce(pm_mandatory_lines,0)=0) missing_either_basis
 FROM e GROUP BY 1
), rm AS (
 SELECT primary_state,rm_planning_status status,count(*) batches FROM e GROUP BY 1,2
), pm AS (
 SELECT primary_state,pm_planning_status status,count(*) batches FROM e GROUP BY 1,2
), dates AS (
 SELECT CASE WHEN count(rm_book_as_of)=count(*) AND min(rm_book_as_of)=max(rm_book_as_of) THEN min(rm_book_as_of) END rm_book_as_of,
 CASE WHEN count(pm_book_as_of)=count(*) AND min(pm_book_as_of)=max(pm_book_as_of) THEN min(pm_book_as_of) END pm_book_as_of FROM e
), ok AS (
 SELECT *,pipeline_rows=evidence_rows AND evidence_rows=evidence_keys AND invalid_rows=0 AND mismatched_rows=0 AND unsupported_claim_rows=0 AS reconciled FROM reconciliation
), detail AS (
 SELECT product_id,batch_number,primary_state,rm_planning_status,pm_planning_status,rm_evidence_status,pm_evidence_status,
 mandatory_bom_lines,recorded_bom_outstanding_lines,rm_issue_review_lines,outstanding_book_deficit_lines,unresolved_outstanding_lines,
 pm_mandatory_lines,pm_book_evidence_gaps,pm_gross_book_deficit_lines,pm_gross_population_contention_lines,pm_approx_groups,pm_issue_unit_gaps,
 intermediate_storage,packing_observed,rm_book_as_of,pm_book_as_of,
 coalesce(mandatory_bom_lines,0)=0 missing_rm_basis,coalesce(pm_mandatory_lines,0)=0 missing_pm_basis
 FROM e
)
SELECT jsonb_build_object('contract','INDEPENDENT_STAGE_MATERIAL_EVIDENCE_V1','scope','CURRENT_ACTIVE_BATCHES',
 'basis','DATED_BOOK_AND_CANONICAL_REQUIREMENT_PLANNING_EVIDENCE_NOT_PHYSICAL_STOPPAGE','observed_at',statement_timestamp(),
 'state',CASE WHEN reconciled THEN 'PLANNING_EVIDENCE_ONLY' ELSE 'SOURCE_IDENTITY_OR_EVIDENCE_CONFLICT' END,
 'active_batches',pipeline_rows,'evidence_rows',evidence_rows,'evidence_keys',evidence_keys,'identity_reconciled',reconciled,
 'mismatched_rows',mismatched_rows,'invalid_rows',invalid_rows,'unsupported_claim_rows',unsupported_claim_rows,
 'rm_book_as_of',dates.rm_book_as_of,'pm_book_as_of',dates.pm_book_as_of,
 'physical_shortage_count',NULL,'work_stoppage_count',NULL,'ready_batch_count',NULL,
 'stages',CASE WHEN reconciled THEN (SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY primary_state),'[]') FROM stages s) END,
 'rm_status_counts',CASE WHEN reconciled THEN (SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY primary_state,status),'[]') FROM rm r) END,
 'pm_status_counts',CASE WHEN reconciled THEN (SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY primary_state,status),'[]') FROM pm p) END,
 'missing_basis',CASE WHEN reconciled THEN (SELECT coalesce(jsonb_agg(to_jsonb(d) ORDER BY primary_state,product_id,batch_number),'[]') FROM detail d WHERE missing_rm_basis OR missing_pm_basis) END,
 'rows_included',reconciled AND include_rows,
 'rows',CASE WHEN reconciled AND include_rows THEN (SELECT coalesce(jsonb_agg(to_jsonb(d) ORDER BY primary_state,product_id,batch_number),'[]') FROM detail d) END)
 FROM ok CROSS JOIN dates
$function$;
REVOKE ALL ON FUNCTION periodic_private.independent_material_evidence(boolean) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION periodic_private.constraints_v1(m date)
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'pg_catalog'
AS $function$
WITH q AS MATERIALIZED (
 SELECT product_id,batch_number,min(primary_state) primary_state,min(product_name) product_name,
 min(top_sku_id) top_sku_id,max(snapshot_refreshed_at) snapshot_refreshed_at
 FROM public.priority_queue_snapshot_current_month
 WHERE month_start=m AND m=date_trunc('month',current_date)::date
 GROUP BY product_id,batch_number HAVING count(*)=1
), a AS MATERIALIZED (
 SELECT product_id,batch_number,min(primary_state) primary_state
 FROM public.v_batch_canonical_in_process_keyed WHERE primary_state<>'TRANSFERRED_ONLY'
 GROUP BY product_id,batch_number HAVING count(*)=1
), matched AS (
 SELECT q.* FROM q JOIN a USING(product_id,batch_number,primary_state)
), materials AS (
 SELECT 'RM'::text kind,s.product_id,s.batch_number,s.rm_stock_item_id material_id,s.rm_name material,s.rm_uom uom,
 s.required_from_stock_qty required,s.ready_stock_qty ready,s.receiving_stock_qty receiving,
 s.available_before_reservation available,s.shortage_after_receiving_qty uncovered,
 s.rm_status_class source_class,s.refreshed_at,
 (SELECT count(*)=1 AND bool_and(r.primary_state=q.primary_state AND r.rm_uom=s.rm_uom AND
 r.required_from_stock_qty IS NOT DISTINCT FROM s.required_from_stock_qty AND
 r.stock_qty_current IS NOT DISTINCT FROM s.ready_stock_qty AND r.uncovered_qty IS NOT DISTINCT FROM s.uncovered_qty)
 FROM public.rm_reservation_snapshot_current_month r WHERE r.month_start=m AND r.product_id=s.product_id
 AND r.batch_number=s.batch_number AND r.rm_stock_item_id=s.rm_stock_item_id) AS matched_reservation,
 q.product_name,q.top_sku_id,q.primary_state,q.snapshot_refreshed_at
 FROM public.rm_status_snapshot_current_month s JOIN matched q USING(product_id,batch_number)
 WHERE s.month_start=m AND q.primary_state IN ('NOT_INITIATED','WIP','MIXED')
 AND s.is_optional_rm IS FALSE AND (s.required_from_stock_qty>0 OR s.is_blocking_line)
 UNION ALL
 SELECT 'PM',s.product_id,s.batch_number,s.pm_stock_item_id,s.pm_name,s.pm_uom,s.required_from_stock_qty,s.stock_qty,NULL,
 s.available_before_reservation,s.uncovered_qty,s.pm_status_class,s.refreshed_at,
 (SELECT count(*)=1 AND bool_and(r.primary_state=q.primary_state AND r.pm_uom=s.pm_uom AND
 r.required_from_stock_qty IS NOT DISTINCT FROM s.required_from_stock_qty AND
 r.stock_qty_current IS NOT DISTINCT FROM s.stock_qty AND r.uncovered_qty IS NOT DISTINCT FROM s.uncovered_qty)
 FROM public.pm_reservation_snapshot_current_month r WHERE r.month_start=m AND r.product_id=s.product_id
 AND r.batch_number=s.batch_number AND r.pm_stock_item_id=s.pm_stock_item_id AND r.is_optional_pm IS FALSE),
 q.product_name,q.top_sku_id,q.primary_state,q.snapshot_refreshed_at
 FROM public.pm_status_snapshot_current_month s JOIN matched q USING(product_id,batch_number)
 WHERE s.month_start=m AND s.primary_state=q.primary_state
 AND s.is_optional_pm IS FALSE AND (s.required_from_stock_qty>0 OR s.is_blocking_line)
), grain AS (
 SELECT *,count(*) OVER(PARTITION BY kind,product_id,batch_number,material_id) key_rows FROM materials
), classified AS (
 SELECT kind,product_id,batch_number,material_id,material,uom,required,ready,receiving,available,
 CASE WHEN matched_reservation IS TRUE AND key_rows=1 AND source_class IN ('BLOCKING_SHORTAGE','LABEL_OR_OVERRIDE_BLOCKING','RECEIVING_BACKED','SUFFICIENT_MANDATORY','SUFFICIENT_STOCK_REQUIRED')
   AND required IS NOT NULL AND required>=0 AND ready IS NOT NULL AND ready>=0 AND nullif(btrim(uom),'') IS NOT NULL AND uncovered>=0 THEN uncovered END shortage,
 source_class,refreshed_at,product_name,top_sku_id,primary_state,snapshot_refreshed_at,matched_reservation,
 CASE WHEN matched_reservation IS DISTINCT FROM TRUE OR key_rows<>1 OR material_id IS NULL OR nullif(btrim(uom),'') IS NULL
   OR required IS NULL OR required<0 OR ready IS NULL OR ready<0 OR uncovered IS NULL OR uncovered<0 THEN 'REVIEW'
 WHEN source_class IN ('UNASSIGNED_ISSUE','RM_STOCK_EVIDENCE_REVIEW','PM_EVIDENCE_REVIEW','NOT_IN_QUEUE_RESERVATION','JIT_NON_BLOCKING') THEN 'REVIEW'
 WHEN source_class='RECEIVING_BACKED' AND kind='RM' AND receiving IS NOT NULL AND receiving>=0 AND uncovered=0 THEN 'RECEIVING_BACKED'
 WHEN source_class IN ('BLOCKING_SHORTAGE','LABEL_OR_OVERRIDE_BLOCKING') AND uncovered>0 AND ready<required
   AND (kind='PM' OR (receiving IS NOT NULL AND receiving>=0 AND ready+receiving<required)) THEN 'BOOK_STOCK_DEFICIT'
 WHEN source_class IN ('BLOCKING_SHORTAGE','LABEL_OR_OVERRIDE_BLOCKING') AND uncovered>0 THEN 'RESERVATION_CONSTRAINT'
 WHEN source_class IN ('SUFFICIENT_MANDATORY','SUFFICIENT_STOCK_REQUIRED') AND uncovered=0 THEN 'ISSUE_PENDING_STOCK_AVAILABLE'
 ELSE 'REVIEW' END assessment
 FROM grain
)
SELECT jsonb_build_object('rows',coalesce(jsonb_agg(to_jsonb(c) ORDER BY kind,product_id,batch_number,material_id,to_jsonb(c)),'[]'),
 'basis','EXACT_CURRENT_QUEUE_STAGE_RESERVATION_EVIDENCE_NOT_PHYSICAL_SHORTAGE',
 'oldest_refresh',min(refreshed_at),'newest_refresh',max(refreshed_at),
 'quantity_basis','PER_MATERIAL_UNCOVERED_AFTER_RESERVATION_NOT_ADDITIVE') FROM classified c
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
 lens text; ind_ids bigint[]; ind_preview jsonb; ind_evidence jsonb; blocker_evidence jsonb; a date; b date; prev date; last_day date; w periodic_private.wip_close; n int;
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
     'independent_material_evidence',periodic_private.independent_material_evidence(complete));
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
END $function$
;
