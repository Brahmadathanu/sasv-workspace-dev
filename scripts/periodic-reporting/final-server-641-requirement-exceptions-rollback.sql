-- Reverses 20261220160000_ei_periodic_final_server_641_requirement_exceptions_fix.sql: restores the 20261220150000 hook and function definition.
DO $rb3$
DECLARE d text; n text; acl text;
 old_h constant text:='periodic_private.requirement_exceptions_v1(v->''independent_material_evidence'')';
 new_h constant text:='periodic_private.requirement_exceptions_v1(app_private.material_readiness_serving_v1(true))';
BEGIN
 SELECT proacl::text INTO acl FROM pg_proc WHERE oid='periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure;
 d:=pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure);
 n:=replace(d,new_h,old_h);
 IF n<>d THEN EXECUTE n; END IF;
 IF (SELECT proacl::text FROM pg_proc WHERE oid='periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure) IS DISTINCT FROM acl THEN RAISE EXCEPTION 'section_v1 ACL changed'; END IF;
END $rb3$;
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
