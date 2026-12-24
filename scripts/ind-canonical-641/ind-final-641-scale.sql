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
CREATE TEMP TABLE IF NOT EXISTS scale_scn(scn text, items int, months int, filler int, retired_every int);
DELETE FROM scale_scn;
INSERT INTO scale_scn VALUES ('S1_production',70,11,2100,9),('S2_growth_5x',350,36,5000,5),('S3_growth_20x',1400,60,12000,5);
-- timing helper: EXPLAIN (ANALYZE, BUFFERS) of count(*) over the call; a statement timeout is recorded, never raised (the baseline may legitimately time out)
CREATE OR REPLACE FUNCTION pg_temp.tm(p_phase text, p_scn text, p_label text, p_sql text, p_plan boolean DEFAULT false, p_nested boolean DEFAULT false) RETURNS void LANGUAGE plpgsql AS $$
DECLARE j jsonb; pl jsonb; ln text;
BEGIN
 IF p_nested THEN   -- the statements INSIDE a plpgsql consumer: auto_explain, slow ones only (each plan is printed as a LOG line)
  LOAD 'auto_explain'; SET LOCAL auto_explain.log_min_duration=150; SET LOCAL auto_explain.log_nested_statements=on; SET LOCAL auto_explain.log_analyze=on;
  SET LOCAL auto_explain.log_buffers=on; SET LOCAL auto_explain.log_timing=off; SET LOCAL client_min_messages=log;
  BEGIN EXECUTE 'SELECT count(*) FROM ('||p_sql||') q'; EXCEPTION WHEN query_canceled THEN NULL; END;
  SET LOCAL client_min_messages=notice; SET LOCAL auto_explain.log_min_duration=-1;
 END IF;
 BEGIN
  EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT count(*) FROM ('||p_sql||') q' INTO j;
  pl:=j->0->'Plan';
  RAISE NOTICE 'SCALE|%|%|%|rows=%|ms=%|hit=%|read=%|temp_w=%|loops=%|timeout=false',p_phase,p_scn,p_label,coalesce((pl->'Plans'->0->>'Actual Rows')::bigint,(pl->>'Actual Rows')::bigint),(j->0->>'Execution Time')::numeric,
    coalesce((pl->>'Shared Hit Blocks')::bigint,0),coalesce((pl->>'Shared Read Blocks')::bigint,0),
    coalesce((pl->>'Temp Written Blocks')::bigint,0),
    (SELECT max(x::bigint) FROM jsonb_path_query(pl,'$.**."Actual Loops"') x);
  IF p_plan THEN FOR ln IN EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, TIMING OFF) SELECT count(*) FROM ('||p_sql||') q' LOOP RAISE NOTICE 'SCALEPLAN|%|%|%|%',p_phase,p_scn,p_label,ln; END LOOP; END IF;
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
 -- production tables carry autovacuum statistics; the freshly loaded fixture must too, or the planner sees empty tables and the measurement is of the fixture, not of the plan
 ANALYZE public.tally_ind_monthly_consumption; ANALYZE public.inv_stock_item_alias; ANALYZE public.tally_ind_stock_snapshot; ANALYZE public.inv_stock_item;
 ANALYZE public.inv_stock_item_class_map; ANALYZE public.v_inv_stock_item_with_class; ANALYZE public.v_mrp_material_gross_requirement_ind; ANALYZE public.inv_uom;
END $$;
-- the measured calls of a population, executed one per TOP-LEVEL statement by \gexec: statement_timeout is armed per top-level command, so every call has its own limit
CREATE OR REPLACE FUNCTION pg_temp.calls(p_phase text, p_scn text) RETURNS TABLE(label text, q text, plan boolean, nested boolean) LANGUAGE plpgsql AS $$
DECLARE a1 date:=app_private.ind_fy_start_v1(pg_temp.today()); post boolean:=(p_phase='post'); pl boolean:=(p_scn<>'S2_growth_5x');
BEGIN
 IF post THEN RETURN QUERY SELECT 'evidence_view'::text,'SELECT * FROM app_private.v_ind_item_month_evidence'::text,pl,false; END IF;
 RETURN QUERY VALUES
  ('ind_history_months_v1','SELECT * FROM app_private.ind_history_months_v1(pg_temp.m(12),pg_temp.m(0))',pl,false),
  ('v_item_consumption_ind_monthly','SELECT * FROM public.v_item_consumption_ind_monthly',pl,false),
  ('v_item_consumption_monthly_by_item','SELECT * FROM public.v_item_consumption_monthly_by_item',false,false),
  ('v_stock_current_by_item','SELECT * FROM public.v_stock_current_by_item',false,false);
 IF post OR p_scn<>'S3_growth_20x' THEN   -- the pre-correction planner is unbounded at 20x (measured once: core > 60 s, PEC 241 s): not re-run in every acceptance
  RETURN QUERY VALUES
   ('ind_requirement_core_v1','SELECT * FROM app_private.ind_requirement_core_v1(pg_temp.m(0),pg_temp.m(0),''hybrid'',true)',false,false),
   ('ind_priority_v1','SELECT 1 WHERE periodic_private.ind_priority_v1(true) IS NOT NULL',false,false),
   ('exception_diagnostics_v1','SELECT 1 WHERE periodic_private.exception_diagnostics_v1(false) IS NOT NULL',false,false),
   ('proc_pec_s5_review_plan','SELECT * FROM public.proc_pec_s5_review_plan(pg_temp.m(0),pg_temp.m(0),5,''normal'',''hybrid'',true)',false,false);
 END IF;
 IF post THEN RETURN QUERY SELECT 'ind_fy_close_readiness_v1'::text,('SELECT 1 WHERE app_private.ind_fy_close_readiness_v1('''||a1||'''::date) IS NOT NULL')::text,false,false; END IF;
END $$;
\if :{?only_scn}
\else
\set only_scn all
\endif
\if :{?scale_timeout}
\else
\set scale_timeout 60s
\endif
\if :{?scale_debug}
SELECT set_config('scale.debug','1',false);
\endif
SELECT (:'only_scn' IN ('all','S1_production')) run1, (:'only_scn' IN ('all','S2_growth_5x')) run2, (:'only_scn' IN ('all','S3_growth_20x')) run3 \gset
\if :run1
SAVEPOINT sc1; SET LOCAL statement_timeout=0; SET LOCAL work_mem='5MB';
SELECT pg_temp.load_scn('S1_production',:'scale_phase'='post');
SET LOCAL statement_timeout=:'scale_timeout';
SELECT format('SELECT pg_temp.tm(%L,%L,%L,%L,%L::boolean,%L::boolean)',:'scale_phase','S1_production',label,q,plan,nested) FROM pg_temp.calls(:'scale_phase','S1_production') \gexec
ROLLBACK TO sc1;
\endif
\if :run2
SAVEPOINT sc2; SET LOCAL statement_timeout=0; SET LOCAL work_mem='5MB';
SELECT pg_temp.load_scn('S2_growth_5x',:'scale_phase'='post');
SET LOCAL statement_timeout=:'scale_timeout';
SELECT format('SELECT pg_temp.tm(%L,%L,%L,%L,%L::boolean,%L::boolean)',:'scale_phase','S2_growth_5x',label,q,plan,nested) FROM pg_temp.calls(:'scale_phase','S2_growth_5x') \gexec
ROLLBACK TO sc2;
\endif
\if :run3
SAVEPOINT sc3; SET LOCAL statement_timeout=0; SET LOCAL work_mem='5MB';
SELECT pg_temp.load_scn('S3_growth_20x',:'scale_phase'='post');
SET LOCAL statement_timeout=:'scale_timeout';
SELECT format('SELECT pg_temp.tm(%L,%L,%L,%L,%L::boolean,%L::boolean)',:'scale_phase','S3_growth_20x',label,q,plan,nested) FROM pg_temp.calls(:'scale_phase','S3_growth_20x') \gexec
ROLLBACK TO sc3;
\endif
