\set ON_ERROR_STOP on
-- Disposable fixture only (included from the valuation-641b savepoint chain, after the final-safety acceptance); never run against production.
-- Brings the chain to the deployed function definitions, applies the migration WITH its preimage guard, asserts the #641 evidence
-- correction and the PEC S5 IND parity, then proves the rollback restores the exact prior definitions.
SAVEPOINT evidence641;
SET search_path TO pg_catalog;
\ir ../../supabase/migrations/20261220160000_ei_periodic_final_server_641_requirement_exceptions_fix.sql
CREATE TABLE IF NOT EXISTS public.bmr_details(id integer PRIMARY KEY, item text, bn text, batch_size numeric, uom text, created_at timestamp, product_id bigint, lifecycle_status text);
CREATE TABLE IF NOT EXISTS public.bmr_administrative_corrections(id bigint PRIMARY KEY, operation_type text, status text, product_id bigint, old_bmr_id integer, new_bmr_id integer,
  old_bmr_batch_size numeric, new_bmr_batch_size numeric, executed_at timestamptz);
ALTER TABLE public.mrp_rm_issue_lines ADD COLUMN IF NOT EXISTS updated_at timestamptz;
\ir ../../supabase/migrations/20261221061721_ei_periodic_final_safety_wip_641.sql

-- ---- PEC S5 fixture: minimal sources of the IND branch, the deployed planner functions verbatim ----------------------------------------------
CREATE FUNCTION public.require_permission(p_module text,p_edit boolean) RETURNS void LANGUAGE plpgsql STABLE AS $$
BEGIN IF coalesce(current_setting('test.pec',true),'')<>'yes' THEN RAISE EXCEPTION 'Permission denied' USING ERRCODE='42501'; END IF; END $$;
CREATE TABLE public.inv_stock_item(id bigint PRIMARY KEY,name text,default_uom_id bigint,active boolean,rm_procurement_mode text,fixture_fuel boolean DEFAULT false);
CREATE TABLE public.v_inv_stock_item_with_class(stock_item_id bigint,category_id bigint,active boolean,subcategory_code text);
CREATE TABLE public.v_mrp_material_gross_requirement_ind(stock_item_id bigint,uom_id bigint,month_start date,gross_required_qty numeric);
CREATE TABLE public.inv_stock_item_alias(inv_stock_item_id bigint,tally_item_name text,source_system text,status text);
CREATE TABLE public.tally_consumables_monthly_snapshot(month_start_date date,tally_item_name text,out_qty_value numeric,inserted_at timestamptz);
CREATE VIEW public.v_item_consumption_monthly_by_item AS
 SELECT a.inv_stock_item_id,CASE WHEN i.fixture_fuel THEN 'fuel' ELSE 'consumable' END source_kind,t.month_start_date,t.out_qty_value total_consumed_qty
 FROM public.tally_consumables_monthly_snapshot t JOIN public.inv_stock_item_alias a USING(tally_item_name) JOIN public.inv_stock_item i ON i.id=a.inv_stock_item_id;
CREATE TABLE public.v_proc_indent_line_balance(material_class_id bigint,stock_item_id bigint,uom_id bigint,remaining_qty numeric);
CREATE TABLE public.inv_stock_item_moq_policy(stock_item_id bigint,uom_id bigint,moq_qty numeric,is_active boolean,effective_from date,effective_to date);
\ir prepared/pec-s5-planner-preimage.sql

CREATE TEMP TABLE e641_m AS SELECT date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date m,(now() AT TIME ZONE 'Asia/Kolkata')::date today;
INSERT INTO public.inv_uom(id,code) VALUES (9001,'Kg'),(9002,'Nos') ON CONFLICT DO NOTHING;
INSERT INTO public.inv_stock_item(id,name,default_uom_id,active,fixture_fuel) VALUES
 (9101,'Fx firewood',9001,true,true),      -- fuel, 12 observed months
 (9102,'Fx partial',9001,true,false),      -- incomplete history, no plan
 (9103,'Fx planned',9001,true,false),      -- incomplete history, complete plan, open indent, MOQ
 (9104,'Fx negative',9001,true,false),     -- negative stock
 (9105,'Fx zero',9002,true,false),         -- real zero stock, 12 observed months
 (9106,'Fx uom',9001,true,false),          -- plan in another unit
 (9107,'Fx nostock',9001,true,false),      -- no stock row
 (9108,'Fx placeholder',9001,true,false);  -- only rows captured before the months ended
INSERT INTO public.v_inv_stock_item_with_class SELECT id,5,true,NULL FROM public.inv_stock_item WHERE id>9100;
INSERT INTO public.inv_stock_item_alias SELECT id,name,'tally','mapped' FROM public.inv_stock_item WHERE id>9100;
-- complete histories: 12 closed months, each written after the month ended
INSERT INTO public.tally_consumables_monthly_snapshot
 SELECT g::date,i.name,10,(g+interval '1 month 2 days') AT TIME ZONE 'Asia/Kolkata'
 FROM e641_m, generate_series((m-interval '12 months')::timestamp,(m-interval '1 month')::timestamp,interval '1 month') g,
      public.inv_stock_item i WHERE i.id IN (9101,9104,9105,9106,9107);
-- partial: only three observed months
INSERT INTO public.tally_consumables_monthly_snapshot
 SELECT g::date,i.name,24,(g+interval '1 month 2 days') AT TIME ZONE 'Asia/Kolkata'
 FROM e641_m, generate_series((m-interval '3 months')::timestamp,(m-interval '1 month')::timestamp,interval '1 month') g,
      public.inv_stock_item i WHERE i.id IN (9102,9103);
-- placeholders: values present but captured before the month ended
INSERT INTO public.tally_consumables_monthly_snapshot
 SELECT g::date,'Fx placeholder',5,(g+interval '10 days') AT TIME ZONE 'Asia/Kolkata'
 FROM e641_m, generate_series((m-interval '12 months')::timestamp,(m-interval '1 month')::timestamp,interval '1 month') g;
INSERT INTO public.v_mrp_material_gross_requirement_ind SELECT 9103,9001,m,100 FROM e641_m;
INSERT INTO public.v_mrp_material_gross_requirement_ind SELECT 9106,9002,m,100 FROM e641_m;
INSERT INTO public.v_proc_indent_line_balance VALUES (5,9103,9001,20),(5,9101,9001,4);
INSERT INTO public.inv_stock_item_moq_policy VALUES (9103,9001,25,true,NULL,NULL);
INSERT INTO public.v_stock_current_by_item(source_kind,inv_stock_item_id,qty_value)
 SELECT CASE WHEN id=9101 THEN 'fuel' ELSE 'consumable' END,id,CASE id WHEN 9104 THEN -1 WHEN 9105 THEN 0 ELSE 5 END
 FROM public.inv_stock_item WHERE id>9100 AND id<>9107;
INSERT INTO public.tally_consumables_stock_snapshot SELECT today FROM e641_m;
INSERT INTO public.tally_fuel_stock_snapshot SELECT today FROM e641_m;

-- ---- queue rows covering the evidence contract and the legacy fallback ----------------------------------------------------------------------
ALTER TABLE public.priority_queue_snapshot_current_month ADD COLUMN evidence_contract text,ADD COLUMN rm_evidence_state text,
 ADD COLUMN pm_evidence_state text,ADD COLUMN evidence_lane int,ADD COLUMN queue_lane int;
DELETE FROM public.priority_queue_snapshot_current_month;
INSERT INTO public.priority_queue_snapshot_current_month(month_start,product_id,batch_number,product_name,primary_state,snapshot_refreshed_at,
  rm_gate_status,is_rm_ok_for_stage,pm_gate_status,is_pm_blocked,evidence_contract,rm_evidence_state,pm_evidence_state,evidence_lane,queue_lane)
SELECT date_trunc('month',current_date)::date,v.p,v.b,'Fx',v.st,now(),v.rg,v.ok,v.pg,v.bl,v.c,v.re,v.pe,v.lane,v.lane
FROM (VALUES
 (22,'A','WIP','RM_BLOCKED',false,'PM_BLOCKED',true,'GATE_EVIDENCE_V1','BLOCKED','BLOCKED',3),
 (23,'X','WIP','RM_BLOCKED',false,'PM_OK',false,'GATE_EVIDENCE_V1','REVIEW','CLEAR',3),       -- legacy flag says blocked, evidence says review
 (24,'D','WIP','RM_OK',true,'PM_BLOCKED',true,'GATE_EVIDENCE_V1','CLEAR','BLOCKED',2),
 (25,'F','FG_BULK','RM_OK',true,'PM_OK',false,'GATE_EVIDENCE_V1','NA','CLEAR',1),
 (26,'L','WIP','RM_BLOCKED',false,'PM_OK',false,NULL,NULL,NULL,3)
) v(p,b,st,rg,ok,pg,bl,c,re,pe,lane);

-- ---- before ---------------------------------------------------------------------------------------------------------------------------------
SET LOCAL test.pec='yes';
CREATE TEMP TABLE e641_pre AS
 SELECT meth,public.proc_pec_s5_review_plan(m,m,5,'normal',meth,true) r FROM e641_m, unnest(ARRAY['plan','hybrid']) meth;
CREATE TEMP TABLE e641_defs AS SELECT p.oid::regprocedure::text fn,md5(pg_get_functiondef(p.oid)) h,p.proacl::text acl,p.prosecdef,p.proconfig::text cfg
 FROM pg_proc p WHERE p.pronamespace IN ('public'::regnamespace,'periodic_private'::regnamespace,'app_private'::regnamespace) AND p.prokind='f';

\ir ../../supabase/migrations/20261222190036_ei_final_closure_evidence_correction_641.sql

-- ---- PEC parity: only fuel and incomplete-history-without-plan rows may differ ----------------------------------------------------------------
DO $pec$
DECLARE m date; pre jsonb; post jsonb; x jsonb; p jsonb;
BEGIN
 SELECT e.m INTO m FROM e641_m e;
 -- plan-only: identical rows and identical PR signature
 SELECT r INTO pre FROM e641_pre WHERE meth='plan';
 post:=public.proc_pec_s5_review_plan(m,m,5,'normal','plan',true);
 ASSERT post=pre, 'plan-only PEC output changed: '||post::text;
 SELECT r INTO pre FROM e641_pre WHERE meth='hybrid';
 post:=public.proc_pec_s5_review_plan(m,m,5,'normal','hybrid',true);
 ASSERT NOT EXISTS(SELECT 1 FROM jsonb_array_elements(pre->'rows') a WHERE a->>'stock_item_id'='9101'), 'fuel usage was excluded before';
 SELECT a INTO x FROM jsonb_array_elements(post->'rows') a WHERE a->>'stock_item_id'='9101';
 ASSERT x->>'gate'='AUTO_ELIGIBLE' AND (x->>'usage_12m')::numeric=120 AND (x->>'net_after_indent')::numeric=1 AND NOT x ? 'source_kind' AND NOT x ? 'history_observed_months', x::text;
 SELECT a INTO x FROM jsonb_array_elements(post->'rows') a WHERE a->>'stock_item_id'='9102';
 SELECT a INTO p FROM jsonb_array_elements(pre->'rows') a WHERE a->>'stock_item_id'='9102';
 ASSERT p->>'gate'='AUTO_ELIGIBLE' AND x->>'gate'='IND_DEMAND_SOURCE_REVIEW' AND x->'recommended_qty'='null'::jsonb AND x-'gate'-'recommended_qty'=p-'gate'-'recommended_qty', x::text;
 -- every other pre-existing row is byte for byte the same
 ASSERT (SELECT jsonb_agg(a ORDER BY a->>'stock_item_id') FROM jsonb_array_elements(pre->'rows') a WHERE a->>'stock_item_id' NOT IN ('9102','9108'))
   =(SELECT jsonb_agg(a ORDER BY a->>'stock_item_id') FROM jsonb_array_elements(post->'rows') a WHERE a->>'stock_item_id' NOT IN ('9101','9102','9108')), 'unrelated PEC rows changed';
 -- rows captured before the months ended are not history
 SELECT a INTO x FROM jsonb_array_elements(post->'rows') a WHERE a->>'stock_item_id'='9108';
 ASSERT x->>'gate'='IND_DEMAND_SOURCE_REVIEW' AND x->'recommended_qty'='null'::jsonb, x::text;
 SELECT a INTO x FROM jsonb_array_elements(post->'rows') a WHERE a->>'stock_item_id'='9103';
 -- plan 100, stock 5, history 72/12: max(95,0)-20 = 75, MOQ 25; netted once
 ASSERT x->>'gate'='AUTO_ELIGIBLE' AND (x->>'net_after_indent')::numeric=75 AND (x->>'recommended_qty')::numeric=75, x::text;
 ASSERT NOT EXISTS(SELECT 1 FROM jsonb_array_elements(post->'rows') a WHERE a->>'gate'='AUTO_ELIGIBLE' AND a->>'stock_item_id' IN ('9104','9106','9107','9108')), post::text;
 PERFORM set_config('test.pec','no',true);
 BEGIN PERFORM public.proc_pec_s5_review_plan(m,m,5,'normal','hybrid',true); RAISE EXCEPTION 'unauthorised PEC read accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RAISE NOTICE 'EI_EVIDENCE_641_PEC_PARITY_PASS';
END $pec$;

-- ---- report sections ------------------------------------------------------------------------------------------------------------------------
SET LOCAL test.pec='no';
SET LOCAL test.actor='00000000-0000-0000-0000-000000000001';
SET LOCAL test.entry='yes'; SET LOCAL "test.full"='yes'; SET LOCAL test.ops='yes';
DO $rep$
DECLARE
 m date; c jsonb; ops jsonb:='{"production-execution-queue":true,"mrp-material-board":true}';
 r jsonb; d jsonb; s jsonb; be jsonb; ind jsonb; cat jsonb; re jsonb; dg jsonb; t0 timestamptz;
BEGIN
 SELECT e.m INTO m FROM e641_m e;
 c:=jsonb_build_object('report_id','fx','kind','daily','from',current_date,'to',current_date,'mtd_from',m,
   'capabilities','{"lenses":{"materials":{"view":true},"production":{"view":true}}}'::jsonb);
 t0:=clock_timestamp();
 r:=periodic_private.section_v1(c,ops,'material_shortages',200,0,true); d:=r->'data';
 s:=d->'queue_gate_summary';
 ASSERT s->>'state'='ESTABLISHED' AND (s->>'queue_batches')::int=5 AND (s#>>'{rm,blocked}')::int=2 AND (s#>>'{rm,evidence_review}')::int=1 AND (s#>>'{rm,not_applicable}')::int=1
   AND (s#>>'{pm,blocked}')::int=2 AND s->'blocked_overlap'='{"rm_only":1,"pm_only":1,"both":1,"either":3}'::jsonb
   AND s->'peq_lens'='{"rm_blocked":2,"pm_blocked":1}'::jsonb AND (s->>'assessed_batches')::int=4 AND (s->>'unassessed_batches')::int=1 AND s->>'source_revision' IS NOT NULL, s::text;
 be:=d->'blocker_evidence';
 ASSERT (be->>'queue_batch_count')::int=5, be::text;
 SELECT x INTO cat FROM jsonb_array_elements(be->'categories') x WHERE x->>'kind'='RM';
 ASSERT (cat->>'gate_blocked_batches')::int=2 AND (cat->>'assessed_batches')::int=3, cat::text;
 SELECT x INTO cat FROM jsonb_array_elements(be->'categories') x WHERE x->>'kind'='PM';
 ASSERT (cat->>'gate_blocked_batches')::int=2 AND (cat->>'assessed_batches')::int=5, cat::text;
 ind:=d->'ind_requirement_priority';
 ASSERT ind->>'state'='ESTABLISHED' AND ind->>'category'='IND' AND ind->>'partial_coverage'='true' AND ind->>'planning_month'=m::text, ind::text;
 ASSERT (SELECT jsonb_agg(i->>'stock_item_id' ORDER BY (i->>'rank')::int) FROM jsonb_array_elements(ind->'items') i)='["9105","9103","9101"]'::jsonb, ind::text;
 ASSERT d#>>'{material_priority_v1,unsupported_distinctions,0,state}'='ESTABLISHED';
 re:=d#>'{material_priority_v1,requirement_exceptions}';
 ASSERT re->>'assessment_state' IN ('CURRENT','STALE','NOT_ESTABLISHED','CONFLICT') AND re->>'evidence_limitation'='PLANNING_EVIDENCE_ONLY', re::text;
 ASSERT d#>>'{independent_material_evidence,state}' IS NOT DISTINCT FROM (app_private.material_readiness_serving_v1(true)->>'state');
 -- no diagnostic payload in the management section
 ASSERT d::text NOT LIKE '%EI_EXCEPTION_DIAGNOSTICS%' AND d::text NOT LIKE '%navigation_module%';
 -- diagnostics: separate on-screen section
 r:=periodic_private.section_v1(c,ops,'exception_diagnostics',200,0,false); dg:=r->'data';
 ASSERT dg->>'contract'='EI_EXCEPTION_DIAGNOSTICS_V1' AND dg->>'audience'='ON_SCREEN_ONLY' AND dg->>'include_in_documents'='false', r::text;
 ASSERT EXISTS(SELECT 1 FROM jsonb_array_elements(dg->'groups') g WHERE g->>'code'='QUEUE_EVIDENCE_REVIEW' AND (g->>'item_count')::int=1 AND g#>>'{items,0,key}'='23:X'), dg::text;
 ASSERT EXISTS(SELECT 1 FROM jsonb_array_elements(dg->'groups') g WHERE g->>'code'='IND_CONSUMPTION_MONTHS_MISSING') IS FALSE, 'all months observed by some item';
 ASSERT EXISTS(SELECT 1 FROM jsonb_array_elements(dg->'groups') g WHERE g->>'code'='IND_NEGATIVE_STOCK_REVIEW' AND g#>>'{items,0,stock_item_id}'='9104'), dg::text;
 ASSERT EXISTS(SELECT 1 FROM jsonb_array_elements(dg->'groups') g WHERE g->>'code'='IND_IND_DEMAND_SOURCE_REVIEW' AND g->'items' @> '[{"stock_item_id":9102}]'), dg::text;
 ASSERT (SELECT count(*)=count(DISTINCT g->>'code') FROM jsonb_array_elements(dg->'groups') g), 'duplicate groups';
 ASSERT NOT EXISTS(SELECT 1 FROM jsonb_array_elements(dg->'groups') g,jsonb_array_elements(g->'items') i GROUP BY g->>'code',i->>'key' HAVING count(*)>1), 'duplicate items';
 -- without the queue modules only the materials-authority groups remain
 r:=periodic_private.section_v1(c,'{}','exception_diagnostics',200,0,false);
 ASSERT r#>>'{data,batch_evidence_included}'='false' AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(r#>'{data,groups}') g WHERE g->>'item_type'='BATCH'), r::text;
 ASSERT periodic_private.section_v1(c||'{"capabilities":{"lenses":{}}}',ops,'exception_diagnostics',200,0,false)->>'status'='WITHHELD';
 -- stale stock: no ranking, named source on screen
 UPDATE public.tally_consumables_stock_snapshot SET as_of_date=current_date-20;
 UPDATE public.tally_fuel_stock_snapshot SET as_of_date=current_date-20;
 ind:=periodic_private.ind_priority_v1(true);
 ASSERT ind->>'state'='NOT_ESTABLISHED' AND ind->'items'='[]'::jsonb AND ind->'ranked_items'='null'::jsonb AND ind->'assessed_items'='null'::jsonb, ind::text;
 ASSERT EXISTS(SELECT 1 FROM jsonb_array_elements(periodic_private.exception_diagnostics_v1(false)->'groups') g WHERE g->>'code'='IND_STOCK_STALE' AND (g->>'item_count')::int=2);
 -- active pipeline coverage counts known blocks only
 r:=periodic_private.active_queue_coverage();
 ASSERT (r->>'matched_queue_rows')::int+(r->>'unmatched_rows')::int=(r->>'active_pipeline_rows')::int AND r ? 'evidence_review_batches', r::text;
 -- requirement evidence fails closed on a conflict and is never current when stale
 ASSERT periodic_private.requirement_assessment_v1('{"state":"SOURCE_IDENTITY_OR_EVIDENCE_CONFLICT","rows":[{}]}') ? 'rm_batches_by_category' IS FALSE;
 ASSERT periodic_private.requirement_assessment_v1('{"state":"STALE_DATE","rows":[]}')->>'assessment_state'='STALE';
 ASSERT periodic_private.requirement_assessment_v1(NULL)->>'assessment_state'='NOT_ESTABLISHED';
 -- documents never render the diagnostics section
 ASSERT NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.pronamespace IN ('public'::regnamespace,'periodic_private'::regnamespace)
   AND p.proname IN ('render','ei_periodic_report_document_v1','ei_periodic_generate_v1') AND p.prosrc LIKE '%exception_diagnostics%');
 RAISE NOTICE 'EI_EVIDENCE_641_REPORT_PASS elapsed_ms=%',round(extract(epoch from clock_timestamp()-t0)*1000);
END $rep$;

-- ---- privileges, ownership and settings -----------------------------------------------------------------------------------------------------
DO $acl$
DECLARE r record; role_name text;
BEGIN
 FOR r IN SELECT p.oid FROM pg_proc p WHERE p.proname IN ('peq_gate_state_v1','peq_batches_v1','peq_gate_summary_v1','ind_priority_v1','requirement_assessment_v1',
   'exception_diagnostics_v1','ind_history_months_v1','ind_requirement_core_v1') LOOP
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   ASSERT NOT has_function_privilege(role_name,r.oid,'EXECUTE'), role_name||' can execute '||r.oid::regprocedure;
  END LOOP;
  ASSERT NOT (SELECT prosecdef FROM pg_proc WHERE oid=r.oid), 'new functions run with the caller''s rights';
  ASSERT (SELECT provolatile FROM pg_proc WHERE oid=r.oid)<>'v', 'read only';
 END LOOP;
 FOR r IN SELECT d.* FROM e641_defs d LOOP
  ASSERT (SELECT proacl::text FROM pg_proc WHERE oid=r.fn::regprocedure) IS NOT DISTINCT FROM r.acl
    AND (SELECT prosecdef FROM pg_proc WHERE oid=r.fn::regprocedure)=r.prosecdef
    AND (SELECT proconfig::text FROM pg_proc WHERE oid=r.fn::regprocedure) IS NOT DISTINCT FROM r.cfg, 'ACL or settings changed: '||r.fn;
  ASSERT md5(pg_get_functiondef(r.fn::regprocedure))=r.h OR r.fn::regprocedure IN ('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure,
    'periodic_private.active_queue_coverage()'::regprocedure,'public.proc_pec_s5_unified_plan(date,date,integer,text,text,boolean)'::regprocedure), 'unexpected definition change: '||r.fn;
 END LOOP;
 RAISE NOTICE 'EI_EVIDENCE_641_ACL_PASS';
END $acl$;

-- ---- through the real public entry points as the API role -----------------------------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO authenticated;
SET LOCAL test.pec='yes';
SET LOCAL ROLE authenticated;
DO $api$
DECLARE m date:=date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date; r jsonb;
BEGIN
 ASSERT (public.proc_pec_s5_review_plan(m,m,5,'normal','hybrid',true)->>'total_candidates')::int>0;
 r:=public.ei_periodic_report_section_v1('daily',current_date-1,'exception_diagnostics',50,0);
 ASSERT r#>>'{data,contract}'='EI_EXCEPTION_DIAGNOSTICS_V1', r::text;
 r:=public.ei_periodic_report_section_v1('daily',current_date-1,'material_shortages',50,0);
 ASSERT r#>>'{data,queue_gate_summary,contract}'='PEQ_GATE_SUMMARY_V1' AND r#>>'{data,ind_requirement_priority,contract}'='IND_REQUIREMENT_PRIORITY_V1', left(r::text,500);
 BEGIN PERFORM periodic_private.exception_diagnostics_v1(true); RAISE EXCEPTION 'private helper reachable'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM app_private.ind_requirement_core_v1(m,m,'hybrid',true); RAISE EXCEPTION 'private core reachable'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RAISE NOTICE 'EI_EVIDENCE_641_API_ROLE_PASS';
END $api$;
RESET ROLE;

\ir ei-final-closure-evidence-641-rollback.sql
DO $rb$
DECLARE r record;
BEGIN
 FOR r IN SELECT * FROM e641_defs LOOP
  ASSERT md5(pg_get_functiondef(r.fn::regprocedure))=r.h, 'not restored: '||r.fn;
 END LOOP;
 ASSERT to_regprocedure('app_private.ind_requirement_core_v1(date,date,text,boolean)') IS NULL AND to_regprocedure('periodic_private.peq_gate_summary_v1()') IS NULL;
 RAISE NOTICE 'EI_EVIDENCE_641_ROLLBACK_PASS';
END $rb$;
ROLLBACK TO SAVEPOINT evidence641;
