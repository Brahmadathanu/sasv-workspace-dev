\set ON_ERROR_STOP on
-- Disposable periodic-reporting fixture only; no production execution.
\if :{?queue_snapshot_fixture}
\else
\echo 'Refusing execution: disposable fixture flag required'
\quit
\endif
BEGIN;
ALTER TABLE public.priority_queue_snapshot_current_month RENAME TO fixture_previous_queue;
ALTER TABLE public.rm_status_snapshot_current_month RENAME TO fixture_previous_rm_status;
ALTER TABLE public.pm_status_snapshot_current_month RENAME TO fixture_previous_pm_status;
CREATE TABLE public.priority_queue_snapshot_current_month(month_start date,product_id bigint,batch_number text,primary_state text,expected_output_base_qty numeric,transferred_out_base_qty numeric,in_system_base_qty_est numeric,pm_gate_status text,pending_pm_lines integer,has_mandatory_pm_pending boolean,has_label_or_override_pending boolean,pm_issue_completion_ratio numeric,rm_gate_status text,rm_pending_lines integer,rm_issue_completion_ratio numeric,has_unassigned_rm_issues boolean,candidate_supply_base_qty numeric,is_pm_ok boolean,is_pm_blocked boolean,is_rm_ok_for_stage boolean,total_risk_reduction_units numeric,top_region text,top_sku_id bigint,top_risk_reduction_units numeric,stage_rank integer,queue_lane integer,time_sensitivity_score numeric,time_sensitivity_reason text,supply_continuity_score numeric,supply_continuity_reason text,priority_rank_v3 integer,priority_rank_v4 integer,snapshot_refreshed_at timestamp with time zone DEFAULT now(),rm_gate_status_display text,product_name text,top_sku_label text,batch_size_declared numeric,batch_uom text,fg_bulk_on_hand_base_qty numeric,bottled_on_hand_units numeric,bottled_on_hand_base_qty numeric,rm_supply_tier integer,rm_ready_shortage_qty numeric,rm_receiving_cover_qty numeric,rm_shortage_after_receiving_qty numeric);
CREATE TABLE public.mv_production_priority_queue_current_month(month_start date,product_id bigint,batch_number text,primary_state text,expected_output_base_qty numeric,transferred_out_base_qty numeric,in_system_base_qty_est numeric,pm_gate_status text,pending_pm_lines integer,has_mandatory_pm_pending boolean,has_label_or_override_pending boolean,pm_issue_completion_ratio numeric,rm_gate_status text,rm_pending_lines integer,rm_issue_completion_ratio numeric,has_unassigned_rm_issues boolean,candidate_supply_base_qty numeric,is_pm_ok boolean,is_pm_blocked boolean,is_rm_ok_for_stage boolean,total_risk_reduction_units numeric,top_region text,top_sku_id bigint,top_risk_reduction_units numeric,stage_rank integer,queue_lane integer,time_sensitivity_score numeric,time_sensitivity_reason text,supply_continuity_score numeric,supply_continuity_reason text,priority_rank_v3 integer,priority_rank_v4 integer,rm_gate_status_display text,product_name text,top_sku_label text,batch_size_declared numeric,batch_uom text,fg_bulk_on_hand_base_qty numeric,bottled_on_hand_units numeric,bottled_on_hand_base_qty numeric);
CREATE TABLE public.rm_status_snapshot_current_month(month_start date,product_id bigint,batch_number text,rm_stock_item_id bigint,rm_name text,rm_uom text,planned_rm_qty numeric,issued_rm_qty numeric,stock_qty numeric,required_from_stock_qty numeric,higher_priority_required_qty numeric,available_before_reservation numeric,reserved_qty numeric,uncovered_qty numeric,is_optional_rm boolean,rm_procurement_mode text,has_unassigned_issues boolean,is_blocking_line boolean DEFAULT false,rm_status_class text,rm_status_reason text,refreshed_at timestamp with time zone DEFAULT now(),ready_stock_qty numeric,receiving_stock_qty numeric,effective_stock_qty numeric,shortage_after_ready_qty numeric,shortage_after_receiving_qty numeric);
CREATE TABLE public.pm_status_snapshot_current_month(month_start date,product_id bigint,batch_number text,primary_state text,pm_stock_item_id bigint,pm_name text,pm_uom text,planned_pm_qty numeric,issued_pm_qty numeric,stock_qty numeric,required_from_stock_qty numeric,higher_priority_required_qty numeric,available_before_reservation numeric,reserved_qty numeric,uncovered_qty numeric,is_optional_pm boolean,is_override_pm boolean,is_blocking_line boolean DEFAULT false,pm_status_class text,pm_status_reason text,refreshed_at timestamp with time zone DEFAULT now());
CREATE TABLE public.v_mrp_rm_by_batch(product_id bigint,batch_number text,rm_stock_item_id bigint,rm_uom text,planned_rm_qty numeric,issued_rm_qty numeric,remaining_rm_qty numeric,over_issued_qty numeric,has_unassigned_issues boolean,allocation_approx boolean,is_optional_rm boolean,rm_procurement_mode text);
CREATE TABLE public.v_mrp_pm_by_batch_issue_ready(product_id bigint,batch_number text,pm_stock_item_id bigint,primary_state text,pm_uom text,planned_pm_qty_issue numeric,issued_pm_qty numeric,remaining_pm_qty_issue numeric,is_override_pm boolean,allocation_approx_present boolean,is_optional_pm boolean);
CREATE TABLE public.rm_reservation_snapshot_current_month(month_start date,product_id bigint,batch_number text,rm_stock_item_id bigint,primary_state text,rm_uom text,planned_rm_qty numeric,issued_rm_qty numeric,required_from_stock_qty numeric,stock_qty_current numeric,uncovered_qty numeric,higher_priority_required_qty numeric);
CREATE TABLE public.pm_reservation_snapshot_current_month(month_start date,product_id bigint,batch_number text,pm_stock_item_id bigint,primary_state text,pm_uom text,planned_pm_qty_issue numeric,issued_pm_qty numeric,required_from_stock_qty numeric,stock_qty_current numeric,uncovered_qty numeric,is_optional_pm boolean);
INSERT INTO public.mv_production_priority_queue_current_month(month_start,product_id,batch_number,primary_state,priority_rank_v4,rm_gate_status,pm_gate_status,is_rm_ok_for_stage,is_pm_ok,is_pm_blocked)
SELECT date_trunc('month',current_date)::date,1,b,stage,ordinality,'RM_OK','PM_OK',true,true,false
FROM unnest(ARRAY['MISSING','MIXED-UOM','UNKNOWN-STOCK','COVERED','CHANGED-STAGE','BULK','RECEIVING','ISSUE','PARTIAL','WIP','BAD-RM','BAD-PM'],ARRAY['NOT_INITIATED','NOT_INITIATED','NOT_INITIATED','NOT_INITIATED','NOT_INITIATED','FG_BULK','NOT_INITIATED','NOT_INITIATED','NOT_INITIATED','WIP','NOT_INITIATED','NOT_INITIATED']) WITH ORDINALITY x(b,stage,ordinality);
INSERT INTO v_mrp_rm_by_batch SELECT 1,b,11,'Kg',5,0,5,0,false,false,false,'stock_required' FROM unnest(ARRAY['MIXED-UOM','UNKNOWN-STOCK','COVERED','CHANGED-STAGE','RECEIVING','PARTIAL','WIP']) b;
INSERT INTO v_mrp_rm_by_batch VALUES (1,'MIXED-UOM',12,'L',5,0,5,0,false,false,false,'stock_required'),(1,'ISSUE',11,'Kg',5,NULL,NULL,0,true,true,false,'stock_required'),(1,'PARTIAL',12,'Kg',5,0,5,0,false,false,false,'stock_required');
INSERT INTO rm_reservation_snapshot_current_month SELECT date_trunc('month',current_date),1,b,11,stage,'Kg',5,0,5,stock,uncovered,0 FROM
 (VALUES ('MIXED-UOM','NOT_INITIATED',2,3),('UNKNOWN-STOCK','NOT_INITIATED',NULL,NULL),('COVERED','NOT_INITIATED',10,0),('CHANGED-STAGE','WIP',10,0),('RECEIVING','NOT_INITIATED',2,3),('PARTIAL','NOT_INITIATED',10,0),('WIP','WIP',10,0)) t(b,stage,stock,uncovered);
INSERT INTO rm_reservation_snapshot_current_month VALUES (date_trunc('month',current_date),1,'MIXED-UOM',12,'NOT_INITIATED','L',5,0,5,2,3,0);
INSERT INTO rm_status_snapshot_current_month(month_start,product_id,batch_number,rm_stock_item_id,rm_uom,stock_qty,uncovered_qty,higher_priority_required_qty,required_from_stock_qty,shortage_after_ready_qty,shortage_after_receiving_qty,rm_status_class)
SELECT month_start,product_id,batch_number,rm_stock_item_id,rm_uom,stock_qty_current,uncovered_qty,0,required_from_stock_qty,uncovered_qty,
 CASE WHEN batch_number='RECEIVING' THEN 0 ELSE uncovered_qty END,
 CASE WHEN uncovered_qty IS NULL THEN 'RM_STOCK_EVIDENCE_REVIEW' WHEN batch_number='RECEIVING' THEN 'RECEIVING_BACKED' WHEN uncovered_qty>0 THEN 'BLOCKING_SHORTAGE' ELSE 'SUFFICIENT_STOCK_REQUIRED' END FROM rm_reservation_snapshot_current_month;
INSERT INTO v_mrp_pm_by_batch_issue_ready VALUES(1,'BULK',21,'FG_BULK','Nos',5,0,5,false,false,false),(1,'COVERED',21,'NOT_INITIATED','Nos',5,0,5,false,false,false);
INSERT INTO pm_reservation_snapshot_current_month VALUES(date_trunc('month',current_date),1,'BULK',21,'FG_BULK','Nos',5,0,5,1,4,false),(date_trunc('month',current_date),1,'COVERED',21,'NOT_INITIATED','Nos',5,0,5,5,0,false);
INSERT INTO pm_status_snapshot_current_month(month_start,product_id,batch_number,pm_stock_item_id,primary_state,pm_uom,required_from_stock_qty,stock_qty,uncovered_qty,pm_status_class)
SELECT month_start,product_id,batch_number,pm_stock_item_id,primary_state,pm_uom,required_from_stock_qty,stock_qty_current,uncovered_qty,CASE WHEN uncovered_qty>0 THEN 'BLOCKING_SHORTAGE' ELSE 'SUFFICIENT_MANDATORY' END FROM pm_reservation_snapshot_current_month;
-- A valid line cannot mask another mandatory malformed requirement; optional/JIT need not reserve stock.
INSERT INTO public.v_mrp_rm_by_batch VALUES
 (1,'BAD-RM',11,'Kg',5,5,0,0,false,false,false,'stock_required'),
 (1,'BAD-RM',12,'Kg',-1,0,0,0,false,false,false,'stock_required'),
 (1,'BAD-PM',11,'Kg',5,0,5,0,false,false,false,'jit_procured');
INSERT INTO public.v_mrp_pm_by_batch_issue_ready VALUES
 (1,'BAD-PM',21,'NOT_INITIATED','Nos',5,5,0,false,false,false),
 (1,'BAD-PM',22,'NOT_INITIATED','Nos',NULL,0,0,false,false,false);
INSERT INTO public.pm_reservation_snapshot_current_month VALUES
 (date_trunc('month',current_date),1,'BAD-PM',21,'NOT_INITIATED','Nos',5,5,0,5,0,false);
INSERT INTO public.pm_status_snapshot_current_month(month_start,product_id,batch_number,pm_stock_item_id,primary_state,pm_uom,required_from_stock_qty,stock_qty,uncovered_qty,pm_status_class)
 VALUES(date_trunc('month',current_date),1,'BAD-PM',21,'NOT_INITIATED','Nos',0,5,0,'SUFFICIENT_MANDATORY');
UPDATE public.rm_status_snapshot_current_month s SET planned_rm_qty=r.planned_rm_qty,issued_rm_qty=r.issued_rm_qty
 FROM public.rm_reservation_snapshot_current_month r WHERE s.product_id=r.product_id AND s.batch_number=r.batch_number AND s.rm_stock_item_id=r.rm_stock_item_id;
UPDATE public.pm_status_snapshot_current_month s SET planned_pm_qty=r.planned_pm_qty_issue,issued_pm_qty=r.issued_pm_qty
 FROM public.pm_reservation_snapshot_current_month r WHERE s.product_id=r.product_id AND s.batch_number=r.batch_number AND s.pm_stock_item_id=r.pm_stock_item_id;
\ir prepared/priority-queue-snapshot-consumer-candidate.sql
REVOKE ALL ON FUNCTION public.refresh_priority_queue_snapshot() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.refresh_priority_queue_snapshot() TO authenticated;
SELECT public.refresh_priority_queue_snapshot();
DO $$ BEGIN
 ASSERT (SELECT count(*)=12 FROM priority_queue_snapshot_current_month);
 ASSERT (SELECT rm_gate_status='RM_EVIDENCE_REVIEW' AND is_rm_ok_for_stage IS NULL AND pm_gate_status='PM_EVIDENCE_REVIEW' AND is_pm_ok IS NULL FROM priority_queue_snapshot_current_month WHERE batch_number='MISSING');
 ASSERT (SELECT rm_gate_status='RM_BLOCKED' AND rm_ready_shortage_qty IS NULL AND rm_receiving_cover_qty IS NULL AND rm_shortage_after_receiving_qty IS NULL FROM priority_queue_snapshot_current_month WHERE batch_number='MIXED-UOM');
 ASSERT (SELECT rm_gate_status='RM_EVIDENCE_REVIEW' AND rm_ready_shortage_qty IS NULL FROM priority_queue_snapshot_current_month WHERE batch_number='UNKNOWN-STOCK');
 ASSERT (SELECT rm_gate_status='RM_OK' AND pm_gate_status='PM_OK' AND queue_lane=1 AND rm_ready_shortage_qty=0 FROM priority_queue_snapshot_current_month WHERE batch_number='COVERED');
 ASSERT (SELECT rm_gate_status='RM_EVIDENCE_REVIEW' FROM priority_queue_snapshot_current_month WHERE batch_number='CHANGED-STAGE');
 ASSERT (SELECT rm_gate_status_display='N/A' AND pm_gate_status='PM_BLOCKED' AND queue_lane=2 FROM priority_queue_snapshot_current_month WHERE batch_number='BULK');
 ASSERT (SELECT rm_gate_status='RM_RECEIVING' AND rm_receiving_cover_qty=3 AND rm_shortage_after_receiving_qty=0 FROM priority_queue_snapshot_current_month WHERE batch_number='RECEIVING');
 ASSERT (SELECT rm_gate_status='RM_EVIDENCE_REVIEW' AND has_unassigned_rm_issues FROM priority_queue_snapshot_current_month WHERE batch_number='ISSUE');
 ASSERT (SELECT rm_gate_status='RM_EVIDENCE_REVIEW' AND rm_ready_shortage_qty IS NULL FROM priority_queue_snapshot_current_month WHERE batch_number='PARTIAL');
 ASSERT (SELECT rm_gate_status='RM_OK' AND pm_gate_status='PM_EVIDENCE_REVIEW' FROM priority_queue_snapshot_current_month WHERE batch_number='WIP');
 ASSERT (SELECT rm_gate_status='RM_EVIDENCE_REVIEW' AND rm_ready_shortage_qty IS NULL FROM priority_queue_snapshot_current_month WHERE batch_number='BAD-RM');
 ASSERT (SELECT pm_gate_status='PM_EVIDENCE_REVIEW' AND is_pm_ok IS NULL AND rm_gate_status='RM_EVIDENCE_REVIEW' FROM priority_queue_snapshot_current_month WHERE batch_number='BAD-PM');
 ASSERT NOT has_function_privilege('anon','public.refresh_priority_queue_snapshot()','EXECUTE');
END $$;
SELECT 'PRIORITY_QUEUE_SNAPSHOT_CONSUMER_PASS' AS acceptance;
ROLLBACK;
