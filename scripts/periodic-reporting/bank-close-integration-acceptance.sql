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
 SELECT 23::bigint,'Kg'::text,5::numeric WHERE v_run IN (160,161) $$;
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
-- Current-observation fixture, independent of official November close.
ALTER TABLE costing.v_costing_period_run_status ADD COLUMN latest_success_run_id bigint;
INSERT INTO costing.v_costing_period_run_status(period_start,latest_success_run_id)
 VALUES(date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata'),161);
INSERT INTO costing.costing_refresh_run VALUES(161,date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata'),current_date,'SUCCESS','SUCCESS');
INSERT INTO costing.sku_material_cost_snapshot VALUES (22,'Kg',2,'READY',0,0,161),(23,'Kg',2,'READY',0,0,161);
ALTER TABLE costing.sku_internal_loaded_cost_snapshot ADD COLUMN pack_size numeric,ADD COLUMN pack_uom text;
INSERT INTO costing.sku_internal_loaded_cost_snapshot VALUES(29,130,3,'READY',161,100,'mL');
ALTER TABLE public.v_batch_canonical_in_process_keyed
 ADD COLUMN product_name text,ADD COLUMN state_sources text[],ADD COLUMN expected_output_base_qty numeric,
 ADD COLUMN base_uom_code text,ADD COLUMN fg_bulk_on_hand_base_qty numeric,ADD COLUMN bottled_on_hand_units numeric,
 ADD COLUMN transferred_out_base_qty numeric;
UPDATE public.v_batch_canonical_in_process_keyed SET product_name='Trial WIP',state_sources=ARRAY['wip'],expected_output_base_qty=10,base_uom_code='Kg',transferred_out_base_qty=0 WHERE product_id=22;
UPDATE public.v_batch_canonical_in_process_keyed SET product_name='Trial bulk',state_sources=ARRAY['fg_bulk'],base_uom_code='Kg',fg_bulk_on_hand_base_qty=3,transferred_out_base_qty=0 WHERE product_id=23;
UPDATE public.v_batch_canonical_in_process_keyed SET product_name='Trial bottled',state_sources=ARRAY['bottled'],bottled_on_hand_units=4,transferred_out_base_qty=0 WHERE product_id=29;
CREATE TABLE app_private.ei_production_bmr_identity(product_id bigint,bn text,bmr_id bigint,matches bigint);
INSERT INTO app_private.ei_production_bmr_identity VALUES(22,'A',1001,1),(23,'X',1002,1),(29,'UNKNOWN',1004,1);
CREATE TABLE public.fg_bulk_stock_ledger(product_id bigint,batch_number text,qty_base numeric,movement_date timestamptz,created_at timestamptz);
INSERT INTO public.fg_bulk_stock_ledger VALUES(23,'X',3,now(),now());
CREATE TABLE public.daily_work_log(id int,batch_number text,log_date date);
CREATE TABLE public.packaging_events(id bigint,work_log_id int,event_type text,created_at timestamptz);
CREATE TABLE public.event_skus(packaging_event_id bigint,sku_id bigint,count int);
CREATE TABLE public.product_skus(id bigint,product_id bigint,pack_size numeric,uom text);
CREATE TABLE public.event_type_lkp(code text,is_packaging boolean,affects_bottled_stock int);
INSERT INTO public.daily_work_log VALUES(1,'UNKNOWN',current_date),(2,'HIST',current_date);
INSERT INTO public.packaging_events VALUES(1,1,'PACK',now()),(2,2,'PACK',now());
INSERT INTO public.event_skus VALUES(1,130,4),(2,130,-1);
INSERT INTO public.product_skus VALUES(130,29,100,'mL');
INSERT INTO public.event_type_lkp VALUES('PACK',true,1);
CREATE TABLE public.v_rm_pm_issues_clean(product_id bigint,bmr_id bigint,issue_type text,allocation_approx boolean);
INSERT INTO public.v_rm_pm_issues_clean VALUES(22,1001,'RM',false);
CREATE TABLE public.v_fg_transfer_reconciliation(transfer_date date,product_id bigint,batch_code text,recon_status text,
 is_exact_breakdown_match boolean,exists_in_tally boolean,exists_in_log boolean);
INSERT INTO public.v_fg_transfer_reconciliation VALUES(current_date,23,'X','TALLY_ONLY',false,true,false);
\ir ../../supabase/migrations/20261217175033_ei_manufacturing_bank_close_and_queue_readiness.sql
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
 UPDATE costing.v_costing_period_run_status SET approved_run_id=160,approved_at=now(),approved_run_valuation_date='2026-11-30',official_valuation_date='2026-11-30' WHERE period_start='2026-11-01';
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
 UPDATE costing.v_costing_period_run_status SET approved_run_id=NULL WHERE period_start='2026-11-01';
 ASSERT periodic_private.read_bank_close('2026-11-30','["FG_BULK"]')->>'bank_issue_allowed'='false';
END $$;

DO $trial_private$
DECLARE j jsonb; t record; raw jsonb; hash text; new_digest text;
BEGIN
 ASSERT periodic_private.bank_capture_window('2026-12-31','2027-01-01 00:00+05:30');
 ASSERT periodic_private.bank_capture_window('2026-12-31','2027-01-01 00:14:59+05:30');
 ASSERT NOT periodic_private.bank_capture_window('2026-12-31','2027-01-01 00:15+05:30');
 ASSERT NOT periodic_private.bank_capture_window('2026-12-31','2026-12-31 23:59:59+05:30');
 BEGIN PERFORM periodic_private.capture_bank_month_end('2026-10-31');
 RAISE EXCEPTION 'Historical current observation accepted as cutoff'; EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL; END;
 ASSERT NOT has_function_privilege('authenticated','periodic_private.capture_bank_month_end(date)','EXECUTE');
 j:=periodic_private.current_bank_observation(date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date);
 ASSERT j->>'rate_run_id'='161' AND jsonb_array_length(j->'rows')=3;
 ASSERT j->>'bank_issue_allowed'='false' AND j->'bank_total'='null'::jsonb;
 ASSERT j->>'negative_packed_sku_batch_keys'='1' AND j->>'positive_bulk_keys_outside_pipeline'='0';
 ASSERT j->'rows' @> '[{"stage":"WIP","observed_remaining_qty":null,"full_batch_reference_qty":10,"recorded_exact_rm_issue_lines":1}]';
 ASSERT j->'rows' @> '[{"stage":"FG_BULK","observed_remaining_qty":3,"draft_reference_rate":5,"quantity_evidence":"CURRENT_LEDGER_MATCH_ONLY"}]';
 ASSERT j->'rows' @> '[{"stage":"BOTTLED","observed_remaining_qty":4,"draft_reference_rate":3}]';
 -- Simulated prior raw record to verify staging preserves source bytes and requires a cutoff bridge.
 SELECT * INTO t FROM trial_bank_close;
 raw:=jsonb_build_object('fixture',true);
 hash:=encode(sha256(convert_to(raw::text,'UTF8')),'hex');
 INSERT INTO periodic_private.wip_close(period_end,cutoff,source_revision,inputs,expected,bank_meta)
 VALUES('2026-10-31','2026-11-01 00:00+05:30','fixture raw','[]',t.manifest,
 jsonb_build_object('raw_capture',raw,'raw_capture_sha256',hash,'capture_reference',hash));
 new_digest:=periodic_private.stage_bank_close('2026-10-31','normalized fixture',t.meta||'{"raw_capture":{"changed":true}}',t.components,t.manifest);
 ASSERT (SELECT bank_meta->'raw_capture'=raw AND bank_meta->>'capture_reference'=hash
 FROM periodic_private.wip_close WHERE period_end='2026-10-31');
 ASSERT (SELECT periodic_private.bank_close_evidence(w,'synthetic decision')->>'shared_reconciled'='false'
 FROM periodic_private.wip_close w WHERE period_end='2026-10-31');
END $trial_private$;
SET LOCAL ROLE authenticated;
DO $trial_rpc$
DECLARE d jsonb;
BEGIN
 d:=public.ei_periodic_manufacturing_trial_v1('["FG_BULK","BOTTLED"]');
 ASSERT d->>'bank_issue_allowed'='false' AND d->'bank_total'='null'::jsonb AND jsonb_array_length(d->'rows')=2;
 ASSERT d->'selected_stages'='["FG_BULK","BOTTLED"]'::jsonb;
 BEGIN PERFORM public.ei_periodic_manufacturing_trial_v1('[]'); RAISE EXCEPTION 'Empty trial scope accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 PERFORM set_config('test.ops','no',true);
 BEGIN PERFORM public.ei_periodic_manufacturing_trial_v1(); RAISE EXCEPTION 'Trial scope leaked'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('test.ops','yes',true);
END $trial_rpc$;
RESET ROLE;
