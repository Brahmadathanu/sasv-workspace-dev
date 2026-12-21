-- SASV periodic reporting final server correction (#641, server only, forward-only, additive), part 2: WP-05 / WP-07.
-- No new readiness engine: both functions only RE-READ outputs the report already computes (constraints_v1 rows and
-- rm_material_priority) and add (1) an evidence-supported, de-duplicated material priority view with an explicit requirement-exception
-- taxonomy and (2) an explicit activity state that separates observed activity, established zero and unavailable evidence.
-- Existing RPC signatures, grants, section keys and fields are unchanged. Nothing here states a verified physical shortage.
-- Rollback: scripts/periodic-reporting/final-server-641-material-priority-rollback.sql.
-- WP-05/07 distinctions (missing recipe, missing packing requirement or route, residual bulk, immediate vs later packing) reuse the
-- existing canonical per-batch material evidence; no new source, table, data-entry obligation or readiness method is introduced.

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
     jsonb_build_object('distinction','IND_PRIORITY','state','NOT_ESTABLISHED','reason','Indirect materials (consumables and fuel) have stock records but no requirement basis, and the consumables stock source is stale; they are reported by the materials section and are not ranked here.')))
$function$;
REVOKE ALL ON FUNCTION periodic_private.material_priority_v1(jsonb,jsonb,boolean) FROM PUBLIC,anon,authenticated,service_role;

-- Requirement-exception taxonomy: re-reads the EXISTING per-batch independent material evidence (app_private.material_readiness_current,
-- served by material_readiness_serving_v1). Each active batch carries exactly one rm_evidence_status and one pm_evidence_status, so the
-- counts below are distinct batches per kind with no double counting. Missing recipe uses the evidence's own mandatory_bom_lines=0 basis flag.
CREATE OR REPLACE FUNCTION periodic_private.requirement_exceptions_v1(p_evidence jsonb)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
 WITH ok AS (SELECT coalesce(jsonb_typeof(p_evidence->'pm_status_counts')='array' AND jsonb_typeof(p_evidence->'rm_status_counts')='array' AND jsonb_typeof(p_evidence->'stages')='array',false) ok),
 pm AS (
  SELECT x->>'primary_state' stage, x->>'status' status, (x->>'batches')::int n,
   CASE x->>'status'
    WHEN 'PM_REQUIREMENT_MASTER_GAP' THEN 'MISSING_PACKING_REQUIREMENT' WHEN 'CURRENT_PACKING_SKU_MASTER_GAP' THEN 'MISSING_PACKING_REQUIREMENT'
    WHEN 'PACKING_ROUTE_NOT_ESTABLISHED' THEN 'MISSING_PACKING_ROUTE'
    WHEN 'BULK_BELOW_SMALLEST_ACTIVE_PACK' THEN 'RESIDUAL_BULK_DISPOSITION'
    WHEN 'CURRENT_PACKING_RESIDUAL_COMMITMENT_REQUIRED' THEN 'IMMEDIATE_PACKING_COMMITMENT_REQUIRED'
    WHEN 'RESIDUAL_PACK_COMMITMENT_REQUIRED' THEN 'RESIDUAL_BULK_PACK_COMMITMENT_REQUIRED'
    WHEN 'LATER_PACK_REQUIREMENT_NOT_ESTABLISHED' THEN 'LATER_STAGE_PACKING'
    ELSE 'OTHER_EVIDENCE_EXCEPTION' END cat
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_evidence->'pm_status_counts')='array' THEN p_evidence->'pm_status_counts' ELSE '[]'::jsonb END) x
 ), rm AS (
  SELECT x->>'primary_state' stage, x->>'status' status, (x->>'batches')::int n,
   CASE x->>'status'
    WHEN 'DIRECT_GROSS_BOOK_DEFICIT' THEN 'RECORDED_STOCK_DEFICIT' WHEN 'START_POPULATION_GROSS_CONTENTION' THEN 'COMPETING_DEMAND'
    WHEN 'BOOK_EVIDENCE_EXCEPTION' THEN 'STOCK_RECORD_EXCEPTION' WHEN 'GROSS_ISSUE_RECONCILIATION_REQUIRED' THEN 'ISSUE_DISCREPANCY'
    WHEN 'INTERNAL_SEMI_ROUTE_REVIEW' THEN 'INTERNAL_SEMI_ROUTE' WHEN 'NO_MANDATORY_STOCK_LINE_EVIDENCE' THEN 'MISSING_STOCK_LINE_EVIDENCE'
    WHEN 'NO_GROSS_DEFICIT_OBSERVED_NOT_ALLOCATED' THEN 'NO_DEFICIT_OBSERVED'
    WHEN 'RM_PRIOR_STAGE_EVIDENCE_REQUIRED' THEN 'PRIOR_STAGE_EVIDENCE_REQUIRED'
    WHEN 'HISTORICAL_RM_CURRENT_APPLICABILITY_NOT_ESTABLISHED' THEN 'HISTORICAL_RM_NOT_APPLICABLE_TO_CURRENT_STAGE'
    WHEN 'CURRENT_OPERATION_PENDING_RM_NOT_ESTABLISHED' THEN 'CURRENT_OPERATION_RM_NOT_ESTABLISHED'
    WHEN 'ROUTINE_STORAGE_PENDING_RM_NOT_ESTABLISHED' THEN 'ROUTINE_STORAGE_RM_NOT_ESTABLISHED'
    ELSE 'OTHER_EVIDENCE_EXCEPTION' END cat
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_evidence->'rm_status_counts')='array' THEN p_evidence->'rm_status_counts' ELSE '[]'::jsonb END) x
 ), st AS (
  SELECT coalesce(sum((x->>'missing_rm_basis')::int),0) missing_recipe, coalesce(sum((x->>'missing_pm_basis')::int),0) missing_pm_basis,
         coalesce(sum((x->>'missing_both_basis')::int),0) missing_both, coalesce(sum((x->>'batches')::int),0) batches
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_evidence->'stages')='array' THEN p_evidence->'stages' ELSE '[]'::jsonb END) x
 )
 SELECT CASE WHEN NOT (SELECT ok FROM ok) THEN jsonb_build_object('contract','REQUIREMENT_EXCEPTIONS_V1','state','NOT_ESTABLISHED',
    'reason','The independent material evidence is not available for this read.')
  ELSE jsonb_build_object('contract','REQUIREMENT_EXCEPTIONS_V1','state',coalesce(p_evidence->>'state','NOT_ESTABLISHED'),
   'basis','EXISTING_PER_BATCH_INDEPENDENT_MATERIAL_EVIDENCE_NOT_PHYSICAL_SHORTAGE','physical_shortage_verified',false,
   'observed_at',p_evidence->'observed_at','evidence_current',p_evidence->'evidence_current','active_batches',p_evidence->'active_batches',
   'missing_recipe_batches',(SELECT missing_recipe FROM st),
   'missing_packing_material_basis_batches',(SELECT missing_pm_basis FROM st),
   'missing_recipe_and_packing_basis_batches',(SELECT missing_both FROM st),
   'rm_batches_by_category',(SELECT coalesce(jsonb_object_agg(cat,n),'{}') FROM (SELECT cat,sum(n) n FROM rm GROUP BY cat) z),
   'pm_batches_by_category',(SELECT coalesce(jsonb_object_agg(cat,n),'{}') FROM (SELECT cat,sum(n) n FROM pm GROUP BY cat) z),
   'pm_batches_by_stage_and_source_status',(SELECT coalesce(jsonb_agg(jsonb_build_object('stage',stage,'source_status',status,'category',cat,'batches',n) ORDER BY stage,status),'[]') FROM pm),
   'rm_batches_by_stage_and_source_status',(SELECT coalesce(jsonb_agg(jsonb_build_object('stage',stage,'source_status',status,'category',cat,'batches',n) ORDER BY stage,status),'[]') FROM rm),
   'note','Each batch has one RM and one PM evidence status, so counts do not double count within a kind. A batch can appear in both the RM and PM views. Missing recipe and missing packing basis are the evidence''s own mandatory-line flags and overlap the status categories.')
  END
$function$;
REVOKE ALL ON FUNCTION periodic_private.requirement_exceptions_v1(jsonb) FROM PUBLIC,anon,authenticated,service_role;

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
 n:=replace(n,h2,h2||' v:=v||jsonb_build_object(''material_priority_v1'',periodic_private.material_priority_v1(v->''rows'',v->''rm_material_priority'',complete)||jsonb_build_object(''requirement_exceptions'',periodic_private.requirement_exceptions_v1(v->''independent_material_evidence'')));');
 EXECUTE n;
 IF (SELECT proacl::text FROM pg_proc WHERE oid='periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure) IS DISTINCT FROM acl THEN RAISE EXCEPTION 'section_v1 ACL changed'; END IF;
END $hooks$;
