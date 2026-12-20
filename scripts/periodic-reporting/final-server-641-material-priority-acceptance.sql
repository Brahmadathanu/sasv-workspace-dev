\set ON_ERROR_STOP on
-- Disposable fixture only. WP-05/WP-07: evidence-supported material priority, de-duplicated batch counts, zero versus unavailable activity.
CREATE TEMP TABLE s641b_pre AS SELECT md5(pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure)) sect,
 (SELECT proacl::text FROM pg_proc WHERE oid='periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure) sect_acl;
\ir ../../supabase/migrations/20261220150000_ei_periodic_final_server_641_material_priority.sql
DO $s641b$
DECLARE m jsonb; v jsonb; rm jsonb; rmk jsonb; pmk jsonb; before_def text;
BEGIN
 rm:='{"state":"ESTABLISHED","items":[{"rank":1,"rm_stock_item_id":31,"name":"Neg","uom":"Kg","cause":"STOCK_RECORD_EXCEPTION_NEGATIVE_BOOK_QUANTITY","batches":3},
   {"rank":2,"rm_stock_item_id":32,"name":"Nostock","uom":"Kg","cause":"STOCK_RECORD_EXCEPTION_NO_STOCK_ROW","batches":2},{"rank":3,"rm_stock_item_id":33,"name":"Iss","uom":"Kg","cause":"ISSUE_OR_UNIT_DISCREPANCY","batches":1}]}';
 m:=periodic_private.material_priority_v1('[
  {"kind":"RM","product_id":1,"batch_number":"B1","material_id":11,"material":"Alpha","uom":"Kg","primary_state":"NOT_INITIATED","assessment":"BOOK_STOCK_DEFICIT"},
  {"kind":"RM","product_id":2,"batch_number":"B2","material_id":11,"material":"Alpha","uom":"Kg","primary_state":"WIP","assessment":"BOOK_STOCK_DEFICIT"},
  {"kind":"RM","product_id":3,"batch_number":"B3","material_id":11,"material":"Alpha","uom":"Kg","primary_state":"NOT_INITIATED","assessment":"RESERVATION_CONSTRAINT"},
  {"kind":"RM","product_id":1,"batch_number":"B1","material_id":12,"material":"Beta","uom":"Kg","primary_state":"NOT_INITIATED","assessment":"BOOK_STOCK_DEFICIT"},
  {"kind":"RM","product_id":4,"batch_number":"B4","material_id":13,"material":"Gamma","uom":"Kg","primary_state":"NOT_INITIATED","assessment":"RECEIVING_BACKED"},
  {"kind":"RM","product_id":5,"batch_number":"B5","material_id":14,"material":"Delta","uom":"Kg","primary_state":"NOT_INITIATED","assessment":"REVIEW"},
  {"kind":"PM","product_id":1,"batch_number":"B1","material_id":21,"material":"Box","uom":"Nos","primary_state":"MIXED","assessment":"BOOK_STOCK_DEFICIT"}]',rm,true);
 ASSERT m->>'contract'='MATERIAL_PRIORITY_V1' AND m->>'physical_shortage_verified'='false', m::text;
 SELECT x INTO rmk FROM jsonb_array_elements(m->'kinds') x WHERE x->>'kind'='RM';
 SELECT x INTO pmk FROM jsonb_array_elements(m->'kinds') x WHERE x->>'kind'='PM';
 -- distinct batches: B1,B2,B3 are actionable once each although Alpha(3)+Beta(1)=4 item-batch counts
 ASSERT (rmk->>'assessed_batches')::int=5 AND (rmk->>'actionable_batches')::int=3 AND (rmk->>'sum_of_item_batches')::int=4 AND (rmk->>'ranked_items')::int=2 AND rmk->>'double_counting'='false', rmk::text;
 ASSERT rmk#>>'{items,0,material}'='Alpha' AND (rmk#>>'{items,0,rank}')::int=1 AND (rmk#>>'{items,0,deficit_batches}')::int=2 AND (rmk#>>'{items,0,competing_demand_batches}')::int=1 AND (rmk#>>'{items,0,affected_batches}')::int=3
    AND rmk#>>'{items,1,material}'='Beta' AND (rmk#>>'{items,1,rank}')::int=2, rmk::text;
 ASSERT (rmk#>>'{distinct_batches_by_class,RECORDED_STOCK_DEFICIT}')::int=2 AND (rmk#>>'{distinct_batches_by_class,COMPETING_DEMAND}')::int=1 AND (rmk#>>'{distinct_batches_by_class,RECEIVING_BACKED}')::int=1 AND (rmk#>>'{distinct_batches_by_class,EVIDENCE_REVIEW}')::int=1, rmk::text;
 ASSERT NOT EXISTS(SELECT 1 FROM jsonb_array_elements(rmk->'items') i WHERE i->>'material' IN ('Gamma','Delta')), 'receiving-backed and review lines are not ranked';
 ASSERT (rmk#>>'{actionable_batches_by_queue_state,NOT_INITIATED}')::int=2 AND (rmk#>>'{actionable_batches_by_queue_state,WIP}')::int=1, rmk::text;
 ASSERT (pmk->>'actionable_batches')::int=1 AND pmk#>>'{items,0,material}'='Box' AND pmk#>>'{actionable_batches_by_queue_state,MIXED}'='1', pmk::text;
 -- stock-record discrepancies are classified, never called verified physical shortages
 ASSERT (SELECT jsonb_agg(i->>'record_class' ORDER BY ord) FROM jsonb_array_elements(m#>'{rm_stock_record_exceptions,items}') WITH ORDINALITY t(i,ord))='["NEGATIVE_STOCK_RECORD","MISSING_STOCK_RECORD","ISSUE_DISCREPANCY"]'::jsonb
    AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(m#>'{rm_stock_record_exceptions,items}') i WHERE i->>'physical_shortage_verified'<>'false'), m::text;
 ASSERT jsonb_array_length(m->'unsupported_distinctions')=1 AND m#>>'{unsupported_distinctions,0,distinction}'='IND_PRIORITY' AND m#>>'{unsupported_distinctions,0,state}'='NOT_ESTABLISHED';
 ASSERT m#>>'{consistency,annex_rows}'='7' AND m#>>'{consistency,summary_and_annex_source}'='SAME_ROWS' AND m#>>'{consistency,item_batches_le_actionable_times_items}'='true';
 -- limited page: only the top items are listed when the complete set is not requested
 ASSERT jsonb_array_length((SELECT x->'items' FROM jsonb_array_elements(periodic_private.material_priority_v1('[]',NULL,false)->'kinds') x WHERE x->>'kind'='RM'))=0;
 ASSERT periodic_private.material_priority_v1(NULL,NULL,false)#>>'{kinds,0,actionable_batches}'='0';
 -- requirement exceptions re-read the existing per-batch independent evidence (counts are distinct batches, one status per batch per kind)
 v:=periodic_private.requirement_exceptions_v1('{"state":"PLANNING_EVIDENCE_ONLY","evidence_current":true,"active_batches":20,
   "stages":[{"primary_state":"NOT_INITIATED","batches":12,"missing_rm_basis":1,"missing_pm_basis":3,"missing_both_basis":1},{"primary_state":"FG_BULK","batches":8,"missing_rm_basis":0,"missing_pm_basis":2,"missing_both_basis":0}],
   "pm_status_counts":[{"primary_state":"FG_BULK","status":"BULK_BELOW_SMALLEST_ACTIVE_PACK","batches":2},{"primary_state":"FG_BULK","status":"RESIDUAL_PACK_COMMITMENT_REQUIRED","batches":6},
     {"primary_state":"NOT_INITIATED","status":"PACKING_ROUTE_NOT_ESTABLISHED","batches":4},{"primary_state":"NOT_INITIATED","status":"LATER_PACK_REQUIREMENT_NOT_ESTABLISHED","batches":7},
     {"primary_state":"NOT_INITIATED","status":"PM_REQUIREMENT_MASTER_GAP","batches":1},{"primary_state":"WIP","status":"CURRENT_PACKING_RESIDUAL_COMMITMENT_REQUIRED","batches":0}],
   "rm_status_counts":[{"primary_state":"NOT_INITIATED","status":"DIRECT_GROSS_BOOK_DEFICIT","batches":5},{"primary_state":"NOT_INITIATED","status":"START_POPULATION_GROSS_CONTENTION","batches":3},
     {"primary_state":"NOT_INITIATED","status":"BOOK_EVIDENCE_EXCEPTION","batches":4},{"primary_state":"FG_BULK","status":"HISTORICAL_RM_CURRENT_APPLICABILITY_NOT_ESTABLISHED","batches":8}]}'::jsonb);
 ASSERT v->>'state'='PLANNING_EVIDENCE_ONLY' AND (v->>'missing_recipe_batches')::int=1 AND (v->>'missing_packing_material_basis_batches')::int=5 AND (v->>'missing_recipe_and_packing_basis_batches')::int=1, v::text;
 ASSERT (v#>>'{pm_batches_by_category,RESIDUAL_BULK_DISPOSITION}')::int=2 AND (v#>>'{pm_batches_by_category,RESIDUAL_BULK_PACK_COMMITMENT_REQUIRED}')::int=6 AND (v#>>'{pm_batches_by_category,MISSING_PACKING_ROUTE}')::int=4
    AND (v#>>'{pm_batches_by_category,LATER_STAGE_PACKING}')::int=7 AND (v#>>'{pm_batches_by_category,MISSING_PACKING_REQUIREMENT}')::int=1 AND (v#>>'{pm_batches_by_category,IMMEDIATE_PACKING_COMMITMENT_REQUIRED}')::int=0, v::text;
 ASSERT (v#>>'{rm_batches_by_category,RECORDED_STOCK_DEFICIT}')::int=5 AND (v#>>'{rm_batches_by_category,COMPETING_DEMAND}')::int=3 AND (v#>>'{rm_batches_by_category,STOCK_RECORD_EXCEPTION}')::int=4 AND v->>'physical_shortage_verified'='false', v::text;
 ASSERT periodic_private.requirement_exceptions_v1(NULL)->>'state'='NOT_ESTABLISHED' AND periodic_private.requirement_exceptions_v1('{"state":"X"}')->>'state'='NOT_ESTABLISHED';
 -- WP-07: observed, established zero and unavailable are different outcomes (the fixture work log runs past the July period end)
 INSERT INTO public.daily_work_log(id,item,batch_number,log_date,started_on,status,activity,created_at) VALUES (9190,'Fx Act','ACT','2026-08-03','2026-08-03','Done','Sieving','2026-08-03 05:00');
 v:=periodic_private.production_activity_state('{"observed_receipt_groups":0,"observed_sku_rows":0,"x":1}','summary','2026-07-01','2026-07-31');
 ASSERT v->>'activity_state'='ESTABLISHED_ZERO' AND v->>'x'='1' AND (v->>'activity_observed_rows')::int=0 AND (v->>'source_latest_activity_date')::date>='2026-08-03', v::text;
 v:=periodic_private.production_activity_state('{"observed_receipt_groups":0,"observed_sku_rows":0}','summary','2099-12-01','2099-12-31');
 ASSERT v->>'activity_state'='UNAVAILABLE' AND v->'activity_observed_rows'='null'::jsonb, v::text;
 v:=periodic_private.production_activity_state('{"observed_receipt_groups":2,"observed_sku_rows":0}','exceptions','2026-12-01','2026-12-31');
 ASSERT v->>'activity_state'='OBSERVED' AND (v->>'activity_observed_rows')::int=2, v::text;
 v:=periodic_private.production_activity_state('{"total_rows":0,"rows":[]}','manufacturing','2026-07-01','2026-07-31');
 ASSERT v->>'activity_state'='ESTABLISHED_ZERO', v::text;
 ASSERT periodic_private.production_activity_state('{"rows":[]}','pipeline',NULL,NULL)='{"rows":[]}'::jsonb AND periodic_private.production_activity_state(NULL,'summary','2026-07-01','2026-07-31') IS NULL;
 -- hooks, ACLs and API-role isolation
 before_def:=pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure);
 ASSERT position('production_activity_state' in before_def)>0 AND position('material_priority_v1' in before_def)>0;
 ASSERT (SELECT proacl::text FROM pg_proc WHERE oid='periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure) IS NOT DISTINCT FROM (SELECT sect_acl FROM s641b_pre);
 ASSERT NOT has_function_privilege('authenticated','periodic_private.material_priority_v1(jsonb,jsonb,boolean)','EXECUTE') AND NOT has_function_privilege('anon','periodic_private.material_priority_v1(jsonb,jsonb,boolean)','EXECUTE')
    AND NOT has_function_privilege('authenticated','periodic_private.requirement_exceptions_v1(jsonb)','EXECUTE') AND NOT has_function_privilege('service_role','periodic_private.production_activity_state(jsonb,text,date,date)','EXECUTE') AND NOT has_function_privilege('authenticated','periodic_private.production_activity_state(jsonb,text,date,date)','EXECUTE');
 RAISE NOTICE 'FINAL_SERVER_641_MATERIAL_PRIORITY_PASS';
END $s641b$;
SAVEPOINT s641b_rb;
\ir final-server-641-material-priority-rollback.sql
DO $rb641b$ BEGIN
 ASSERT md5(pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure))=(SELECT sect FROM s641b_pre), 'section_v1 not restored';
 ASSERT (SELECT proacl::text FROM pg_proc WHERE oid='periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure) IS NOT DISTINCT FROM (SELECT sect_acl FROM s641b_pre);
 ASSERT to_regprocedure('periodic_private.material_priority_v1(jsonb,jsonb,boolean)') IS NULL AND to_regprocedure('periodic_private.requirement_exceptions_v1(jsonb)') IS NULL AND to_regprocedure('periodic_private.production_activity_state(jsonb,text,date,date)') IS NULL;
 RAISE NOTICE 'FINAL_SERVER_641_MATERIAL_PRIORITY_ROLLBACK_PASS';
END $rb641b$;
ROLLBACK TO SAVEPOINT s641b_rb;
