-- Only invoked inside the existing disposable bank/report fixture transaction.
ALTER TABLE public.rm_status_snapshot_current_month ADD COLUMN uncovered_qty numeric;
ALTER TABLE public.pm_status_snapshot_current_month ADD COLUMN primary_state text, ADD COLUMN uncovered_qty numeric;
UPDATE public.rm_status_snapshot_current_month SET uncovered_qty=greatest(required_from_stock_qty-ready_stock_qty,0);
UPDATE public.pm_status_snapshot_current_month SET primary_state='WIP',uncovered_qty=greatest(required_from_stock_qty-available_before_reservation,0);
CREATE TABLE public.rm_reservation_snapshot_current_month(month_start date,product_id bigint,batch_number text,rm_stock_item_id bigint,primary_state text,rm_uom text,required_from_stock_qty numeric,stock_qty_current numeric,uncovered_qty numeric);
CREATE TABLE public.pm_reservation_snapshot_current_month(month_start date,product_id bigint,batch_number text,pm_stock_item_id bigint,primary_state text,pm_uom text,required_from_stock_qty numeric,stock_qty_current numeric,uncovered_qty numeric,is_optional_pm boolean);
INSERT INTO public.rm_reservation_snapshot_current_month SELECT month_start,product_id,batch_number,rm_stock_item_id,'WIP',rm_uom,required_from_stock_qty,ready_stock_qty,uncovered_qty FROM public.rm_status_snapshot_current_month;
INSERT INTO public.pm_reservation_snapshot_current_month SELECT month_start,product_id,batch_number,pm_stock_item_id,primary_state,pm_uom,required_from_stock_qty,stock_qty,uncovered_qty,is_optional_pm FROM public.pm_status_snapshot_current_month;

-- Only the report adapter boundary is stubbed here. Exact real independent view
-- has its own canonical source fixture in shared-semi-root-bom-acceptance.sql.
CREATE TABLE periodic_private.v_independent_stage_material_evidence AS
SELECT product_id,batch_number,primary_state,
 CASE WHEN batch_number='NOT_DEMAND' THEN 'WHOLE_BOM_BASIS_MISSING' WHEN primary_state='FG_BULK' THEN 'PRIOR_STAGE_RM_NOT_CURRENT_READINESS_EVIDENCE' ELSE 'WHOLE_BOM_OUTSTANDING_OPERATION_UNCONFIRMED' END rm_planning_status,
 CASE WHEN batch_number='X' THEN 'PM_PLAN_MISSING_OR_NO_FILLABLE_UNITS' ELSE 'LATER_STAGE_ESTIMATED_PM' END pm_planning_status,
 'CURRENT_OPERATION_PENDING_RM_NOT_ESTABLISHED'::text rm_evidence_status,
 CASE WHEN batch_number='X' THEN 'PACKING_ROUTE_NOT_ESTABLISHED' ELSE 'LATER_PACK_REQUIREMENT_NOT_ESTABLISHED' END pm_evidence_status,
 CASE WHEN batch_number='NOT_DEMAND' THEN NULL ELSE 1 END::bigint mandatory_bom_lines,
 1::bigint recorded_bom_outstanding_lines,0::bigint rm_issue_review_lines,NULL::bigint outstanding_book_deficit_lines,
 0::bigint unresolved_outstanding_lines,CASE WHEN batch_number='X' THEN NULL ELSE 1 END::bigint pm_mandatory_lines,
 0::bigint pm_book_evidence_gaps,0::bigint pm_gross_book_deficit_lines,0::bigint pm_gross_population_contention_lines,
 0::bigint pm_approx_groups,0::bigint pm_issue_unit_gaps,true intermediate_storage,false packing_observed,
 current_date rm_book_as_of,current_date pm_book_as_of,NULL::boolean confirmed_physical_shortage,NULL::boolean confirmed_work_stoppage
FROM public.v_batch_canonical_in_process_keyed WHERE primary_state<>'TRANSFERRED_ONLY';
REVOKE ALL ON periodic_private.v_independent_stage_material_evidence FROM PUBLIC,anon,authenticated;
\ir prepared/independent-material-report-contract-candidate.sql
DO $contract$
DECLARE j jsonb; p jsonb; c jsonb;
BEGIN
 j:=periodic_private.independent_material_evidence(true); p:=periodic_private.independent_material_evidence(false);
 ASSERT j->>'identity_reconciled'='true' AND j->>'active_batches'='8' AND jsonb_array_length(j->'rows')=8;
 ASSERT j->>'state'='PLANNING_EVIDENCE_ONLY' AND j->'physical_shortage_count'='null'::jsonb AND j->'work_stoppage_count'='null'::jsonb AND j->'ready_batch_count'='null'::jsonb;
 ASSERT j->'stages'=p->'stages' AND j->'rm_status_counts'=p->'rm_status_counts' AND j->'pm_status_counts'=p->'pm_status_counts';
 ASSERT p->'rows'='null'::jsonb AND p->>'rows_included'='false' AND jsonb_array_length(p->'missing_basis')=2;
 ASSERT (SELECT sum((x->>'batches')::int) FROM jsonb_array_elements(j->'rm_status_counts') x)=8;
 ASSERT (SELECT sum((x->>'batches')::int) FROM jsonb_array_elements(j->'pm_status_counts') x)=8;
 ASSERT (SELECT sum((x->>'missing_either_basis')::int) FROM jsonb_array_elements(j->'stages') x)=2;
 ASSERT EXISTS (SELECT 1 FROM jsonb_array_elements(j->'rows') x WHERE x->>'batch_number'='NOT_DEMAND' AND x->>'missing_rm_basis'='true');
 c:=periodic_private.constraints_v1(date_trunc('month',current_date)::date);
 ASSERT c->'rows' @> '[{"kind":"RM","material_id":31,"assessment":"BOOK_STOCK_DEFICIT","shortage":7}]';
 ASSERT c->'rows' @> '[{"kind":"PM","material_id":11,"assessment":"RESERVATION_CONSTRAINT","shortage":10}]';
 ASSERT NOT EXISTS(SELECT 1 FROM jsonb_array_elements(c->'rows') x WHERE x->>'assessment'='PHYSICAL_SHORTAGE');
 UPDATE public.rm_reservation_snapshot_current_month SET primary_state='MIXED' WHERE rm_stock_item_id=31;
 c:=periodic_private.constraints_v1(date_trunc('month',current_date)::date);
 ASSERT c->'rows' @> '[{"kind":"RM","material_id":31,"assessment":"REVIEW","shortage":null}]';
 UPDATE public.rm_reservation_snapshot_current_month SET primary_state='WIP' WHERE rm_stock_item_id=31;
 INSERT INTO periodic_private.v_independent_stage_material_evidence SELECT * FROM periodic_private.v_independent_stage_material_evidence WHERE batch_number='A';
 j:=periodic_private.independent_material_evidence(true);
 ASSERT j->>'identity_reconciled'='false' AND j->'rows'='null'::jsonb AND j->'stages'='null'::jsonb;
 DELETE FROM periodic_private.v_independent_stage_material_evidence WHERE ctid=(SELECT ctid FROM periodic_private.v_independent_stage_material_evidence WHERE batch_number='A' ORDER BY ctid DESC LIMIT 1);
 UPDATE periodic_private.v_independent_stage_material_evidence SET confirmed_physical_shortage=true WHERE batch_number='A';
 j:=periodic_private.independent_material_evidence(true);
 ASSERT j->>'identity_reconciled'='false' AND j->>'unsupported_claim_rows'='1' AND j->'physical_shortage_count'='null'::jsonb;
 UPDATE periodic_private.v_independent_stage_material_evidence SET confirmed_physical_shortage=NULL WHERE batch_number='A';
 ASSERT NOT has_function_privilege('authenticated','periodic_private.independent_material_evidence(boolean)','EXECUTE');
 ASSERT NOT has_function_privilege('anon','periodic_private.independent_material_evidence(boolean)','EXECUTE');
END $contract$;
SET LOCAL ROLE authenticated;
DO $rpc$
DECLARE d jsonb; j jsonb; x record;
BEGIN
 FOR x IN SELECT * FROM (VALUES ('daily','2026-12-14'::date),('weekly','2026-12-13'::date),('monthly','2026-11-30'::date)) a(kind,day) LOOP
   d:=public.ei_periodic_report_document_v1(x.kind,x.day);
   j:=d#>'{sections,material_shortages,data,independent_material_evidence}';
   ASSERT j->>'active_batches'='8' AND j->>'identity_reconciled'='true' AND j->'physical_shortage_count'='null'::jsonb;
   ASSERT jsonb_array_length(j->'rows')=8 AND d->>'generation_state'='ON_DEMAND';
 END LOOP;
 PERFORM set_config('test.ops','no',true);
 d:=public.ei_periodic_report_document_v1('daily','2026-12-14');
 ASSERT d#>>'{sections,material_shortages,status}'='WITHHELD';
 ASSERT d#>'{sections,material_shortages,data}'='null'::jsonb;
 PERFORM set_config('test.ops','yes',true);
END $rpc$;
RESET ROLE;
SELECT 'INDEPENDENT_MATERIAL_REPORT_CONTRACT_PASS' AS acceptance;
