\set ON_ERROR_STOP on
-- Disposable fixture only. Corrective migration 20261220160000: requirement exceptions read the per-batch EVIDENCE statuses (not planning statuses).
CREATE TEMP TABLE s641c_pre AS SELECT md5(pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure)) sect,
 md5(pg_get_functiondef('periodic_private.requirement_exceptions_v1(jsonb)'::regprocedure)) fn,
 (SELECT proacl::text FROM pg_proc WHERE oid='periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure) sect_acl;
\ir ../../supabase/migrations/20261220160000_ei_periodic_final_server_641_requirement_exceptions_fix.sql
DO $s641c$
DECLARE v jsonb; d text;
BEGIN
 -- 20 active batches; each has exactly one RM and one PM evidence status. The planning statuses (ignored here) differ and must not be used.
 v:=periodic_private.requirement_exceptions_v1('{"state":"PLANNING_EVIDENCE_ONLY","evidence_current":true,"active_batches":10,
   "pm_status_counts":[{"primary_state":"NOT_INITIATED","status":"LATER_STAGE_ESTIMATED_PM","batches":10}],"rm_status_counts":[{"primary_state":"NOT_INITIATED","status":"X","batches":10}],
   "rows":[
    {"product_id":1,"batch_number":"A","primary_state":"FG_BULK","pm_evidence_status":"BULK_BELOW_SMALLEST_ACTIVE_PACK","rm_evidence_status":"HISTORICAL_RM_CURRENT_APPLICABILITY_NOT_ESTABLISHED","missing_rm_basis":false,"missing_pm_basis":true},
    {"product_id":2,"batch_number":"B","primary_state":"FG_BULK","pm_evidence_status":"RESIDUAL_PACK_COMMITMENT_REQUIRED","rm_evidence_status":"HISTORICAL_RM_CURRENT_APPLICABILITY_NOT_ESTABLISHED","missing_rm_basis":false,"missing_pm_basis":false},
    {"product_id":3,"batch_number":"C","primary_state":"FG_BULK","pm_evidence_status":"RESIDUAL_PACK_COMMITMENT_REQUIRED","rm_evidence_status":"HISTORICAL_RM_CURRENT_APPLICABILITY_NOT_ESTABLISHED","missing_rm_basis":false,"missing_pm_basis":false},
    {"product_id":4,"batch_number":"D","primary_state":"NOT_INITIATED","pm_evidence_status":"PACKING_ROUTE_NOT_ESTABLISHED","rm_evidence_status":"DIRECT_GROSS_BOOK_DEFICIT","missing_rm_basis":true,"missing_pm_basis":true},
    {"product_id":5,"batch_number":"E","primary_state":"NOT_INITIATED","pm_evidence_status":"LATER_PACK_REQUIREMENT_NOT_ESTABLISHED","rm_evidence_status":"START_POPULATION_GROSS_CONTENTION","missing_rm_basis":false,"missing_pm_basis":false},
    {"product_id":6,"batch_number":"F","primary_state":"NOT_INITIATED","pm_evidence_status":"LATER_PACK_REQUIREMENT_NOT_ESTABLISHED","rm_evidence_status":"BOOK_EVIDENCE_EXCEPTION","missing_rm_basis":false,"missing_pm_basis":false},
    {"product_id":7,"batch_number":"G","primary_state":"MIXED","pm_evidence_status":"CURRENT_PACKING_RESIDUAL_COMMITMENT_REQUIRED","rm_evidence_status":"RM_PRIOR_STAGE_EVIDENCE_REQUIRED","missing_rm_basis":false,"missing_pm_basis":false},
    {"product_id":8,"batch_number":"H","primary_state":"WIP","pm_evidence_status":"PM_REQUIREMENT_MASTER_GAP","rm_evidence_status":"CURRENT_OPERATION_PENDING_RM_NOT_ESTABLISHED","missing_rm_basis":false,"missing_pm_basis":true},
    {"product_id":9,"batch_number":"I","primary_state":"WIP","pm_evidence_status":"CURRENT_PACKING_SKU_MASTER_GAP","rm_evidence_status":"ROUTINE_STORAGE_PENDING_RM_NOT_ESTABLISHED","missing_rm_basis":false,"missing_pm_basis":false},
    {"product_id":10,"batch_number":"J","primary_state":"WIP","pm_evidence_status":"SOMETHING_NEW","rm_evidence_status":"GROSS_ISSUE_RECONCILIATION_REQUIRED","missing_rm_basis":false,"missing_pm_basis":false}]}'::jsonb);
 ASSERT v->>'state'='PLANNING_EVIDENCE_ONLY' AND (v->>'evidence_batches')::int=10 AND (v->>'missing_recipe_batches')::int=1 AND (v->>'missing_packing_material_basis_batches')::int=3 AND (v->>'missing_recipe_and_packing_basis_batches')::int=1, v::text;
 ASSERT (v#>>'{pm_batches_by_category,RESIDUAL_BULK_DISPOSITION}')::int=1 AND (v#>>'{pm_batches_by_category,RESIDUAL_BULK_PACK_COMMITMENT_REQUIRED}')::int=2 AND (v#>>'{pm_batches_by_category,MISSING_PACKING_ROUTE}')::int=1
    AND (v#>>'{pm_batches_by_category,LATER_STAGE_PACKING}')::int=2 AND (v#>>'{pm_batches_by_category,MISSING_PACKING_REQUIREMENT}')::int=2 AND (v#>>'{pm_batches_by_category,IMMEDIATE_PACKING_COMMITMENT_REQUIRED}')::int=1
    AND (v#>>'{pm_batches_by_category,OTHER_EVIDENCE_EXCEPTION}')::int=1, v::text;
 ASSERT (SELECT sum(value::int) FROM jsonb_each_text(v->'pm_batches_by_category'))=10 AND (SELECT sum(value::int) FROM jsonb_each_text(v->'rm_batches_by_category'))=10, 'one status per batch per kind: no double counting';
 ASSERT (v#>>'{rm_batches_by_category,RECORDED_STOCK_DEFICIT}')::int=1 AND (v#>>'{rm_batches_by_category,COMPETING_DEMAND}')::int=1 AND (v#>>'{rm_batches_by_category,STOCK_RECORD_EXCEPTION}')::int=1
    AND (v#>>'{rm_batches_by_category,ISSUE_DISCREPANCY}')::int=1 AND v->>'physical_shortage_verified'='false', v::text;
 ASSERT periodic_private.requirement_exceptions_v1(NULL)->>'state'='NOT_ESTABLISHED' AND periodic_private.requirement_exceptions_v1('{"state":"X"}')->>'state'='NOT_ESTABLISHED'
    AND periodic_private.requirement_exceptions_v1('{"state":"NOT_ESTABLISHED","rows":[]}')->>'state'='NOT_ESTABLISHED';
 d:=pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure);
 ASSERT position('requirement_exceptions_v1(app_private.material_readiness_serving_v1(true))' in d)>0 AND position('production_activity_state' in d)>0 AND position('material_priority_v1' in d)>0 AND position('materials_source_freshness' in d)>0;
 ASSERT (SELECT proacl::text FROM pg_proc WHERE oid='periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure) IS NOT DISTINCT FROM (SELECT sect_acl FROM s641c_pre);
 ASSERT NOT has_function_privilege('authenticated','periodic_private.requirement_exceptions_v1(jsonb)','EXECUTE') AND NOT has_function_privilege('anon','periodic_private.requirement_exceptions_v1(jsonb)','EXECUTE') AND NOT has_function_privilege('service_role','periodic_private.requirement_exceptions_v1(jsonb)','EXECUTE');
 RAISE NOTICE 'FINAL_SERVER_641_REQUIREMENT_EXCEPTIONS_PASS';
END $s641c$;
\ir final-server-641-requirement-exceptions-rollback.sql
DO $rb641c$ BEGIN
 ASSERT md5(pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure))=(SELECT sect FROM s641c_pre), 'section_v1 not restored';
 ASSERT md5(pg_get_functiondef('periodic_private.requirement_exceptions_v1(jsonb)'::regprocedure))=(SELECT fn FROM s641c_pre), 'requirement_exceptions_v1 not restored';
 ASSERT (SELECT proacl::text FROM pg_proc WHERE oid='periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure) IS NOT DISTINCT FROM (SELECT sect_acl FROM s641c_pre);
 RAISE NOTICE 'FINAL_SERVER_641_REQUIREMENT_EXCEPTIONS_ROLLBACK_PASS';
END $rb641c$;
