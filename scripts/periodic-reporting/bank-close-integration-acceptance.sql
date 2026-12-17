\set ON_ERROR_STOP on
-- Disposable fixture transaction only. Included after canonical blocker acceptance,
-- before its ROLLBACK. Never run against production.
CREATE SCHEMA costing;
CREATE TABLE costing.v_costing_period_run_status(period_start date,approved_run_id bigint,approved_at timestamptz,
 approved_run_valuation_date date,official_valuation_date date);
CREATE TABLE costing.costing_refresh_run(id bigint,period_start date,valuation_date date,overall_status text,final_snapshot_status text);
CREATE TABLE costing.sku_material_cost_snapshot(product_id bigint,product_base_uom text,rm_cost_per_base_unit numeric,
 rm_costing_status text,rm_blocking_line_count int,rm_unaccepted_review_rate_line_count int,refresh_run_id bigint);
CREATE TABLE costing.sku_internal_loaded_cost_snapshot(product_id bigint,sku_id bigint,manufacturing_cop_per_sku numeric,
 manufacturing_cop_status text,refresh_run_id bigint);
CREATE FUNCTION app_private.ei_production_bulk_rate(v_run bigint)
 RETURNS TABLE(product_id bigint,base_uom text,per_base numeric) LANGUAGE sql STABLE AS $$
 SELECT 23::bigint,'Kg'::text,5::numeric WHERE v_run=160 $$;
INSERT INTO costing.v_costing_period_run_status VALUES ('2026-11-01',NULL,NULL,NULL,NULL);
INSERT INTO costing.costing_refresh_run VALUES (160,'2026-11-01','2026-11-30','SUCCESS','SUCCESS');
INSERT INTO costing.sku_material_cost_snapshot VALUES (22,'Kg',2,'READY',0,0,160),(23,'Kg',2,'READY',0,0,160);
INSERT INTO costing.sku_internal_loaded_cost_snapshot VALUES (25,125,4,'READY',160);
CREATE TABLE public.v_batch_canonical_in_process_keyed(product_id bigint,batch_number text,primary_state text,in_system_base_qty_est numeric);
INSERT INTO public.v_batch_canonical_in_process_keyed VALUES
 (22,'A','WIP',10),(23,'X','FG_BULK',3),(24,'D','WIP',3),(25,'Z','TRANSFERRED_ONLY',0),
 (26,'R','NOT_INITIATED',3),(27,'NOT_DEMAND','WIP',2),(28,'ZERO','FG_BULK',0),
 (29,'UNKNOWN','BOTTLED',NULL),(30,'LAG','WIP',2);
CREATE TABLE public.v_fill_inputs_monthly(product_id bigint,month_start date,godown_code text);
INSERT INTO public.v_fill_inputs_monthly VALUES(30,date_trunc('month',now()),NULL);
\ir prepared/bank-wip-close-integration-candidate.sql
DO $coverage$
DECLARE j jsonb;
BEGIN
 j:=periodic_private.active_queue_coverage();
 ASSERT j->>'active_pipeline_rows'='8' AND j->>'matched_queue_rows'='2' AND j->>'unmatched_rows'='6';
 ASSERT j->>'either_gate_flagged'='2' AND j->>'both_gate_flagged'='2' AND j->>'no_queue_gate_flag'='0';
 ASSERT j->'physical_stoppage_count'='null'::jsonb;
 ASSERT (SELECT count(*) FROM jsonb_array_elements(j->'coverage_rows') x
 WHERE x->>'coverage'<>'MATCHED_QUEUE_GATES' AND x->'either_gate_flagged' IS DISTINCT FROM 'null'::jsonb)=0;
 ASSERT j->'coverage_rows' @> '[{"coverage":"STAGE_MISMATCH","batches":1}]';
 ASSERT j->'coverage_rows' @> '[{"coverage":"DUPLICATE_QUEUE_KEY","batches":1}]';
 ASSERT j->'coverage_rows' @> '[{"coverage":"ABSENT_NO_MONTH_DEMAND_INPUT","batches":1}]';
 ASSERT j->'coverage_rows' @> '[{"coverage":"ABSENT_NONPOSITIVE_CANDIDATE_QTY","batches":1}]';
 ASSERT j->'coverage_rows' @> '[{"coverage":"ABSENT_QUANTITY_UNKNOWN","batches":1}]';
 ASSERT j->'coverage_rows' @> '[{"coverage":"ABSENT_OTHER_OR_SNAPSHOT_LAG","batches":1}]';
END $coverage$;
CREATE TEMP TABLE trial_bank_close AS
SELECT '2026-11-30'::date period_end,'fixture-revision'::text revision,
 '{"rate_run_id":160,"shared_reconciled":true,"capture_reference":"synthetic capture","quantity_reconciliation_reference":"synthetic quantity","transfer_reconciliation_reference":"synthetic transfer","pending_rm_reference":"synthetic pending","siddha_scope_reference":"synthetic scope","rate_reconciliation_reference":"synthetic rate"}'::jsonb meta,
 '[
 {"component_key":"a","stage":"WIP","substage":"RM_PENDING","product_id":22,"product_name":"Fixture WIP","bmr_id":1001,"batch_number":"A","quantity":10,"uom":"Kg","rate":2,"rate_uom":"Kg","rate_basis":"APPROVED_STANDARD_RM","rate_run_id":160,"pending_rm_value":3,"quantity_verified":true,"rate_verified":true,"material_evidence_verified":true,"transfer_excluded":true},
 {"component_key":"b","stage":"FG_BULK","substage":"BULK","product_id":23,"product_name":"Fixture bulk","bmr_id":1002,"batch_number":"X","quantity":3,"uom":"Kg","rate":5,"rate_uom":"Kg","rate_basis":"APPROVED_BULK_MANUFACTURING_COST","rate_run_id":160,"quantity_verified":true,"rate_verified":true,"transfer_excluded":true},
 {"component_key":"c","stage":"BOTTLED","substage":"PACKED","product_id":25,"product_name":"Fixture bottled","sku_id":125,"sku_name":"Fixture pack","bmr_id":1003,"batch_number":"C","quantity":7,"uom":"PACK","rate":4,"rate_uom":"PACK","rate_basis":"APPROVED_SKU_MANUFACTURING_COP","rate_run_id":160,"quantity_verified":true,"rate_verified":true,"transfer_excluded":true}
 ]'::jsonb components,
 '[{"stage":"WIP","expected_rows":1,"coverage_reconciled":true},{"stage":"FG_BULK","expected_rows":1,"coverage_reconciled":true},{"stage":"BOTTLED","expected_rows":1,"coverage_reconciled":true}]'::jsonb manifest;
DO $life$
DECLARE t record; digest text; stale text; result jsonb;
BEGIN
 SELECT * INTO t FROM trial_bank_close;
 ASSERT NOT has_function_privilege('authenticated','periodic_private.stage_bank_close(date,text,jsonb,jsonb,jsonb)','EXECUTE');
 ASSERT NOT has_function_privilege('authenticated','periodic_private.approve_bank_close(date,text,text,text)','EXECUTE');
 ASSERT NOT has_function_privilege('service_role','periodic_private.read_bank_close(date,jsonb)','EXECUTE');
 ASSERT NOT has_table_privilege('authenticated','periodic_private.wip_close','SELECT');
 ASSERT NOT has_function_privilege('anon','public.ei_periodic_report_document_v1(text,date,jsonb)','EXECUTE');
 ASSERT NOT has_function_privilege('service_role','public.ei_periodic_report_document_v1(text,date,jsonb)','EXECUTE');
 digest:=periodic_private.stage_bank_close(t.period_end,t.revision,t.meta,t.components,t.manifest);
 ASSERT periodic_private.read_bank_close(t.period_end,'["FG_BULK"]')->>'bank_issue_allowed'='false';
 BEGIN PERFORM periodic_private.approve_bank_close(t.period_end,digest,'fixture decision','fixture approver');
 RAISE EXCEPTION 'Unapproved costing run accepted'; EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL; END;
 UPDATE costing.v_costing_period_run_status SET approved_run_id=160,approved_at=now(),approved_run_valuation_date='2026-11-30',official_valuation_date='2026-11-30';
 stale:=digest;
 digest:=periodic_private.stage_bank_close(t.period_end,t.revision,t.meta,jsonb_set(t.components,'{0,rate}','3'),t.manifest);
 ASSERT digest<>stale;
 BEGIN PERFORM periodic_private.approve_bank_close(t.period_end,stale,'fixture decision','fixture approver');
 RAISE EXCEPTION 'Stale digest accepted'; EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL; END;
 BEGIN PERFORM periodic_private.approve_bank_close(t.period_end,digest,'fixture decision','fixture approver');
 RAISE EXCEPTION 'Noncanonical rate accepted'; EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL; END;
 digest:=periodic_private.stage_bank_close(t.period_end,t.revision,t.meta,t.components-0,t.manifest);
 BEGIN PERFORM periodic_private.approve_bank_close(t.period_end,digest,'fixture decision','fixture approver');
 RAISE EXCEPTION 'Missing WIP row accepted'; EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL; END;
 ASSERT periodic_private.read_bank_close(t.period_end,'["FG_BULK"]')->>'bank_issue_allowed'='false';
 digest:=periodic_private.stage_bank_close(t.period_end,t.revision,t.meta,t.components,t.manifest);
 ASSERT periodic_private.approve_bank_close(t.period_end,digest,'fixture decision','fixture approver')=digest;
 BEGIN PERFORM periodic_private.stage_bank_close(t.period_end,'changed',t.meta,t.components,t.manifest);
 RAISE EXCEPTION 'Approved close replaced'; EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL; END;
 BEGIN UPDATE periodic_private.wip_close SET source_revision='changed' WHERE period_end=t.period_end;
 RAISE EXCEPTION 'Approved close edited'; EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL; END;
 result:=periodic_private.read_bank_close(t.period_end,NULL);
 ASSERT result->>'bank_total'='60.00' AND result->>'bank_issue_allowed'='true';
 ASSERT result#>>'{rows,0,product_name}' IS NOT NULL;
END $life$;
CREATE TEMP TABLE trial_snapshot_count AS SELECT count(*) n FROM periodic_private.snapshots;
SET LOCAL ROLE authenticated;
DO $rpc$
DECLARE d jsonb; sel jsonb; total numeric; n int;
BEGIN
 FOR sel,total,n IN VALUES ('["WIP"]'::jsonb,17,1),('["FG_BULK"]',15,1),('["BOTTLED"]',28,1),
 ('["WIP","FG_BULK"]',32,2),('["WIP","BOTTLED"]',45,2),('["FG_BULK","BOTTLED"]',43,2),('["WIP","FG_BULK","BOTTLED"]',60,3)
 LOOP
 d:=public.ei_periodic_report_document_v1('wip','2026-11-30',sel);
 ASSERT d#>>'{sections,wip,status}'='CERTIFIED' AND (d#>>'{sections,wip,data,bank_total}')::numeric=total;
 ASSERT jsonb_array_length(d#>'{sections,wip,data,rows}')=n AND d->>'generation_state'='ON_DEMAND';
 END LOOP;
 d:=public.ei_periodic_report_document_v1('wip','2026-11-30');
 ASSERT (d#>>'{sections,wip,data,bank_total}')::numeric=60;
 BEGIN PERFORM public.ei_periodic_report_document_v1('wip','2026-11-30','[]');
 RAISE EXCEPTION 'Empty selection accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.ei_periodic_generate_v1('wip','2026-11-30');
 RAISE EXCEPTION 'Bank snapshot accepted'; EXCEPTION WHEN feature_not_supported THEN NULL; END;
 d:=public.ei_periodic_report_document_v1('daily','2026-12-14');
 ASSERT d#>>'{sections,pipeline,data,active_queue_coverage,contract}'='PIPELINE_QUEUE_READINESS_V1';
 PERFORM set_config('test.ops','no',true);
 BEGIN PERFORM public.ei_periodic_report_document_v1('wip','2026-11-30','["WIP"]');
 RAISE EXCEPTION 'Restricted report accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 d:=public.ei_periodic_report_document_v1('daily','2026-12-14');
 ASSERT NOT ((d#>'{sections,pipeline,data}') ? 'active_queue_coverage');
 PERFORM set_config('test.ops','yes',true);
END $rpc$;
RESET ROLE;
DO $$ BEGIN
 ASSERT (SELECT count(*) FROM periodic_private.snapshots)=(SELECT n FROM trial_snapshot_count);
 UPDATE costing.v_costing_period_run_status SET approved_run_id=NULL;
 ASSERT periodic_private.read_bank_close('2026-11-30','["FG_BULK"]')->>'bank_issue_allowed'='false';
END $$;
