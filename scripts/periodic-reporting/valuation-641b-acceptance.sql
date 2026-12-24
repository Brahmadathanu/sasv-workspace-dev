-- Issue #641 owner follow-up: departmental valuation classes, stage-aware RM priority, raw unmapped sales. Disposable fixture transaction only.
-- Source stubs (columns the production objects expose and the new functions read). Everything is rolled back or restored below.
ALTER TABLE costing.sku_internal_loaded_cost_snapshot ADD COLUMN allocation_resolution_status text;
CREATE TABLE costing.product_rm_material_cost_line_snapshot(refresh_run_id bigint,product_id bigint,selected_rate numeric,rate_resolution_status text,rate_warning_code text,approval_block_flag boolean DEFAULT false);
CREATE TABLE costing.sku_rm_material_cost_line_snapshot(refresh_run_id bigint,sku_id bigint,selected_rate numeric,rate_resolution_status text,rate_warning_code text,approval_block_flag boolean DEFAULT false);
CREATE TABLE costing.sku_pm_material_cost_line_snapshot(refresh_run_id bigint,sku_id bigint,selected_rate numeric,rate_resolution_status text,rate_warning_code text,approval_block_flag boolean DEFAULT false,required_missing_rate_block_flag boolean DEFAULT false);
CREATE TABLE public.inv_uom(id bigint PRIMARY KEY,code text);
CREATE TABLE public.v_stock_items_with_semiflag(stock_item_id bigint,default_uom_id bigint,is_semiprocess boolean);
CREATE TABLE public.v_mrp_rm_by_batch(product_id bigint,batch_number text,rm_stock_item_id bigint,rm_name text,rm_uom text,planned_rm_qty numeric,issued_rm_qty numeric,allocation_approx boolean,has_unassigned_issues boolean,is_optional_rm boolean,rm_procurement_mode text);
CREATE TABLE public.godowns(id bigint);
CREATE TABLE public.sku_aliases(alias_text text,sku_id bigint);
CREATE TABLE public.godown_aliases(alias_text text,godown_id bigint);
CREATE TABLE public.tally_sales_vreg_snapshot(voucher_date date,godown_label text,tally_item_name text,billed_amount_value numeric);
CREATE FUNCTION public.normalize_key(t text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT lower(btrim(t)) $$;
\ir prepared/valuation-641b-functions.sql
\ir prepared/valuation-641b-priority-single-pass.sql
ALTER TABLE public.products ADD COLUMN uom_base text;
\ir prepared/valuation-641c-uom-pack.sql
\ir prepared/valuation-641d-report-period-unmapped.sql
DO $d$ BEGIN
 ASSERT position('report_period_raw_unmapped' in pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure))>0;
 ASSERT position('raw_unmapped'',periodic_private.sales_raw_unmapped(date_trunc(' in pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure))>0, 'month-to-date field kept';
END $d$;
\ir prepared/valuation-641d-report-period-unmapped.sql
DO $d2$ BEGIN ASSERT (SELECT count(*) FROM regexp_matches(pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure),'report_period_raw_unmapped','g'))=1, 'idempotent'; END $d2$;
-- Statement fixture: August 2026, draft run 180 (rolled back below so the signed-HTTP fixture keeps its exact row counts).
SAVEPOINT data641b;
CREATE OR REPLACE FUNCTION app_private.ei_production_bulk_rate(v_run bigint)
 RETURNS TABLE(product_id bigint,base_uom text,per_base numeric) LANGUAGE sql STABLE AS $$
 SELECT 23::bigint,'Kg'::text,5::numeric WHERE v_run IN (160,161,170,171)
 UNION ALL SELECT 31::bigint,'Kg'::text,1::numeric WHERE v_run IN (170,171)
 UNION ALL SELECT p::bigint,'Kg'::text,1::numeric FROM unnest(ARRAY[41,42,43,44,48]) p WHERE v_run=180 $$;
INSERT INTO public.products(id,item) VALUES(41,'Established bulk'),(42,'Provisional bulk'),(43,'Internal source bulk'),(44,'Missing rate bulk'),(45,'Component gap bulk'),(46,'No snapshot bulk'),(47,'Aug bottled'),(48,'Late bulk'),(49,'Transfer only');
UPDATE public.products SET uom_base='Kg' WHERE id IN (41,42,43,44,45,46,48);
INSERT INTO costing.v_costing_period_run_status(period_start,latest_success_run_id,approved_run_id) VALUES('2026-08-01',180,NULL);
INSERT INTO costing.costing_refresh_run VALUES(180,'2026-08-01','2026-08-31','SUCCESS','SUCCESS');
INSERT INTO costing.sku_material_cost_snapshot VALUES(41,'Kg',2,'READY',0,0,180),(42,'Kg',3,'REVIEW_REQUIRED',0,2,180),(43,'Kg',3,'REVIEW_REQUIRED',0,1,180),
 (44,NULL,NULL,'REVIEW_REQUIRED',0,1,180),(45,'Kg',3,'REVIEW_REQUIRED',0,1,180),(48,'Kg',2,'READY',0,0,180);
INSERT INTO costing.product_rm_material_cost_line_snapshot VALUES
 (180,42,1,'RESOLVED','STALE_PURCHASE_RATE',false),(180,42,1,'RESOLVED','MANUAL_RATE_USED',false),(180,42,1,'RESOLVED',NULL,false),
 (180,43,1,'RESOLVED','STALE_PURCHASE_RATE',false),(180,43,1,'REVIEW_REQUIRED','INTERNAL_SOURCE_REVIEW_REQUIRED',false),
 (180,44,NULL,'MISSING','MISSING_MATERIAL_RATE',false),(180,45,1,'RESOLVED','STOCK_VALUATION_FALLBACK',false);
INSERT INTO costing.sku_material_cost_snapshot VALUES(47,'Kg',2,'READY',0,0,180);
INSERT INTO costing.sku_internal_loaded_cost_snapshot(product_id,sku_id,manufacturing_cop_per_sku,manufacturing_cop_status,refresh_run_id,pack_size,pack_uom,allocation_resolution_status) VALUES
 (47,140,3,'REVIEW_REQUIRED',180,100,'mL','READY'),(47,141,2,'READY',180,50,'mL','READY'),(47,142,1,'REVIEW_REQUIRED',180,25,'mL','REVIEW_REQUIRED');
INSERT INTO costing.sku_rm_material_cost_line_snapshot VALUES(180,140,1,'RESOLVED','STOCK_VALUATION_FALLBACK',false),(180,142,1,'RESOLVED','STALE_PURCHASE_RATE',false);
INSERT INTO costing.sku_pm_material_cost_line_snapshot(refresh_run_id,sku_id,selected_rate,rate_resolution_status,rate_warning_code) VALUES(180,140,1,'RESOLVED','MANUAL_RATE_USED');
INSERT INTO public.fg_bulk_stock_ledger VALUES(41,'B','10','2026-08-10','2026-08-10'),(42,'B','4','2026-08-10','2026-08-10'),(43,'B','3','2026-08-10','2026-08-10'),(44,'B','2','2026-08-10','2026-08-10'),
 (45,'B','5','2026-08-10','2026-08-10'),(46,'B','6','2026-08-10','2026-08-10'),(48,'LATE',4,'2026-08-30','2026-09-03');
INSERT INTO app_private.ei_production_bmr_identity VALUES(41,'B',4101,1),(42,'B',4201,1),(43,'B',4301,1),(44,'B',4401,1),(45,'B',4501,1),(46,'B',4601,1),(48,'LATE',4801,1),(47,'QB',4701,1),(49,'NB',4901,1);
INSERT INTO public.daily_work_log VALUES(20,'QB','2026-08-10'),(21,'NB','2026-08-11');
INSERT INTO public.event_type_lkp VALUES('XFER',true,-1);
INSERT INTO public.packaging_events VALUES(20,20,'PACK','2026-08-10'),(21,20,'PACK','2026-08-10'),(22,20,'PACK','2026-08-10'),(23,21,'XFER','2026-08-11');
INSERT INTO public.event_skus VALUES(20,140,6),(21,141,4),(22,142,3),(23,143,5);
INSERT INTO public.product_skus VALUES(140,47,100,'mL'),(141,47,50,'mL'),(142,47,25,'mL'),(143,49,10,'g');
DO $v$
DECLARE j jsonb; r jsonb; k text; t jsonb;
BEGIN
 j:=periodic_private.departmental_statement('2026-08-31','["FG_BULK","BOTTLED"]');
 FOR r IN SELECT x FROM jsonb_array_elements(j->'rows') x LOOP ASSERT r ? 'valuation_class', r::text; END LOOP;
 -- Established: bank-gate lines only, byte-identical value.
 r:=(SELECT x FROM jsonb_array_elements(j->'rows') x WHERE x->>'row_key'='FG_BULK:41:B');
 ASSERT r->>'valuation_class'='ESTABLISHED' AND (r->>'value_exact')::numeric=10 AND r->>'rate_basis'='DRAFT_RUN:180', r::text;
 r:=(SELECT x FROM jsonb_array_elements(j->'rows') x WHERE x->>'row_key'='BOTTLED:47:QB:141');
 ASSERT r->>'valuation_class'='ESTABLISHED' AND (r->>'value_exact')::numeric=8, r::text;
 -- Provisional: complete cost, reviewed warnings only; kept out of value_exact and separately valued.
 r:=(SELECT x FROM jsonb_array_elements(j->'rows') x WHERE x->>'row_key'='FG_BULK:42:B');
 ASSERT r->>'valuation_class'='PROVISIONAL' AND r->'value_exact'='null'::jsonb AND (r->>'value_provisional')::numeric=4 AND r->>'rate_basis'='DRAFT_RUN:180:PROVISIONAL'
   AND (r#>>'{provenance,stale_purchase_rate_lines}')::int=1 AND (r#>>'{provenance,manual_rate_lines}')::int=1, r::text;
 r:=(SELECT x FROM jsonb_array_elements(j->'rows') x WHERE x->>'row_key'='BOTTLED:47:QB:140');
 ASSERT r->>'valuation_class'='PROVISIONAL' AND (r->>'value_provisional')::numeric=18 AND r->'value_exact'='null'::jsonb AND r->>'uom'='PACK', r::text;
 -- Unavailable, each with its own specific reason: no partial cost, no substitution.
 ASSERT (SELECT x->>'valuation_reason' FROM jsonb_array_elements(j->'rows') x WHERE x->>'row_key'='FG_BULK:43:B')='INTERNAL_SOURCE_REVIEW_REQUIRED';
 ASSERT (SELECT x->>'valuation_reason' FROM jsonb_array_elements(j->'rows') x WHERE x->>'row_key'='FG_BULK:44:B')='RM_RATE_MISSING';
 ASSERT (SELECT x->>'valuation_reason' FROM jsonb_array_elements(j->'rows') x WHERE x->>'row_key'='FG_BULK:45:B')='BULK_COST_COMPONENT_INCOMPLETE';
 ASSERT (SELECT x->>'valuation_reason' FROM jsonb_array_elements(j->'rows') x WHERE x->>'row_key'='FG_BULK:46:B')='NO_COSTING_SNAPSHOT_FOR_PRODUCT';
 ASSERT (SELECT x->>'valuation_reason' FROM jsonb_array_elements(j->'rows') x WHERE x->>'row_key'='BOTTLED:47:QB:142')='SKU_ALLOCATION_REVIEW';
 ASSERT (SELECT x->'value_exact' FROM jsonb_array_elements(j->'rows') x WHERE x->>'row_key'='FG_BULK:46:B')='null'::jsonb;
 -- Historical balance discrepancy: unavailable with evidence of the late-entered movement; neither balance is chosen.
 r:=(SELECT x FROM jsonb_array_elements(j->'rows') x WHERE x->>'row_key'='FG_BULK:48:LATE');
 ASSERT r->>'valuation_class'='UNAVAILABLE' AND r->>'valuation_reason'='HISTORICAL_BALANCE_DISCREPANCY' AND (r#>>'{balance_evidence,late_entered_movements}')::int=1
   AND (r#>>'{balance_evidence,recorded_balance}') IS NULL AND (r#>>'{balance_evidence,business_date_balance}')::numeric=4, r::text;
 -- Excluded negative bottled key is diagnosed, not adjusted.
 t:=(SELECT n FROM jsonb_array_elements(j->'stage_notes') n WHERE n->>'stage'='BOTTLED');
 ASSERT t->'negative_keys'->0->'diagnosis'->>'cause'='TRANSFER_WITHOUT_PACKING_EVENT' AND t->>'negative_recorded_keys'='1', t::text;
 -- Separate subtotals and explicit incomplete totals.
 t:=j->'valuation_totals';
 ASSERT (t->>'established_total')::numeric=18 AND (t->>'provisional_total')::numeric=22 AND (t->>'unavailable_lines')::int=6 AND (t->>'excluded_exception_keys')::int=1
   AND t->>'total_state'='INCOMPLETE' AND t->'established_and_provisional_total'='null'::jsonb AND t->>'wip_estimate_included'='false', t::text;
 ASSERT j->>'totals_complete'='false' AND j->'statement_total'='null'::jsonb;
 ASSERT (j#>>'{stage_status,FG_BULK,established_subtotal}')::numeric=10 AND (j#>>'{stage_status,FG_BULK,provisional_subtotal}')::numeric=4
   AND (j#>>'{stage_status,BOTTLED,provisional_subtotal}')::numeric=18 AND (j#>>'{stage_status,FG_BULK,unavailable_lines}')::int=5;
 ASSERT j#>>'{valuation,footer}' LIKE '%Provisional lines%';
 -- Rows count is unchanged by the classification (it only annotates).
 ASSERT jsonb_array_length(j->'rows')=(SELECT count(*) FROM jsonb_array_elements(j->'rows') x WHERE x ? 'valuation_class');
 -- A fully valued month reports a complete established total and the explicit combined total.
 t:=periodic_private.dept_valuation_overlay('2026-08-31','2026-09-01 00:00+05:30',NULL,jsonb_build_object('rows',jsonb_build_array(
   jsonb_build_object('stage','FG_BULK','product_id',41,'sku_id',NULL,'row_key','x','quantity',1,'value_exact',7)),
   'stage_status',jsonb_build_object('FG_BULK',jsonb_build_object('status','AVAILABLE','excluded_exception_keys',0)),'stage_notes','[]'::jsonb,'valuation',jsonb_build_object('basis','DRAFT_RUN','footer','F')))->'valuation_totals';
 ASSERT t->>'total_state'='COMPLETE_ESTABLISHED' AND (t->>'established_and_provisional_total')::numeric=7, t::text;
 -- The bank gate is untouched: provisional lines are never bank rates.
 ASSERT NOT EXISTS(SELECT 1 FROM periodic_private.bank_rate_candidates(180) c WHERE c.product_id IN (42,43,44,45,46,140) OR c.sku_id IN (140,142));
END $v$;
-- WP-02: RM priority from canonical book evidence (stage-aware, reconciled to the stock-record exceptions).
DO $p$
DECLARE pr jsonb; derived int; canon int;
BEGIN
 pr:=periodic_private.rm_material_priority(true);
 ASSERT pr->>'contract'='RM_MATERIAL_PRIORITY_V1' AND pr#>>'{packing_material,state}'='NOT_ESTABLISHED', pr::text;
 SELECT count(DISTINCT (product_id,batch_number)) FILTER(WHERE stock_rows IS NULL OR stock_rows<>1 OR book_qty IS NULL OR book_qty<0) INTO derived FROM periodic_private.rm_priority_lines();
 SELECT count(*) INTO canon FROM app_private.material_readiness_current WHERE rm_evidence_status='BOOK_EVIDENCE_EXCEPTION';
 ASSERT (pr->>'state'='ESTABLISHED')=(derived=canon) AND (pr#>>'{reconciliation,reconciles}')::boolean=(derived=canon), pr::text;
END $p$;
SAVEPOINT prio641b;
INSERT INTO public.inv_uom VALUES(1,'Kg');
INSERT INTO public.v_stock_items_with_semiflag VALUES(901,1,false),(902,1,false),(903,1,false),(904,1,true);
DELETE FROM public.v_stock_current_by_item WHERE inv_stock_item_id IN (901,902,903,904);
INSERT INTO public.v_stock_current_by_item(source_kind,inv_stock_item_id,code,qty_value) VALUES('rm',901,'N',-2),('rm',902,'OK',100),('rm',903,'SM',3);
INSERT INTO public.v_batch_canonical_in_process_keyed(product_id,batch_number,primary_state) VALUES(500,'N1','NOT_INITIATED'),(500,'N2','NOT_INITIATED'),(501,'N3','NOT_INITIATED');
INSERT INTO public.v_mrp_rm_by_batch VALUES
 (500,'N1',901,'Neg item','Kg',5,0,false,false,false,'stock_required'),(500,'N2',901,'Neg item','Kg',5,0,false,false,false,'stock_required'),
 (500,'N2',904,'Sudhi item','Kg',1,0,false,false,false,'stock_required'),(501,'N3',902,'Fine item','Kg',10,0,false,false,false,'stock_required'),
 (501,'N3',903,'Short item','Kg',10,0,false,false,false,'stock_required'),(501,'N3',902,'Fine item','Kg',95,0,false,false,true,'in_house');
INSERT INTO app_private.material_readiness_current(product_id,batch_number,primary_state,rm_evidence_status,run_id) VALUES(500,'N1','NOT_INITIATED','BOOK_EVIDENCE_EXCEPTION',1),(500,'N2','NOT_INITIATED','BOOK_EVIDENCE_EXCEPTION',1);
DO $p2$
DECLARE pr jsonb; l int;
BEGIN
 pr:=periodic_private.rm_material_priority(true);
 SELECT count(*) INTO l FROM periodic_private.rm_priority_lines() WHERE batch_number IN ('N1','N2','N3');
 ASSERT l=5 AND pr->>'state'='ESTABLISHED' AND (pr#>>'{reconciliation,stock_record_exception_batches_derived}')::int=2, pr::text;
 ASSERT (SELECT count(DISTINCT (product_id,batch_number)) FROM periodic_private.rm_priority_lines() WHERE batch_number IN('N1','N2') AND (stock_rows IS NULL OR book_qty<0))=2, (SELECT jsonb_agg(to_jsonb(l)) FROM periodic_private.rm_priority_lines() l)::text;
 ASSERT (SELECT x->>'cause' FROM jsonb_array_elements(pr->'items') x WHERE x->>'rm_stock_item_id'='901')='STOCK_RECORD_EXCEPTION_NEGATIVE_BOOK_QUANTITY', pr::text;
 ASSERT (SELECT x->>'cause' FROM jsonb_array_elements(pr->'items') x WHERE x->>'rm_stock_item_id'='904')='STOCK_RECORD_EXCEPTION_NO_STOCK_ROW', pr::text;
 ASSERT (SELECT x->>'cause' FROM jsonb_array_elements(pr->'items') x WHERE x->>'rm_stock_item_id'='903')='RECORDED_QUANTITY_BELOW_REQUIREMENT', pr::text;
 ASSERT NOT EXISTS(SELECT 1 FROM jsonb_array_elements(pr->'items') x WHERE x->>'rm_stock_item_id'='902' AND x->>'cause' LIKE 'STOCK_RECORD%');
END $p2$;
ROLLBACK TO SAVEPOINT prio641b;
-- WP-03: raw sales not reaching the mapped sales, with financial significance.
SAVEPOINT sales641b;
INSERT INTO public.godowns VALUES(1);
INSERT INTO public.sku_aliases VALUES('Mapped Item',1);
INSERT INTO public.godown_aliases VALUES('MAIN',1);
INSERT INTO public.product_skus VALUES(1,1,1,'g');
INSERT INTO public.tally_sales_vreg_snapshot VALUES('2026-12-02','Main','Mapped Item',900),('2026-12-02','Main','Traded Soap 75 GM',60),('2026-12-03','Main','TRADED SOAP 75 GM',40),('2026-12-03','Elsewhere','Mapped Item',10);
DO $s$ DECLARE u jsonb; BEGIN
 u:=periodic_private.sales_raw_unmapped('2026-12-01','2026-12-18');
 ASSERT (u->>'raw_rows')::int=4 AND (u->>'unmapped_rows')::int=3 AND (u->>'unmapped_value')::numeric=110 AND (u->>'raw_value')::numeric=1010 AND (u->>'unmapped_value_share_pct')::numeric=10.89, u::text;
 ASSERT u#>>'{top_items,0,item}'='Traded Soap 75 GM' OR u#>>'{top_items,0,item}'='TRADED SOAP 75 GM', u::text;
 ASSERT u#>>'{causes,0,cause}'='SKU_ALIAS_MISSING' AND (u#>>'{causes,0,items}')::int=2 AND (u#>>'{causes,1,cause}')='GODOWN_ALIAS_MISSING', u::text;
END $s$;
ROLLBACK TO SAVEPOINT sales641b;
-- Final hardening: execute the exact candidate against disposable data.
SAVEPOINT final_hardening;
\ir ../../supabase/migrations/20261220054202_ei_periodic_final_departmental_hardening.sql
DO $hard$
DECLARE j jsonb; r jsonb; t jsonb;
BEGIN
 j:=periodic_private.departmental_statement('2026-08-31','["FG_BULK"]');
 r:=(SELECT x FROM jsonb_array_elements(j->'rows') x WHERE x->>'row_key'='FG_BULK:46:B');
 ASSERT r->>'uom'='Kg' AND r->>'valuation_class'='UNAVAILABLE' AND r->>'uom_source'='PRODUCT_BASE_UOM', r::text;
 UPDATE public.products SET uom_base='L' WHERE id IN (41,42);
 j:=periodic_private.departmental_statement('2026-08-31','["FG_BULK"]');
 ASSERT NOT EXISTS(SELECT 1 FROM jsonb_array_elements(j->'rows') x WHERE x->>'product_id' IN ('41','42') AND (x->>'uom' IS DISTINCT FROM 'L' OR x->>'value_exact' IS NOT NULL OR x->>'value_provisional' IS NOT NULL)), j::text;
 UPDATE public.products SET uom_base='Kg' WHERE id IN (41,42);
 INSERT INTO costing.costing_refresh_run VALUES(181,'2026-08-01','2026-08-30','SUCCESS','SUCCESS');
 UPDATE costing.v_costing_period_run_status SET latest_success_run_id=181 WHERE period_start='2026-08-01';
 j:=periodic_private.departmental_statement('2026-08-31','["FG_BULK"]');
 ASSERT j#>>'{valuation,rate_run_id}'='180', j::text;
 j:=periodic_private.departmental_statement('2026-09-30','["FG_BULK"]');
 r:=(SELECT x FROM jsonb_array_elements(j->'rows') x WHERE x->>'row_key'='FG_BULK:46:B');
 ASSERT r->>'uom'='Kg' AND r->>'value_exact' IS NULL, r::text;
 -- Corrupt or incomplete capture cannot establish WIP even if it contains rows.
 INSERT INTO periodic_private.wip_close(period_end,cutoff,source_revision,inputs,expected,bank_meta)
 VALUES('2026-08-31','2026-09-01 00:00+05:30','CAPTURE:invalid','[]','[{"stage":"WIP","expected_rows":1}]','{"raw_capture":{"rows":[]},"raw_capture_sha256":"invalid"}');
 j:=periodic_private.departmental_statement('2026-08-31','["WIP","FG_BULK"]');
 ASSERT j#>>'{stage_status,WIP,reason}'='MONTH_END_CAPTURE_INTEGRITY_FAILED', j::text;
 ASSERT periodic_private.departmental_statement('2026-08-31','["WIP"]') IS NULL;
 -- A correctly hashed WIP capture remains readable, without inventing any evidenced inventory value.
 UPDATE periodic_private.wip_close SET bank_meta=jsonb_build_object('raw_capture',raw,'raw_capture_sha256',encode(sha256(convert_to(raw::text,'UTF8')),'hex')),
  source_revision='CAPTURE:'||encode(sha256(convert_to(raw::text,'UTF8')),'hex')
 FROM (SELECT '{"observed_at":"2026-09-01T00:01:00+05:30","rows":[{"stage":"WIP","product_id":41,"product_name":"Fixture WIP","bmr_id":4101,"batch_number":"W","quantity_uom":"Kg","full_batch_reference_qty":10,"identity_matches":1,"quantity_evidence":"FULL_BATCH_REFERENCE_ONLY"}]}'::jsonb raw) q
 WHERE period_end='2026-08-31';
 j:=periodic_private.departmental_statement('2026-08-31','["WIP"]');
 ASSERT j#>>'{stage_status,WIP,status}'='AVAILABLE' AND jsonb_array_length(j->'rows')=1 AND j->>'statement_total' IS NULL AND j->>'capture_observed_at' IS NOT NULL, j::text;
 t:=periodic_private.dept_valuation_overlay('2026-08-31','2026-09-01 00:00+05:30',NULL,'{"rows":[],"stage_status":{"WIP":{"status":"AVAILABLE"}},"stage_notes":[],"valuation":{"footer":"F"}}')->'valuation_totals';
 ASSERT t->>'total_state'='INCOMPLETE' AND t->>'established_and_provisional_total' IS NULL, t::text;
 ASSERT NOT has_function_privilege('authenticated','periodic_private.departmental_statement(date,jsonb)','EXECUTE');
END $hard$;
-- Candidate statement and section parity against the same disposable cost/stock evidence.
CREATE SCHEMA IF NOT EXISTS cron;
CREATE TABLE IF NOT EXISTS cron.job(jobid bigint,jobname text,active boolean);
CREATE TABLE IF NOT EXISTS cron.job_run_details(runid bigint,jobid bigint,status text,start_time timestamptz,end_time timestamptz);
DO $roles641$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF; END $roles641$;
CREATE TEMP TABLE final_operational_baseline AS SELECT periodic_private.departmental_statement('2026-08-31','["FG_BULK","BOTTLED"]') AS d;
\ir prepared/final-operational-641-candidate.sql
\ir prepared/final-report-performance-641-candidate.sql
DO $op641$
DECLARE j jsonb; raw jsonb; dg text;
BEGIN
 j:=periodic_private.departmental_statement('2026-08-31','["FG_BULK","BOTTLED"]');
 ASSERT j-'capture_cutoff_review'=(SELECT d FROM final_operational_baseline), 'Historical statement changed';
 SELECT bank_meta->'raw_capture' INTO raw FROM periodic_private.wip_close WHERE period_end='2026-08-31';
 raw:=raw||'{"cutoff_review":{"basis":"OBSERVATION_NOT_HISTORICAL_REPLAY","affected_wip_keys":[{"product_id":41,"batch_number":"W"}]}}';
 dg:=encode(sha256(convert_to(raw::text,'UTF8')),'hex');
 UPDATE periodic_private.wip_close SET bank_meta=jsonb_build_object('raw_capture',raw,'raw_capture_sha256',dg),source_revision='CAPTURE:'||dg WHERE period_end='2026-08-31';
 j:=periodic_private.departmental_statement('2026-08-31','["WIP"]');
 ASSERT j#>>'{rows,0,unvalued_reason}'='POST_CUTOFF_ACTIVITY_REVIEW' AND j#>>'{rows,0,estimated_value}' IS NULL AND j#>>'{rows,0,quantity}' IS NULL AND j->>'statement_total' IS NULL,j::text;
END $op641$;
-- Final server correction #641: historical WIP lower bound, stage positions and reconciliation.
\ir final-server-641-acceptance.sql
\ir final-server-641-material-priority-acceptance.sql
\ir final-safety-wip-641-acceptance.sql
\ir ei-final-closure-evidence-641-acceptance.sql
ROLLBACK TO SAVEPOINT final_hardening;
ROLLBACK TO SAVEPOINT data641b;
-- Rollback and restoration (savepoint: the new state is restored afterwards).
CREATE TEMP TABLE rb641b_expected AS SELECT name,definition_md5 FROM app_private.material_readiness_rollback_defs WHERE name LIKE '%\_pre641b';
CREATE TEMP TABLE rb641b_new AS SELECT md5(pg_get_functiondef('periodic_private.departmental_statement(date,jsonb)'::regprocedure)) dept_md5,
 md5(pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure)) section_md5;
SAVEPOINT rb641b;
\ir prepared/valuation-641b-rollback-body.sql
DO $rb$ BEGIN
 ASSERT (SELECT count(*) FROM rb641b_expected)=2;
 ASSERT md5(pg_get_functiondef('periodic_private.departmental_statement(date,jsonb)'::regprocedure))=(SELECT definition_md5 FROM rb641b_expected WHERE name='departmental_statement_pre641b');
 ASSERT md5(pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure))=(SELECT definition_md5 FROM rb641b_expected WHERE name='section_v1_pre641b');
 ASSERT to_regprocedure('periodic_private.dept_valuation_overlay(date,timestamptz,bigint,jsonb)') IS NULL AND to_regprocedure('periodic_private.rm_material_priority(boolean)') IS NULL
   AND to_regprocedure('periodic_private.sales_raw_unmapped(date,date)') IS NULL AND to_regprocedure('periodic_private.dept_valuation_candidates(bigint)') IS NULL;
 ASSERT position('dept_valuation_overlay' in pg_get_functiondef('periodic_private.departmental_statement(date,jsonb)'::regprocedure))=0;
END $rb$;
ROLLBACK TO SAVEPOINT rb641b;
DO $rb$ BEGIN
 ASSERT md5(pg_get_functiondef('periodic_private.departmental_statement(date,jsonb)'::regprocedure))=(SELECT dept_md5 FROM rb641b_new);
 ASSERT md5(pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure))=(SELECT section_md5 FROM rb641b_new);
 ASSERT position('dept_valuation_overlay' in pg_get_functiondef('periodic_private.departmental_statement(date,jsonb)'::regprocedure))>0 AND position('rm_material_priority' in pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure))>0;
END $rb$;
SELECT 'VALUATION_641B_SERVER_PASS' AS acceptance;
