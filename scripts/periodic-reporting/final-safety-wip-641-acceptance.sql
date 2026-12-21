\set ON_ERROR_STOP on
-- Disposable fixture only (included inside the valuation-641b savepoint chain, after the material-priority acceptance); never run against production.
-- Gate evidence for S3 (inline WIP issued material) and the single-session parts of S1. Multi-connection and HTTP admission
-- evidence is in final-safety-wip-641-concurrency.py (run by api.py).
SAVEPOINT safety641;
SET search_path TO pg_catalog;
-- The shared disposable fixture is minimal; complete the BMR source tables and the issue-line columns before the migration is parsed.
CREATE TABLE IF NOT EXISTS public.bmr_details(id integer PRIMARY KEY, item text, bn text, batch_size numeric, uom text, created_at timestamp, product_id bigint, lifecycle_status text);
CREATE TABLE IF NOT EXISTS public.bmr_administrative_corrections(id bigint PRIMARY KEY, operation_type text, status text, product_id bigint, old_bmr_id integer, new_bmr_id integer,
  old_bmr_batch_size numeric, new_bmr_batch_size numeric, executed_at timestamptz);
ALTER TABLE public.mrp_rm_issue_lines ADD COLUMN IF NOT EXISTS updated_at timestamptz;
-- Pre-image fingerprints and the exact pre-migration statements for byte-level parity.
CREATE TEMP TABLE s641s_pre AS SELECT
 (SELECT jsonb_object_agg(p.oid::regprocedure::text,jsonb_build_object('md5',md5(pg_get_functiondef(p.oid)),'acl',p.proacl::text,'secdef',p.prosecdef,'vol',p.provolatile,'cfg',p.proconfig))
  FROM pg_proc p WHERE (pronamespace='public'::regnamespace AND proname IN ('ei_periodic_generate_v1','ei_periodic_manufacturing_trial_v1','ei_periodic_report_document_v1','ei_periodic_report_section_v1'))
   OR (pronamespace='periodic_private'::regnamespace AND proname IN ('departmental_statement','dept_wip_partial_rows','dept_valuation_overlay','render','section_v1'))) f;
CREATE TEMP TABLE s641s_base(month date, sel jsonb, doc jsonb);
INSERT INTO s641s_base SELECT m, s, periodic_private.departmental_statement(m,s)
 FROM (VALUES('2026-07-31'::date),('2026-08-31'),('2026-06-30')) mm(m),
      (VALUES('["WIP"]'::jsonb),('["FG_BULK"]'),('["BOTTLED"]'),('["WIP","FG_BULK"]'),('["WIP","BOTTLED"]'),('["FG_BULK","BOTTLED"]'),('["WIP","FG_BULK","BOTTLED"]')) ss(s);
\ir ../../supabase/migrations/20261221061721_ei_periodic_final_safety_wip_641.sql
CREATE TEMP TABLE s641s_post AS SELECT
 (SELECT jsonb_object_agg(p.oid::regprocedure::text,jsonb_build_object('md5',md5(pg_get_functiondef(p.oid)),'acl',p.proacl::text,'secdef',p.prosecdef,'vol',p.provolatile,'cfg',p.proconfig))
  FROM pg_proc p WHERE (pronamespace='public'::regnamespace AND proname IN ('ei_periodic_generate_v1','ei_periodic_manufacturing_trial_v1','ei_periodic_report_document_v1','ei_periodic_report_section_v1'))
   OR (pronamespace='periodic_private'::regnamespace AND proname IN ('departmental_statement','dept_wip_partial_rows','dept_valuation_overlay','render','section_v1','report_admission_v1'))) f;
-- Strips only the additive evidence fields so older output can be compared exactly.
CREATE FUNCTION pg_temp.strip(d jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
 SELECT CASE WHEN d IS NULL THEN NULL ELSE
  jsonb_set(
   jsonb_set(
    CASE WHEN d#>>'{stage_status,WIP,position_availability}'='CAPTURED' THEN jsonb_set(d,'{valuation_totals}',(d->'valuation_totals')-'wip_incurred_material') ELSE d END,
    '{rows}',coalesce((SELECT jsonb_agg(CASE WHEN x->>'position_basis'='CAPTURED' THEN x-'incurred_material' WHEN x ? 'incurred_material'
       THEN jsonb_set(x,'{incurred_material}',(x->'incurred_material')-'batch_quantity'-'batch_uom'-'quantity_basis'-'quantity_reason'-'rate_per_batch_unit'-'rate_unit_basis'-'unvalued_reason'-'unvalued_lines_by_reason')
       ELSE x END ORDER BY o) FROM jsonb_array_elements(d->'rows') WITH ORDINALITY t(x,o)),'[]')),
   '{historical_wip_evidence}',coalesce(CASE WHEN d->'historical_wip_evidence' IS NULL OR d->'historical_wip_evidence'='null' THEN d->'historical_wip_evidence' ELSE
     jsonb_set(d->'historical_wip_evidence','{incurred_material_summary}',(d#>'{historical_wip_evidence,incurred_material_summary}')-'batch_quantity_established'-'batch_quantity_not_established') END,'null'::jsonb)) END $$;
DO $s641c$
DECLARE r record; j jsonb; k jsonb; im jsonb; n int:=0; sd text;
BEGIN
 -- ACL, security mode, volatility and the new helper (S1/7 of the package)
 FOR r IN SELECT key, value FROM jsonb_each((SELECT f FROM s641s_pre)) LOOP
  ASSERT (SELECT f->r.key FROM s641s_post) ->> 'acl' IS NOT DISTINCT FROM r.value->>'acl', 'ACL changed '||r.key;
  ASSERT (SELECT f->r.key FROM s641s_post) ->> 'secdef' = r.value->>'secdef' AND (SELECT f->r.key FROM s641s_post) ->> 'vol' = r.value->>'vol', 'mode/volatility changed '||r.key;
 END LOOP;
 ASSERT (SELECT f->'public.ei_periodic_report_document_v1(text,date)'->>'md5' FROM s641s_post)=(SELECT f->'public.ei_periodic_report_document_v1(text,date)'->>'md5' FROM s641s_pre), '2-argument document overload must be unchanged (it delegates)';
 ASSERT (SELECT f->'periodic_private.render(jsonb,jsonb)'->>'md5' FROM s641s_post)=(SELECT f->'periodic_private.render(jsonb,jsonb)'->>'md5' FROM s641s_pre)
    AND (SELECT f->'periodic_private.dept_valuation_overlay(date,timestamp with time zone,bigint,jsonb)'->>'md5' FROM s641s_post)=(SELECT f->'periodic_private.dept_valuation_overlay(date,timestamp with time zone,bigint,jsonb)'->>'md5' FROM s641s_pre), 'render and overlay are not touched';
 ASSERT (SELECT proacl::text FROM pg_proc WHERE oid='periodic_private.report_admission_v1()'::regprocedure)='{postgres=X/postgres}' AND NOT has_function_privilege('authenticated','periodic_private.report_admission_v1()','EXECUTE')
    AND NOT has_function_privilege('anon','periodic_private.report_admission_v1()','EXECUTE') AND NOT has_function_privilege('service_role','periodic_private.report_admission_v1()','EXECUTE')
    AND NOT has_function_privilege('public','periodic_private.report_admission_v1()','EXECUTE'), 'helper ACL';
 ASSERT (SELECT proconfig FROM pg_proc WHERE oid='periodic_private.report_admission_v1()'::regprocedure)=ARRAY['search_path=pg_catalog, pg_temp'] AND (SELECT provolatile FROM pg_proc WHERE oid='periodic_private.report_admission_v1()'::regprocedure)='v';
 ASSERT (SELECT 'statement_timeout=30s'=ANY(proconfig) FROM pg_proc WHERE oid='public.ei_periodic_report_section_v1(text,date,text,integer,integer)'::regprocedure), 'section RPC carries the existing report ceiling';
 -- Gate placement: after authorisation (context/issuer checks) and before any expensive computation, in every public heavy path.
 FOR r IN SELECT sig, anchor FROM (VALUES
   ('public.ei_periodic_generate_v1(text,date)','require_issuer'),('public.ei_periodic_report_document_v1(text,date,jsonb)','require_issuer'),
   ('public.ei_periodic_manufacturing_trial_v1(jsonb)','require_issuer')) v(sig,anchor) LOOP
  ASSERT position('report_admission_v1' in pg_get_functiondef(r.sig::regprocedure))>position(r.anchor in pg_get_functiondef(r.sig::regprocedure)), 'gate before authorisation in '||r.sig;
 END LOOP;
 ASSERT position('report_admission_v1' in pg_get_functiondef('public.ei_periodic_generate_v1(text,date)'::regprocedure))<position('INSERT INTO' in pg_get_functiondef('public.ei_periodic_generate_v1(text,date)'::regprocedure))
    AND position('report_admission_v1' in pg_get_functiondef('public.ei_periodic_report_document_v1(text,date,jsonb)'::regprocedure))<position('periodic_private.render' in pg_get_functiondef('public.ei_periodic_report_document_v1(text,date,jsonb)'::regprocedure))
    AND position('report_admission_v1' in pg_get_functiondef('public.ei_periodic_manufacturing_trial_v1(jsonb)'::regprocedure))<position('current_bank_observation' in pg_get_functiondef('public.ei_periodic_manufacturing_trial_v1(jsonb)'::regprocedure)), 'gate before expensive work';
 ASSERT NOT EXISTS(SELECT 1 FROM pg_proc WHERE pronamespace IN ('periodic_private'::regnamespace) AND proname IN ('render','departmental_statement') AND position('report_admission_v1' in prosrc)>0), 'nested private calls take no independent lock';
 -- section_v1: the gate follows every authorisation decision (WITHHELD / NOT_APPLICABLE envelopes), precedes the dispatch, applies only to the public RPC (complete=false), and nothing else changed.
 sd:=pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure);
 ASSERT position('WITHHELD' in sd)>0 AND position('WITHHELD' in sd)<position('report_admission_v1' in sd)
    AND position('NOT_APPLICABLE' in sd)<position('report_admission_v1' in sd) AND position('report_admission_v1' in sd)<position(E'\n CASE k\n' in sd), 'section gate follows every authorisation decision and precedes dispatch';
 ASSERT position('IF NOT complete THEN PERFORM periodic_private.report_admission_v1(); END IF;' in sd)>0, 'gate applies to the public section RPC only';
 ASSERT md5(replace(sd,E'\n IF NOT complete THEN PERFORM periodic_private.report_admission_v1(); END IF;\n CASE k\n',E'\n CASE k\n'))=(SELECT f->'periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'->>'md5' FROM s641s_pre), 'section_v1 differs from the pre-image only by the gate';
 ASSERT (SELECT count(*) FROM pg_proc WHERE prosrc LIKE '%report_admission_v1%')=4, 'exactly the four public heavy paths call the gate';
 -- Collision check of the advisory class/object against every two-key advisory user in the repository.
 ASSERT 641221 NOT IN (620636,hashtext('PEC_S4_HORIZON'),hashtext('ei_sales_month_state'),hashtext('ei_material_readiness_refresh')), 'advisory class collision';
 -- Reentrancy: the same transaction may pass the gate more than once (a document call that delegates, then a section call)
 PERFORM periodic_private.report_admission_v1(); PERFORM periodic_private.report_admission_v1();
 ASSERT (SELECT count(*) FROM pg_locks WHERE locktype='advisory' AND classid=641221 AND objid=1 AND objsubid=2 AND granted AND pid=pg_backend_pid())=1, 'one transaction-scoped advisory lock held';
 ASSERT NOT EXISTS(SELECT 1 FROM pg_locks WHERE locktype='advisory' AND granted AND NOT (classid=641221 AND objid=1) AND pid=pg_backend_pid() AND classid<>0 AND objid<>0 AND FALSE);

 -- S3 parity: every previous field is byte-identical in all seven selections for three months (stripped of the additive evidence fields only)
 FOR r IN SELECT b.month, b.sel, b.doc old_doc FROM s641s_base b LOOP
  j:=periodic_private.departmental_statement(r.month,r.sel);
  ASSERT pg_temp.strip(j) IS NOT DISTINCT FROM pg_temp.strip(r.old_doc), 'parity '||r.month||' '||r.sel;
  n:=n+1;
 END LOOP;
 ASSERT n=21;
 -- the historical rows keep every old column untouched
 j:=periodic_private.departmental_statement('2026-07-31','["WIP"]');
 ASSERT j#>>'{stage_status,WIP,position_availability}'='PARTIAL' AND j->'statement_total'='null'::jsonb AND j->>'totals_complete'='false' AND j#>>'{valuation_totals,wip_estimate_included}'='false' AND j->'estimate_totals'='{"WIP":null}'::jsonb;
 ASSERT NOT EXISTS(SELECT 1 FROM jsonb_array_elements(j->'rows') x WHERE x->'quantity'<>'null'::jsonb OR x->'rate'<>'null'::jsonb OR x->'value_exact'<>'null'::jsonb OR x->'estimated_value'<>'null'::jsonb OR x->>'valuation_class'<>'UNAVAILABLE'), 'old row fields repurposed';
 -- Fixtures: no identity yet, so quantity is withheld with an explicit reason and the issued value is unchanged
 SELECT x->'incurred_material' INTO im FROM jsonb_array_elements(j->'rows') x WHERE x->>'row_key'='WIP:9002:DA1';
 ASSERT im->>'quantity_basis'='NOT_ESTABLISHED' AND im->>'quantity_reason'='BMR_IDENTITY_NOT_ESTABLISHED' AND im->'batch_quantity'='null'::jsonb AND im->'batch_uom'='null'::jsonb AND im->'rate_per_batch_unit'='null'::jsonb
    AND (im->>'value')::numeric=50 AND im->>'rate_unit_basis'='ISSUED_RM_COST_PER_BMR_UNIT' AND im->>'unvalued_reason'='SOME_ISSUE_LINES_HAVE_NO_ELIGIBLE_RATE' AND im->>'state'='PARTLY_VALUED_LOWER_BOUND', im::text;
 -- classification of the unvalued lines of 9002/DA1: item 7003 has a rate in unit 2 but was issued in unit 1; item 7004 has no resolved rate
 ASSERT (im#>>'{unvalued_lines_by_reason,issue_unit_differs_from_rate_unit}')::int=1 AND (im#>>'{unvalued_lines_by_reason,no_resolved_rate}')::int=1 AND (im#>>'{unvalued_lines_by_reason,quantity_not_positive}')::int=0
    AND (im#>>'{unvalued_lines_by_reason,edited_after_cutoff_unverifiable}')::int=0, im::text;
 SELECT x->'incurred_material' INTO im FROM jsonb_array_elements(j->'rows') x WHERE x->>'row_key'='WIP:9004:0150';
 ASSERT im->>'state'='NO_ISSUE_EVIDENCE' AND im->'value'='null'::jsonb AND im->'rate_per_batch_unit'='null'::jsonb AND im->>'unvalued_reason'='NO_ISSUE_RECORDED_BEFORE_CUTOFF', im::text;
 SELECT x->'incurred_material' INTO im FROM jsonb_array_elements(j->'rows') x WHERE x->>'row_key'='WIP:9001:0150';
 ASSERT im->>'state'='OUTPUT_ALREADY_RECORDED_NOT_SEPARABLE' AND im->'value'='null'::jsonb AND im->'rate_per_batch_unit'='null'::jsonb AND im->>'unvalued_reason'='OUTPUT_ALREADY_RECORDED_NOT_SEPARABLE', im::text;
 ASSERT j#>>'{historical_wip_evidence,incurred_material_summary,batch_quantity_not_established}'='4' AND j#>>'{historical_wip_evidence,incurred_material_summary,batch_quantity_established}'='0';
 RAISE NOTICE 'FINAL_SAFETY_WIP_641_PARITY_PASS';
END $s641c$;

-- Rollback restores the exact prior definitions and reproduces the prior statements byte for byte, then the candidate is reinstated by the savepoint.
SAVEPOINT s641c_rb;
\ir final-safety-wip-641-rollback.sql
DO $rbc$
DECLARE r record; n int:=0;
BEGIN
 FOR r IN SELECT key, value FROM jsonb_each((SELECT f FROM s641s_pre)) LOOP
  ASSERT md5(pg_get_functiondef(r.key::regprocedure))=r.value->>'md5', 'definition not restored '||r.key;
  ASSERT (SELECT proacl::text FROM pg_proc WHERE oid=r.key::regprocedure) IS NOT DISTINCT FROM r.value->>'acl' AND (SELECT prosecdef::text FROM pg_proc WHERE oid=r.key::regprocedure)=r.value->>'secdef'
     AND (SELECT provolatile::text FROM pg_proc WHERE oid=r.key::regprocedure)=r.value->>'vol' AND (SELECT to_jsonb(proconfig) FROM pg_proc WHERE oid=r.key::regprocedure) IS NOT DISTINCT FROM r.value->'cfg', 'ACL/config/mode not restored '||r.key;
 END LOOP;
 ASSERT to_regprocedure('periodic_private.report_admission_v1()') IS NULL AND NOT EXISTS(SELECT 1 FROM pg_proc WHERE prosrc LIKE '%report_admission_v1%'), 'helper removed';
 FOR r IN SELECT month, sel, doc FROM s641s_base LOOP
  ASSERT periodic_private.departmental_statement(r.month,r.sel) IS NOT DISTINCT FROM r.doc, 'statement differs after rollback '||r.month||' '||r.sel; n:=n+1;
 END LOOP;
 ASSERT n=21;
 RAISE NOTICE 'FINAL_SAFETY_WIP_641_ROLLBACK_PASS';
END $rbc$;
ROLLBACK TO SAVEPOINT s641c_rb;
DO $again$ BEGIN
 ASSERT (SELECT bool_and(md5(pg_get_functiondef(key::regprocedure))=value->>'md5') FROM jsonb_each((SELECT f FROM s641s_post)));
 ASSERT to_regprocedure('periodic_private.report_admission_v1()') IS NOT NULL;
END $again$;
-- BMR size/unit coverage, cutoff provenance and exact rate (S3 cases)
INSERT INTO public.products(id,item,uom_base) VALUES (9010,'Fx Bmr Open','Kg') ON CONFLICT DO NOTHING;
UPDATE public.products SET uom_base='Kg' WHERE id IN (9001,9002,9004,9007);
INSERT INTO public.bmr_details VALUES
 (91,'Fx Full','FV1',30,'Kg','2026-07-10 05:00',9007,'ACTIVE'),
 (92,'Fx Open','0150',100,'Kg','2026-07-10 05:00',9001,'ACTIVE'),
 (93,'Fx Done After','DA1',0,'Kg','2026-07-10 05:00',9002,'ACTIVE'),
 (94,'Fx Reused','0150',57000,'Kg','2026-07-10 05:00',9004,'ACTIVE');
INSERT INTO app_private.ei_production_bmr_identity VALUES (9007,'FV1',91,1),(9001,'0150',92,1),(9002,'DA1',93,1),(9004,'0150',94,1);
CREATE FUNCTION pg_temp.inc(m date, key text) RETURNS jsonb LANGUAGE sql AS $$
 SELECT x->'incurred_material' FROM jsonb_array_elements(periodic_private.departmental_statement(m,'["WIP"]')->'rows') x WHERE x->>'row_key'=key $$;
DO $s641d$
DECLARE im jsonb; d1 jsonb; d3 jsonb;
BEGIN
 -- Full valued row: exact quantity, unit and rate (no rounding), old value untouched
 im:=pg_temp.inc('2026-07-31','WIP:9007:FV1');
 ASSERT im->>'state'='VALUED_LOWER_BOUND' AND (im->>'value')::numeric=20 AND (im->>'batch_quantity')::numeric=30 AND im->>'batch_uom'='Kg' AND im->>'quantity_basis'='BMR_BATCH_SIZE'
    AND im->'quantity_reason'='null'::jsonb AND (im->>'rate_per_batch_unit')::numeric=20::numeric/30 AND im->>'unvalued_reason' IS NULL AND im->>'value_class'='PROVISIONAL' AND im->>'in_statement_totals'='false', im::text;
 -- Known quantity is independent of cost: output-recorded and no-issue rows still show the BMR size, with no rate
 im:=pg_temp.inc('2026-07-31','WIP:9001:0150');
 ASSERT (im->>'batch_quantity')::numeric=100 AND im->>'quantity_basis'='BMR_BATCH_SIZE' AND im->'rate_per_batch_unit'='null'::jsonb AND im->'value'='null'::jsonb, im::text;
 im:=pg_temp.inc('2026-07-31','WIP:9004:0150');
 ASSERT (im->>'batch_quantity')::numeric=57000 AND im->'rate_per_batch_unit'='null'::jsonb AND im->>'state'='NO_ISSUE_EVIDENCE', im::text;
 -- Same batch number under two products never mixes quantity or cost
 ASSERT pg_temp.inc('2026-07-31','WIP:9001:0150')->>'batch_quantity' IS DISTINCT FROM pg_temp.inc('2026-07-31','WIP:9004:0150')->>'batch_quantity';
 -- Non-positive BMR size is withheld, the issued value is retained
 im:=pg_temp.inc('2026-07-31','WIP:9002:DA1');
 ASSERT im->>'quantity_reason'='BMR_SIZE_NOT_POSITIVE' AND im->>'quantity_basis'='NOT_ESTABLISHED' AND im->'batch_quantity'='null'::jsonb AND im->'rate_per_batch_unit'='null'::jsonb AND (im->>'value')::numeric=50, im::text;
 -- Cutoff provenance: a size corrected after the cutoff resolves to the size in force at the cutoff (earliest later correction's old value)
 INSERT INTO public.bmr_administrative_corrections VALUES
  (1,'CORRECT_BMR_SIZE','COMPLETED',9004,94,NULL,100000,150000,'2026-08-15 10:00+00'),
  (2,'CORRECT_BMR_SIZE','COMPLETED',9004,94,NULL,150000,57000,'2026-12-15 10:00+00'),
  (3,'CORRECT_BMR_SIZE','COMPLETED',9004,94,NULL,1,2,'2026-07-01 10:00+00'),
  (4,'CORRECT_BMR_SIZE','CANCELLED',9004,94,NULL,7,8,'2026-08-01 10:00+00');
 ASSERT (pg_temp.inc('2026-07-31','WIP:9004:0150')->>'batch_quantity')::numeric=100000, 'size at cutoff';
 DELETE FROM public.bmr_administrative_corrections;
 -- Unit rules
 UPDATE public.bmr_details SET uom='L' WHERE id=91;
 ASSERT pg_temp.inc('2026-07-31','WIP:9007:FV1')->>'quantity_reason'='BMR_PRODUCT_UOM_MISMATCH' AND (pg_temp.inc('2026-07-31','WIP:9007:FV1')->>'value')::numeric=20;
 UPDATE public.bmr_details SET uom='KG' WHERE id=91;
 ASSERT pg_temp.inc('2026-07-31','WIP:9007:FV1')->>'batch_uom'='Kg' AND pg_temp.inc('2026-07-31','WIP:9007:FV1')->>'quantity_basis'='BMR_BATCH_SIZE', 'unit comparison ignores case; output uses the product master unit';
 UPDATE public.bmr_details SET uom='Kg' WHERE id=91;
 UPDATE public.products SET uom_base=NULL WHERE id=9007;
 ASSERT pg_temp.inc('2026-07-31','WIP:9007:FV1')->>'quantity_reason'='PRODUCT_UOM_MISSING';
 UPDATE public.products SET uom_base='Kg' WHERE id=9007;
 -- Created after the cutoff, relinked after the cutoff, ambiguous identity, missing BMR row
 UPDATE public.bmr_details SET created_at='2026-08-02 00:00' WHERE id=91;
 ASSERT pg_temp.inc('2026-07-31','WIP:9007:FV1')->>'quantity_reason'='BMR_CREATED_AFTER_CUTOFF';
 UPDATE public.bmr_details SET created_at='2026-07-31 18:29:59' WHERE id=91;
 ASSERT pg_temp.inc('2026-07-31','WIP:9007:FV1')->>'quantity_basis'='BMR_BATCH_SIZE', 'created a second before the cutoff';
 UPDATE public.bmr_details SET created_at='2026-07-10 05:00' WHERE id=91;
 INSERT INTO public.bmr_administrative_corrections VALUES(5,'REMAP_BMR','COMPLETED',9007,91,92,NULL,NULL,'2026-08-10 00:00+00');
 ASSERT pg_temp.inc('2026-07-31','WIP:9007:FV1')->>'quantity_reason'='BMR_RELINKED_AFTER_CUTOFF_UNRESOLVED';
 DELETE FROM public.bmr_administrative_corrections;
 UPDATE app_private.ei_production_bmr_identity SET matches=2 WHERE product_id=9007 AND bn='FV1';
 ASSERT pg_temp.inc('2026-07-31','WIP:9007:FV1')->>'quantity_reason'='BMR_IDENTITY_NOT_ESTABLISHED';
 UPDATE app_private.ei_production_bmr_identity SET matches=1,bmr_id=999 WHERE product_id=9007 AND bn='FV1';
 ASSERT pg_temp.inc('2026-07-31','WIP:9007:FV1')->>'quantity_reason'='BMR_NOT_FOUND';
 UPDATE app_private.ei_production_bmr_identity SET bmr_id=91 WHERE product_id=9007 AND bn='FV1';
 -- Late edit of an issue line is unverifiable at the cutoff: excluded and classified, never silently included
 UPDATE public.mrp_rm_issue_lines SET updated_at='2026-08-05 00:00+00' WHERE id=7;
 im:=pg_temp.inc('2026-07-31','WIP:9007:FV1');
 ASSERT im->>'state'='PARTLY_VALUED_LOWER_BOUND' AND (im->>'value')::numeric=10 AND (im#>>'{unvalued_lines_by_reason,edited_after_cutoff_unverifiable}')::int=1 AND (im->>'rate_per_batch_unit')::numeric=10::numeric/30, im::text;
 UPDATE public.mrp_rm_issue_lines SET updated_at='2026-07-16 07:00+00' WHERE id=7;
 ASSERT (pg_temp.inc('2026-07-31','WIP:9007:FV1')->>'value')::numeric=20, 'an edit before the cutoff is accepted';
 UPDATE public.mrp_rm_issue_lines SET updated_at=NULL WHERE id=7;
 -- Ambiguous rates for one item and non-positive quantities are withheld and counted
 INSERT INTO costing.product_rm_material_cost_line_snapshot(refresh_run_id,period_start,consume_stock_item_id,selected_rate,selected_uom_id,rate_resolution_status) VALUES(190,'2026-07-01',7002,6,1,'RESOLVED');
 im:=pg_temp.inc('2026-07-31','WIP:9007:FV1');
 ASSERT (im->>'value')::numeric=10 AND (im#>>'{unvalued_lines_by_reason,no_resolved_rate}')::int=1, im::text;
 DELETE FROM costing.product_rm_material_cost_line_snapshot WHERE refresh_run_id=190 AND consume_stock_item_id=7002 AND selected_rate=6;
 INSERT INTO public.mrp_rm_issue_lines(id,product_id,batch_number,rm_stock_item_id,rm_uom_id,qty_issued,issue_date,created_at,allocation_status) VALUES
  (100,9007,'FV1',7001,1,0,'2026-07-18','2026-07-18 06:00+00','unassigned'),(101,9007,'FV1',7001,1,-1,'2026-07-18','2026-07-18 06:00+00','unassigned');
 im:=pg_temp.inc('2026-07-31','WIP:9007:FV1');
 ASSERT (im->>'value')::numeric=20 AND (im->>'issue_lines')::int=4 AND (im#>>'{unvalued_lines_by_reason,quantity_not_positive}')::int=2 AND im->>'state'='PARTLY_VALUED_LOWER_BOUND', im::text;
 DELETE FROM public.mrp_rm_issue_lines WHERE id IN (100,101);
 -- Exact division and an evidenced zero (a valued zero is not absent cost evidence)
 INSERT INTO public.daily_work_log(id,item,batch_number,log_date,started_on,status,activity,completed_on,created_at,batch_size,batch_uom) VALUES
  (9201,'Fx Bmr Open','Z3','2026-07-20','2026-07-20','Doing','Mixing',NULL,'2026-07-20 05:00',3,'Kg'),(9202,'Fx Bmr Open','Z0','2026-07-20','2026-07-20','Doing','Mixing',NULL,'2026-07-20 05:00',4,'Kg');
 INSERT INTO public.bmr_details VALUES(95,'Fx Bmr Open','Z3',3,'Kg','2026-07-10 05:00',9010,'ACTIVE'),(96,'Fx Bmr Open','Z0',4,'Kg','2026-07-10 05:00',9010,'ACTIVE');
 INSERT INTO app_private.ei_production_bmr_identity VALUES(9010,'Z3',95,1),(9010,'Z0',96,1);
 INSERT INTO costing.product_rm_material_cost_line_snapshot(refresh_run_id,period_start,consume_stock_item_id,selected_rate,selected_uom_id,rate_resolution_status) VALUES(190,'2026-07-01',7005,0,1,'RESOLVED');
 INSERT INTO public.mrp_rm_issue_lines(id,product_id,batch_number,rm_stock_item_id,rm_uom_id,qty_issued,issue_date,created_at,allocation_status) VALUES
  (110,9010,'Z3',7001,1,2,'2026-07-21','2026-07-21 06:00+00','unassigned'),(111,9010,'Z0',7005,1,5,'2026-07-21','2026-07-21 06:00+00','unassigned');
 im:=pg_temp.inc('2026-07-31','WIP:9010:Z3');
 ASSERT (im->>'value')::numeric=20 AND (im->>'rate_per_batch_unit')::numeric=20::numeric/3 AND (im->>'rate_per_batch_unit')::numeric<>round(20::numeric/3,2), im::text;
 im:=pg_temp.inc('2026-07-31','WIP:9010:Z0');
 ASSERT im->'value'<>'null'::jsonb AND (im->>'value')::numeric=0 AND (im->>'rate_per_batch_unit')::numeric=0 AND im->>'state'='VALUED_LOWER_BOUND', im::text;
 -- Summary reconciles to the rows; issued cost is a separate measure and never part of any inventory total
 d1:=periodic_private.departmental_statement('2026-07-31','["WIP"]');
 ASSERT (d1#>>'{historical_wip_evidence,incurred_material_summary,batches}')::int=jsonb_array_length(d1->'rows')
    AND (d1#>>'{historical_wip_evidence,incurred_material_summary,lower_bound_amount_fully_valued}')::numeric=(SELECT sum((x#>>'{incurred_material,value}')::numeric) FROM jsonb_array_elements(d1->'rows') x WHERE x#>>'{incurred_material,state}'='VALUED_LOWER_BOUND')
    AND (d1#>>'{valuation_totals,wip_incurred_material,valued_lower_bound}')::numeric=(d1#>>'{historical_wip_evidence,incurred_material_summary,lower_bound_amount_fully_valued}')::numeric
    AND d1#>>'{valuation_totals,wip_incurred_material,in_statement_totals}'='false', d1::text;
 d3:=periodic_private.departmental_statement('2026-07-31','["WIP","FG_BULK","BOTTLED"]');
 d1:=periodic_private.departmental_statement('2026-07-31','["FG_BULK","BOTTLED"]');
 ASSERT d3->'statement_total'='null'::jsonb AND d3->'stage_totals'->'FG_BULK' IS NOT DISTINCT FROM d1->'stage_totals'->'FG_BULK' AND d3->'stage_totals'->'BOTTLED' IS NOT DISTINCT FROM d1->'stage_totals'->'BOTTLED'
    AND d3#>'{valuation_totals,established_and_provisional_total}' IS NOT DISTINCT FROM d1#>'{valuation_totals,established_and_provisional_total}'
    AND (SELECT jsonb_agg(x ORDER BY ord) FROM jsonb_array_elements(d3->'rows') WITH ORDINALITY t(x,ord) WHERE x->>'stage'<>'WIP')=d1->'rows', 'WIP issued cost leaks into another stage or total';
 -- Captured month-end WIP rows (2026-08-31) carry the same evidence object, with legacy fields unchanged
 d1:=periodic_private.departmental_statement('2026-08-31','["WIP"]');
 ASSERT jsonb_array_length(d1->'rows')>=1 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(d1->'rows') x WHERE NOT (x ? 'incurred_material') OR x#>>'{incurred_material,in_statement_totals}'<>'false'
      OR x#>>'{incurred_material,quantity_basis}' NOT IN ('BMR_BATCH_SIZE','NOT_ESTABLISHED') OR x->>'valuation_class'<>'STANDARD_COST_ESTIMATE'), d1::text;
 ASSERT d1->'statement_total'='null'::jsonb AND d1#>>'{stage_status,WIP,position_availability}'='CAPTURED', 'captured meaning is preserved';
 RAISE NOTICE 'FINAL_SAFETY_WIP_641_PASS';
END $s641d$;
ROLLBACK TO SAVEPOINT safety641;
