-- SASV periodic reporting final server correction (#641, server only, forward-only, additive), part 2: WP-05 / WP-07.
-- No new readiness engine: both functions only RE-READ outputs the report already computes (constraints_v1 rows and
-- rm_material_priority) and add (1) an evidence-supported, de-duplicated material priority view with an explicit requirement-exception
-- taxonomy and (2) an explicit activity state that separates observed activity, established zero and unavailable evidence.
-- Existing RPC signatures, grants, section keys and fields are unchanged. Nothing here states a verified physical shortage.
-- Rollback: scripts/periodic-reporting/final-server-641-material-priority-rollback.sql.

CREATE OR REPLACE FUNCTION periodic_private.material_priority_v1(p_rows jsonb, p_rm jsonb, p_complete boolean)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
 WITH r AS MATERIALIZED (
  SELECT x->>'kind' kind, (x->>'product_id')::bigint product_id, x->>'batch_number' batch_number,
         (x->>'material_id')::bigint material_id, x->>'material' material, x->>'uom' uom, x->>'primary_state' queue_state,
         CASE x->>'assessment' WHEN 'BOOK_STOCK_DEFICIT' THEN 'RECORDED_STOCK_DEFICIT' WHEN 'RESERVATION_CONSTRAINT' THEN 'COMPETING_DEMAND'
              WHEN 'RECEIVING_BACKED' THEN 'RECEIVING_BACKED' WHEN 'ISSUE_PENDING_STOCK_AVAILABLE' THEN 'ISSUE_PENDING_STOCK_AVAILABLE'
              ELSE 'EVIDENCE_REVIEW' END cls
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_rows)='array' THEN p_rows ELSE '[]'::jsonb END) x
  WHERE x->>'kind' IN ('RM','PM') AND x->>'product_id' IS NOT NULL AND x->>'batch_number' IS NOT NULL
 ), actionable AS MATERIALIZED (SELECT * FROM r WHERE cls IN ('RECORDED_STOCK_DEFICIT','COMPETING_DEMAND') AND material_id IS NOT NULL),
 it AS MATERIALIZED (
  SELECT kind, material_id, min(material COLLATE "C") material, CASE WHEN count(DISTINCT uom)=1 THEN min(uom) END uom,
   count(DISTINCT (product_id,batch_number)) affected_batches,
   count(DISTINCT (product_id,batch_number)) FILTER (WHERE cls='RECORDED_STOCK_DEFICIT') deficit_batches,
   count(DISTINCT (product_id,batch_number)) FILTER (WHERE cls='COMPETING_DEMAND') competing_demand_batches,
   count(*) requirement_lines
  FROM actionable GROUP BY kind, material_id
 ), ranked AS MATERIALIZED (
  SELECT it.*, row_number() OVER (PARTITION BY kind ORDER BY deficit_batches DESC, competing_demand_batches DESC, material, material_id) rank FROM it
 ), kinds AS (
  SELECT k.kind,
   (SELECT count(DISTINCT (product_id,batch_number)) FROM r WHERE r.kind=k.kind) assessed_batches,
   (SELECT count(DISTINCT (product_id,batch_number)) FROM actionable a WHERE a.kind=k.kind) actionable_batches,
   (SELECT coalesce(sum(affected_batches),0) FROM it WHERE it.kind=k.kind) sum_of_item_batches,
   (SELECT coalesce(jsonb_object_agg(cls,n),'{}') FROM (SELECT cls,count(DISTINCT (product_id,batch_number)) n FROM r WHERE r.kind=k.kind GROUP BY cls) z) distinct_batches_by_class,
   (SELECT coalesce(jsonb_object_agg(queue_state,n),'{}') FROM (SELECT queue_state,count(DISTINCT (product_id,batch_number)) n FROM actionable a WHERE a.kind=k.kind GROUP BY queue_state) z) actionable_batches_by_queue_state,
   (SELECT coalesce(jsonb_agg(to_jsonb(q)-'kind' ORDER BY q.rank) FILTER (WHERE p_complete OR q.rank<=15),'[]') FROM ranked q WHERE q.kind=k.kind) items,
   (SELECT count(*) FROM ranked q WHERE q.kind=k.kind) ranked_items
  FROM (VALUES ('RM'),('PM')) k(kind)
 ), exc AS (
  SELECT coalesce(jsonb_agg(jsonb_build_object('rm_stock_item_id',i->'rm_stock_item_id','name',i->'name','uom',i->'uom','batches',i->'batches',
     'record_class',CASE i->>'cause' WHEN 'STOCK_RECORD_EXCEPTION_NO_STOCK_ROW' THEN 'MISSING_STOCK_RECORD' WHEN 'STOCK_RECORD_EXCEPTION_DUPLICATE_ROWS' THEN 'DUPLICATE_STOCK_RECORD'
        WHEN 'STOCK_RECORD_EXCEPTION_NO_QUANTITY' THEN 'MISSING_STOCK_QUANTITY' WHEN 'STOCK_RECORD_EXCEPTION_NEGATIVE_BOOK_QUANTITY' THEN 'NEGATIVE_STOCK_RECORD'
        WHEN 'ISSUE_OR_UNIT_DISCREPANCY' THEN 'ISSUE_DISCREPANCY' WHEN 'RECORDED_QUANTITY_BELOW_REQUIREMENT' THEN 'RECORDED_STOCK_DEFICIT'
        WHEN 'COMPETING_DEMAND' THEN 'COMPETING_DEMAND' WHEN 'INTERNAL_SEMI_ROUTE' THEN 'INTERNAL_SEMI_ROUTE' ELSE 'EVIDENCE_REVIEW' END,
     'source_cause',i->'cause','physical_shortage_verified',false) ORDER BY (i->>'rank')::int),'[]') items
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_rm->'items')='array' THEN p_rm->'items' ELSE '[]'::jsonb END) i
 )
 SELECT jsonb_build_object('contract','MATERIAL_PRIORITY_V1',
  'basis','RECOMPUTED_FROM_THE_SAME_QUEUE_STAGE_RESERVATION_ROWS_AND_RM_STOCK_RECORDS_NOT_PHYSICAL_SHORTAGE','physical_shortage_verified',false,
  'taxonomy',jsonb_build_array('RECORDED_STOCK_DEFICIT','COMPETING_DEMAND','NEGATIVE_STOCK_RECORD','MISSING_STOCK_RECORD','DUPLICATE_STOCK_RECORD',
     'MISSING_STOCK_QUANTITY','ISSUE_DISCREPANCY','INTERNAL_SEMI_ROUTE','RECEIVING_BACKED','ISSUE_PENDING_STOCK_AVAILABLE','EVIDENCE_REVIEW'),
  'ranking_rule','Items are ranked within RM and PM by distinct batches with a recorded stock deficit, then by distinct batches with competing demand. Receiving-backed, issue-pending and review lines are not ranked.',
  'kinds',(SELECT jsonb_agg(jsonb_build_object('kind',kind,'assessed_batches',assessed_batches,'actionable_batches',actionable_batches,
     'distinct_batches_by_class',distinct_batches_by_class,'actionable_batches_by_queue_state',actionable_batches_by_queue_state,
     'ranked_items',ranked_items,'items_included',jsonb_array_length(items),'items',items,
     'overlap_note','A batch that needs several short materials is counted once in actionable_batches and once under each material; the item batch counts therefore do not add up to actionable_batches.',
     'sum_of_item_batches',sum_of_item_batches,'double_counting',false) ORDER BY kind DESC) FROM kinds),
  'rm_stock_record_exceptions',jsonb_build_object('basis','NOT_INITIATED_MANDATORY_STOCK_REQUIRED_RM_RECORDED_BOOK_STOCK','state',coalesce(p_rm->>'state','NOT_ESTABLISHED'),
     'physical_shortage_verified',false,'items',(SELECT items FROM exc)),
  'consistency',jsonb_build_object('annex_rows',(SELECT count(*) FROM r),
     'item_batches_le_actionable_times_items',(SELECT bool_and(sum_of_item_batches>=actionable_batches) FROM kinds),
     'summary_and_annex_source','SAME_ROWS'),
  'unsupported_distinctions',jsonb_build_array(
     jsonb_build_object('distinction','MISSING_RECIPE_REQUIREMENT','state','NOT_ESTABLISHED','reason','The queue and reservation sources do not mark a missing recipe separately from a zero requirement.'),
     jsonb_build_object('distinction','MISSING_PACKING_REQUIREMENT','state','NOT_ESTABLISHED','reason','No per-item packing requirement source exists; packing-material gaps appear only as stock-level PM lines.'),
     jsonb_build_object('distinction','RESIDUAL_BULK_DISPOSITION','state','NOT_ESTABLISHED','reason','Residual bulk has no recorded disposition source; it is not inferred.'),
     jsonb_build_object('distinction','IMMEDIATE_PACKING_VERSUS_LATER_STAGE','state','NOT_ESTABLISHED','reason','Only the batch queue state is evidenced (see actionable_batches_by_queue_state); per-material stage timing is not.'),
     jsonb_build_object('distinction','IND_PRIORITY','state','NOT_ESTABLISHED','reason','Indirect materials are reported by the materials section months-of-stock preview, not ranked here.')))
$function$;
REVOKE ALL ON FUNCTION periodic_private.material_priority_v1(jsonb,jsonb,boolean) FROM PUBLIC,anon,authenticated,service_role;

-- Zero versus unavailable activity. A period with no observed rows is an ESTABLISHED_ZERO only when the work log itself
-- shows later activity (the source is current past the period end); otherwise the evidence is UNAVAILABLE, never zero.
CREATE OR REPLACE FUNCTION periodic_private.production_activity_state(v jsonb, p_mode text, p_from date, p_to date)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE n int; latest date;
BEGIN
 IF v IS NULL OR jsonb_typeof(v) IS DISTINCT FROM 'object' OR p_mode IS NULL OR p_mode='pipeline' OR p_to IS NULL THEN RETURN v; END IF;
 n:=CASE WHEN p_mode IN ('summary','exceptions') THEN coalesce((v->>'observed_receipt_groups')::int,0)+coalesce((v->>'observed_sku_rows')::int,0)
         ELSE coalesce((v->>'total_rows')::int,0) END;
 IF n>0 THEN RETURN v||jsonb_build_object('activity_state','OBSERVED','activity_basis','OBSERVED_SOURCE_ROWS','activity_observed_rows',n); END IF;
 SELECT max(w.log_date) INTO latest FROM public.daily_work_log w WHERE w.log_date<=current_date;
 RETURN v||CASE WHEN latest IS NOT NULL AND latest>p_to
   THEN jsonb_build_object('activity_state','ESTABLISHED_ZERO','activity_basis','WORK_LOG_CURRENT_PAST_PERIOD_END_NO_ROWS_IN_PERIOD','activity_observed_rows',0,'source_latest_activity_date',latest)
   ELSE jsonb_build_object('activity_state','UNAVAILABLE','activity_basis','WORK_LOG_NOT_CURRENT_PAST_PERIOD_END','activity_observed_rows',NULL::int,'source_latest_activity_date',latest) END;
END $function$;
REVOKE ALL ON FUNCTION periodic_private.production_activity_state(jsonb,text,date,date) FROM PUBLIC,anon,authenticated,service_role;

DO $hooks$
DECLARE d text; n text; acl text;
 h1 constant text:='v:=public.ei_production_performance(mode,f,d,p_limit=>lim,p_offset=>offn,p_export=>complete);';
 h2 constant text:='src:=''independent_stage_material_evidence+queue_allocation_diagnostics'';';
BEGIN
 SELECT proacl::text INTO acl FROM pg_proc WHERE oid='periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure;
 d:=pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure);
 IF position('production_activity_state' in d)>0 AND position('material_priority_v1' in d)>0 THEN RETURN; END IF;
 IF (length(d)-length(replace(d,h1,'')))/length(h1)<>1 OR (length(d)-length(replace(d,h2,'')))/length(h2)<>1 THEN
  RAISE EXCEPTION 'section_v1 hook anchors not found exactly once'; END IF;
 n:=replace(d,h1,h1||' v:=periodic_private.production_activity_state(v,mode,f,d);');
 n:=replace(n,h2,h2||' v:=v||jsonb_build_object(''material_priority_v1'',periodic_private.material_priority_v1(v->''rows'',v->''rm_material_priority'',complete));');
 EXECUTE n;
 IF (SELECT proacl::text FROM pg_proc WHERE oid='periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure) IS DISTINCT FROM acl THEN RAISE EXCEPTION 'section_v1 ACL changed'; END IF;
END $hooks$;
