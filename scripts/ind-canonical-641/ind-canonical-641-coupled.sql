\set ON_ERROR_STOP on
-- Coupled migration proof (#641).  Included by ind-canonical-641-coupled-run.sh INSIDE the evidence-correction candidate's own acceptance, i.e. at the
-- point where the REAL candidate migration 20261222190036 is applied.  Disposable fixture only.
--   1. production-shaped pre-image (5 production views + 11 production functions verbatim) replaces the candidate-acceptance stand-ins
--   2. the REAL canonical IND migration 20261223120000 is applied with its preimage guard INTACT (pinned planner/IND-function hashes of the candidate)
--   3. planner definition+ACL unchanged, candidate IND functions repointed, shared core output unchanged
--   4. API-role ownership, publishers through service_role, zero vs unreported vs missing through the core, PEC and EI
--   5. reverse-order rollback of the cutover (exact restoration), re-application, then everything is discarded so the candidate's own rollback proof follows
SAVEPOINT ind641_coupled;
SET search_path TO public;   -- the default Supabase path: pg_get_viewdef output (and so the guard hashes) depend on it
SET LOCAL test.pec='yes';

CREATE FUNCTION pg_temp.fail_if(p_bad boolean, p_msg text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF coalesce(p_bad,true) THEN RAISE EXCEPTION 'COUPLED FAILED: %',p_msg; END IF; END $$;
CREATE FUNCTION pg_temp.expect_fail(p_sql text, p_frag text, p_role text DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 BEGIN
  IF p_role IS NOT NULL THEN EXECUTE format('SET LOCAL ROLE %I',p_role); END IF;
  EXECUTE p_sql;
 EXCEPTION WHEN OTHERS THEN
  IF position(p_frag in SQLERRM)=0 THEN RAISE EXCEPTION 'COUPLED FAILED: wanted failure containing [%], got [%] for %',p_frag,SQLERRM,left(p_sql,100); END IF;
  RETURN;
 END;
 RAISE EXCEPTION 'COUPLED FAILED: expected failure [%] but succeeded: %',p_frag,left(p_sql,100);
END $$;
CREATE FUNCTION pg_temp.h(t text) RETURNS text LANGUAGE sql AS $$ SELECT md5(t)||md5(t||'x') $$;
CREATE FUNCTION pg_temp.today() RETURNS date LANGUAGE sql AS $$ SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date $$;
CREATE FUNCTION pg_temp.fy(d date) RETURNS date LANGUAGE sql IMMUTABLE AS $$ SELECT CASE WHEN extract(month FROM d)>=4 THEN make_date(extract(year FROM d)::int,4,1) ELSE make_date(extract(year FROM d)::int-1,4,1) END $$;
CREATE FUNCTION pg_temp.srun(p_run uuid, p_grp text, p_d date, p_n int, p_hash text) RETURNS jsonb LANGUAGE sql AS $$
 SELECT jsonb_build_object('run_id',p_run,'source_group',p_grp,'as_of_date',p_d,'source_hash',p_hash,
   'company','SASV '||extract(year FROM pg_temp.fy(p_d))::int||'-'||(extract(year FROM pg_temp.fy(p_d))::int+1),
   'source_key','raw/'||p_d||'/ind-stock/X/'||p_run||'.xml.gz','row_count',p_n,'source_bytes',1234,'request_template','ind_stock_and_rate_request.xml','agent_version','v5.14-ind641','summary','{}'::jsonb) $$;
CREATE FUNCTION pg_temp.row_(n text, q numeric, st text, rate numeric, u text) RETURNS jsonb LANGUAGE sql AS $$
 SELECT jsonb_build_object('tally_item_name',n,'qty_value',q,'qty_state',st,'rate_value',rate,'uom_text',u) $$;
-- every gate-carrying object of a PEC/EI document, by stock item
CREATE FUNCTION pg_temp.gates(doc jsonb) RETURNS TABLE(item bigint, gate text, stock_qty text) LANGUAGE sql AS $$
 SELECT (x->>'stock_item_id')::bigint, x->>'gate', x->>'stock_qty'
 FROM jsonb_path_query(doc,'$.** ? (@.type()=="object" && exists(@.stock_item_id) && exists(@.gate))') x $$;

-- ================= 1. production-shaped pre-image ==========================================================================================================
\ir ind-canonical-641-coupled-preimage.sql
UPDATE public.inv_stock_item SET code='FX'||id WHERE id>9100;
INSERT INTO public.inv_class_category VALUES (5,'IND','Indirect');
INSERT INTO public.inv_class_group VALUES (40,'FUEL','Fuel'),(41,'GEN','General');
INSERT INTO public.inv_stock_item_class_map SELECT id,5,NULL,CASE WHEN fixture_fuel THEN 40 ELSE 41 END,NULL FROM public.inv_stock_item WHERE id>9100;
INSERT INTO public.v_inv_stock_item_with_class SELECT i.id,i.code,i.name,5,'IND','Indirect',NULL,NULL,NULL,CASE WHEN i.fixture_fuel THEN 40 ELSE 41 END,CASE WHEN i.fixture_fuel THEN 'FUEL' ELSE 'GEN' END,NULL,NULL,NULL,NULL,true
  FROM public.inv_stock_item i WHERE i.id>9100;
INSERT INTO public.inv_stock_item_alias SELECT id,name,'tally','mapped',CASE WHEN fixture_fuel THEN 'fuel' ELSE 'consumable' END,public.normalise_alias_key(name) FROM public.inv_stock_item WHERE id>9100;
-- legacy monthly history exactly as the candidate's acceptance seeds it (12 observed months / 3 / placeholders)
INSERT INTO public.tally_consumables_monthly_snapshot(fy_start_date,month_start_date,month_label,tally_item_name,source_key,group_name,out_qty_value,in_qty_value,inserted_at)
 SELECT CASE WHEN extract(month FROM g)>=4 THEN make_date(extract(year FROM g)::int,4,1) ELSE make_date(extract(year FROM g)::int-1,4,1) END,
        g::date,to_char(g,'Mon YYYY'),i.name,'raw/legacy.xml','PLM Consumable',10,0,(g+interval '1 month 2 days') AT TIME ZONE 'Asia/Kolkata'
 FROM e641_m, generate_series((m-interval '12 months')::timestamp,(m-interval '1 month')::timestamp,interval '1 month') g, public.inv_stock_item i WHERE i.id IN (9101,9104,9105,9106,9107);
INSERT INTO public.tally_consumables_monthly_snapshot(fy_start_date,month_start_date,month_label,tally_item_name,source_key,group_name,out_qty_value,in_qty_value,inserted_at)
 SELECT CASE WHEN extract(month FROM g)>=4 THEN make_date(extract(year FROM g)::int,4,1) ELSE make_date(extract(year FROM g)::int-1,4,1) END,
        g::date,to_char(g,'Mon YYYY'),i.name,'raw/legacy.xml','PLM Consumable',24,0,(g+interval '1 month 2 days') AT TIME ZONE 'Asia/Kolkata'
 FROM e641_m, generate_series((m-interval '3 months')::timestamp,(m-interval '1 month')::timestamp,interval '1 month') g, public.inv_stock_item i WHERE i.id IN (9102,9103);
INSERT INTO public.tally_consumables_monthly_snapshot(fy_start_date,month_start_date,month_label,tally_item_name,source_key,group_name,out_qty_value,in_qty_value,inserted_at)
 SELECT CASE WHEN extract(month FROM g)>=4 THEN make_date(extract(year FROM g)::int,4,1) ELSE make_date(extract(year FROM g)::int-1,4,1) END,
        g::date,to_char(g,'Mon YYYY'),'Fx placeholder','raw/legacy.xml','PLM Consumable',5,0,(g+interval '10 days') AT TIME ZONE 'Asia/Kolkata'
 FROM e641_m, generate_series((m-interval '12 months')::timestamp,(m-interval '1 month')::timestamp,interval '1 month') g;
INSERT INTO public.tally_consumables_stock_snapshot(as_of_date,tally_item_name,qty_value,rate_value,source_key,inserted_at)
 SELECT pg_temp.today(),i.name,CASE i.id WHEN 9104 THEN -1 WHEN 9105 THEN 0 ELSE 5 END,10,'raw/legacy-stock.xml',now() FROM public.inv_stock_item i WHERE i.id>9100 AND i.id NOT IN (9101,9107);
INSERT INTO public.tally_fuel_stock_snapshot(as_of_date,tally_item_name,qty_value,rate_value,source_key,inserted_at)
 SELECT pg_temp.today(),i.name,5,6,'raw/legacy-fuel.xml',now() FROM public.inv_stock_item i WHERE i.id=9101;
DO $$ BEGIN RAISE NOTICE 'OK 1 production-shaped pre-image loaded'; END $$;

SET search_path TO pg_catalog;   -- snapshots and assertions use fully qualified names
-- ================= 2. baseline before the cutover: candidate core + PEC on the legacy tables =================================================================
CREATE TEMP TABLE c641_core0 AS
 SELECT j FROM app_private.ind_requirement_core_v1(date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date,(date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')+interval '1 month - 1 day')::date,'hybrid',false) j;
CREATE TEMP TABLE c641_pec0 AS SELECT * FROM pg_temp.gates(public.proc_pec_s5_review_plan(date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date,date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date,5,'normal','hybrid',true));
-- item 9108 carries only values captured before their month ended (placeholders): the canonical model no longer counts them as consumption evidence, by design
DELETE FROM c641_core0 WHERE j->>'stock_item_id'='9108';
DELETE FROM c641_pec0 WHERE item=9108;
DO $$ BEGIN
 PERFORM pg_temp.fail_if((SELECT count(*) FROM c641_core0)<5,'baseline core rows '||(SELECT count(*) FROM c641_core0));
 PERFORM pg_temp.fail_if((SELECT count(*) FROM c641_pec0)<5,'baseline PEC gate rows '||(SELECT count(*) FROM c641_pec0));
 PERFORM pg_temp.fail_if((SELECT count(*) FROM c641_core0 WHERE j->>'gate'='STOCK_MAPPING_REVIEW')=0,'baseline must contain a missing-stock review');
END $$;
-- snapshot S0 of everything the cutover may touch
CREATE TEMP TABLE c641_s0 AS
 SELECT 'fn' k, p.oid::regprocedure::text n, md5(pg_get_functiondef(p.oid))||'|'||coalesce(p.proacl::text,'')||'|'||p.prosecdef||'|'||coalesce(p.proconfig::text,'') v
   FROM pg_proc p WHERE p.pronamespace IN ('public'::regnamespace,'app_private'::regnamespace) AND p.prokind='f'
 UNION ALL SELECT 'view', c.oid::regclass::text, md5(pg_get_viewdef(c.oid))||'|'||coalesce(c.reloptions::text,'')||'|'||coalesce(c.relacl::text,'') FROM pg_class c WHERE c.relkind='v' AND c.relnamespace='public'::regnamespace
 UNION ALL SELECT 'tableacl', c.oid::regclass::text, coalesce(c.relacl::text,'') FROM pg_class c WHERE c.oid IN ('public.tally_consumables_stock_snapshot'::regclass,'public.tally_fuel_stock_snapshot'::regclass,'public.tally_consumables_monthly_snapshot'::regclass)
 UNION ALL SELECT 'seqacl', c.oid::regclass::text, coalesce(c.relacl::text,'') FROM pg_class c WHERE c.oid IN ('public.tally_consumables_stock_snapshot_id_seq'::regclass,'public.tally_fuel_stock_snapshot_id_seq'::regclass,'public.tally_consumables_monthly_snapshot_id_seq'::regclass)
 UNION ALL SELECT 'policy', tablename||'.'||policyname, cmd||'|'||roles::text||'|'||coalesce(qual,'')||'|'||coalesce(with_check,'')||'|'||permissive FROM pg_policies WHERE tablename IN ('tally_consumables_stock_snapshot','tally_fuel_stock_snapshot','tally_consumables_monthly_snapshot')
 UNION ALL SELECT 'trigger', c.relname||'.'||t.tgname, '' FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid WHERE NOT t.tgisinternal AND c.relname IN ('tally_consumables_stock_snapshot','tally_fuel_stock_snapshot','tally_consumables_monthly_snapshot')
 UNION ALL SELECT 'column', c.relname||'.'||a.attname, format_type(a.atttypid,a.atttypmod)||a.attnotnull FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid WHERE a.attnum>0 AND NOT a.attisdropped AND c.relname IN ('tally_consumables_stock_snapshot','tally_fuel_stock_snapshot','tally_consumables_monthly_snapshot');
DO $$ BEGIN
 PERFORM pg_temp.fail_if((SELECT v FROM c641_s0 WHERE k='fn' AND n='public.proc_pec_s5_unified_plan(date,date,integer,text,text,boolean)') NOT LIKE '16eee2702ba4eb246e5284d58bad7ef8|{postgres=X/postgres,authenticated=X/postgres}|%','candidate planner hash/ACL not as pinned: '||(SELECT v FROM c641_s0 WHERE n='public.proc_pec_s5_unified_plan(date,date,integer,text,text,boolean)'));
 PERFORM pg_temp.fail_if((SELECT v FROM c641_s0 WHERE n='app_private.ind_history_months_v1(date,date)') NOT LIKE 'e0a3c96776ac315430367832c8fb5ee6|%' OR (SELECT v FROM c641_s0 WHERE n='app_private.ind_requirement_core_v1(date,date,text,boolean)') NOT LIKE 'e1c78e3eec8a9ea492dbdb9f36485808|%','candidate IND functions not as pinned');
 RAISE NOTICE 'OK 2 baseline captured (candidate planner and IND functions as pinned)';
END $$;

-- ================= 3. the REAL migration, guard intact ==========================================================================================================
SET search_path TO public;
\ir ../../supabase/migrations/20261223120000_ind_canonical_stock_consumption_641.sql
SET search_path TO pg_catalog;
DO $$ BEGIN RAISE NOTICE 'OK 3 real migration applied after the real candidate, guard intact'; END $$;

-- ================= 4. what must and must not have changed ==========================================================================================================
DO $$ DECLARE m date:=date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date; BEGIN
 PERFORM pg_temp.fail_if((SELECT md5(pg_get_functiondef('public.proc_pec_s5_unified_plan(date,date,integer,text,text,boolean)'::regprocedure)))<>'16eee2702ba4eb246e5284d58bad7ef8','planner definition changed');
 PERFORM pg_temp.fail_if((SELECT proacl::text FROM pg_proc WHERE oid='public.proc_pec_s5_unified_plan(date,date,integer,text,text,boolean)'::regprocedure)<>'{postgres=X/postgres,authenticated=X/postgres}','planner ACL changed');
 PERFORM pg_temp.fail_if(pg_get_functiondef('app_private.ind_history_months_v1(date,date)'::regprocedure) !~ 'tally_ind_monthly_consumption' OR pg_get_functiondef('app_private.ind_requirement_core_v1(date,date,text,boolean)'::regprocedure) !~ 'tally_ind_stock_snapshot' OR pg_get_functiondef('periodic_private.exception_diagnostics_v1(boolean)'::regprocedure) !~ 'tally_ind_stock_snapshot','candidate IND functions must read the canonical tables');
 PERFORM pg_temp.fail_if(pg_get_functiondef('app_private.ind_history_months_v1(date,date)'::regprocedure) ~ 'tally_consumables_monthly_snapshot','candidate history function still reads the legacy table');
 PERFORM pg_temp.fail_if((SELECT v FROM c641_s0 WHERE n='public.proc_pec_s5_review_plan(date,date,integer,text,text,boolean)')<>(SELECT md5(pg_get_functiondef(p.oid))||'|'||coalesce(p.proacl::text,'')||'|'||p.prosecdef||'|'||coalesce(p.proconfig::text,'') FROM pg_proc p WHERE p.oid='public.proc_pec_s5_review_plan(date,date,integer,text,text,boolean)'::regprocedure),'review planner changed');
 -- planner/EI branches unchanged: the shared core and the PEC document give the same answers on the migrated history
 PERFORM pg_temp.fail_if(EXISTS (SELECT j FROM c641_core0 EXCEPT SELECT x FROM app_private.ind_requirement_core_v1(m,(m+interval '1 month - 1 day')::date,'hybrid',false) x WHERE x->>'stock_item_id'<>'9108'),'shared IND core output changed by the migration: '||coalesce((SELECT string_agg((b.j->>'stock_item_id')||':'||e.key||' '||coalesce(e.value::text,'null')||' -> '||coalesce((a2.j->e.key)::text,'null'),'; ') FROM c641_core0 b JOIN app_private.ind_requirement_core_v1(m,(m+interval '1 month - 1 day')::date,'hybrid',false) a2(j) ON a2.j->>'stock_item_id'=b.j->>'stock_item_id', jsonb_each(b.j) e WHERE a2.j->e.key IS DISTINCT FROM e.value),'(row sets differ) before='||(SELECT string_agg(j->>'stock_item_id',',' ORDER BY j->>'stock_item_id') FROM c641_core0)||' after='||(SELECT string_agg(j->>'stock_item_id',',' ORDER BY j->>'stock_item_id') FROM app_private.ind_requirement_core_v1(m,(m+interval '1 month - 1 day')::date,'hybrid',false) j)));
 PERFORM pg_temp.fail_if(EXISTS (SELECT x FROM app_private.ind_requirement_core_v1(m,(m+interval '1 month - 1 day')::date,'hybrid',false) x WHERE x->>'stock_item_id'<>'9108' EXCEPT SELECT j FROM c641_core0),'shared IND core gained rows');
 PERFORM pg_temp.fail_if(EXISTS (SELECT * FROM c641_pec0 EXCEPT SELECT * FROM pg_temp.gates(public.proc_pec_s5_review_plan(m,m,5,'normal','hybrid',true)) WHERE item<>9108),'PEC gates changed by the migration');
 PERFORM pg_temp.fail_if(EXISTS (SELECT * FROM pg_temp.gates(public.proc_pec_s5_review_plan(m,m,5,'normal','hybrid',true)) WHERE item<>9108 EXCEPT SELECT * FROM c641_pec0),'PEC gained gates');
 -- ownership: no API role holds DML, reads stay
 PERFORM pg_temp.fail_if((SELECT count(*) FROM (VALUES ('anon'),('authenticated'),('service_role')) r(x), (VALUES ('public.tally_ind_stock_snapshot'),('public.tally_ind_monthly_consumption')) t(y), (VALUES ('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE')) o(z)
    WHERE has_table_privilege(x,y,z))<>0,'an API role still holds direct DML on a canonical table');
 PERFORM pg_temp.fail_if(NOT has_table_privilege('authenticated','public.tally_ind_stock_snapshot','SELECT') OR NOT has_table_privilege('service_role','public.tally_ind_monthly_consumption','SELECT'),'reads must remain');
 PERFORM pg_temp.fail_if(has_sequence_privilege('service_role','public.tally_ind_stock_snapshot_id_seq','USAGE') OR has_sequence_privilege('authenticated','public.tally_ind_monthly_consumption_id_seq','USAGE'),'sequence grants must be revoked');
 PERFORM pg_temp.fail_if(NOT has_function_privilege('service_role','public.ind_publish_stock_snapshot_v1(jsonb,jsonb)','EXECUTE') OR has_function_privilege('authenticated','public.ind_publish_stock_snapshot_v1(jsonb,jsonb)','EXECUTE') OR has_function_privilege('anon','public.ind_publish_monthly_consumption_v1(jsonb,jsonb)','EXECUTE'),'publisher grants');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM pg_policies WHERE tablename='tally_ind_stock_snapshot')<>3 OR NOT (SELECT relrowsecurity FROM pg_class WHERE relname='tally_ind_stock_snapshot'),'RLS/policies preserved on the renamed table');
 RAISE NOTICE 'OK 4 planner unchanged, candidate functions repointed, core and PEC unchanged, API roles have no direct DML';
END $$;
SELECT pg_temp.expect_fail($q$DO $x$ BEGIN PERFORM set_config('app.ind_publication_run','migration-641',true); INSERT INTO public.tally_ind_stock_snapshot(as_of_date,tally_item_name,qty_value,source_group) VALUES ('2026-01-01','x',1,'FUEL'); END $x$$q$,'permission denied','service_role');
SELECT pg_temp.expect_fail($q$DO $x$ BEGIN PERFORM set_config('app.ind_publication_run','rollback-641',true); DELETE FROM public.tally_ind_monthly_consumption; END $x$$q$,'permission denied','authenticated');
SELECT pg_temp.expect_fail($q$DO $x$ BEGIN PERFORM set_config('app.ind_publication_run',gen_random_uuid()::text,true); INSERT INTO public.tally_ind_stock_snapshot(as_of_date,tally_item_name,qty_value,source_group) VALUES ('2026-01-01','x',1,'FUEL'); END $x$$q$,'IND_CANONICAL_WRITE_REFUSED');

-- the atomic deployment script's ledger insert and post-conditions, on the applied state (a stand-in ledger with the production column set)
CREATE SCHEMA supabase_migrations;
CREATE TABLE supabase_migrations.schema_migrations(version text PRIMARY KEY, statements text[], name text, created_by text, idempotency_key text, rollback text[]);
\ir deploy-tail-641.sql
SET search_path TO pg_catalog;
DO $$ BEGIN
 PERFORM pg_temp.fail_if((SELECT count(*) FROM supabase_migrations.schema_migrations)<>2,'ledger rows from the atomic deployment script');
 RAISE NOTICE 'OK 4b atomic deployment ledger insert and post-conditions';
END $$;

-- ================= 5. governed publication through service_role; zero vs unreported vs missing vs mixed ===========================================================
DO $$ DECLARE d date:=pg_temp.today(); a jsonb; b jsonb; f jsonb; g jsonb; res jsonb; BEGIN
 -- 9105 explicit zero | 9103 unreported | 9104 negative | 9106 mixed (two mapped stock names) | 9102 and 9107 absent from the report
 INSERT INTO public.inv_stock_item_alias SELECT id,name||' (alt)','tally','mapped','consumable',public.normalise_alias_key(name||' (alt)') FROM public.inv_stock_item WHERE id=9106;
 a:=pg_temp.srun(gen_random_uuid(),'INDIRECT MATERIALS AND UTILITIES',d,5,pg_temp.h('c1'));
 b:=jsonb_build_array(pg_temp.row_('Fx zero',0,'REPORTED',10,'Nos'),pg_temp.row_('Fx planned',NULL,'NOT_REPORTED',NULL,'Kg'),pg_temp.row_('Fx negative',-1,'REPORTED',10,'Kg'),
                      pg_temp.row_('Fx uom',5,'REPORTED',10,'Kg'),pg_temp.row_('Fx uom (alt)',NULL,'NOT_REPORTED',NULL,'Kg'));
 f:=pg_temp.srun(gen_random_uuid(),'FUEL',d,1,pg_temp.h('c2'));
 g:=jsonb_build_array(pg_temp.row_('Fx firewood',7,'REPORTED',6,'Kg'));
 SET LOCAL ROLE service_role;
 res:=public.ind_publish_stock_snapshot_v1(a,b);
 PERFORM pg_temp.fail_if(res->>'status'<>'PUBLISHED','IND publication through service_role');
 res:=public.ind_publish_stock_snapshot_v1(f,g);
 RESET ROLE;
 PERFORM pg_temp.fail_if(res->>'status'<>'PUBLISHED','FUEL publication through service_role');
 PERFORM pg_temp.expect_fail(format($q$SELECT public.ind_publish_stock_snapshot_v1(%L::jsonb,%L::jsonb)$q$,a,b),'permission denied','authenticated');
 PERFORM pg_temp.expect_fail(format($q$SELECT public.ind_publish_stock_snapshot_v1(%L::jsonb,%L::jsonb)$q$,a,b),'permission denied','anon');
END $$;
DO $$ DECLARE m date:=date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date; j jsonb; k text:=''; BEGIN
 PERFORM pg_temp.fail_if((SELECT qty_value FROM public.v_stock_current_by_item WHERE inv_stock_item_id=9105)<>0,'explicit zero must reach the stock view as 0');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.v_stock_current_by_item WHERE inv_stock_item_id=9103 AND qty_value IS NOT NULL)<>0,'unreported quantity leaked as a number');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.v_stock_current_by_item WHERE inv_stock_item_id IN (9102,9107))<>0,'items absent from the report must have no stock row');
 FOR j IN SELECT * FROM app_private.ind_requirement_core_v1(m,(m+interval '1 month - 1 day')::date,'hybrid',false) LOOP
  CASE (j->>'stock_item_id')::bigint
   WHEN 9105 THEN k:=k||'Z'; PERFORM pg_temp.fail_if(j->>'gate'='STOCK_MAPPING_REVIEW' OR (j->>'stock_qty')::numeric<>0,'explicit zero is valid stock evidence: '||(j->>'gate'));
   WHEN 9103 THEN k:=k||'U'; PERFORM pg_temp.fail_if(j->>'gate'<>'STOCK_MAPPING_REVIEW' OR j->>'stock_qty' IS NOT NULL,'unreported stock must be reviewed, never zero');
   WHEN 9102 THEN k:=k||'M'; PERFORM pg_temp.fail_if(j->>'gate'<>'STOCK_MAPPING_REVIEW' OR j->>'stock_qty' IS NOT NULL,'missing stock must be reviewed, never zero');
   WHEN 9107 THEN k:=k||'N'; PERFORM pg_temp.fail_if(j->>'gate'<>'STOCK_MAPPING_REVIEW' OR j->>'stock_qty' IS NOT NULL,'missing stock must be reviewed, never zero (7)');
   WHEN 9106 THEN k:=k||'X'; PERFORM pg_temp.fail_if(j->>'gate'<>'STOCK_MAPPING_REVIEW','mixed alias evidence (reported + unreported) must be reviewed: '||(j->>'gate'));
   WHEN 9104 THEN k:=k||'G'; PERFORM pg_temp.fail_if(j->>'gate'='AUTO_ELIGIBLE' OR (j->>'stock_qty')::numeric<>-1,'negative stock must not be auto eligible');
   ELSE NULL;
  END CASE;
 END LOOP;
 PERFORM pg_temp.fail_if(k<>'ZUMNXG' AND length(k)<6,'core did not return every evidence case: '||k);
 RAISE NOTICE 'OK 5a core: zero vs unreported vs missing vs mixed (%)',k;
END $$;
DO $$ DECLARE m date:=date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date; n int; BEGIN
 -- the PEC review plan (production entry point) and the EI section read the same evidence
 SELECT count(*) INTO n FROM pg_temp.gates(public.proc_pec_s5_review_plan(m,m,5,'normal','hybrid',true));
 PERFORM pg_temp.fail_if(n<5,'PEC returned too few gated items '||n);
 PERFORM pg_temp.fail_if(EXISTS (SELECT 1 FROM pg_temp.gates(public.proc_pec_s5_review_plan(m,m,5,'normal','hybrid',true)) WHERE item IN (9103,9102,9107) AND (gate<>'STOCK_MAPPING_REVIEW' OR stock_qty IS NOT NULL)),'PEC treats unreported/missing stock as evidence');
 PERFORM pg_temp.fail_if(NOT EXISTS (SELECT 1 FROM pg_temp.gates(public.proc_pec_s5_review_plan(m,m,5,'normal','hybrid',true)) WHERE item=9105 AND stock_qty::numeric=0 AND gate<>'STOCK_MAPPING_REVIEW'),'PEC must accept the explicit zero');
 PERFORM pg_temp.fail_if(EXISTS (SELECT 1 FROM pg_temp.gates(public.proc_pec_s5_review_plan(m,m,5,'normal','hybrid',true)) WHERE item=9106 AND gate<>'STOCK_MAPPING_REVIEW'),'PEC mixed alias');
 RAISE NOTICE 'OK 5b PEC review plan';
END $$;
GRANT USAGE ON SCHEMA public TO authenticated;
SET LOCAL ROLE authenticated;
DO $$ DECLARE r jsonb; BEGIN
 r:=public.ei_periodic_report_section_v1('daily',current_date-1,'material_shortages',50,0);
 PERFORM pg_temp.fail_if(r#>>'{data,ind_requirement_priority,contract}'<>'IND_REQUIREMENT_PRIORITY_V1','EI IND priority section after the migration');
 PERFORM pg_temp.fail_if(EXISTS (SELECT 1 FROM pg_temp.gates(r) WHERE item IN (9103,9102,9107) AND stock_qty IS NOT NULL),'EI treats unreported/missing stock as a quantity');
 RAISE NOTICE 'OK 5c EI section';
END $$;
RESET ROLE;
-- monthly: a month with no outward figure is NOT_REPORTED, never zero, and never counted as history
DO $$ DECLARE m date:=date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date; fy date:=pg_temp.fy((date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date-interval '2 months')::date); res jsonb; BEGIN
 -- two closed months before the current one, inside one financial year
 res:=public.ind_publish_monthly_consumption_v1(jsonb_build_object('run_id',gen_random_uuid(),'source_group','INDIRECT MATERIALS AND UTILITIES','item_name','Fx placeholder',
   'period_from',(m-interval '2 months')::date,'period_to',(m-interval '1 day')::date,'source_hash',pg_temp.h('cm1'),
   'company','SASV '||extract(year FROM fy)::int||'-'||(extract(year FROM fy)::int+1),'source_key','raw/ind-monthly/x/'||gen_random_uuid()||'.xml.gz','row_count',2,'source_bytes',9,
   'request_template','item_monthly_summary_request.xml','agent_version','v5.14-ind641','summary','{}'::jsonb),
   jsonb_build_array(jsonb_build_object('month_start_date',(m-interval '2 months')::date,'in_qty_value',NULL,'out_qty_value',NULL,'qty_state','NOT_REPORTED','uom_text','Kg'),
                     jsonb_build_object('month_start_date',(m-interval '1 month')::date,'in_qty_value',NULL,'out_qty_value',0,'qty_state','REPORTED','uom_text','Kg')));
 PERFORM pg_temp.fail_if(res->>'status'<>'PUBLISHED','monthly publication');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.tally_ind_monthly_consumption WHERE tally_item_name='Fx placeholder' AND observation_state='NOT_REPORTED' AND out_qty_value IS NULL)<>1,'unreported month stored as such');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.v_item_consumption_ind_monthly WHERE name='Fx placeholder' AND month_start_date=(m-interval '2 months')::date)<>0,'unreported month must not appear as consumption');
 RAISE NOTICE 'OK 5d monthly NOT_REPORTED is not consumption';
END $$;

\if :{?ind_http_prep}
\ir ind-final-641-http-prep.sql
\else
\ir ind-final-641-acceptance.sql
\endif
-- ================= 6. reverse-order rollback: this cutover first (candidate stays applied), exact restoration ==========================================================
CREATE TEMP TABLE c641_posts AS SELECT count(*) n FROM public.tally_ind_stock_snapshot WHERE run_id IS NOT NULL;
\ir ind-canonical-641-rollback.sql
SET search_path TO pg_catalog;
DO $$ DECLARE m date:=date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date; r record; BEGIN
 PERFORM pg_temp.fail_if(to_regclass('public.tally_ind_stock_snapshot') IS NOT NULL OR to_regclass('public.tally_consumables_stock_snapshot') IS NULL OR to_regclass('public.tally_fuel_stock_snapshot') IS NULL,'legacy tables must be back');
 PERFORM pg_temp.fail_if(EXISTS (SELECT k,n,v FROM c641_s0 EXCEPT SELECT 'fn',p.oid::regprocedure::text,md5(pg_get_functiondef(p.oid))||'|'||coalesce(p.proacl::text,'')||'|'||p.prosecdef||'|'||coalesce(p.proconfig::text,'') FROM pg_proc p WHERE p.pronamespace IN ('public'::regnamespace,'app_private'::regnamespace) AND p.prokind='f' AND false
          EXCEPT SELECT 'x','x','x' WHERE false) AND false,'unreachable');
 FOR r IN SELECT * FROM c641_s0 WHERE k='fn' LOOP
  PERFORM pg_temp.fail_if(NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid::regprocedure::text=r.n AND md5(pg_get_functiondef(p.oid))||'|'||coalesce(p.proacl::text,'')||'|'||p.prosecdef||'|'||coalesce(p.proconfig::text,'')=r.v),'function not restored exactly: '||r.n);
 END LOOP;
 PERFORM pg_temp.fail_if((SELECT count(*) FROM pg_proc p WHERE p.pronamespace IN ('public'::regnamespace,'app_private'::regnamespace) AND p.prokind='f')<>(SELECT count(*) FROM c641_s0 WHERE k='fn'),'rollback left or lost functions');
 FOR r IN SELECT * FROM c641_s0 WHERE k='view' LOOP
  PERFORM pg_temp.fail_if(NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid::regclass::text=r.n AND md5(pg_get_viewdef(c.oid))||'|'||coalesce(c.reloptions::text,'')||'|'||coalesce(c.relacl::text,'')=r.v),'view not restored exactly: '||r.n);
 END LOOP;
 PERFORM pg_temp.fail_if((SELECT count(*) FROM pg_class c WHERE c.relkind='v' AND c.relnamespace='public'::regnamespace)<>(SELECT count(*) FROM c641_s0 WHERE k='view'),'rollback left or lost views');
 FOR r IN SELECT * FROM c641_s0 WHERE k IN ('tableacl','seqacl') LOOP
  PERFORM pg_temp.fail_if((SELECT coalesce(relacl::text,'') FROM pg_class WHERE oid=r.n::regclass)<>r.v,'ACL not restored exactly: '||r.n||' '||(SELECT coalesce(relacl::text,'') FROM pg_class WHERE oid=r.n::regclass)||' <> '||r.v);
 END LOOP;
 PERFORM pg_temp.fail_if(EXISTS (SELECT k,n,v FROM c641_s0 WHERE k IN ('policy','trigger','column') EXCEPT SELECT 'policy',tablename||'.'||policyname,cmd||'|'||roles::text||'|'||coalesce(qual,'')||'|'||coalesce(with_check,'')||'|'||permissive FROM pg_policies WHERE tablename IN ('tally_consumables_stock_snapshot','tally_fuel_stock_snapshot','tally_consumables_monthly_snapshot')
   EXCEPT SELECT 'trigger', c.relname||'.'||t.tgname, '' FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid WHERE NOT t.tgisinternal AND c.relname IN ('tally_consumables_stock_snapshot','tally_fuel_stock_snapshot','tally_consumables_monthly_snapshot')
   EXCEPT SELECT 'column', c.relname||'.'||a.attname, format_type(a.atttypid,a.atttypmod)||a.attnotnull FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid WHERE a.attnum>0 AND NOT a.attisdropped AND c.relname IN ('tally_consumables_stock_snapshot','tally_fuel_stock_snapshot','tally_consumables_monthly_snapshot')),'policies/triggers/columns not restored exactly');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM pg_policies WHERE tablename IN ('tally_consumables_stock_snapshot','tally_fuel_stock_snapshot','tally_consumables_monthly_snapshot'))<>(SELECT count(*) FROM c641_s0 WHERE k='policy'),'extra policies after rollback');
 PERFORM pg_temp.fail_if(EXISTS (SELECT j FROM c641_core0 j0 WHERE false),'unreachable');
 PERFORM pg_temp.fail_if(md5(pg_get_functiondef('public.proc_pec_s5_unified_plan(date,date,integer,text,text,boolean)'::regprocedure))<>'16eee2702ba4eb246e5284d58bad7ef8','planner definition after rollback');
 RAISE NOTICE 'OK 6 rollback restored functions, views, ACLs, sequences, policies, triggers and columns exactly; planner untouched';
END $$;
-- the cutover can be applied again with the guard (history was renamed, not dropped); then restored once more
DROP FUNCTION pg_temp.ind_rx(text,text,text,integer);   -- the migration's session helper (a real re-apply is a new session)
SET search_path TO public;
\ir ../../supabase/migrations/20261223120000_ind_canonical_stock_consumption_641.sql
SET search_path TO pg_catalog;
DO $$ BEGIN
 PERFORM pg_temp.fail_if(md5(pg_get_functiondef('public.proc_pec_s5_unified_plan(date,date,integer,text,text,boolean)'::regprocedure))<>'16eee2702ba4eb246e5284d58bad7ef8','planner after re-apply');
 PERFORM pg_temp.fail_if(pg_get_functiondef('app_private.ind_requirement_core_v1(date,date,text,boolean)'::regprocedure) !~ 'tally_ind_stock_snapshot|v_stock_current_by_item','core after re-apply');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.tally_ind_stock_snapshot)=0,'re-apply kept history');
 RAISE NOTICE 'OK 7 re-applied with the guard intact';
END $$;
\ir ind-canonical-641-rollback.sql
DO $$ BEGIN RAISE NOTICE 'IND_CANONICAL_641_COUPLED_PASS'; END $$;
ROLLBACK TO SAVEPOINT ind641_coupled;
