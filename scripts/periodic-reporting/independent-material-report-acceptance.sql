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
CREATE TABLE public.v_stock_current_by_item(source_kind text,inv_stock_item_id bigint,code text,qty_value numeric,avg_rate_value numeric);
INSERT INTO public.v_stock_current_by_item VALUES('RM',1,'A',10,2),('PM',2,'B',5,1);
\ir prepared/material-readiness-serving-layer.sql
\ir prepared/independent-material-report-contract-candidate.sql
CREATE TABLE public.mr_stub_backup AS SELECT * FROM periodic_private.v_independent_stage_material_evidence;
DO $contract$
DECLARE j jsonb; p jsonb; c jsonb; r jsonb; rid bigint; n int;
BEGIN
 -- 0. before the first assessment nothing is presented as evidence
 j:=app_private.material_readiness_serving_v1(true);
 ASSERT j->>'state'='NOT_ESTABLISHED' AND j->>'evidence_current'='false' AND j->>'identity_reconciled'='false' AND j->'rows' IS NULL;
 -- 1. initial refresh through the scheduler entry point
 r:=app_private.material_readiness_tick(false);
 ASSERT r->>'outcome'='SUCCESS', r::text;
 j:=app_private.material_readiness_serving_v1(true); p:=app_private.material_readiness_serving_v1(false);
 ASSERT j->>'identity_reconciled'='true' AND j->>'active_batches'='8' AND jsonb_array_length(j->'rows')=8 AND j->>'evidence_current'='true';
 ASSERT j->>'state'='PLANNING_EVIDENCE_ONLY' AND j->'physical_shortage_count'='null'::jsonb AND j->'work_stoppage_count'='null'::jsonb AND j->'ready_batch_count'='null'::jsonb;
 ASSERT j->'stages'=p->'stages' AND j->'rm_status_counts'=p->'rm_status_counts' AND j->'pm_status_counts'=p->'pm_status_counts';
 ASSERT p->'rows'='null'::jsonb AND p->>'rows_included'='false' AND jsonb_array_length(p->'missing_basis')=2;
 ASSERT (SELECT sum((x->>'batches')::int) FROM jsonb_array_elements(j->'rm_status_counts') x)=8;
 ASSERT (SELECT sum((x->>'batches')::int) FROM jsonb_array_elements(j->'pm_status_counts') x)=8;
 ASSERT (SELECT sum((x->>'missing_either_basis')::int) FROM jsonb_array_elements(j->'stages') x)=2;
 ASSERT EXISTS (SELECT 1 FROM jsonb_array_elements(j->'rows') x WHERE x->>'batch_number'='NOT_DEMAND' AND x->>'missing_rm_basis'='true');
 ASSERT j#>>'{freshness,freshness_state}'='CURRENT' AND j#>>'{freshness,last_success_at}' IS NOT NULL AND j#>>'{freshness,source_fingerprint,pipeline}' IS NOT NULL;
 -- 2. exact parity: serving rows equal the canonical view on every served column, both directions
 ASSERT NOT EXISTS (SELECT 1 FROM (
  (SELECT product_id,batch_number,primary_state,rm_planning_status,pm_planning_status,rm_evidence_status,pm_evidence_status,mandatory_bom_lines,recorded_bom_outstanding_lines,rm_issue_review_lines,outstanding_book_deficit_lines,unresolved_outstanding_lines,pm_mandatory_lines,pm_book_evidence_gaps,pm_gross_book_deficit_lines,pm_gross_population_contention_lines,pm_approx_groups,pm_issue_unit_gaps,intermediate_storage,packing_observed,rm_book_as_of,pm_book_as_of,confirmed_physical_shortage,confirmed_work_stoppage FROM periodic_private.v_independent_stage_material_evidence
   EXCEPT ALL SELECT product_id,batch_number,primary_state,rm_planning_status,pm_planning_status,rm_evidence_status,pm_evidence_status,mandatory_bom_lines,recorded_bom_outstanding_lines,rm_issue_review_lines,outstanding_book_deficit_lines,unresolved_outstanding_lines,pm_mandatory_lines,pm_book_evidence_gaps,pm_gross_book_deficit_lines,pm_gross_population_contention_lines,pm_approx_groups,pm_issue_unit_gaps,intermediate_storage,packing_observed,rm_book_as_of,pm_book_as_of,confirmed_physical_shortage,confirmed_work_stoppage FROM app_private.material_readiness_current)
  UNION ALL
  (SELECT product_id,batch_number,primary_state,rm_planning_status,pm_planning_status,rm_evidence_status,pm_evidence_status,mandatory_bom_lines,recorded_bom_outstanding_lines,rm_issue_review_lines,outstanding_book_deficit_lines,unresolved_outstanding_lines,pm_mandatory_lines,pm_book_evidence_gaps,pm_gross_book_deficit_lines,pm_gross_population_contention_lines,pm_approx_groups,pm_issue_unit_gaps,intermediate_storage,packing_observed,rm_book_as_of,pm_book_as_of,confirmed_physical_shortage,confirmed_work_stoppage FROM app_private.material_readiness_current
   EXCEPT ALL SELECT product_id,batch_number,primary_state,rm_planning_status,pm_planning_status,rm_evidence_status,pm_evidence_status,mandatory_bom_lines,recorded_bom_outstanding_lines,rm_issue_review_lines,outstanding_book_deficit_lines,unresolved_outstanding_lines,pm_mandatory_lines,pm_book_evidence_gaps,pm_gross_book_deficit_lines,pm_gross_population_contention_lines,pm_approx_groups,pm_issue_unit_gaps,intermediate_storage,packing_observed,rm_book_as_of,pm_book_as_of,confirmed_physical_shortage,confirmed_work_stoppage FROM periodic_private.v_independent_stage_material_evidence)) d);
 ASSERT (SELECT count(*) FROM app_private.material_readiness_current)=8;
 -- aggregate parity with an independent aggregation straight from the view
 ASSERT (SELECT jsonb_object_agg(ps,cnt) FROM (SELECT x->>'primary_state' ps,(x->>'batches')::int cnt FROM jsonb_array_elements(j->'stages') x) q)
      =(SELECT jsonb_object_agg(ps,cnt) FROM (SELECT e.primary_state ps,count(*)::int cnt FROM periodic_private.v_independent_stage_material_evidence e GROUP BY 1) q);
 -- 3. repeated refresh: atomic replacement, no row growth, previous run replaced
 SELECT run_id INTO rid FROM app_private.material_readiness_control;
 FOR n IN 1..5 LOOP r:=app_private.refresh_material_readiness_current('REPEAT'); ASSERT r->>'outcome'='SUCCESS'; END LOOP;
 ASSERT (SELECT count(*) FROM app_private.material_readiness_current)=8 AND (SELECT run_id FROM app_private.material_readiness_control)=rid+5;
 ASSERT (SELECT count(DISTINCT run_id) FROM app_private.material_readiness_current)=1;
 -- 4. failed refreshes preserve the previous assessment and are never shown as current
 INSERT INTO periodic_private.v_independent_stage_material_evidence SELECT * FROM periodic_private.v_independent_stage_material_evidence WHERE batch_number='A';
 r:=app_private.refresh_material_readiness_current('DUPLICATE_KEY_TEST');
 ASSERT r->>'outcome'='FAILED', r::text;
 ASSERT (SELECT count(*) FROM app_private.material_readiness_current)=8 AND (SELECT run_id FROM app_private.material_readiness_control)=rid+5;
 j:=app_private.material_readiness_serving_v1(true);
 ASSERT j->>'state'='STALE_REFRESH_FAILED' AND j->>'evidence_current'='false' AND jsonb_array_length(j->'rows')=8 AND j#>>'{freshness,consecutive_failures}'='1';
 DELETE FROM periodic_private.v_independent_stage_material_evidence; INSERT INTO periodic_private.v_independent_stage_material_evidence SELECT * FROM public.mr_stub_backup;
 -- unsupported claims and identity conflicts also fail closed
 UPDATE periodic_private.v_independent_stage_material_evidence SET confirmed_physical_shortage=true WHERE batch_number='A';
 r:=app_private.refresh_material_readiness_current('CLAIM_TEST'); ASSERT r->>'outcome'='FAILED' AND r->>'error' LIKE '%unsupported_claims=1%', r::text;
 DELETE FROM periodic_private.v_independent_stage_material_evidence; INSERT INTO periodic_private.v_independent_stage_material_evidence SELECT * FROM public.mr_stub_backup;
 DELETE FROM periodic_private.v_independent_stage_material_evidence WHERE batch_number='A';
 r:=app_private.refresh_material_readiness_current('MISSING_ROW_TEST'); ASSERT r->>'outcome'='FAILED' AND r->>'error' LIKE '%mismatched=1%', r::text;
 DELETE FROM periodic_private.v_independent_stage_material_evidence; INSERT INTO periodic_private.v_independent_stage_material_evidence SELECT * FROM public.mr_stub_backup;
 ASSERT (SELECT count(*) FROM app_private.material_readiness_current)=8 AND (SELECT run_id FROM app_private.material_readiness_control)=rid+5;
 -- 5. retry: not inside 15 minutes, retried afterwards
 r:=app_private.material_readiness_tick(false); ASSERT r->>'outcome'='IDLE', r::text;
 UPDATE app_private.material_readiness_control SET last_attempt_at=now()-interval '20 minutes';
 r:=app_private.material_readiness_tick(false); ASSERT r->>'outcome'='SUCCESS', r::text;
 ASSERT app_private.material_readiness_serving_v1(false)->>'state'='PLANNING_EVIDENCE_ONLY' AND (SELECT consecutive_failures FROM app_private.material_readiness_control)=0;
 -- 6. staleness: age and assessment date
 UPDATE app_private.material_readiness_control SET last_success_at=now()-interval '27 hours';
 ASSERT app_private.material_readiness_serving_v1(false)->>'state'='STALE_AGE' AND app_private.material_readiness_serving_v1(false)->>'evidence_current'='false';
 UPDATE app_private.material_readiness_control SET last_success_at=now(),assessment_date=assessment_date-1;
 ASSERT app_private.material_readiness_serving_v1(false)->>'state'='STALE_DATE';
 UPDATE app_private.material_readiness_control SET assessment_date=(now() AT TIME ZONE 'Asia/Kolkata')::date;
 ASSERT app_private.material_readiness_serving_v1(false)->>'state'='PLANNING_EVIDENCE_ONLY';
 -- 7. changed production stage and changed stock are detected; refresh is throttled, then follows the change
 r:=app_private.material_readiness_tick(true); ASSERT r->>'outcome'='NO_CHANGE', r::text;
 UPDATE public.v_batch_canonical_in_process_keyed SET primary_state='BOTTLED' WHERE batch_number='A' AND primary_state<>'BOTTLED';
 UPDATE periodic_private.v_independent_stage_material_evidence SET primary_state='BOTTLED' WHERE batch_number='A';
 r:=app_private.material_readiness_tick(true); ASSERT r->>'outcome'='SOURCE_CHANGED_THROTTLED', r::text;
 ASSERT app_private.material_readiness_serving_v1(false)->>'state'='STALE_SOURCE_CHANGED' AND app_private.material_readiness_serving_v1(false)->>'evidence_current'='false';
 UPDATE app_private.material_readiness_control SET last_attempt_at=now()-interval '40 minutes';
 r:=app_private.material_readiness_tick(true); ASSERT r->>'outcome'='SUCCESS', r::text;
 ASSERT app_private.material_readiness_serving_v1(false)->>'state'='PLANNING_EVIDENCE_ONLY';
 ASSERT (SELECT primary_state FROM app_private.material_readiness_current WHERE batch_number='A' LIMIT 1)='BOTTLED';
 UPDATE public.v_batch_canonical_in_process_keyed SET primary_state=(SELECT primary_state FROM public.mr_stub_backup WHERE batch_number='A' LIMIT 1) WHERE batch_number='A';
 UPDATE periodic_private.v_independent_stage_material_evidence SET primary_state=(SELECT primary_state FROM public.mr_stub_backup WHERE batch_number='A' LIMIT 1) WHERE batch_number='A';
 UPDATE public.v_stock_current_by_item SET qty_value=qty_value+1 WHERE code='A';
 UPDATE app_private.material_readiness_control SET last_attempt_at=now()-interval '40 minutes';
 r:=app_private.material_readiness_tick(true); ASSERT r->>'outcome'='SUCCESS' AND (SELECT source_changed_at FROM app_private.material_readiness_control) IS NULL, r::text;
 -- 8. unauthorised direct access
 ASSERT NOT has_function_privilege('authenticated','app_private.material_readiness_serving_v1(boolean)','EXECUTE');
 ASSERT NOT has_function_privilege('anon','app_private.material_readiness_serving_v1(boolean)','EXECUTE');
 ASSERT NOT has_function_privilege('authenticated','app_private.refresh_material_readiness_current(text)','EXECUTE');
 ASSERT NOT has_function_privilege('authenticated','app_private.material_readiness_tick(boolean)','EXECUTE');
 ASSERT NOT has_table_privilege('authenticated','app_private.material_readiness_current','SELECT');
 ASSERT NOT has_table_privilege('anon','app_private.material_readiness_control','SELECT');
 c:=periodic_private.constraints_v1(date_trunc('month',current_date)::date);
 ASSERT c->'rows' @> '[{"kind":"RM","material_id":31,"assessment":"BOOK_STOCK_DEFICIT","shortage":7}]';
 ASSERT c->'rows' @> '[{"kind":"PM","material_id":11,"assessment":"RESERVATION_CONSTRAINT","shortage":10}]';
 ASSERT NOT EXISTS(SELECT 1 FROM jsonb_array_elements(c->'rows') x WHERE x->>'assessment'='PHYSICAL_SHORTAGE');
 UPDATE public.rm_reservation_snapshot_current_month SET primary_state='MIXED' WHERE rm_stock_item_id=31;
 c:=periodic_private.constraints_v1(date_trunc('month',current_date)::date);
 ASSERT c->'rows' @> '[{"kind":"RM","material_id":31,"assessment":"REVIEW","shortage":null}]';
 UPDATE public.rm_reservation_snapshot_current_month SET primary_state='WIP' WHERE rm_stock_item_id=31;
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
 ASSERT j#>>'{freshness,freshness_state}'='CURRENT' AND j->>'evidence_current'='true';
 PERFORM set_config('test.actor','00000000-0000-0000-0000-000000000001',true);
 j:=public.ei_material_readiness_status_v1(); ASSERT j->>'freshness_state'='CURRENT';
 j:=public.ei_material_readiness_request_refresh_v1('acceptance'); ASSERT j->>'request_state'='QUEUED_FOR_NEXT_MINUTE_TICK';
 PERFORM set_config('test.ops','no',true);
 BEGIN PERFORM public.ei_material_readiness_request_refresh_v1('x'); ASSERT false; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.ei_material_readiness_status_v1(); ASSERT false; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 d:=public.ei_periodic_report_document_v1('daily','2026-12-14');
 ASSERT d#>>'{sections,material_shortages,status}'='WITHHELD';
 ASSERT d#>'{sections,material_shortages,data}'='null'::jsonb;
 PERFORM set_config('test.ops','yes',true);
END $rpc$;
RESET ROLE;
-- manual request is executed by the scheduler tick, rate limited, and cannot be forged by unauthorised callers
DO $manual2$ DECLARE r jsonb; BEGIN
 UPDATE app_private.material_readiness_control SET refresh_requested_at=now(),last_attempt_at=now()-interval '2 minutes' WHERE singleton;
 r:=app_private.material_readiness_tick(false); ASSERT r->>'outcome'='SUCCESS', r::text;
 ASSERT (SELECT last_success_reason FROM app_private.material_readiness_control)='MANUAL_REQUEST';
 r:=app_private.material_readiness_tick(false); ASSERT r->>'outcome'='IDLE', r::text;
END $manual2$;
SELECT 'INDEPENDENT_MATERIAL_REPORT_CONTRACT_PASS' AS acceptance;
