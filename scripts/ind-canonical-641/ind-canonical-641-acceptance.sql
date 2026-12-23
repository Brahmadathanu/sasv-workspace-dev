\set ON_ERROR_STOP on
\pset tuples_only on
-- Acceptance for the IND canonical cutover (#641) on a disposable fixture that already carries the migration. Never run elsewhere.
SET client_min_messages TO notice;
CREATE FUNCTION pg_temp.fail_if(p_bad boolean, p_msg text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF coalesce(p_bad,true) THEN RAISE EXCEPTION 'ACCEPTANCE FAILED: %',p_msg; END IF; END $$;
CREATE FUNCTION pg_temp.expect_fail(p_sql text, p_frag text, p_role text DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 BEGIN
  IF p_role IS NOT NULL THEN EXECUTE format('SET LOCAL ROLE %I',p_role); END IF;
  EXECUTE p_sql;
 EXCEPTION WHEN OTHERS THEN
  IF position(p_frag in SQLERRM)=0 THEN RAISE EXCEPTION 'ACCEPTANCE FAILED: wanted failure containing [%], got [%] for %',p_frag,SQLERRM,left(p_sql,100); END IF;
  RETURN;
 END;
 RAISE EXCEPTION 'ACCEPTANCE FAILED: expected failure [%] but succeeded: %',p_frag,left(p_sql,100);
END $$;
CREATE FUNCTION pg_temp.h(t text) RETURNS text LANGUAGE sql AS $$ SELECT md5(t)||md5(t||'x') $$;
CREATE FUNCTION pg_temp.today() RETURNS date LANGUAGE sql AS $$ SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date $$;
CREATE FUNCTION pg_temp.co(d date) RETURNS text LANGUAGE sql AS $$ SELECT 'SASV '||extract(year FROM app_private.ind_fy_start_v1(d))::int||'-'||(extract(year FROM app_private.ind_fy_start_v1(d))::int+1) $$;
CREATE FUNCTION pg_temp.srun(p_run uuid, p_grp text, p_d date, p_n int, p_hash text, p_company text DEFAULT NULL) RETURNS jsonb LANGUAGE sql AS $$
 SELECT jsonb_build_object('run_id',p_run,'source_group',p_grp,'as_of_date',p_d,'source_hash',p_hash,'company',coalesce(p_company,pg_temp.co(p_d)),
   'source_key','raw/'||p_d||'/ind-stock/X/'||p_run||'.xml.gz','row_count',p_n,'source_bytes',1234,'request_template','ind_stock_and_rate_request.xml','agent_version','v5.14-ind641','summary','{}'::jsonb) $$;
CREATE FUNCTION pg_temp.row_(n text, q numeric, st text, rate numeric, u text) RETURNS jsonb LANGUAGE sql AS $$
 SELECT jsonb_build_object('tally_item_name',n,'qty_value',q,'qty_state',st,'rate_value',rate,'uom_text',u) $$;
CREATE FUNCTION pg_temp.snap(p_group text, p_d date) RETURNS text LANGUAGE sql AS $$
 SELECT coalesce(md5(string_agg(tally_item_name||'|'||coalesce(qty_value::text,'NULL')||'|'||qty_state||'|'||coalesce(rate_value::text,'')||'|'||coalesce(run_id::text,'')||'|'||inserted_at::text,';' ORDER BY tally_item_name)),'EMPTY')
 FROM public.tally_ind_stock_snapshot WHERE source_group=p_group AND as_of_date=p_d $$;

-- ======================= 1. history and provenance are preserved ======================================================================================
DO $$ DECLARE p public.fx_pre; BEGIN
 SELECT * INTO p FROM public.fx_pre;
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.tally_ind_stock_snapshot)<>p.cons_rows+p.fuel_rows,'canonical stock row count');
 PERFORM pg_temp.fail_if((SELECT md5(string_agg(as_of_date||'|'||tally_item_name||'|'||qty_value||'|'||coalesce(rate_value::text,'')||'|'||inserted_at::text||'|'||coalesce(source_key,''),';' ORDER BY legacy_id)) FROM public.tally_ind_stock_snapshot WHERE legacy_origin='tally_consumables_stock_snapshot')<>p.cons_md5,'consumables rows changed (values, inserted_at, source_key)');
 PERFORM pg_temp.fail_if((SELECT md5(string_agg(as_of_date||'|'||tally_item_name||'|'||qty_value||'|'||coalesce(rate_value::text,'')||'|'||inserted_at::text||'|'||coalesce(source_key,''),';' ORDER BY legacy_id)) FROM public.tally_ind_stock_snapshot WHERE legacy_origin='tally_fuel_stock_snapshot')<>p.fuel_md5,'fuel rows changed in the move');
 PERFORM pg_temp.fail_if((SELECT md5(string_agg(as_of_date||'|'||tally_item_name||'|'||qty_value||'|'||coalesce(rate_value::text,'')||'|'||inserted_at::text||'|'||coalesce(source_key,''),';' ORDER BY id)) FROM public.tally_fuel_stock_snapshot_retired_641)<>p.fuel_md5,'retired fuel archive differs from the original');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.tally_ind_stock_snapshot WHERE source_group='FUEL')<>p.fuel_rows,'fuel rows must carry source_group FUEL');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.tally_ind_stock_snapshot WHERE source_group='INDIRECT MATERIALS AND UTILITIES' AND legacy_origin='tally_fuel_stock_snapshot')<>0,'fuel row in the IND group');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.tally_ind_monthly_consumption)<>p.monthly_rows,'monthly row count');
 PERFORM pg_temp.fail_if((SELECT md5(string_agg(fy_start_date||'|'||month_start_date||'|'||tally_item_name||'|'||coalesce(out_qty_value::text,'')||'|'||inserted_at::text||'|'||coalesce(legacy_group_name,''),';' ORDER BY id)) FROM public.tally_ind_monthly_consumption)<>p.monthly_md5,'legacy monthly rows changed');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.tally_ind_monthly_consumption WHERE source_group='FUEL')<>(SELECT count(*) FROM public.tally_ind_monthly_consumption WHERE legacy_group_name='RM Consumable'),'RM Consumable must map to FUEL');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.tally_ind_monthly_consumption WHERE observation_state='PLACEHOLDER')<>3,'only the three March 2026 zero rows written before the month ended are placeholders');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.tally_ind_monthly_consumption WHERE observation_state='OBSERVED' AND (observed_at IS DISTINCT FROM inserted_at))<>0,'legacy observed_at must equal the original inserted_at (never fabricated)');
 PERFORM pg_temp.fail_if(to_regclass('public.tally_consumables_stock_snapshot') IS NOT NULL OR to_regclass('public.tally_fuel_stock_snapshot') IS NOT NULL OR to_regclass('public.tally_consumables_monthly_snapshot') IS NOT NULL,'a legacy table name is still bound');
 PERFORM pg_temp.fail_if(to_regprocedure('public.enqueue_daily_consumables_snapshot_jobs(date,text)') IS NOT NULL OR to_regprocedure('public.enqueue_daily_fuel_snapshot_jobs(date,text)') IS NOT NULL OR to_regprocedure('public.enqueue_consumables_monthly_jobs(date,text)') IS NOT NULL,'a legacy enqueuer remains');
 PERFORM pg_temp.fail_if((SELECT md5(string_agg(source_kind||'|'||inv_stock_item_id||'|'||qty_value,';' ORDER BY source_kind,inv_stock_item_id)) FROM public.v_stock_current_by_item)<>p.current_md5,'v_stock_current_by_item changed');
 PERFORM pg_temp.fail_if((SELECT md5(string_agg(source||'|'||as_of_date||'|'||tally_item_name||'|'||qty_value,';' ORDER BY source,as_of_date,tally_item_name)) FROM public.v_inv_snapshot_union)<>p.union_md5,'v_inv_snapshot_union changed');
 PERFORM pg_temp.fail_if((SELECT md5(string_agg(source_kind||'|'||tally_item_name||'|'||first_seen||'|'||last_seen,';' ORDER BY source_kind,tally_item_name)) FROM public.v_tally_stock_items_distinct)<>p.distinct_md5,'v_tally_stock_items_distinct changed');
 PERFORM pg_temp.fail_if((SELECT md5(string_agg(inv_stock_item_id||'|'||month_start_date||'|'||consumable_out_qty,';' ORDER BY inv_stock_item_id,month_start_date)) FROM public.v_item_consumption_ind_monthly WHERE month_start_date<'2026-03-01')<>p.consumption_md5,'observed consumption changed');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.v_item_consumption_ind_monthly WHERE month_start_date='2026-03-01')<>0,'placeholder month leaked into consumption evidence');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.v_item_consumption_monthly_by_item)=0,'OID-bound dependent view broke');
 PERFORM pg_temp.fail_if((SELECT c.reloptions::text FROM pg_class c WHERE c.relname='v_stock_current_by_item')<>'{security_barrier=true,security_invoker=true}','stock view reloptions lost');
 PERFORM pg_temp.fail_if((SELECT c.reloptions::text FROM pg_class c WHERE c.relname='v_item_consumption_ind_monthly')<>'{security_invoker=true}','consumption view reloptions lost');
 PERFORM pg_temp.fail_if(to_regclass('public.v_item_consumption_consumables_monthly') IS NOT NULL,'old consumption view name still bound');
 RAISE NOTICE 'OK 1 history preserved, dependents identical';
END $$;

-- ======================= 2. frozen archive, write guard, policies/ACLs ================================================================================
SELECT pg_temp.expect_fail($$INSERT INTO public.tally_fuel_stock_snapshot_retired_641(as_of_date,tally_item_name,qty_value) VALUES ('2026-01-01','x',1)$$,'IND_RETIRED_TABLE');
SELECT pg_temp.expect_fail($$UPDATE public.tally_fuel_stock_snapshot_retired_641 SET qty_value=0$$,'IND_RETIRED_TABLE');
SELECT pg_temp.expect_fail($$DELETE FROM public.tally_fuel_stock_snapshot_retired_641$$,'IND_RETIRED_TABLE');
SELECT pg_temp.expect_fail($$TRUNCATE public.tally_fuel_stock_snapshot_retired_641$$,'IND_RETIRED_TABLE');
SELECT pg_temp.expect_fail($$INSERT INTO public.tally_ind_stock_snapshot(as_of_date,tally_item_name,qty_value,source_group) VALUES ('2026-01-01','x',1,'FUEL')$$,'IND_CANONICAL_WRITE_REFUSED');
SELECT pg_temp.expect_fail($$UPDATE public.tally_ind_stock_snapshot SET qty_value=0$$,'IND_CANONICAL_WRITE_REFUSED');
SELECT pg_temp.expect_fail($$DELETE FROM public.tally_ind_stock_snapshot$$,'IND_CANONICAL_WRITE_REFUSED');
SELECT pg_temp.expect_fail($$TRUNCATE public.tally_ind_stock_snapshot$$,'IND_CANONICAL_WRITE_REFUSED');
SELECT pg_temp.expect_fail($$UPDATE public.tally_ind_monthly_consumption SET out_qty_value=0$$,'IND_CANONICAL_WRITE_REFUSED');
SELECT pg_temp.expect_fail($$DELETE FROM public.tally_ind_monthly_consumption$$,'IND_CANONICAL_WRITE_REFUSED');
-- publication-only ownership (#641 review): no API role holds direct DML on a canonical table, and a caller-set setting never opens the guard
DO $$ DECLARE r text; t text; op text; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
  FOREACH t IN ARRAY ARRAY['public.tally_ind_stock_snapshot','public.tally_ind_monthly_consumption'] LOOP
   FOREACH op IN ARRAY ARRAY['INSERT','UPDATE','DELETE','TRUNCATE'] LOOP
    PERFORM pg_temp.fail_if(has_table_privilege(r,t,op),format('%s must not hold direct %s on %s',r,op,t));
   END LOOP;
   PERFORM pg_temp.fail_if(NOT has_table_privilege(r,t,'SELECT') AND r='authenticated','authenticated keeps read on '||t);
  END LOOP;
  PERFORM pg_temp.fail_if(has_sequence_privilege(r,'public.tally_ind_stock_snapshot_id_seq','USAGE') OR has_sequence_privilege(r,'public.tally_ind_monthly_consumption_id_seq','USAGE'),r||' must not hold a canonical id sequence');
 END LOOP;
END $$;
SELECT pg_temp.expect_fail($q$DO $x$ BEGIN PERFORM set_config('app.ind_publication_run','migration-641',true); INSERT INTO public.tally_ind_stock_snapshot(as_of_date,tally_item_name,qty_value,source_group) VALUES ('2026-01-01','x',1,'FUEL'); END $x$$q$,'permission denied','service_role');
SELECT pg_temp.expect_fail($q$DO $x$ BEGIN PERFORM set_config('app.ind_publication_run','migration-641',true); DELETE FROM public.tally_ind_monthly_consumption; END $x$$q$,'permission denied','service_role');
SELECT pg_temp.expect_fail($q$DO $x$ BEGIN PERFORM set_config('app.ind_publication_run','migration-641',true); UPDATE public.tally_ind_stock_snapshot SET qty_value=0; END $x$$q$,'permission denied','authenticated');
SELECT pg_temp.expect_fail($q$DO $x$ BEGIN PERFORM set_config('app.ind_publication_run','migration-641',true); TRUNCATE public.tally_ind_stock_snapshot; END $x$$q$,'permission denied','anon');
SELECT pg_temp.expect_fail($$INSERT INTO public.tally_ind_stock_snapshot(as_of_date,tally_item_name,qty_value,source_group) VALUES ('2026-01-01','x',1,'FUEL')$$,'permission denied','service_role');
-- defence in depth: even a role that WAS granted DML (a future mistaken GRANT) is refused by the trigger, with any spoofed run identity
DROP ROLE IF EXISTS ind_probe_641;
CREATE ROLE ind_probe_641 NOLOGIN;
GRANT INSERT, UPDATE, DELETE ON public.tally_ind_stock_snapshot TO ind_probe_641;
GRANT USAGE ON SEQUENCE public.tally_ind_stock_snapshot_id_seq TO ind_probe_641;
GRANT USAGE ON SCHEMA app_private TO ind_probe_641;
SELECT pg_temp.expect_fail($q$DO $x$ BEGIN PERFORM set_config('app.ind_publication_run','migration-641',true); INSERT INTO public.tally_ind_stock_snapshot(as_of_date,tally_item_name,qty_value,source_group) VALUES ('2026-01-01','x',1,'FUEL'); END $x$$q$,'IND_CANONICAL_WRITE_REFUSED','ind_probe_641');
SELECT pg_temp.expect_fail($q$DO $x$ BEGIN PERFORM set_config('app.ind_publication_run',gen_random_uuid()::text,true); INSERT INTO public.tally_ind_stock_snapshot(as_of_date,tally_item_name,qty_value,source_group) VALUES ('2026-01-01','x',1,'FUEL'); END $x$$q$,'IND_CANONICAL_WRITE_REFUSED','ind_probe_641');
-- the owner too is refused outside a publication, with an unregistered run identity
SELECT pg_temp.expect_fail($q$DO $x$ BEGIN PERFORM set_config('app.ind_publication_run',gen_random_uuid()::text,true); INSERT INTO public.tally_ind_monthly_consumption(fy_start_date,month_start_date,month_label,tally_item_name,source_group,qty_state,observation_state,provenance) VALUES ('2025-04-01','2025-04-01','x','x','FUEL','REPORTED','PLACEHOLDER','X'); END $x$$q$,'IND_CANONICAL_WRITE_REFUSED');
DROP OWNED BY ind_probe_641; DROP ROLE ind_probe_641;
SELECT pg_temp.expect_fail($$SELECT 1 FROM app_private.ind_publication_run$$,'permission denied','authenticated');
SELECT pg_temp.expect_fail($$SELECT 1 FROM app_private.ind_publication_run$$,'permission denied','anon');
DO $$ BEGIN
 PERFORM pg_temp.fail_if(has_function_privilege('anon','public.ind_publish_stock_snapshot_v1(jsonb,jsonb)','EXECUTE') OR has_function_privilege('authenticated','public.ind_publish_stock_snapshot_v1(jsonb,jsonb)','EXECUTE'),'stock publication RPC must be service_role only');
 PERFORM pg_temp.fail_if(has_function_privilege('anon','public.ind_publish_monthly_consumption_v1(jsonb,jsonb)','EXECUTE') OR has_function_privilege('authenticated','public.ind_publish_monthly_consumption_v1(jsonb,jsonb)','EXECUTE'),'monthly publication RPC must be service_role only');
 PERFORM pg_temp.fail_if(NOT has_function_privilege('service_role','public.ind_publish_stock_snapshot_v1(jsonb,jsonb)','EXECUTE') OR NOT has_function_privilege('service_role','public.ind_publish_monthly_consumption_v1(jsonb,jsonb)','EXECUTE'),'service_role must execute the publication RPCs');
 PERFORM pg_temp.fail_if(has_function_privilege('anon','public.enqueue_ind_monthly_jobs(date,date,text,text[],integer,boolean,boolean)','EXECUTE') OR has_function_privilege('authenticated','public.enqueue_ind_monthly_jobs(date,date,text,text[],integer,boolean,boolean)','EXECUTE'),'monthly enqueue must be service_role only');
 PERFORM pg_temp.fail_if(has_function_privilege('anon','public.enqueue_daily_ind_stock_snapshot_jobs(date,text)','EXECUTE'),'daily enqueue must not be anon-executable');
 PERFORM pg_temp.fail_if(NOT has_function_privilege('authenticated','public.enqueue_daily_ind_stock_snapshot_jobs(date,text)','EXECUTE'),'daily enqueue keeps the legacy enqueuer ACL');
 PERFORM pg_temp.fail_if(NOT has_table_privilege('authenticated','public.tally_ind_stock_snapshot','SELECT'),'readers keep SELECT');
 PERFORM pg_temp.fail_if(has_table_privilege('service_role','public.tally_fuel_stock_snapshot_retired_641','INSERT'),'archive must be write-revoked');
 PERFORM pg_temp.fail_if(has_function_privilege('anon','public.ind_monthly_coverage_v1(date,date)','EXECUTE') OR has_function_privilege('authenticated','public.ind_monthly_coverage_v1(date,date)','EXECUTE'),'coverage helper must be service_role only');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM pg_policies WHERE tablename='tally_ind_stock_snapshot')<>3 OR (SELECT count(*) FROM pg_policies WHERE tablename='tally_ind_monthly_consumption')<>3,'RLS policies not carried over');
 PERFORM pg_temp.fail_if(NOT (SELECT relrowsecurity FROM pg_class WHERE relname='tally_ind_stock_snapshot') OR NOT (SELECT relrowsecurity FROM pg_class WHERE relname='tally_ind_monthly_consumption'),'RLS lost');
 RAISE NOTICE 'OK 2 archive frozen, no dual writer, ACLs as designed';
END $$;

-- ======================= 3. stock publication =========================================================================================================
CREATE TEMP TABLE t(k text PRIMARY KEY, v text);
DO $$ DECLARE d date:=pg_temp.today(); r1 uuid:=gen_random_uuid(); rows jsonb; res jsonb; before_other text; BEGIN
 rows:=jsonb_build_array(pg_temp.row_('Cotton Waste',20,'REPORTED',40,'Kg'),pg_temp.row_('Gloves',0,'REPORTED',12,'Nos'),pg_temp.row_('Tape Roll',-2,'REPORTED',5,'Nos'),pg_temp.row_('Brand New Item',NULL,'NOT_REPORTED',NULL,'Nos'));
 before_other:=pg_temp.snap('FUEL',d);
 res:=public.ind_publish_stock_snapshot_v1(pg_temp.srun(r1,'INDIRECT MATERIALS AND UTILITIES',d,4,pg_temp.h('r1')),rows);
 PERFORM pg_temp.fail_if(res->>'status'<>'PUBLISHED' OR (res->>'rows')::int<>4,'first publication');
 PERFORM pg_temp.fail_if((SELECT qty_value FROM public.tally_ind_stock_snapshot WHERE as_of_date=d AND tally_item_name='Gloves')<>0,'genuine zero stock must be stored as zero');
 PERFORM pg_temp.fail_if((SELECT qty_value FROM public.tally_ind_stock_snapshot WHERE as_of_date=d AND tally_item_name='Tape Roll')<>-2,'negative stock must be preserved');
 PERFORM pg_temp.fail_if((SELECT qty_value IS NOT NULL OR qty_state<>'NOT_REPORTED' FROM public.tally_ind_stock_snapshot WHERE as_of_date=d AND tally_item_name='Brand New Item'),'an unreported quantity must stay unknown, never zero');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM app_private.ind_publication_run WHERE run_id=r1 AND kind='STOCK' AND row_count=4 AND previous_row_count=0)<>1,'run evidence missing');
 PERFORM pg_temp.fail_if(pg_temp.snap('FUEL',d)<>before_other,'publishing IND touched FUEL');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.tally_ind_stock_snapshot WHERE as_of_date<d AND run_id IS NULL)<>8,'earlier snapshots must be untouched');
 INSERT INTO t VALUES ('r1',r1::text),('d',d::text);
 res:=public.ind_publish_stock_snapshot_v1(pg_temp.srun(r1,'INDIRECT MATERIALS AND UTILITIES',d,4,pg_temp.h('r1')),rows);
 PERFORM pg_temp.fail_if(res->>'status'<>'ALREADY_PUBLISHED','idempotent retry');
 PERFORM pg_temp.expect_fail(format($q$SELECT public.ind_publish_stock_snapshot_v1(pg_temp.srun(%L,'INDIRECT MATERIALS AND UTILITIES',%L,4,pg_temp.h('other')),%L::jsonb)$q$,r1,d,rows::text),'IND_PUBLISH_RUN_CONFLICT');
 RAISE NOTICE 'OK 3a IND stock published (zero, negative, unknown) and FUEL untouched; retry idempotent';
END $$;
DO $$ DECLARE d date:=(SELECT v::date FROM t WHERE k='d'); r2 uuid:=gen_random_uuid(); ind_before text:=pg_temp.snap('INDIRECT MATERIALS AND UTILITIES',(SELECT v::date FROM t WHERE k='d')); res jsonb; BEGIN
 res:=public.ind_publish_stock_snapshot_v1(pg_temp.srun(r2,'FUEL',d,2,pg_temp.h('r2')),jsonb_build_array(pg_temp.row_('Diesel',450,'REPORTED',90,'Ltr'),pg_temp.row_('Firewood',90,'REPORTED',6,'Kg')));
 PERFORM pg_temp.fail_if(res->>'status'<>'PUBLISHED','fuel publication');
 PERFORM pg_temp.fail_if(pg_temp.snap('INDIRECT MATERIALS AND UTILITIES',d)<>ind_before,'publishing FUEL touched IND');
 PERFORM pg_temp.expect_fail(format($q$SELECT public.ind_publish_stock_snapshot_v1(pg_temp.srun(gen_random_uuid(),'FUEL',%L,1,pg_temp.h('dup')),jsonb_build_array(pg_temp.row_('cotton   WASTE',1,'REPORTED',1,'Kg')))$q$,d),'IND_PUBLISH_CROSS_SOURCE_DUPLICATE');
 PERFORM pg_temp.fail_if(pg_temp.snap('INDIRECT MATERIALS AND UTILITIES',d)<>ind_before,'cross-source rejection changed IND');
 RAISE NOTICE 'OK 3b FUEL published independently; cross-source duplicate refused';
END $$;
DO $$ DECLARE d date:=(SELECT v::date FROM t WHERE k='d'); r4 uuid:=gen_random_uuid(); fuel_before text:=pg_temp.snap('FUEL',(SELECT v::date FROM t WHERE k='d')); res jsonb; BEGIN
 res:=public.ind_publish_stock_snapshot_v1(pg_temp.srun(r4,'INDIRECT MATERIALS AND UTILITIES',d,2,pg_temp.h('r4')),jsonb_build_array(pg_temp.row_('Cotton Waste',18,'REPORTED',40,'Kg'),pg_temp.row_('Gloves',5,'REPORTED',12,'Nos')));
 PERFORM pg_temp.fail_if((res->>'replaced_rows')::int<>4,'replacement count');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.tally_ind_stock_snapshot WHERE as_of_date=d AND source_group='INDIRECT MATERIALS AND UTILITIES')<>2,'old rows must be replaced, not merged');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM app_private.ind_publication_replaced_row WHERE replaced_by_run=r4 AND kind='STOCK')<>4,'replaced rows must be archived');
 PERFORM pg_temp.fail_if(pg_temp.snap('FUEL',d)<>fuel_before,'IND replacement touched FUEL');
 INSERT INTO t VALUES ('r4',r4::text);
 RAISE NOTICE 'OK 3c replacement is scoped and archived';
END $$;
-- atomic: a failure after the delete leaves the previous valid snapshot untouched (a test-only trigger simulates a mid-write failure)
CREATE FUNCTION public.zz_boom() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.tally_item_name='BOOM' OR (to_jsonb(NEW)->>'out_qty_value')='12345' THEN RAISE EXCEPTION 'simulated write failure'; END IF; RETURN NEW; END $$;
CREATE TRIGGER zz_boom BEFORE INSERT ON public.tally_ind_stock_snapshot FOR EACH ROW EXECUTE FUNCTION public.zz_boom();
DO $$ DECLARE d date:=(SELECT v::date FROM t WHERE k='d'); b text:=pg_temp.snap('INDIRECT MATERIALS AND UTILITIES',(SELECT v::date FROM t WHERE k='d')); r5 uuid:=gen_random_uuid(); BEGIN
 PERFORM pg_temp.expect_fail(format($q$SELECT public.ind_publish_stock_snapshot_v1(pg_temp.srun(%L,'INDIRECT MATERIALS AND UTILITIES',%L,2,pg_temp.h('r5')),jsonb_build_array(pg_temp.row_('Cotton Waste',1,'REPORTED',1,'Kg'),pg_temp.row_('BOOM',1,'REPORTED',1,'Kg')))$q$,r5,d),'simulated write failure');
 PERFORM pg_temp.fail_if(pg_temp.snap('INDIRECT MATERIALS AND UTILITIES',d)<>b,'a failed publication must preserve the previous valid snapshot');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM app_private.ind_publication_run WHERE run_id=r5)+(SELECT count(*) FROM app_private.ind_publication_replaced_row WHERE replaced_by_run=r5)<>0,'a failed run must leave no evidence rows');
 RAISE NOTICE 'OK 3d failed publication preserved the previous snapshot';
END $$;
DROP TRIGGER zz_boom ON public.tally_ind_stock_snapshot;
DO $$ DECLARE d date:=(SELECT v::date FROM t WHERE k='d'); b text:=pg_temp.snap('INDIRECT MATERIALS AND UTILITIES',(SELECT v::date FROM t WHERE k='d')); ok text; BEGIN
 ok:=format('jsonb_build_array(pg_temp.row_(%L,1,%L,1,%L))','Cotton Waste','REPORTED','Kg');
 PERFORM pg_temp.expect_fail(format($q$SELECT public.ind_publish_stock_snapshot_v1(pg_temp.srun(gen_random_uuid(),'INDIRECT MATERIALS AND UTILITIES',%L,1,pg_temp.h('e')),'[]'::jsonb)$q$,d),'IND_PUBLISH_EMPTY');
 PERFORM pg_temp.expect_fail(format($q$SELECT public.ind_publish_stock_snapshot_v1(pg_temp.srun(gen_random_uuid(),'INDIRECT MATERIALS AND UTILITIES',%L,3,pg_temp.h('e')),%s)$q$,d,ok),'IND_PUBLISH_COUNT_MISMATCH');
 PERFORM pg_temp.expect_fail(format($q$SELECT public.ind_publish_stock_snapshot_v1(pg_temp.srun(gen_random_uuid(),'INDIRECT MATERIALS AND UTILITIES',%L,1,pg_temp.h('e')),%s)$q$,d+1,ok),'IND_PUBLISH_DATE');
 PERFORM pg_temp.expect_fail(format($q$SELECT public.ind_publish_stock_snapshot_v1(pg_temp.srun(gen_random_uuid(),'CONSUMABLES',%L,1,pg_temp.h('e')),%s)$q$,d,ok),'IND_PUBLISH_SOURCE_GROUP');
 PERFORM pg_temp.expect_fail(format($q$SELECT public.ind_publish_stock_snapshot_v1(pg_temp.srun(gen_random_uuid(),'INDIRECT MATERIALS AND UTILITIES',%L,1,'zz'),%s)$q$,d,ok),'IND_PUBLISH_HASH');
 PERFORM pg_temp.expect_fail(format($q$SELECT public.ind_publish_stock_snapshot_v1(pg_temp.srun(gen_random_uuid(),'INDIRECT MATERIALS AND UTILITIES',%L,1,pg_temp.h('e'),'SASV 2019-2020'),%s)$q$,d,ok),'IND_PUBLISH_COMPANY_FY');
 PERFORM pg_temp.expect_fail(format($q$SELECT public.ind_publish_stock_snapshot_v1(pg_temp.srun(gen_random_uuid(),'INDIRECT MATERIALS AND UTILITIES',%L,1,pg_temp.h('e')),jsonb_build_array(pg_temp.row_('Cotton Waste',NULL,'REPORTED',1,'Kg')))$q$,d),'IND_PUBLISH_QTY_STATE');
 PERFORM pg_temp.expect_fail(format($q$SELECT public.ind_publish_stock_snapshot_v1(pg_temp.srun(gen_random_uuid(),'INDIRECT MATERIALS AND UTILITIES',%L,1,pg_temp.h('e')),jsonb_build_array(pg_temp.row_('Cotton Waste',0,'NOT_REPORTED',1,'Kg')))$q$,d),'IND_PUBLISH_QTY_STATE');
 PERFORM pg_temp.expect_fail(format($q$SELECT public.ind_publish_stock_snapshot_v1(pg_temp.srun(gen_random_uuid(),'INDIRECT MATERIALS AND UTILITIES',%L,2,pg_temp.h('e')),jsonb_build_array(pg_temp.row_('Cotton Waste',1,'REPORTED',1,'Kg'),pg_temp.row_('COTTON WASTE',2,'REPORTED',1,'Kg')))$q$,d),'IND_PUBLISH_DUPLICATE_ITEM');
 PERFORM pg_temp.expect_fail(format($q$SELECT public.ind_publish_stock_snapshot_v1(pg_temp.srun(gen_random_uuid(),'INDIRECT MATERIALS AND UTILITIES',%L,1,pg_temp.h('e')),jsonb_build_array(pg_temp.row_('Cotton Waste',1,'REPORTED',1,'Nos')))$q$,d),'IND_PUBLISH_UOM_MISMATCH');
 PERFORM pg_temp.fail_if(pg_temp.snap('INDIRECT MATERIALS AND UTILITIES',d)<>b,'a rejected report changed the snapshot');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM app_private.ind_publication_run WHERE kind='STOCK')<>3,'rejected reports must not create run evidence');
 RAISE NOTICE 'OK 3e invalid/empty/mismatched reports rejected without side effects';
END $$;

-- ======================= 4. monthly consumption =====================================================================================================
CREATE FUNCTION pg_temp.mrun(p_run uuid, p_grp text, p_item text, p_from date, p_to date, p_n int, p_hash text, p_company text) RETURNS jsonb LANGUAGE sql AS $$
 SELECT jsonb_build_object('run_id',p_run,'source_group',p_grp,'item_name',p_item,'period_from',p_from,'period_to',p_to,'source_hash',p_hash,'company',p_company,
   'source_key','raw/ind-monthly/x/'||p_run||'.xml.gz','row_count',p_n,'source_bytes',999,'request_template','item_monthly_summary_request.xml','agent_version','v5.14-ind641','summary','{}'::jsonb) $$;
CREATE FUNCTION pg_temp.mrow(m date, i numeric, o numeric, st text, u text) RETURNS jsonb LANGUAGE sql AS $$
 SELECT jsonb_build_object('month_start_date',m,'in_qty_value',i,'out_qty_value',o,'qty_state',st,'uom_text',u) $$;
CREATE FUNCTION pg_temp.mrows(p_vals numeric[], p_u text DEFAULT 'Kg') RETURNS jsonb LANGUAGE sql AS $$
 SELECT jsonb_agg(pg_temp.mrow(('2025-12-01'::date+(g-1)*interval '1 month')::date,0,p_vals[g],CASE WHEN p_vals[g]=0 THEN 'NO_MOVEMENT_LISTED' ELSE 'REPORTED' END,p_u) ORDER BY g) FROM generate_series(1,array_length(p_vals,1)) g $$;
DO $$ DECLARE r uuid:=gen_random_uuid(); res jsonb; BEGIN
 res:=public.ind_publish_monthly_consumption_v1(pg_temp.mrun(r,'INDIRECT MATERIALS AND UTILITIES','Cotton Waste','2025-12-01','2026-03-31',4,pg_temp.h('m1'),'SASV 2025-2026'),pg_temp.mrows(ARRAY[7,0,3,9]));
 PERFORM pg_temp.fail_if(res->>'status'<>'PUBLISHED' OR (res->>'replaced_rows')::int<>4,'monthly publication / replacement count');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.tally_ind_monthly_consumption WHERE tally_item_name='Cotton Waste' AND fy_start_date='2025-04-01')<>12,'one row per month, no duplicates');
 PERFORM pg_temp.fail_if((SELECT observation_state||'|'||out_qty_value||'|'||qty_state FROM public.tally_ind_monthly_consumption WHERE tally_item_name='Cotton Waste' AND month_start_date='2026-03-01')<>'OBSERVED|9|REPORTED','the March placeholder must become an observed month');
 PERFORM pg_temp.fail_if((SELECT qty_state||'|'||out_qty_value FROM public.tally_ind_monthly_consumption WHERE tally_item_name='Cotton Waste' AND month_start_date='2026-01-01')<>'NO_MOVEMENT_LISTED|0','a listed month without figures is recorded as such');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM app_private.ind_publication_replaced_row WHERE replaced_by_run=r AND kind='MONTHLY' AND (payload->>'observation_state')='PLACEHOLDER')<>1,'replaced placeholder not archived');
 PERFORM pg_temp.fail_if((SELECT sum(consumable_out_qty) FROM public.v_item_consumption_ind_monthly WHERE name='Cotton Waste' AND month_start_date>='2025-12-01' AND month_start_date<'2026-04-01')<>19,'consumption evidence after publication');
 INSERT INTO t VALUES ('m1',r::text);
 res:=public.ind_publish_monthly_consumption_v1(pg_temp.mrun(r,'INDIRECT MATERIALS AND UTILITIES','Cotton Waste','2025-12-01','2026-03-31',4,pg_temp.h('m1'),'SASV 2025-2026'),pg_temp.mrows(ARRAY[7,0,3,9]));
 PERFORM pg_temp.fail_if(res->>'status'<>'ALREADY_PUBLISHED','monthly retry must be idempotent');
 RAISE NOTICE 'OK 4a monthly publication (zero month, placeholder superseded, retry idempotent)';
END $$;
DO $$ DECLARE b text; BEGIN
 SELECT md5(string_agg(month_start_date||'|'||tally_item_name||'|'||out_qty_value||'|'||coalesce(run_id::text,''),';' ORDER BY id)) INTO b FROM public.tally_ind_monthly_consumption;
 PERFORM pg_temp.expect_fail($q$SELECT public.ind_publish_monthly_consumption_v1(pg_temp.mrun(gen_random_uuid(),'INDIRECT MATERIALS AND UTILITIES','Gloves','2025-12-01','2026-03-31',4,pg_temp.h('x'),'SASV 2025-2026'),pg_temp.mrows(ARRAY[1,2,3]))$q$,'IND_PUBLISH_COVERAGE');
 PERFORM pg_temp.expect_fail($q$SELECT public.ind_publish_monthly_consumption_v1(pg_temp.mrun(gen_random_uuid(),'INDIRECT MATERIALS AND UTILITIES','Gloves','2025-12-01','2026-03-31',4,pg_temp.h('x'),'SASV 2025-2026'),pg_temp.mrows(ARRAY[1,2,3,4])||pg_temp.mrow('2025-12-01',0,1,'REPORTED','Kg'))$q$,'IND_PUBLISH_COVERAGE');
 PERFORM pg_temp.expect_fail($q$SELECT public.ind_publish_monthly_consumption_v1(pg_temp.mrun(gen_random_uuid(),'INDIRECT MATERIALS AND UTILITIES','Gloves','2025-12-01','2026-03-31',4,pg_temp.h('x'),'SASV 2025-2026'),jsonb_build_array(pg_temp.mrow('2025-12-01',0,1,'REPORTED','Kg'),pg_temp.mrow('2025-12-01',0,2,'REPORTED','Kg'),pg_temp.mrow('2026-01-01',0,2,'REPORTED','Kg'),pg_temp.mrow('2026-02-01',0,2,'REPORTED','Kg')))$q$,'IND_PUBLISH_COVERAGE');
 PERFORM pg_temp.expect_fail($q$SELECT public.ind_publish_monthly_consumption_v1(pg_temp.mrun(gen_random_uuid(),'INDIRECT MATERIALS AND UTILITIES','Gloves','2025-12-01','2026-03-31',4,pg_temp.h('x'),'SASV 2026-2027'),pg_temp.mrows(ARRAY[1,2,3,4]))$q$,'IND_PUBLISH_COMPANY_FY');
 PERFORM pg_temp.expect_fail($q$SELECT public.ind_publish_monthly_consumption_v1(pg_temp.mrun(gen_random_uuid(),'INDIRECT MATERIALS AND UTILITIES','Gloves','2026-03-01','2026-04-30',2,pg_temp.h('x'),'SASV 2025-2026'),pg_temp.mrows(ARRAY[1,2]))$q$,'IND_PUBLISH_PERIOD_CROSSES_FY');
 PERFORM pg_temp.expect_fail($q$SELECT public.ind_publish_monthly_consumption_v1(pg_temp.mrun(gen_random_uuid(),'INDIRECT MATERIALS AND UTILITIES','Gloves','2025-12-02','2026-03-31',4,pg_temp.h('x'),'SASV 2025-2026'),pg_temp.mrows(ARRAY[1,2,3,4]))$q$,'IND_PUBLISH_PERIOD');
 PERFORM pg_temp.expect_fail(format($q$SELECT public.ind_publish_monthly_consumption_v1(pg_temp.mrun(gen_random_uuid(),'INDIRECT MATERIALS AND UTILITIES','Gloves',%L,%L,1,pg_temp.h('x'),pg_temp.co(pg_temp.today())),jsonb_build_array(pg_temp.mrow(%L,0,1,'REPORTED','Kg')))$q$,
   date_trunc('month',pg_temp.today())::date,(date_trunc('month',pg_temp.today())+interval '1 month - 1 day')::date,date_trunc('month',pg_temp.today())::date),'IND_PUBLISH_PERIOD_NOT_CLOSED');
 PERFORM pg_temp.expect_fail($q$SELECT public.ind_publish_monthly_consumption_v1(pg_temp.mrun(gen_random_uuid(),'INDIRECT MATERIALS AND UTILITIES','Gloves','2025-12-01','2026-03-31',4,pg_temp.h('x'),'SASV 2025-2026'),jsonb_build_array(pg_temp.mrow('2025-12-01',0,NULL,'REPORTED','Kg'),pg_temp.mrow('2026-01-01',0,1,'REPORTED','Kg'),pg_temp.mrow('2026-02-01',0,1,'REPORTED','Kg'),pg_temp.mrow('2026-03-01',0,1,'REPORTED','Kg')))$q$,'IND_PUBLISH_QTY_STATE');
 PERFORM pg_temp.expect_fail($q$SELECT public.ind_publish_monthly_consumption_v1(pg_temp.mrun(gen_random_uuid(),'INDIRECT MATERIALS AND UTILITIES','Cotton Waste','2025-12-01','2026-03-31',4,pg_temp.h('x2'),'SASV 2025-2026'),pg_temp.mrows(ARRAY[1,2,3,4],'Nos'))$q$,'IND_PUBLISH_UOM_MISMATCH');
 PERFORM pg_temp.expect_fail($q$SELECT public.ind_publish_monthly_consumption_v1(pg_temp.mrun(gen_random_uuid(),'FUEL','Gloves','2025-12-01','2026-03-31',4,pg_temp.h('x3'),'SASV 2025-2026'),jsonb_build_array(pg_temp.mrow('2025-12-01',0,1,'REPORTED','Kg'),pg_temp.mrow('2026-01-01',0,1,'REPORTED','Nos'),pg_temp.mrow('2026-02-01',0,1,'REPORTED','Kg'),pg_temp.mrow('2026-03-01',0,1,'REPORTED','Kg')))$q$,'IND_PUBLISH_UOM_MISMATCH');
 PERFORM pg_temp.expect_fail(format($q$SELECT public.ind_publish_monthly_consumption_v1(pg_temp.mrun(%L,'INDIRECT MATERIALS AND UTILITIES','Cotton Waste','2025-12-01','2026-03-31',4,pg_temp.h('different'),'SASV 2025-2026'),pg_temp.mrows(ARRAY[7,0,3,9]))$q$,(SELECT v FROM t WHERE k='m1')),'IND_PUBLISH_RUN_CONFLICT');
 PERFORM pg_temp.fail_if((SELECT md5(string_agg(month_start_date||'|'||tally_item_name||'|'||out_qty_value||'|'||coalesce(run_id::text,''),';' ORDER BY id)) FROM public.tally_ind_monthly_consumption)<>b,'a rejected monthly report changed data');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM app_private.ind_publication_run WHERE kind='MONTHLY')<>1,'rejected monthly reports must not create run evidence');
 RAISE NOTICE 'OK 4b monthly validation matrix';
END $$;
CREATE TRIGGER zz_boom BEFORE INSERT ON public.tally_ind_monthly_consumption FOR EACH ROW EXECUTE FUNCTION public.zz_boom();
DO $$ DECLARE b text; r uuid:=gen_random_uuid(); BEGIN
 PERFORM set_config('app.ind_publication_run','migration-641',true);
 DELETE FROM public.tally_ind_monthly_consumption WHERE tally_item_name='Gloves' AND month_start_date='2026-03-01';
 PERFORM set_config('app.ind_publication_run','',true);
 SELECT md5(string_agg(month_start_date||'|'||out_qty_value||'|'||coalesce(run_id::text,''),';' ORDER BY id)) INTO b FROM public.tally_ind_monthly_consumption WHERE tally_item_name='Gloves';
 PERFORM pg_temp.expect_fail(format($q$SELECT public.ind_publish_monthly_consumption_v1(pg_temp.mrun(%L,'INDIRECT MATERIALS AND UTILITIES','Gloves','2025-12-01','2026-03-31',4,pg_temp.h('boom'),'SASV 2025-2026'),pg_temp.mrows(ARRAY[1,2,3,12345]))$q$,r),'simulated write failure');
 PERFORM pg_temp.fail_if((SELECT md5(string_agg(month_start_date||'|'||out_qty_value||'|'||coalesce(run_id::text,''),';' ORDER BY id)) FROM public.tally_ind_monthly_consumption WHERE tally_item_name='Gloves')<>b,'a failed monthly publication changed the previous data');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM app_private.ind_publication_run WHERE run_id=r)<>0,'failed monthly run left evidence');
 RAISE NOTICE 'OK 4c failed monthly publication left earlier data intact';
END $$;
DROP TRIGGER zz_boom ON public.tally_ind_monthly_consumption;
DROP FUNCTION public.zz_boom();
DO $$ BEGIN
 PERFORM public.ind_publish_monthly_consumption_v1(pg_temp.mrun(gen_random_uuid(),'FUEL','Firewood','2025-12-01','2026-03-31',4,pg_temp.h('mf'),'SASV 2025-2026'),pg_temp.mrows(ARRAY[4,4,4,4]));
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.tally_ind_monthly_consumption WHERE tally_item_name='Firewood' AND source_group='FUEL' AND observation_state='OBSERVED')<>12,'fuel consumption rows');
 PERFORM pg_temp.fail_if((SELECT source_kind FROM public.v_item_consumption_ind_monthly WHERE name='Firewood' LIMIT 1)<>'fuel','fuel classification of the consumption view');
 RAISE NOTICE 'OK 4d fuel consumption lands in the same canonical table';
END $$;

-- ======================= 5. ETL identifiers, enqueue functions, presets, callers ===============================================================
DELETE FROM public.etl_jobs;
DO $$ DECLARE d date:=pg_temp.today(); r record; BEGIN
 PERFORM public.enqueue_daily_ind_stock_snapshot_jobs(d,pg_temp.co(d));
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.etl_jobs)<>4,'daily enqueue must create exactly one FETCH+PARSE pair per source group');
 FOR r IN SELECT f.params->>'save_key' fk, p.params->>'source_key' pk, p.params->>'run_id' run_id, p.params->>'source_group' g, f.params->'tokens' tk, f.params->>'request_path' rp, p.idempotency_key pik
          FROM public.etl_jobs f JOIN public.etl_jobs p ON p.job_type='PARSE_IND_STOCK_SNAPSHOT' AND p.params->>'source_key'=f.params->>'save_key' WHERE f.job_type='FETCH_XML' LOOP
  PERFORM pg_temp.fail_if(r.fk<>r.pk,'parse source_key must equal the fetch save_key');
  PERFORM pg_temp.fail_if(r.fk !~ ('^raw/'||d||'/ind-stock/(IND|FUEL)/[0-9a-f-]{36}\.xml\.gz$'),'run-scoped raw key');
  PERFORM pg_temp.fail_if(r.fk NOT LIKE '%/'||r.run_id||'.xml.gz','key must carry the run id');
  PERFORM pg_temp.fail_if((r.g='FUEL')<>(r.rp LIKE '%fuel_items_stock_and_rate_request.xml') OR (r.g<>'FUEL')<>(r.rp LIKE '%ind_stock_and_rate_request.xml'),'template must follow the source group');
  PERFORM pg_temp.fail_if(r.tk->>'TO'<>to_char(d,'YYYYMMDD') OR r.tk->>'FROM'<>to_char(app_private.ind_fy_start_v1(d),'YYYYMMDD'),'stock tokens: FROM = FY start, TO = as-of date');
  PERFORM pg_temp.fail_if(r.pik<>'ind_stock:'||d||'|'||r.g||'|run='||r.run_id,'idempotency key of the parse job');
 END LOOP;
 PERFORM pg_temp.fail_if((SELECT count(DISTINCT params->>'run_id') FROM public.etl_jobs WHERE job_type='PARSE_IND_STOCK_SNAPSHOT')<>2,'one run id per source group');
 PERFORM public.enqueue_daily_ind_stock_snapshot_jobs(d,pg_temp.co(d));
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.etl_jobs)<>8,'a second cron firing creates fresh runs, never a unique-key collision');
 DELETE FROM public.etl_jobs;
 PERFORM public.enqueue_all_daily_heavy(d,pg_temp.co(d));
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.etl_jobs WHERE job_type='PARSE_IND_STOCK_SNAPSHOT')<>2,'enqueue_all_daily_heavy must enqueue the canonical IND jobs');
 DELETE FROM public.etl_jobs;
 PERFORM public.enqueue_all_daily_light(d,pg_temp.co(d));
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.etl_jobs WHERE job_type='PARSE_IND_STOCK_SNAPSHOT')<>2,'enqueue_all_daily_light');
 DELETE FROM public.etl_jobs;
 PERFORM public.rpc_run_master_aggregator(d,pg_temp.co(d));
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.etl_jobs WHERE job_type='PARSE_IND_STOCK_SNAPSHOT')<>2,'rpc_run_master_aggregator');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.etl_jobs WHERE job_type LIKE 'PARSE_CONSUMABLES%' OR job_type LIKE 'PARSE_FUEL%')<>0,'no retired job type may be enqueued');
 RAISE NOTICE 'OK 5a daily enqueue and cron callers';
END $$;
DELETE FROM public.etl_jobs;
DO $$ DECLARE d date:=pg_temp.today(); BEGIN
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.build_preset_jobs('ind_stock',jsonb_build_object('ymdDash',d::text,'company',pg_temp.co(d))))<>4,'ind_stock preset');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.build_preset_jobs('fuel_stock',jsonb_build_object('ymdDash',d::text,'company',pg_temp.co(d))))<>2 OR (SELECT count(*) FROM public.build_preset_jobs('fuel_stock',jsonb_build_object('ymdDash',d::text)) WHERE params::text LIKE '%INDIRECT%' OR params::text LIKE '%ind_stock_and_rate%')<>0,'fuel_stock preset is FUEL only');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.build_preset_jobs('consumables_stock',jsonb_build_object('ymdDash',d::text,'company',pg_temp.co(d))))<>2 OR (SELECT count(*) FROM public.build_preset_jobs('consumables_stock',jsonb_build_object('ymdDash',d::text)) WHERE params::text LIKE '%FUEL%' OR params::text LIKE '%fuel_items%')<>0,'consumables_stock preset is IND only');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.build_preset_jobs('consumables_stock',jsonb_build_object('ymdDash',d::text)) WHERE job_type NOT IN ('FETCH_XML','PARSE_IND_STOCK_SNAPSHOT'))<>0,'preset emits a retired job type');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.build_preset_jobs('ind_stock',jsonb_build_object('ymdDash',d::text,'addParse',false)))<>2,'addParse=false');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.build_preset_jobs('purchase','{}'::jsonb))<>1,'unrelated preset must be unchanged');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.build_preset_jobs('stock_ik','{}'::jsonb))<>1,'unrelated preset must be unchanged (stock_ik)');
 PERFORM pg_temp.fail_if(pg_get_functiondef('public.build_preset_jobs(text,jsonb)'::regprocedure) ~ 'consumables_stock_and_rate_request|PARSE_FUEL|PARSE_CONSUMABLES','retired identifiers remain in build_preset_jobs');
 PERFORM pg_temp.fail_if(public.compute_idempotency_key('PARSE_IND_STOCK_SNAPSHOT','{"as_of_date":"2026-12-23","source_group":"FUEL","run_id":"abc"}')<>'ind_stock:2026-12-23|FUEL|run=abc','stock key');
 PERFORM pg_temp.fail_if(public.compute_idempotency_key('PARSE_IND_MONTHLY','{"period_from":"2025-12-01","period_to":"2026-03-31","item_name":"X","run_id":"abc"}')<>'ind_monthly:2025-12-01|2026-03-31|'||md5('X')||'|run=abc','monthly key');
 PERFORM pg_temp.fail_if(public.compute_idempotency_key('PARSE_CONSUMABLES_STOCK_SNAPSHOT','{"as_of_date":"2026-12-23"}') LIKE 'cons_stock:%','retired key family still produced');
 PERFORM pg_temp.fail_if(public.compute_idempotency_key('FETCH_XML','{"save_key":"k"}')<>'fetch:k','unrelated key changed');
 PERFORM public.rpc_enqueue_job('PARSE_IND_STOCK_SNAPSHOT','{"as_of_date":"2026-12-23","source_group":"FUEL","run_id":"q1"}'::jsonb,5);
 PERFORM public.rpc_enqueue_job('PARSE_IND_MONTHLY','{"period_from":"2025-12-01","period_to":"2026-03-31","item_name":"X","run_id":"q1"}'::jsonb,5);
 PERFORM pg_temp.expect_fail($q$SELECT public.rpc_enqueue_job('PARSE_CONSUMABLES_STOCK_SNAPSHOT','{}'::jsonb,5)$q$,'job type not allowed');
 PERFORM pg_temp.expect_fail($q$SELECT public.rpc_enqueue_job('PARSE_FUEL_STOCK_SNAPSHOT','{}'::jsonb,5)$q$,'job type not allowed');
 PERFORM pg_temp.expect_fail($q$SELECT public.rpc_enqueue_job('PARSE_CONSUMABLES_MONTHLY','{}'::jsonb,5)$q$,'job type not allowed');
 PERFORM pg_temp.fail_if(pg_get_functiondef('app_private.ei_alerts_reporting_signals(timestamptz)'::regprocedure) !~ 'PARSE_IND_STOCK_SNAPSHOT','freshness signal does not know the new job type');
 PERFORM app_private.ei_alerts_reporting_signals(now());
 RAISE NOTICE 'OK 5b presets, idempotency keys, allow-list, freshness signal';
END $$;
DELETE FROM public.etl_jobs;
DO $$ DECLARE c int; r record; BEGIN
 PERFORM * FROM public.enqueue_ind_monthly_jobs('2025-12-01','2026-03-31','SASV 2025-2026');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.etl_jobs)<>0,'the default call must be a dry run');
 SELECT count(*) INTO c FROM public.enqueue_ind_monthly_jobs('2025-12-01','2026-03-31','SASV 2025-2026') WHERE action='WOULD_ENQUEUE';
 PERFORM pg_temp.fail_if(c<>1,'the default bound is one item');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.enqueue_ind_monthly_jobs('2025-12-01','2026-03-31','SASV 2025-2026',ARRAY['Cotton Waste']) WHERE action='SKIP_ALREADY_OBSERVED')<>1,'an observed item must be skipped');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.enqueue_ind_monthly_jobs('2025-12-01','2026-03-31','SASV 2025-2026',ARRAY['Cotton Waste'],1,true) WHERE action='WOULD_ENQUEUE')<>1,'replace re-acquires an observed item');
 SELECT count(*) INTO c FROM public.enqueue_ind_monthly_jobs('2025-12-01','2026-03-31','SASV 2025-2026',ARRAY['Gloves'],1,true,false) WHERE action='ENQUEUED';
 PERFORM pg_temp.fail_if(c<>1 OR (SELECT count(*) FROM public.etl_jobs)<>2,'exactly one FETCH+PARSE pair for one item');
 SELECT f.id INTO r FROM public.etl_jobs f JOIN public.etl_jobs p ON p.job_type='PARSE_IND_MONTHLY' AND p.params->>'source_key'=f.params->>'save_key' WHERE f.job_type='FETCH_XML' LIMIT 1;
 PERFORM pg_temp.fail_if(r.id IS NULL,'fetch and parse must share the run-scoped key');
 PERFORM pg_temp.fail_if((SELECT f.params->'tokens' FROM public.etl_jobs f WHERE f.job_type='FETCH_XML')<>jsonb_build_object('COMPANY','SASV 2025-2026','FROM','20251201','TO','20260331','ITEM','Gloves','SOURCE_GROUP','INDIRECT MATERIALS AND UTILITIES'),'monthly tokens');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.enqueue_ind_monthly_jobs('2025-12-01','2026-03-31','SASV 2025-2026',ARRAY['Gloves'],1,true,false) WHERE action='SKIP_ALREADY_QUEUED')<>1,'an item already queued must not be queued twice');
 PERFORM pg_temp.expect_fail($q$SELECT * FROM public.enqueue_ind_monthly_jobs('2025-12-01','2026-03-31','SASV 2026-2027')$q$,'IND_ENQUEUE_COMPANY_FY');
 PERFORM pg_temp.expect_fail($q$SELECT * FROM public.enqueue_ind_monthly_jobs('2026-03-01','2026-04-30','SASV 2025-2026')$q$,'IND_ENQUEUE_PERIOD_CROSSES_FY');
 PERFORM pg_temp.expect_fail($q$SELECT * FROM public.enqueue_ind_monthly_jobs('2025-12-02','2026-03-31','SASV 2025-2026')$q$,'IND_ENQUEUE_PERIOD');
 PERFORM pg_temp.expect_fail(format($q$SELECT * FROM public.enqueue_ind_monthly_jobs(%L,%L,pg_temp.co(pg_temp.today()))$q$,date_trunc('month',pg_temp.today())::date,(date_trunc('month',pg_temp.today())+interval '1 month - 1 day')::date),'IND_ENQUEUE_PERIOD_NOT_CLOSED');
 PERFORM pg_temp.expect_fail($q$SELECT * FROM public.enqueue_ind_monthly_jobs('2025-12-01','2026-03-31','SASV 2025-2026',ARRAY['Not An Item'])$q$,'IND_ENQUEUE_UNKNOWN_ITEM');
 PERFORM pg_temp.expect_fail($q$SELECT * FROM public.enqueue_ind_monthly_jobs('2025-12-01','2026-03-31','SASV 2025-2026',NULL,11)$q$,'IND_ENQUEUE_BOUND');
 PERFORM pg_temp.expect_fail($q$SELECT * FROM public.enqueue_ind_monthly_jobs('2025-12-01','2026-03-31','SASV 2025-2026')$q$,'permission denied','authenticated');
 PERFORM pg_temp.expect_fail($q$SELECT * FROM public.enqueue_ind_monthly_jobs('2025-12-01','2026-03-31','SASV 2025-2026')$q$,'permission denied','anon');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.ind_monthly_coverage_v1('2025-12-01','2026-03-01'))<>4,'coverage helper');
 RAISE NOTICE 'OK 5c bounded monthly enqueue';
END $$;

-- ======================= 6. dependents and the shared PEC S5 / EI planning core ================================================================
DO $$ DECLARE d date:=pg_temp.today(); m date:=date_trunc('month',pg_temp.today())::date; j jsonb; mis jsonb; BEGIN
 mis:=public.get_mis_inventory_scope_analytics('a','b','c',1,2,3);
 PERFORM pg_temp.fail_if((mis->>'consumable')::date<>d OR (mis->>'fuel')::date<>d,'MIS freshness dates must come from the canonical table by group');
 PERFORM set_config('app.ind_publication_run','migration-641',true);
 INSERT INTO public.tally_ind_monthly_consumption(fy_start_date,month_start_date,month_label,tally_item_name,source_group,out_qty_value,in_qty_value,qty_state,observation_state,inserted_at,provenance)
  VALUES ('2025-04-01','2026-01-01','Jan 2026','Tape Roll','INDIRECT MATERIALS AND UTILITIES',50,0,'REPORTED','PLACEHOLDER','2026-01-05 10:00+05:30','TEST_PLACEHOLDER');
 PERFORM set_config('app.ind_publication_run','',true);
 PERFORM pg_temp.fail_if((SELECT count(*) FROM app_private.ind_history_months_v1('2025-04-01',m) WHERE item_id=5)<>0,'a placeholder month must not count as observed history');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM app_private.ind_history_months_v1('2025-04-01',m) WHERE item_id=1)<>12,'observed months for the item (legacy and published): Apr 2025 - Mar 2026');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM app_private.ind_history_months_v1('2025-04-01',m) WHERE item_id=4)<>12,'fuel history in the same canonical table');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.v_item_consumption_ind_monthly WHERE name='Tape Roll')<>0,'placeholder rows must not appear as consumption');
 FOR j IN SELECT * FROM app_private.ind_requirement_core_v1(m,(m+interval '1 month - 1 day')::date,'hybrid',false) LOOP
  IF j->>'stock_item_name'='Cotton Waste' THEN PERFORM pg_temp.fail_if((j->>'stock_as_of')::date<>d OR (j->>'stock_qty')::numeric<>18 OR j->>'gate' LIKE 'STALE%','IND stock position from the canonical table'); END IF;
  IF j->>'stock_item_name'='Firewood' THEN PERFORM pg_temp.fail_if((j->>'stock_as_of')::date<>d OR (j->>'stock_qty')::numeric<>90 OR j->>'source_kind'<>'fuel','FUEL stock position from the canonical table'); END IF;
 END LOOP;
 PERFORM pg_temp.fail_if((SELECT count(*) FROM app_private.ind_requirement_core_v1(m,(m+interval '1 month - 1 day')::date,'hybrid',false))<2,'shared IND core returned no rows');
 PERFORM pg_temp.fail_if(pg_get_functiondef('app_private.ind_history_months_v1(date,date)'::regprocedure) !~ 'tally_ind_monthly_consumption' OR pg_get_functiondef('app_private.ind_requirement_core_v1(date,date,text,boolean)'::regprocedure) ~ 'tally_consumables|tally_fuel_stock','evidence functions still use retired sources');
 RAISE NOTICE 'OK 6 dependents and the shared IND planning core read the canonical model';
END $$;
-- ======================= 7. publication through the API roles; zero is never confused with missing ====================================================
-- 7a. only service_role may call the publishers (a real role switch, not a catalogue check); the publisher then writes as its owner
DO $$ DECLARE d date:=pg_temp.today(); rn uuid:=gen_random_uuid(); a jsonb; b jsonb; res jsonb; BEGIN
 a:=pg_temp.srun(rn,'INDIRECT MATERIALS AND UTILITIES',d,3,pg_temp.h('z1'));
 b:=jsonb_build_array(pg_temp.row_('Cotton Waste',0,'REPORTED',40,'Kg'),pg_temp.row_('Gloves',NULL,'NOT_REPORTED',NULL,'Nos'),pg_temp.row_('CW Alias Two',NULL,'NOT_REPORTED',NULL,'Kg'));
 PERFORM pg_temp.expect_fail(format($q$SELECT public.ind_publish_stock_snapshot_v1(%L::jsonb,%L::jsonb)$q$,a,b),'permission denied','anon');
 PERFORM pg_temp.expect_fail(format($q$SELECT public.ind_publish_stock_snapshot_v1(%L::jsonb,%L::jsonb)$q$,a,b),'permission denied','authenticated');
 PERFORM pg_temp.expect_fail(format($q$SELECT public.ind_publish_monthly_consumption_v1(%L::jsonb,'[]'::jsonb)$q$,a),'permission denied','authenticated');
 PERFORM pg_temp.expect_fail(format($q$SELECT public.ind_publish_monthly_consumption_v1(%L::jsonb,'[]'::jsonb)$q$,a),'permission denied','anon');
 SET LOCAL ROLE service_role;
 res:=public.ind_publish_stock_snapshot_v1(a,b);
 RESET ROLE;
 PERFORM pg_temp.fail_if(res->>'status'<>'PUBLISHED','service_role publication through the governed writer');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.tally_ind_stock_snapshot WHERE run_id=rn)<>3,'service_role publication row count');
 RAISE NOTICE 'OK 7a publishers: service_role succeeds, anon/authenticated denied';
END $$;
-- 7b. explicit zero stock, unreported stock, missing stock and mixed aliases through the stock view, the shared core (PEC and EI use it) and the gates
INSERT INTO public.inv_stock_item_alias VALUES (1,'CW Alias Two','tally','mapped','consumable',public.normalise_alias_key('CW Alias Two'));
DO $$ DECLARE d date:=pg_temp.today(); m date:=date_trunc('month',pg_temp.today())::date; j jsonb; seen text:=''; rn uuid:=gen_random_uuid(); BEGIN
 -- Cotton Waste has two mapped stock names now (0 reported + 3 reported): mixed evidence
 FOR j IN SELECT * FROM app_private.ind_requirement_core_v1(m,(m+interval '1 month - 1 day')::date,'hybrid',false) LOOP
  IF j->>'stock_item_name'='Cotton Waste' THEN seen:=seen||'C'; PERFORM pg_temp.fail_if(j->>'gate'<>'STOCK_MAPPING_REVIEW','two mapped stock names for one item must be reviewed, got '||(j->>'gate')); END IF;
  IF j->>'stock_item_name'='Gloves' THEN seen:=seen||'G'; PERFORM pg_temp.fail_if(j->>'stock_qty' IS NOT NULL OR j->>'gate'<>'STOCK_MAPPING_REVIEW','unreported stock must be NULL and reviewed, never 0; got '||coalesce(j->>'stock_qty','NULL')||'/'||(j->>'gate')); END IF;
  IF j->>'stock_item_name'='Tape Roll' THEN seen:=seen||'T'; PERFORM pg_temp.fail_if(j->>'stock_qty' IS NOT NULL OR j->>'gate'<>'STOCK_MAPPING_REVIEW','a missing stock row must be NULL and reviewed, never 0'); END IF;
 END LOOP;
 PERFORM pg_temp.fail_if(seen NOT LIKE '%C%' OR seen NOT LIKE '%G%','core rows missing: '||seen);
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.v_stock_current_by_item WHERE inv_stock_item_id=2 AND qty_value IS NOT NULL)<>0,'unreported Gloves stock leaked as a quantity');
 -- the alias evidence collapses: drop the second name -> the explicit zero is a genuine zero, accepted as stock evidence (not a review reason)
 DELETE FROM public.inv_stock_item_alias WHERE tally_item_name='CW Alias Two';
 FOR j IN SELECT * FROM app_private.ind_requirement_core_v1(m,(m+interval '1 month - 1 day')::date,'hybrid',false) LOOP
  IF j->>'stock_item_name'='Cotton Waste' THEN
   PERFORM pg_temp.fail_if(j->>'gate'='STOCK_MAPPING_REVIEW' OR (j->>'stock_qty')::numeric<>0 OR (j->>'stock_as_of')::date<>d,'an explicit zero is stock evidence, got '||coalesce(j->>'stock_qty','NULL')||'/'||(j->>'gate')); seen:=seen||'Z'; END IF;
 END LOOP;
 PERFORM pg_temp.fail_if(seen NOT LIKE '%Z%','explicit-zero item not planned');
 RAISE NOTICE 'OK 7b zero vs unreported vs missing vs mixed stock evidence through the canonical view and the shared core';
END $$;
-- 7c. monthly consumption: a listed month without an outward figure is NOT_REPORTED, never a zero; an observed month is never downgraded
DO $$ DECLARE rn uuid:=gen_random_uuid(); res jsonb; hist int; BEGIN
 res:=public.ind_publish_monthly_consumption_v1(pg_temp.mrun(rn,'INDIRECT MATERIALS AND UTILITIES','Tape Roll','2024-12-01','2025-03-31',4,pg_temp.h('nr1'),'SASV 2024-2025'),
   jsonb_build_array(pg_temp.mrow('2024-12-01',NULL,5,'REPORTED','Nos'),pg_temp.mrow('2025-01-01',NULL,NULL,'NOT_REPORTED','Nos'),
                     pg_temp.mrow('2025-02-01',2,0,'REPORTED','Nos'),pg_temp.mrow('2025-03-01',NULL,NULL,'NOT_REPORTED','Nos')));
 PERFORM pg_temp.fail_if(res->>'status'<>'PUBLISHED','monthly publication with unreported months');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.tally_ind_monthly_consumption WHERE tally_item_name='Tape Roll' AND fy_start_date='2024-04-01' AND observation_state='NOT_REPORTED' AND out_qty_value IS NULL AND observed_at IS NULL)<>2,'unreported months stored as NOT_REPORTED with no quantity');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.tally_ind_monthly_consumption WHERE tally_item_name='Tape Roll' AND fy_start_date='2024-04-01' AND out_qty_value=0)<>1,'only the printed zero is zero');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.v_item_consumption_ind_monthly WHERE name='Tape Roll' AND month_start_date BETWEEN '2024-12-01' AND '2025-03-01')<>2,'unreported months leaked into consumption');
 PERFORM pg_temp.fail_if((SELECT coalesce(sum(consumable_out_qty),-1) FROM public.v_item_consumption_ind_monthly WHERE name='Tape Roll' AND month_start_date BETWEEN '2024-12-01' AND '2025-03-01')<>5,'consumption total from observed months only');
 SELECT count(*) INTO hist FROM app_private.ind_history_months_v1('2024-04-01','2025-04-01') WHERE item_id=5;
 PERFORM pg_temp.fail_if(hist<>2,'history months must count observed months only, got '||hist);
 PERFORM pg_temp.fail_if((SELECT items_observed FROM public.ind_monthly_coverage_v1('2025-03-01','2025-03-01'))<>0 OR (SELECT items_missing FROM public.ind_monthly_coverage_v1('2025-03-01','2025-03-01'))<>(SELECT items_expected FROM public.ind_monthly_coverage_v1('2025-03-01','2025-03-01')),'an unreported month is still missing for coverage');
 -- validation matrix: an outward figure exactly when the month is reported
 PERFORM pg_temp.expect_fail(format($q$SELECT public.ind_publish_monthly_consumption_v1(pg_temp.mrun(gen_random_uuid(),'INDIRECT MATERIALS AND UTILITIES','Tape Roll','2025-01-01','2025-01-31',1,pg_temp.h('nr2'),'SASV 2024-2025'),jsonb_build_array(pg_temp.mrow('2025-01-01',NULL,3,'NOT_REPORTED','Nos')))$q$),'IND_PUBLISH_QTY_STATE');
 PERFORM pg_temp.expect_fail(format($q$SELECT public.ind_publish_monthly_consumption_v1(pg_temp.mrun(gen_random_uuid(),'INDIRECT MATERIALS AND UTILITIES','Tape Roll','2025-01-01','2025-01-31',1,pg_temp.h('nr3'),'SASV 2024-2025'),jsonb_build_array(pg_temp.mrow('2025-01-01',NULL,NULL,'REPORTED','Nos')))$q$),'IND_PUBLISH_QTY_STATE');
 -- the unreported month later gets a real figure: it becomes observed; then it can never be downgraded again
 res:=public.ind_publish_monthly_consumption_v1(pg_temp.mrun(gen_random_uuid(),'INDIRECT MATERIALS AND UTILITIES','Tape Roll','2025-01-01','2025-01-31',1,pg_temp.h('nr4'),'SASV 2024-2025'),jsonb_build_array(pg_temp.mrow('2025-01-01',NULL,7,'REPORTED','Nos')));
 PERFORM pg_temp.fail_if((SELECT observation_state||out_qty_value FROM public.tally_ind_monthly_consumption WHERE tally_item_name='Tape Roll' AND month_start_date='2025-01-01')<>'OBSERVED7','a later figure replaces the unreported month');
 PERFORM pg_temp.expect_fail(format($q$SELECT public.ind_publish_monthly_consumption_v1(pg_temp.mrun(gen_random_uuid(),'INDIRECT MATERIALS AND UTILITIES','Tape Roll','2025-01-01','2025-01-31',1,pg_temp.h('nr5'),'SASV 2024-2025'),jsonb_build_array(pg_temp.mrow('2025-01-01',NULL,NULL,'NOT_REPORTED','Nos')))$q$),'IND_PUBLISH_OBSERVATION_REGRESSION');
 RAISE NOTICE 'OK 7c monthly NOT_REPORTED is never zero, never counted, never downgrades observed evidence';
END $$;
DO $$ BEGIN RAISE NOTICE 'IND_CANONICAL_641_ACCEPTANCE_PASS'; END $$;
