\set ON_ERROR_STOP on
-- Disposable fixture transaction only; included inside the bank-close acceptance transaction.
CREATE TABLE public.products(id bigint PRIMARY KEY,item text);
INSERT INTO public.products VALUES(22,'Fixture WIP'),(23,'Fixture bulk'),(29,'Fixture bottled'),(31,'Late bulk');
\ir ../../supabase/migrations/20261218140000_ei_departmental_manufacturing_statement.sql
SAVEPOINT dept_fixture_data; -- fixture rows must not leak into the current-observation assertions that follow
-- Historical October close fixtures: draft run 170, then approved run 171 later.
CREATE OR REPLACE FUNCTION app_private.ei_production_bulk_rate(v_run bigint)
 RETURNS TABLE(product_id bigint,base_uom text,per_base numeric) LANGUAGE sql STABLE AS $$
 SELECT 23::bigint,'Kg'::text,5::numeric WHERE v_run IN (160,161,170,171)
 UNION ALL SELECT 31::bigint,'Kg'::text,1::numeric WHERE v_run IN (170,171) $$;
INSERT INTO costing.v_costing_period_run_status(period_start,latest_success_run_id,approved_run_id) VALUES('2026-10-01',170,NULL),('2026-09-01',172,NULL);
INSERT INTO costing.costing_refresh_run VALUES(170,'2026-10-01','2026-10-31','SUCCESS','SUCCESS'),(171,'2026-10-01','2026-10-31','SUCCESS','SUCCESS'),(172,'2026-09-01','2026-09-30','SUCCESS','SUCCESS');
INSERT INTO costing.sku_material_cost_snapshot VALUES(22,'Kg',2,'READY',0,0,170),(23,'Kg',2,'READY',0,0,170),(31,'Kg',2,'READY',0,0,170),
 (22,'Kg',2.5,'READY',0,0,172),(23,'Kg',2,'READY',0,0,172);
INSERT INTO costing.sku_internal_loaded_cost_snapshot VALUES(29,130,3,'READY',170,100,'mL'),(29,131,9,'READY',170,50,'mL');
-- Ledger: key 23/X +5 in October; +2 posted after cutoff (business date October) => balances differ => not established line.
INSERT INTO public.fg_bulk_stock_ledger VALUES(23,'OCT','5','2026-10-20','2026-10-20'),(31,'LATE',4,'2026-10-30','2026-11-03'),
 (31,'NEG',-2,'2026-10-12','2026-10-12'),(23,'NOID',3,'2026-10-12','2026-10-12');
INSERT INTO app_private.ei_production_bmr_identity VALUES(23,'OCT',2001,1),(31,'LATE',2002,1),(31,'NEG',2003,1);
INSERT INTO public.daily_work_log VALUES(10,'PB',date '2026-10-10');
INSERT INTO public.packaging_events VALUES(10,10,'PACK','2026-10-10'),(11,10,'PACK','2026-10-11');
INSERT INTO public.event_skus VALUES(10,130,6),(10,131,4),(11,130,-1);
INSERT INTO public.product_skus VALUES(131,29,50,'mL');
INSERT INTO app_private.ei_production_bmr_identity VALUES(29,'PB',2004,1);
-- September: a prospective-style capture row with WIP evidence.
INSERT INTO periodic_private.wip_close(period_end,cutoff,source_revision,inputs,expected,bank_meta)
VALUES('2026-09-30','2026-10-01 00:00+05:30','CAPTURE:fixture','[]','[{"stage":"WIP","expected_rows":1}]',
 jsonb_build_object('raw_capture',jsonb_build_object('rows',jsonb_build_array(
  jsonb_build_object('stage','WIP','product_id',22,'product_name','Fixture WIP','bmr_id',1001,'batch_number','A','identity_matches',1,
   'quantity_uom','Kg','full_batch_reference_qty',10,'quantity_evidence','FULL_BATCH_REFERENCE_ONLY'),
  jsonb_build_object('stage','WIP','product_id',23,'product_name','Fixture bulk','bmr_id',1002,'batch_number','Z','identity_matches',1,
   'quantity_uom','Kg','full_batch_reference_qty',3,'quantity_evidence','RESIDUAL_STAGE_ALLOCATION_REQUIRED')))));
DO $dept$
DECLARE j jsonb; r jsonb;
BEGIN
 -- Not closed: no stage established, nothing returned (render keeps the legacy 55000).
 ASSERT periodic_private.departmental_statement('2026-12-31','["FG_BULK"]') IS NULL OR statement_timestamp()>='2027-01-01';
 -- October, all stages, draft run.
 j:=periodic_private.departmental_statement('2026-10-31',NULL);
 ASSERT j->>'contract'='DEPARTMENTAL_MANUFACTURING_STATEMENT_V1' AND j->>'bank_issue_allowed'='false';
 ASSERT j->'bank_total' IS NULL AND j->>'totals_complete'='false' AND j->'statement_total'='null'::jsonb;
 ASSERT j#>>'{stage_status,WIP,status}'='NOT_ESTABLISHED' AND j#>>'{stage_status,WIP,reason}'='NO_MONTH_END_CAPTURE';
 ASSERT j#>>'{stage_status,FG_BULK,status}'='AVAILABLE' AND j#>>'{stage_status,BOTTLED,status}'='AVAILABLE';
 ASSERT j#>>'{valuation,basis}'='DRAFT_RUN' AND (j#>>'{valuation,rate_run_id}')::int=170;
 ASSERT NOT EXISTS(SELECT 1 FROM jsonb_array_elements(j->'rows') x WHERE x->>'stage'='WIP');
 -- Recorded balance valued at the draft run rate.
 r:=(SELECT x FROM jsonb_array_elements(j->'rows') x WHERE x->>'row_key'='FG_BULK:23:OCT');
 ASSERT (r->>'quantity')::numeric=5 AND (r->>'rate')::numeric=5 AND (r->>'value_exact')::numeric=25 AND r->>'rate_basis'='DRAFT_RUN:170';
 -- Late-posted evidence and missing identity are shown unvalued with reasons, never zero.
 r:=(SELECT x FROM jsonb_array_elements(j->'rows') x WHERE x->>'row_key'='FG_BULK:31:LATE');
 ASSERT r->'quantity'='null'::jsonb AND r->'value_exact'='null'::jsonb AND r->>'unvalued_reason'='RECORDED_AND_BUSINESS_DATE_BALANCE_DIFFER';
 r:=(SELECT x FROM jsonb_array_elements(j->'rows') x WHERE x->>'row_key'='FG_BULK:23:NOID');
 ASSERT r->'value_exact'='null'::jsonb AND r->>'unvalued_reason'='BATCH_IDENTITY_NOT_ESTABLISHED';
 -- Negative recorded key excluded and counted, not displayed as zero.
 ASSERT NOT EXISTS(SELECT 1 FROM jsonb_array_elements(j->'rows') x WHERE x->>'row_key'='FG_BULK:31:NEG');
 ASSERT j->'stage_notes' @> '[{"stage":"FG_BULK","negative_recorded_keys":1}]';
 -- Bottled: pack-size matched rate only; unmatched SKU key unvalued.
 r:=(SELECT x FROM jsonb_array_elements(j->'rows') x WHERE x->>'row_key'='BOTTLED:29:PB:130');
 ASSERT (SELECT count(*) FROM jsonb_array_elements(j->'rows') x WHERE x->>'stage'='BOTTLED')=2;
 ASSERT (SELECT (x->>'quantity')::numeric FROM jsonb_array_elements(j->'rows') x WHERE x->>'row_key'='BOTTLED:29:PB:130')=5;
 ASSERT (SELECT (x->>'value_exact')::numeric FROM jsonb_array_elements(j->'rows') x WHERE x->>'row_key'='BOTTLED:29:PB:130')=15;
 -- An independently selectable available stage still totals when its own lines are all valued.
 j:=periodic_private.departmental_statement('2026-10-31','["BOTTLED"]');
 ASSERT j->'selected_stages'='["BOTTLED"]'::jsonb AND j->'excluded_stages'='["WIP","FG_BULK"]'::jsonb;
 ASSERT j->>'totals_complete'='true' AND (j->>'statement_total')::numeric=51;
 -- Approved run takes priority for the same cutoff.
 UPDATE costing.v_costing_period_run_status SET approved_run_id=171,approved_at=now(),approved_run_valuation_date='2026-10-31',official_valuation_date='2026-10-31' WHERE period_start='2026-10-01';
 j:=periodic_private.departmental_statement('2026-10-31','["FG_BULK"]');
 ASSERT j#>>'{valuation,basis}'='APPROVED_RUN' AND (j#>>'{valuation,rate_run_id}')::int=171;
 -- September: WIP only from capture, full batch quantity, standard batch cost, residual-allocation rows unvalued.
 j:=periodic_private.departmental_statement('2026-09-30','["WIP"]');
 ASSERT j#>>'{stage_status,WIP,status}'='AVAILABLE' AND j->>'totals_complete'='false';
 ASSERT (SELECT (x->>'value_exact')::numeric FROM jsonb_array_elements(j->'rows') x WHERE x->>'row_key'='WIP:22:A')=25;
 ASSERT (SELECT x->>'rate_basis' FROM jsonb_array_elements(j->'rows') x WHERE x->>'row_key'='WIP:22:A')='DRAFT_RUN:172:STANDARD_BATCH_COST';
 ASSERT (SELECT x->>'unvalued_reason' FROM jsonb_array_elements(j->'rows') x WHERE x->>'row_key'='WIP:23:Z')='RESIDUAL_STAGE_ALLOCATION_REQUIRED';
 ASSERT j#>>'{valuation,footer}' LIKE '%standard batch cost%not deducted%';
 -- No stage established: NULL.
 ASSERT periodic_private.departmental_statement('2026-08-31','["WIP"]') IS NULL;
 -- Scheduled wrapper is inert outside the first prospective period and not API-callable.
 ASSERT periodic_private.scheduled_month_end_capture() IN ('NOT_MONTH_END','BEFORE_FIRST_PROSPECTIVE_PERIOD');
 ASSERT NOT has_function_privilege('authenticated','periodic_private.departmental_statement(date,jsonb)','EXECUTE');
 ASSERT NOT has_function_privilege('authenticated','periodic_private.scheduled_month_end_capture()','EXECUTE');
END $dept$;
SET LOCAL ROLE authenticated;
DO $rpc$
DECLARE d jsonb;
BEGIN
 d:=public.ei_periodic_report_document_v1('wip','2026-10-31','["FG_BULK","BOTTLED"]');
 ASSERT d#>>'{sections,wip,status}'='AVAILABLE' AND d#>>'{sections,wip,data,contract}'='DEPARTMENTAL_MANUFACTURING_STATEMENT_V1';
 ASSERT d#>>'{sections,wip,data,bank_issue_allowed}'='false';
 BEGIN PERFORM public.ei_periodic_report_document_v1('wip','2026-08-31','["WIP"]'); RAISE EXCEPTION 'No evidence accepted';
 EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL; END;
 PERFORM set_config('test.ops','no',true);
 BEGIN PERFORM public.ei_periodic_report_document_v1('wip','2026-10-31','["BOTTLED"]'); RAISE EXCEPTION 'Restricted accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('test.ops','yes',true);
END $rpc$;
RESET ROLE;
ROLLBACK TO SAVEPOINT dept_fixture_data;
DO $$ BEGIN RAISE NOTICE 'DEPARTMENTAL_MANUFACTURING_STATEMENT PASS'; END $$;
