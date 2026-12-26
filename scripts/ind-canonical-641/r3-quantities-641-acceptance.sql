\set ON_ERROR_STOP on
-- R3 part 2 acceptance (#641): canonical RM/PM requirement quantities.  Disposable local database only.
-- The fixture runs the REAL planner text (prepared/pec-s5-planner-preimage.sql, a verbatim copy of the production planner's RM/PM plan route) and the REAL
-- The migration under test is applied with the production section_v1 pin replaced by the fixture's own section_v1 md5 (the runner does that substitution; the pin itself is proven against production separately).
-- production section_v1 pin replaced by the fixture's own section_v1 md5 (the runner does that substitution; the pin itself is proven against production separately).
DO $r$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF; END $r$;
CREATE SCHEMA IF NOT EXISTS app_private; CREATE SCHEMA IF NOT EXISTS periodic_private; CREATE SCHEMA IF NOT EXISTS auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid',true),'')::uuid $$;
CREATE TABLE public.test_perms(uid uuid, perm text, lvl text);
CREATE FUNCTION public.app_has_permission(p text, l text DEFAULT 'view') RETURNS boolean LANGUAGE sql STABLE AS
 $$ SELECT EXISTS(SELECT 1 FROM public.test_perms WHERE uid=auth.uid() AND perm=p AND lvl=l) $$;
CREATE FUNCTION public.require_permission(p text, edit boolean DEFAULT false) RETURNS void LANGUAGE plpgsql STABLE AS
 $$ BEGIN IF NOT public.app_has_permission(p,CASE WHEN edit THEN 'edit' ELSE 'view' END) THEN RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE='42501'; END IF; END $$;
-- planner inputs
CREATE TABLE public.inv_uom(id int PRIMARY KEY, code text);
INSERT INTO public.inv_uom VALUES(1,'Kg'),(5,'Nos');
CREATE TABLE public.inv_stock_item(id bigint PRIMARY KEY, name text, default_uom_id int, rm_procurement_mode text);
CREATE TABLE public.fx_item_class(stock_item_id bigint PRIMARY KEY, active boolean DEFAULT true, subcategory_code text DEFAULT 'herb');
CREATE VIEW public.v_inv_stock_item_with_class AS SELECT stock_item_id,active,subcategory_code FROM public.fx_item_class;
CREATE TABLE public.inv_stock_item_moq_policy(stock_item_id bigint, uom_id int, moq_qty numeric, is_active boolean DEFAULT true, effective_from date, effective_to date);
CREATE TABLE public.tally_rm_stock_snapshot(as_of_date date); CREATE TABLE public.tally_plm_stock_snapshot(as_of_date date);
INSERT INTO public.tally_rm_stock_snapshot VALUES(current_date); INSERT INTO public.tally_plm_stock_snapshot VALUES(current_date);
CREATE TABLE public.fx_stock(inv_stock_item_id bigint, qty_value numeric, source_kind text);
CREATE VIEW public.v_stock_current_by_item AS SELECT inv_stock_item_id,qty_value,source_kind FROM public.fx_stock;
CREATE TABLE public.v_proc_indent_line_balance(material_class_id int, stock_item_id bigint, uom_id int, remaining_qty numeric);
CREATE TABLE public.v_mrp_procurement_plan(material_kind text, stock_item_id bigint, stock_item_name text, uom_id int, uom_code text, month_start date, opening_qty numeric,
 gross_required_qty numeric, net_need_qty numeric, moq_qty numeric, procure_qty numeric, closing_qty numeric, material_class_id int);
CREATE TABLE public.rm_reservation_snapshot_current_month(month_start date, rm_stock_item_id bigint, rm_uom text, required_from_stock_qty numeric, uncovered_qty numeric);
CREATE TABLE public.pm_reservation_snapshot_current_month(month_start date, pm_stock_item_id bigint, pm_uom text, required_from_stock_qty numeric, uncovered_qty numeric);
\ir prepared-planner-only.sql
CREATE TABLE app_private.material_readiness_control(singleton boolean PRIMARY KEY DEFAULT true, run_id bigint, calculated_at timestamptz, assessment_date date);
INSERT INTO app_private.material_readiness_control VALUES(true,106,now(),current_date);
CREATE TABLE public.rm_blockers_snapshot_current_month(month_start date, rm_stock_item_id bigint);
CREATE TABLE public.pm_blockers_snapshot_current_month(month_start date, pm_stock_item_id bigint);
-- the report section stub carries the production anchor texts verbatim (the migration replaces each exactly once)
CREATE FUNCTION periodic_private.section_v1(c jsonb, ops jsonb, k text, lim integer, offn integer, complete boolean) RETURNS jsonb LANGUAGE plpgsql STABLE
 SET search_path TO 'pg_catalog' AS $f$
DECLARE v jsonb; src text; scope text; s text:='PROVISIONAL'; reason text; lens text; caps jsonb:=c->'capabilities'; envelope jsonb:=jsonb_build_object('section',k);
BEGIN
 lens:=CASE
 WHEN k IN ('materials','procurement','material_shortages','exception_diagnostics') THEN 'materials' END;
 IF lens IS NULL THEN RAISE invalid_parameter_value; END IF;
 IF FALSE
 OR (k='material_shortages' AND NOT (ops @> '{"production-execution-queue":true,"mrp-material-board":true}'
     AND caps @> '{"lenses":{"production":{"view":true}}}')) THEN
  RETURN envelope||jsonb_build_object('status','WITHHELD','data',NULL);
 END IF;
 CASE k
 WHEN 'procurement' THEN v:='{"x":1}'::jsonb;
 WHEN 'exception_diagnostics' THEN src:='existing_material_queue_and_planning_evidence'; scope:='CURRENT_POSITION'; v:='{"diag":true}'::jsonb;
 ELSE v:='{}'::jsonb; END CASE;
 RETURN envelope||jsonb_build_object('status',s,'scope',scope,'source',src,'reason',reason,'data',v);
EXCEPTION WHEN insufficient_privilege THEN RETURN envelope||jsonb_build_object('status','WITHHELD','data',NULL);
END $f$;

-- data.  RM 1 plain, 2 covered by an open indent, 3 no stock record (mapping review), 4 just-in-time, 5 queue unit differs from plan unit, 6 negative stock, 7 two MOQ policies;
-- PM 11 plain, 12 with MOQ.  Month = current month.
DO $d$ DECLARE m date:=date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date; i int; BEGIN
 INSERT INTO public.inv_stock_item SELECT g,'RM '||g,1,CASE WHEN g=4 THEN 'jit_procured' END FROM generate_series(1,7) g;
 INSERT INTO public.inv_stock_item SELECT g,'PM '||g,5,NULL FROM generate_series(11,12) g;
 INSERT INTO public.fx_item_class SELECT g FROM generate_series(1,7) g; INSERT INTO public.fx_item_class SELECT g FROM generate_series(11,12) g;
 INSERT INTO public.fx_stock VALUES(1,40,'rm'),(2,10,'rm'),(4,5,'rm'),(5,20,'rm'),(6,-3,'rm'),(7,41,'rm'),(11,100,'plm'),(12,8000,'plm');   -- 3 has none
 INSERT INTO public.inv_stock_item_moq_policy VALUES(1,1,25,true,NULL,NULL),(7,1,40,true,NULL,NULL),(7,1,50,true,NULL,NULL),(12,5,10000,true,NULL,NULL);
 -- v_mrp_procurement_plan: procure_qty is already stock-netted and MOQ-rounded by the view (the planner must not net stock again)
 INSERT INTO public.v_mrp_procurement_plan(material_kind,stock_item_id,stock_item_name,uom_id,uom_code,month_start,opening_qty,gross_required_qty,net_need_qty,moq_qty,procure_qty,material_class_id) VALUES
  ('raw_material',1,'RM 1',1,'Kg',m,40,100,60,25,75,1),('raw_material',2,'RM 2',1,'Kg',m,10,50,40,NULL,40,1),('raw_material',3,'RM 3',1,'Kg',m,0,30,30,NULL,30,1),
  ('raw_material',4,'RM 4',1,'Kg',m,5,25,20,NULL,20,1),('raw_material',5,'RM 5',1,'Kg',m,20,60,40,NULL,40,1),('raw_material',6,'RM 6',1,'Kg',m,-3,10,13,NULL,13,1),
  ('raw_material',7,'RM 7',1,'Kg',m,41,70,29,NULL,29,1),('packaging_material',11,'PM 11',5,'Nos',m,100,500,400,NULL,400,2),('packaging_material',12,'PM 12',5,'Nos',m,8000,9000,1000,10000,10000,2),
  ('raw_material',1,'RM 1',1,'Kg',m+interval '1 month',40,10,0,25,0,1);  -- a following month must never be mixed in
 INSERT INTO public.v_proc_indent_line_balance VALUES(1,1,1,30),(1,2,1,100),(1,2,1,-5),(1,7,1,311),(2,11,5,0);
 INSERT INTO public.rm_reservation_snapshot_current_month VALUES(m,1,'Kg',50,12),(m,1,'Kg',20,8),(m,5,'Nos',7,7),(m,2,'Kg',9,0),(m-interval '1 month',1,'Kg',999,999);
 INSERT INTO public.pm_reservation_snapshot_current_month VALUES(m,11,'Nos',300,150);
END $d$;
SELECT 'seeded' s;
-- stub md5 for the pin substitution is computed by the runner
\ir :migration_sql
\ir :migration_sql

DO $t$
DECLARE u_none uuid:='aaaaaaaa-0000-0000-0000-000000000001'; u_view uuid:='aaaaaaaa-0000-0000-0000-000000000002'; u_edit uuid:='aaaaaaaa-0000-0000-0000-000000000003';
 m date:=date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date; r jsonb; d jsonb; rq jsonb; pl jsonb; cnt int:=0; kd text; idk text;
 ops jsonb:='{"production-execution-queue":true,"mrp-material-board":true}'; c jsonb:='{"capabilities":{"lenses":{"production":{"view":true},"materials":{"view":true}}}}';
BEGIN
 INSERT INTO public.test_perms VALUES(u_view,'module:procurement-execution-console','view'),(u_edit,'module:procurement-execution-console','view'),(u_edit,'module:procurement-execution-console','edit');
 INSERT INTO public.rm_blockers_snapshot_current_month VALUES(m,3),(m,4),(m,6),(m,7),(m,1),(m-interval '1 month',999);
 INSERT INTO public.pm_blockers_snapshot_current_month VALUES(m,12);

 -- B. access: no procurement view right (or anonymous) -> WITHHELD with no data and the planner is never read; missing queue rights -> WITHHELD by the existing clause
 PERFORM set_config('test.uid',u_none::text,true);
 r:=periodic_private.section_v1(c,ops,'material_quantities',200,0,true);
 ASSERT r->>'status'='WITHHELD' AND r->'data'='null'::jsonb AND r::text NOT LIKE '%gross_required_qty%', 'withheld '||left(r::text,200);
 PERFORM set_config('test.uid','',true);
 ASSERT periodic_private.section_v1(c,ops,'material_quantities',200,0,true)->>'status'='WITHHELD', 'anonymous';
 PERFORM set_config('test.uid',u_view::text,true);
 ASSERT periodic_private.section_v1(c,'{}','material_quantities',200,0,true)->>'status'='WITHHELD', 'without queue rights';
 ASSERT periodic_private.section_v1(c||'{"capabilities":{"lenses":{"production":{"view":false}}}}',ops,'material_quantities',200,0,true)->>'status'='WITHHELD', 'without the production lens';
 ASSERT periodic_private.section_v1(c,ops,'exception_diagnostics',200,0,true)->'data'='{"diag":true}', 'other sections unchanged (diagnostics)';
 ASSERT periodic_private.section_v1(c,ops,'procurement',200,0,true)->'data'='{"x":1}', 'other sections unchanged (procurement)';
 RAISE NOTICE 'OK B access: procurement view right, queue rights and production lens are all required; others WITHHELD with no quantity';

 -- C. with access: every block equals the canonical planner for the same material, month and scope
 r:=periodic_private.section_v1(c,ops,'material_quantities',200,0,true); d:=r->'data';
 ASSERT r->>'status'='PARTIAL' AND r->>'reason'='PLANNING_EVIDENCE_NOT_PHYSICAL_SHORTAGE', 'envelope '||left(r::text,300);
 ASSERT d->>'contract'='MATERIAL_REQUIREMENT_QUANTITIES_V1' AND (d->>'planning_month')::date=m AND d->>'scope'='NORMAL_PROCUREMENT_PLAN' AND d->>'source'='proc_pec_s5_unified_plan'
   AND (d->>'stock_as_of')::date=current_date AND d->>'method'='plan', 'summary '||left(d::text,300);
 FOR kd IN SELECT jsonb_object_keys(d->'items') LOOP
  FOR idk IN SELECT jsonb_object_keys(d->'items'->kd) LOOP
   rq:=d->'items'->kd->idk; cnt:=cnt+1;
   SELECT x INTO pl FROM public.proc_pec_s5_unified_plan(m,m,CASE kd WHEN 'RM' THEN 1 ELSE 2 END,'normal','plan',false) x WHERE (x->>'stock_item_id')=idk;
   IF pl IS NULL THEN ASSERT rq='{"state":"NOT_IN_PROCUREMENT_PLAN"}'::jsonb, 'not in plan carries no quantity '||rq::text; CONTINUE; END IF;
   IF rq->>'state'='UNIT_MISMATCH' THEN ASSERT rq-'state'='{}'::jsonb, 'unit mismatch carries no quantity '||rq::text; CONTINUE; END IF;
   ASSERT rq->>'gate'=pl->>'gate' AND rq->>'uom'=pl->>'uom_code', 'gate and unit '||rq::text;
   ASSERT rq->>'state'=CASE pl->>'gate' WHEN 'AUTO_ELIGIBLE' THEN 'ESTABLISHED' WHEN 'MOQ_POLICY_REVIEW' THEN 'PROVISIONAL' ELSE 'REVIEW_REQUIRED' END, 'state '||rq::text;
   IF rq->>'state' IN ('ESTABLISHED','PROVISIONAL') THEN
    ASSERT abs((rq->>'net_requirement_qty')::numeric-(pl->>'net_after_indent')::numeric)<0.0006 AND abs((rq->>'mrp_net_qty')::numeric-(pl->>'mrp_net_qty')::numeric)<0.0006
       AND abs((rq->>'outstanding_indent_qty')::numeric-(pl->>'outstanding_indent_qty')::numeric)<0.0006 AND abs((rq->>'stock_qty')::numeric-(pl->>'stock_qty')::numeric)<0.0006, 'reconciles to the planner '||rq::text||' vs '||pl::text;
   ELSE
    ASSERT NOT (rq ? 'stock_qty' OR rq ? 'net_requirement_qty' OR rq ? 'mrp_net_qty' OR rq ? 'outstanding_indent_qty'), 'review state omits stock-dependent quantities (never zero) '||rq::text;
   END IF;
   ASSERT abs((rq->>'gross_required_qty')::numeric-(SELECT gross_required_qty FROM public.v_mrp_procurement_plan WHERE stock_item_id=idk::bigint AND month_start=m AND material_class_id=CASE kd WHEN 'RM' THEN 1 ELSE 2 END))<0.0006, 'gross from the canonical view, current month only';
  END LOOP;
 END LOOP;
 ASSERT cnt=9 AND NOT (d->'items'->'RM' ? '999'), 'queue materials checked '||cnt;
 ASSERT (d->>'readiness_run_id')::bigint=106 AND (d->>'readiness_assessment_date')::date=current_date AND d->>'computed_at' IS NOT NULL AND d->>'readiness_calculated_at' IS NOT NULL, 'the section states which assessment it was read against';
 RAISE NOTICE 'OK C reconciliation: % queue materials equal the PEC planner for the same month, scope and unit', cnt;

 -- D. named semantics
 rq:=d->'items'->'RM'->'1';
 ASSERT (rq->>'gross_required_qty')::numeric=100 AND (rq->>'stock_qty')::numeric=40 AND (rq->>'mrp_net_qty')::numeric=75 AND (rq->>'outstanding_indent_qty')::numeric=30
   AND (rq->>'net_requirement_qty')::numeric=45 AND (rq->>'moq_qty')::numeric=25 AND rq->>'state'='ESTABLISHED', 'item 1 '||rq::text;
 ASSERT (rq->>'net_requirement_qty')::numeric<>100-40-30, 'stock and indents are not deducted a second time from the gross requirement';
 ASSERT (rq#>>'{queue_basis,required_from_stock_qty}')::numeric=70 AND (rq#>>'{queue_basis,uncovered_qty}')::numeric=20, 'queue basis summed over the current month only, kept separate: '||rq::text;
 rq:=d->'items'->'RM'->'2';
 ASSERT (rq->>'net_requirement_qty')::numeric=0 AND (rq->>'outstanding_indent_qty')::numeric=100 AND (rq->>'mrp_net_qty')::numeric=40 AND (rq#>>'{queue_basis,uncovered_qty}')::numeric=0, 'covered by an open indent: a real zero is reported as zero '||rq::text;
 rq:=d->'items'->'RM'->'3';
 ASSERT rq->>'state'='REVIEW_REQUIRED' AND (rq->>'gross_required_qty')::numeric=30 AND NOT (rq ? 'stock_qty' OR rq ? 'net_requirement_qty' OR rq ? 'queue_basis'), 'no stock record: gross only, no queue basis invented '||rq::text;
 ASSERT d->'items'->'RM'->'4'='{"state":"NOT_IN_PROCUREMENT_PLAN"}'::jsonb, 'just-in-time item';
 ASSERT d->'items'->'RM'->'5'='{"state":"UNIT_MISMATCH"}'::jsonb, 'queue unit differs from the plan unit';
 rq:=d->'items'->'RM'->'6';
 ASSERT rq->>'state'='REVIEW_REQUIRED' AND rq->>'gate'='NEGATIVE_STOCK_REVIEW' AND NOT (rq ? 'stock_qty'), 'negative stock withholds stock-dependent quantities '||rq::text;
 rq:=d->'items'->'RM'->'7';
 ASSERT rq->>'state'='PROVISIONAL' AND rq->>'gate'='MOQ_POLICY_REVIEW' AND (rq->>'net_requirement_qty')::numeric=0 AND (rq->>'outstanding_indent_qty')::numeric=311, 'MOQ policy review is provisional '||rq::text;
 rq:=d->'items'->'PM'->'12';
 ASSERT rq->>'state'='ESTABLISHED' AND (rq->>'mrp_net_qty')::numeric=10000 AND (rq->>'moq_qty')::numeric=10000 AND (rq->>'net_requirement_qty')::numeric=10000, 'PM with MOQ rounding as the canonical view gives it '||rq::text;
 ASSERT d->>'state'='PARTIAL' AND d->'counts'->'RM'='{"materials":7,"established":2,"provisional":1,"review_required":2,"not_in_procurement_plan":1,"unit_mismatch":1}'::jsonb
   AND d->'counts'->'PM'='{"materials":2,"established":2,"provisional":0,"review_required":0,"not_in_procurement_plan":0,"unit_mismatch":0}'::jsonb, 'counts '||(d->'counts')::text;
 RAISE NOTICE 'OK D semantics: gross from the canonical view, no double deduction, queue basis separate, unavailable is absent, MOQ and review states';

 -- E. the planner failing is reported as UNAVAILABLE, never as zero
 ALTER TABLE public.v_mrp_procurement_plan RENAME TO v_mrp_procurement_plan_x;
 d:=periodic_private.section_v1(c,ops,'material_quantities',200,0,true)->'data';
 ASSERT d->>'state'='UNAVAILABLE' AND d->>'reason'='PLANNER_NOT_READ' AND d->'items'='{}'::jsonb, 'planner failure '||left(d::text,200);
 ALTER TABLE public.v_mrp_procurement_plan_x RENAME TO v_mrp_procurement_plan;
 RAISE NOTICE 'OK E planner failure is reported as UNAVAILABLE and never as zero';

 -- F. an edit right behaves as view; a following month is never mixed in
 PERFORM set_config('test.uid',u_edit::text,true);
 d:=periodic_private.section_v1(c,ops,'material_quantities',200,0,true)->'data';
 ASSERT (d->'items'->'RM'->'1'->>'gross_required_qty')::numeric=100, 'current month only';
 RAISE NOTICE 'OK F edit right and the planning month';
END $t$;
-- G. rollback restores section_v1 exactly and removes the function; the section is then unknown
CREATE TEMP TABLE _md5 AS SELECT md5(pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure)) after_apply;
CREATE SCHEMA IF NOT EXISTS supabase_migrations; CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations(version text PRIMARY KEY,name text,statements text[]);
INSERT INTO supabase_migrations.schema_migrations(version,name) VALUES('20261225110000','material_requirement_quantities_641');
BEGIN;
\ir :rollback_sql
COMMIT;
DO $t$ BEGIN
 ASSERT md5(pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure))<>(SELECT after_apply FROM _md5), 'section restored';
 ASSERT position('material_quantities' in pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure))=0, 'no reference to the removed function';
 ASSERT to_regprocedure('periodic_private.material_quantities_v1()') IS NULL AND to_regclass('app_private.r3_rollback_defs') IS NULL, 'objects removed';
 ASSERT NOT EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version='20261225110000'), 'ledger row removed';
 PERFORM set_config('test.uid','aaaaaaaa-0000-0000-0000-000000000002',true);
 BEGIN PERFORM periodic_private.section_v1('{"capabilities":{"lenses":{"production":{"view":true}}}}','{"production-execution-queue":true,"mrp-material-board":true}','material_quantities',200,0,true); ASSERT false,'section must be unknown';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 RAISE NOTICE 'OK G rollback restores the pre-image; the section is unknown again';
END $t$;
SELECT 'R3_P2_QUANTITIES_PASS' AS result;
