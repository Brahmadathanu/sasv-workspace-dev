-- IND final correction (#641): production-scale, timed acceptance.  Included by ind-final-641-acceptance.sql twice (psql variable :scale_phase = 'baseline' before the
-- migration, 'post' after it) so the production baseline and the corrected implementation are measured on identical cardinalities.  Everything runs in one transaction that is
-- rolled back: the disposable fixture is left exactly as it was.  A failure here is a failure of the acceptance (post phase).
-- Why it exists: the first correction passed CI on tens of rows and then exceeded the 60 s statement timeout on 780 rows in production (a correlated NOT EXISTS against the aggregated
-- evidence view, re-evaluated per row).  Each scenario below is a production-shaped population; the post-phase assertions are (1) an absolute bound far below the 8 s the API
-- role allows and (2) a growth bound: time may grow at most ~linearly (x1.6 slack) in the number of consumption rows - a quadratic plan cannot pass either.
\set ON_ERROR_STOP on
SET search_path TO public;
-- the production access paths (index definitions as read from the live catalogue on 2026-12-24); the fixture tables of the chain do not carry them
CREATE INDEX IF NOT EXISTS scale_ix_class_map ON public.inv_stock_item_class_map(stock_item_id);
CREATE INDEX IF NOT EXISTS scale_ix_item_pk ON public.inv_stock_item(id);
CREATE INDEX IF NOT EXISTS scale_ix_cons_item_month ON public.tally_ind_monthly_consumption(tally_item_name, month_start_date) WHERE observation_state='OBSERVED';
CREATE INDEX IF NOT EXISTS scale_ix_cons_fy ON public.tally_ind_monthly_consumption(fy_start_date, tally_item_name, month_start_date);
CREATE INDEX IF NOT EXISTS scale_ix_snap_date ON public.tally_ind_stock_snapshot(as_of_date);
CREATE INDEX IF NOT EXISTS scale_ix_snap_item ON public.tally_ind_stock_snapshot(tally_item_name);
CREATE INDEX IF NOT EXISTS scale_ix_snap_group_date ON public.tally_ind_stock_snapshot(source_group, as_of_date);
-- the LEGACY tables read by the changed chain (v_stock_current_by_item reads the RM / PM snapshots, v_item_consumption_monthly_by_item the RM / PM issues) and the
-- movement ledger of the live project, created with the live indexes (read from the live catalogue 2026-12-24) so that their size, buffer pressure and access paths are present
CREATE INDEX IF NOT EXISTS scale_ix_rm_uq ON public.tally_rm_stock_snapshot(as_of_date,tally_item_name);
CREATE INDEX IF NOT EXISTS scale_ix_rm_date ON public.tally_rm_stock_snapshot(as_of_date);
CREATE INDEX IF NOT EXISTS scale_ix_rm_item ON public.tally_rm_stock_snapshot(tally_item_name);
CREATE INDEX IF NOT EXISTS scale_ix_plm_uq ON public.tally_plm_stock_snapshot(as_of_date,tally_item_name);
CREATE INDEX IF NOT EXISTS scale_ix_plm_date ON public.tally_plm_stock_snapshot(as_of_date);
CREATE INDEX IF NOT EXISTS scale_ix_plm_item ON public.tally_plm_stock_snapshot(tally_item_name);
CREATE INDEX IF NOT EXISTS scale_ix_rms_date ON public.tally_rm_rms_stock_snapshot(as_of_date);
CREATE INDEX IF NOT EXISTS scale_ix_iss_date ON public.tally_rm_pm_issues_snapshot(voucher_date);
CREATE INDEX IF NOT EXISTS scale_ix_iss_material ON public.tally_rm_pm_issues_snapshot(material_item_name);
CREATE TABLE IF NOT EXISTS public.inv_movement_line(id bigint PRIMARY KEY, company text NOT NULL, voucher_guid text NOT NULL, line_key text NOT NULL, voucher_date date NOT NULL,
  inv_stock_item_id bigint, tally_item_name text, classification_status text, qty numeric, payload text);
CREATE UNIQUE INDEX IF NOT EXISTS scale_ix_mv_key ON public.inv_movement_line(company,voucher_guid,line_key);
CREATE INDEX IF NOT EXISTS scale_ix_mv_date ON public.inv_movement_line(company,voucher_date);
CREATE INDEX IF NOT EXISTS scale_ix_mv_item ON public.inv_movement_line(inv_stock_item_id,voucher_date) WHERE inv_stock_item_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS scale_ix_mv_name ON public.inv_movement_line(tally_item_name,voucher_date);
CREATE INDEX IF NOT EXISTS scale_ix_mv_unclass ON public.inv_movement_line(voucher_date) WHERE classification_status='UNCLASSIFIED';
CREATE INDEX IF NOT EXISTS scale_ix_mv_guid ON public.inv_movement_line(company,voucher_guid);
GRANT SELECT ON public.tally_rm_stock_snapshot, public.tally_plm_stock_snapshot, public.tally_rm_rms_stock_snapshot, public.tally_rm_pm_issues_snapshot, public.inv_movement_line TO authenticated;
CREATE TEMP TABLE IF NOT EXISTS scale_scn(scn text, items int, months int, filler int, retired_every int, lg numeric);
DELETE FROM scale_scn;
-- lg = legacy growth factor: S1 is the live cardinality (RM snapshots 391k, PM snapshots 482k, RM/PM issues 47k, movement lines 179k), S2 two times, S3 three times (about 2.9 million rows)
-- filler = the alias rows that are not in the legacy kinds (the live alias table holds about 2,200 rows in all, 1,950 of them in the legacy kinds that the fixture now creates for real)
INSERT INTO scale_scn VALUES ('S1_production',70,11,250,9,1),('S2_growth_5x',350,36,3000,5,2),('S3_growth_20x',1400,24,8000,5,3);
-- timing helper: EXPLAIN (ANALYZE, BUFFERS) of sum(length(row::text)) over the call - every column of every row is produced and rendered (a count(*) would let the planner prune the
-- projection);  a statement timeout is recorded, never raised (the baseline may legitimately time out)
CREATE OR REPLACE FUNCTION pg_temp.tm(p_phase text, p_scn text, p_label text, p_sql text, p_plan boolean DEFAULT false, p_nested boolean DEFAULT false) RETURNS void LANGUAGE plpgsql AS $$
DECLARE j jsonb; pl jsonb; ln text;
BEGIN
 IF p_nested THEN   -- the statements INSIDE a plpgsql consumer: auto_explain, slow ones only (each plan is printed as a LOG line)
  LOAD 'auto_explain'; SET LOCAL auto_explain.log_min_duration=150; SET LOCAL auto_explain.log_nested_statements=on; SET LOCAL auto_explain.log_analyze=on;
  SET LOCAL auto_explain.log_buffers=on; SET LOCAL auto_explain.log_timing=off; SET LOCAL client_min_messages=log;
  BEGIN EXECUTE 'SELECT sum(length(q::text)) FROM ('||p_sql||') q'; EXCEPTION WHEN query_canceled THEN NULL; END;
  SET LOCAL client_min_messages=notice; SET LOCAL auto_explain.log_min_duration=-1;
 END IF;
 BEGIN
  EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT sum(length(q::text)) FROM ('||p_sql||') q' INTO j;
  pl:=j->0->'Plan';
  RAISE NOTICE 'SCALE|%|%|%|rows=%|ms=%|hit=%|read=%|temp_w=%|loops=%|timeout=false',p_phase,p_scn,p_label,coalesce((pl->'Plans'->0->>'Actual Rows')::bigint,(pl->>'Actual Rows')::bigint),(j->0->>'Execution Time')::numeric,
    coalesce((pl->>'Shared Hit Blocks')::bigint,0),coalesce((pl->>'Shared Read Blocks')::bigint,0),
    coalesce((pl->>'Temp Written Blocks')::bigint,0),
    (SELECT max(x::bigint) FROM jsonb_path_query(pl,'$.**."Actual Loops"') x);
  IF p_plan THEN FOR ln IN EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, TIMING OFF) SELECT sum(length(q::text)) FROM ('||p_sql||') q' LOOP RAISE NOTICE 'SCALEPLAN|%|%|%|%',p_phase,p_scn,p_label,ln; END LOOP; END IF;
 EXCEPTION WHEN query_canceled THEN
  RAISE NOTICE 'SCALE|%|%|%|rows=|ms=%|hit=|read=|temp_w=|loops=|timeout=true',p_phase,p_scn,p_label,round(extract(epoch FROM current_setting('statement_timeout')::interval)*1000);
 END;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.load_scn(p_scn text, p_post boolean) RETURNS void LANGUAGE plpgsql AS $$
DECLARE s record; a1 date:=app_private.ind_fy_start_v1(pg_temp.today()); b bigint:=700000;
BEGIN
 SELECT * INTO s FROM scale_scn WHERE scn=p_scn;
 PERFORM setval(pg_get_serial_sequence('public.inv_stock_item_alias','id'),(SELECT greatest(max(id),1)+1000 FROM public.inv_stock_item_alias));
 INSERT INTO public.inv_stock_item(id,name,default_uom_id,active,fixture_fuel,code) SELECT b+i,'ScItem'||i,9002,true,false,'SC'||(b+i) FROM generate_series(1,s.items) i;
 INSERT INTO public.inv_stock_item_class_map SELECT b+i,5,NULL,41,NULL FROM generate_series(1,s.items) i;
 INSERT INTO public.inv_stock_item(id,name,default_uom_id,active,fixture_fuel,code) SELECT b+500000+i,'ScOther'||i,9001,true,false,'SX'||(b+500000+i) FROM generate_series(1,2000) i;   -- the other categories of the production catalogue
 INSERT INTO public.inv_stock_item_class_map SELECT b+500000+i,3,NULL,41,NULL FROM generate_series(1,2000) i;
 INSERT INTO public.v_inv_stock_item_with_class SELECT b+i,'SC'||(b+i),'ScItem'||i,5,'IND','Indirect',NULL,NULL,NULL,41,'GEN',NULL,NULL,NULL,NULL,true FROM generate_series(1,s.items) i;
 -- current alias per item; every retired_every-th item also carries two retired names (the history of the older months sits under them); a population of unrelated aliases
 INSERT INTO public.inv_stock_item_alias(inv_stock_item_id,tally_item_name,source_system,status,source_kind,alias_key)
  SELECT b+i,'ScItem'||i,'tally','mapped','consumable',public.normalise_alias_key('ScItem'||i) FROM generate_series(1,s.items) i;
 INSERT INTO public.inv_stock_item_alias(inv_stock_item_id,tally_item_name,source_system,status,source_kind,alias_key)
  SELECT b+i,'ScOld'||i||'_'||j,'tally','mapped','consumable',public.normalise_alias_key('ScOld'||i||'_'||j) FROM generate_series(1,s.items) i, generate_series(1,2) j WHERE i%s.retired_every=0;
 INSERT INTO public.inv_stock_item_alias(inv_stock_item_id,tally_item_name,source_system,status,source_kind,alias_key)
  SELECT NULL,'ScFill'||i,'tally','unmapped',CASE WHEN i%3=0 THEN 'rm' WHEN i%3=1 THEN 'plm' ELSE 'consumable' END,public.normalise_alias_key('ScFill'||i) FROM generate_series(1,s.filler) i;
 IF p_post THEN
  PERFORM set_config('app.ind_alias_reactivation','approved',true); PERFORM set_config('app.ind_alias_change_reason','scale fixture: retired names of the older history',true);
  EXECUTE 'UPDATE public.inv_stock_item_alias SET is_current_stock_alias=false WHERE tally_item_name LIKE ''ScOld%''';
  PERFORM set_config('app.ind_alias_reactivation','',true); PERFORM set_config('app.ind_alias_change_reason','',true);
 END IF;
 -- consumption: months 1..M back from the current month; the older half of the months of every retired-name item sits under a retired name; one item in 40 has a unit conflict (a real review)
 INSERT INTO public.tally_ind_monthly_consumption(fy_start_date,month_start_date,month_label,tally_item_name,source_group,observation_state,observed_at,qty_state,out_qty_value,uom_text,provenance,company)
  SELECT pg_temp.fy(pg_temp.m(k)),pg_temp.m(k),to_char(pg_temp.m(k),'Mon YYYY'),
   CASE WHEN i%s.retired_every=0 AND k>s.months/2 THEN 'ScOld'||i||'_'||(1+k%2) ELSE 'ScItem'||i END,'INDIRECT MATERIALS AND UTILITIES','OBSERVED',
   ((pg_temp.m(k)+interval '1 month'+interval '2 days')::timestamp AT TIME ZONE 'Asia/Kolkata'),'REPORTED',10+(i%7),CASE WHEN i%40=0 AND k%3=0 THEN 'Pkt' ELSE 'Nos' END,'PUBLICATION_V1',pg_temp.co(pg_temp.m(k))
  FROM generate_series(1,s.items) i, generate_series(1,s.months) k;
 -- current stock for every item and the April-1 roster (the last snapshot before the new financial year) for the readiness
 INSERT INTO public.tally_ind_stock_snapshot(as_of_date,tally_item_name,qty_value,source_group,qty_state,uom_text)
  SELECT d,'ScItem'||i,5+i%11,'INDIRECT MATERIALS AND UTILITIES','REPORTED','Nos' FROM generate_series(1,s.items) i, (VALUES (pg_temp.today()),(a1-1)) v(d);
 INSERT INTO public.v_mrp_material_gross_requirement_ind SELECT b+i,9002,pg_temp.m(0),30 FROM generate_series(1,s.items) i WHERE i%3=0;
 -- the live ACL of the application-facing views (authenticated: SELECT; read from the live catalogue 2026-12-24); CREATE OR REPLACE VIEW in the migration keeps it
 GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated;   -- fixture stand-in for the live per-table ACL / RLS that lets the security_invoker views read their sources
 GRANT SELECT ON public.v_item_consumption_ind_monthly, public.v_item_consumption_monthly_by_item, public.v_stock_current_by_item, public.v_item_consumption_rm_pm_monthly TO authenticated;
 -- legacy population (live cardinalities x lg): RM / PM catalogue, the RM / PM stock snapshots (one row per item and day), the RMS snapshot, the RM / PM issues, the movement ledger
 INSERT INTO public.inv_class_category VALUES (1,'RM','Raw material'),(2,'PM','Packing material') ON CONFLICT DO NOTHING;
 INSERT INTO public.inv_stock_item(id,name,default_uom_id,active,fixture_fuel,code) SELECT b+100000+i,'ScRm'||i,9001,true,false,'SR'||i FROM generate_series(1,900) i;
 INSERT INTO public.inv_stock_item(id,name,default_uom_id,active,fixture_fuel,code) SELECT b+200000+i,'ScPm'||i,9002,true,false,'SP'||i FROM generate_series(1,1050) i;
 INSERT INTO public.inv_stock_item_class_map SELECT b+100000+i,1,NULL,NULL,NULL FROM generate_series(1,900) i;
 INSERT INTO public.inv_stock_item_class_map SELECT b+200000+i,2,NULL,NULL,NULL FROM generate_series(1,1050) i;
 INSERT INTO public.v_inv_stock_item_with_class SELECT b+100000+i,'SR'||i,'ScRm'||i,1,'RM','Raw material',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,true FROM generate_series(1,900) i;
 INSERT INTO public.v_inv_stock_item_with_class SELECT b+200000+i,'SP'||i,'ScPm'||i,2,'PM','Packing material',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,true FROM generate_series(1,1050) i;
 INSERT INTO public.inv_stock_item_alias(inv_stock_item_id,tally_item_name,source_system,status,source_kind,alias_key)
  SELECT b+100000+i,'ScRm'||i,'tally','mapped','rm',public.normalise_alias_key('ScRm'||i) FROM generate_series(1,900) i;
 INSERT INTO public.inv_stock_item_alias(inv_stock_item_id,tally_item_name,source_system,status,source_kind,alias_key)
  SELECT b+200000+i,'ScPm'||i,'tally','mapped','plm',public.normalise_alias_key('ScPm'||i) FROM generate_series(1,1050) i;
 INSERT INTO public.tally_rm_stock_snapshot(id,as_of_date,tally_item_name,qty_value,rate_value,source_key,inserted_at)
  SELECT d*1000+i,pg_temp.today()-d,'ScRm'||i,1+(i+d)%50,10+i%90,NULL,now() FROM generate_series(0,(462*s.lg)::int-1) d, generate_series(1,850) i;
 INSERT INTO public.tally_plm_stock_snapshot(id,as_of_date,tally_item_name,qty_value,rate_value,source_key,inserted_at)
  SELECT d*2000+i,pg_temp.today()-d,'ScPm'||i,1+(i+d)%50,5+i%40,NULL,now() FROM generate_series(0,(460*s.lg)::int-1) d, generate_series(1,1040) i;
 INSERT INTO public.tally_rm_rms_stock_snapshot SELECT pg_temp.today()-d,'ScRm'||i,1+(i+d)%30 FROM generate_series(0,(171*s.lg)::int-1) d, generate_series(1,232) i;
 INSERT INTO public.tally_rm_pm_issues_snapshot SELECT pg_temp.today()-(k%(517*s.lg)::int),CASE WHEN k%3<2 THEN 'ScRm'||(1+(k*7)%900) ELSE 'ScPm'||(1+(k*11)%568) END,1+k%20
  FROM generate_series(1,(47421*s.lg)::int) k;
 INSERT INTO public.inv_movement_line SELECT k,'C'||(k%2),'G'||k,'1',pg_temp.today()-(k%(898*s.lg)::int),b+1+(k*13)%s.items,'ScItem'||(1+(k*13)%s.items),
   CASE WHEN k%50=0 THEN 'UNCLASSIFIED' ELSE 'CLASSIFIED' END,1+k%9,repeat(md5(k::text),12) FROM generate_series(1,(178639*s.lg)::int) k;
 ANALYZE public.tally_rm_stock_snapshot; ANALYZE public.tally_plm_stock_snapshot; ANALYZE public.tally_rm_rms_stock_snapshot; ANALYZE public.tally_rm_pm_issues_snapshot; ANALYZE public.inv_movement_line;
 RAISE NOTICE 'SCALE_LEGACY|%|rm_snap=%|plm_snap=%|rms=%|issues=%|movement=%|aliases=%',p_scn,(SELECT reltuples::bigint FROM pg_class WHERE oid='public.tally_rm_stock_snapshot'::regclass),
   (SELECT reltuples::bigint FROM pg_class WHERE oid='public.tally_plm_stock_snapshot'::regclass),(SELECT reltuples::bigint FROM pg_class WHERE oid='public.tally_rm_rms_stock_snapshot'::regclass),
   (SELECT reltuples::bigint FROM pg_class WHERE oid='public.tally_rm_pm_issues_snapshot'::regclass),(SELECT reltuples::bigint FROM pg_class WHERE oid='public.inv_movement_line'::regclass),
   (SELECT count(*) FROM public.inv_stock_item_alias);
 -- production tables carry autovacuum statistics; the freshly loaded fixture must too, or the planner sees empty tables and the measurement is of the fixture, not of the plan
 ANALYZE public.tally_ind_monthly_consumption; ANALYZE public.inv_stock_item_alias; ANALYZE public.tally_ind_stock_snapshot; ANALYZE public.inv_stock_item;
 ANALYZE public.inv_stock_item_class_map; ANALYZE public.v_inv_stock_item_with_class; ANALYZE public.v_mrp_material_gross_requirement_ind; ANALYZE public.inv_uom;
END $$;
-- the measured calls of a population, executed one per TOP-LEVEL statement by \gexec: statement_timeout is armed per top-level command, so every call has its own limit
CREATE OR REPLACE FUNCTION pg_temp.calls(p_phase text, p_scn text) RETURNS TABLE(label text, q text, plan boolean, nested boolean, api boolean) LANGUAGE plpgsql AS $$
DECLARE a1 date:=app_private.ind_fy_start_v1(pg_temp.today()); post boolean:=(p_phase='post'); pl boolean:=(p_scn<>'S2_growth_5x' OR coalesce(current_setting('scale.debug',true),'')='1'); m0 date:=pg_temp.m(0); m12 date:=pg_temp.m(12);
BEGIN
 -- api = reached by an application user through the API: measured as role authenticated under its live 8 s statement timeout (the other calls run in the cron / service paths under the scale timeout)
 IF post THEN RETURN QUERY SELECT 'evidence_view'::text,'SELECT * FROM app_private.v_ind_item_month_evidence'::text,pl,false,false; END IF;
 RETURN QUERY VALUES
  ('ind_history_months_v1',format('SELECT * FROM app_private.ind_history_months_v1(%L::date,%L::date)',m12,m0),pl,false,false),
  ('v_item_consumption_ind_monthly','SELECT * FROM public.v_item_consumption_ind_monthly',pl,false,true),
  ('v_item_consumption_monthly_by_item','SELECT * FROM public.v_item_consumption_monthly_by_item',false,false,true),
  ('v_stock_current_by_item','SELECT * FROM public.v_stock_current_by_item',false,false,true);
 IF post OR p_scn<>'S3_growth_20x' THEN   -- the pre-correction planner is unbounded at 20x (measured once: core > 60 s, PEC 241 s): not re-run in every acceptance
  RETURN QUERY VALUES
   ('ind_requirement_core_v1',format('SELECT * FROM app_private.ind_requirement_core_v1(%L::date,%L::date,''hybrid'',true)',m0,m0),false,false,false),
   ('ind_priority_v1','SELECT periodic_private.ind_priority_v1(true)',false,false,false),
   ('exception_diagnostics_v1','SELECT periodic_private.exception_diagnostics_v1(false)',false,coalesce(current_setting('scale.debug',true),'')='2',false),
   ('proc_pec_s5_review_plan',format('SELECT * FROM public.proc_pec_s5_review_plan(%L::date,%L::date,5,''normal'',''hybrid'',true)',m0,m0),false,false,true);
 END IF;
 IF post THEN RETURN QUERY SELECT 'ind_fy_close_readiness_v1'::text,format('SELECT app_private.ind_fy_close_readiness_v1(%L::date)',a1),false,coalesce(current_setting('scale.debug',true),'')='1',true; END IF;
END $$;
-- one TOP-LEVEL statement per line (\gexec): the role switch, the statement timeout and the measured call each get their own statement, so every call runs under its own timer
CREATE OR REPLACE FUNCTION pg_temp.drive(p_phase text, p_scn text, p_timeout text) RETURNS SETOF text LANGUAGE plpgsql AS $$
DECLARE c record; r integer; reps integer:=CASE WHEN p_phase='post' THEN coalesce(nullif(current_setting('scale.reps',true),'')::integer,3) ELSE 1 END;   -- best of reps: a noisy neighbour cannot fail the gate, a quadratic plan cannot hide
BEGIN
 FOR c IN SELECT * FROM pg_temp.calls(p_phase,p_scn) LOOP
  IF c.api THEN RETURN NEXT 'SET LOCAL ROLE authenticated'; RETURN NEXT 'SET LOCAL statement_timeout=''8000ms'''; END IF;
  FOR r IN 1..reps LOOP RETURN NEXT format('SELECT pg_temp.tm(%L,%L,%L,%L,%L::boolean,%L::boolean)',p_phase,p_scn,c.label,c.q,c.plan AND r=1,c.nested AND r=1); END LOOP;
  IF c.api THEN RETURN NEXT 'RESET ROLE'; RETURN NEXT format('SET LOCAL statement_timeout=%L',p_timeout); END IF;
 END LOOP;
END $$;
\if :{?only_scn}
\else
\set only_scn all
\endif
\if :{?scale_timeout}
\else
\set scale_timeout 60s
\endif
\if :{?scale_reps}
SELECT set_config('scale.reps',:'scale_reps',false);
\endif
\if :{?scale_debug}
SELECT set_config('scale.debug',:'scale_debug',false);
\endif
SELECT (:'only_scn' IN ('all','S1_production')) run1, (:'only_scn' IN ('all','S2_growth_5x')) run2, (:'only_scn' IN ('all','S3_growth_20x')) run3 \gset
\if :run1
SAVEPOINT sc1; SET LOCAL statement_timeout=0; SET LOCAL work_mem='5MB';
SELECT pg_temp.load_scn('S1_production',:'scale_phase'='post');
SET LOCAL statement_timeout=:'scale_timeout';
SELECT * FROM pg_temp.drive(:'scale_phase','S1_production',:'scale_timeout') \gexec
\if :{?scale_probe}
-- the deployment probe (ind-final-641-prod-probe.sql) on the production-size population: baseline mode before the migration, post mode after it with that baseline (automatic thresholds)
\set probe_embedded 1
\set probe_fixture 1
\set probe_mode :scale_phase
\ir ind-final-641-prod-probe.sql
\endif
ROLLBACK TO sc1;
\endif
\if :run2
SAVEPOINT sc2; SET LOCAL statement_timeout=0; SET LOCAL work_mem='5MB';
SELECT pg_temp.load_scn('S2_growth_5x',:'scale_phase'='post');
SET LOCAL statement_timeout=:'scale_timeout';
SELECT * FROM pg_temp.drive(:'scale_phase','S2_growth_5x',:'scale_timeout') \gexec
ROLLBACK TO sc2;
\endif
\if :run3
SAVEPOINT sc3; SET LOCAL statement_timeout=0; SET LOCAL work_mem='5MB';
SELECT pg_temp.load_scn('S3_growth_20x',:'scale_phase'='post');
SET LOCAL statement_timeout=:'scale_timeout';
SELECT * FROM pg_temp.drive(:'scale_phase','S3_growth_20x',:'scale_timeout') \gexec
ROLLBACK TO sc3;
\endif
