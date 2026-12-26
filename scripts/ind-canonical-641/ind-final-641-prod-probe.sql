-- IND final correction (#641): READ-ONLY deployment timing probe with AUTOMATIC enforcement.  Replaces ind-final-641-prod-timing.sql.
-- Run with psql (ON_ERROR_STOP is forced on): the first failing call aborts the script with 'ROLLBACK_NOW ...' and a non-zero exit code, so a wrapper can stop at once.
--   baseline (immediately before the apply):   psql -v probe_mode=baseline -v probe_uid=<uuid> -f ind-final-641-prod-probe.sql      -> prints PROBE_BASELINE|label=ms:rows;...
--   after the commit (immediately, no waiting): psql -v probe_mode=post -v probe_uid=<uuid> -v probe_baseline='<the PROBE_BASELINE string>' -f ind-final-641-prod-probe.sql
-- probe_uid is the auth.users id of an existing application user that holds the PEC planning permission (the PEC planner checks the caller); it is required, never skipped.
-- What it does: every measured call is its OWN top-level statement under its OWN statement_timeout (psql \gexec), executed as the role an application user really uses
-- (SET ROLE authenticated + JWT claims for the application-facing views, PEC planner and readiness; the service paths as the connecting role), and measured by EXPLAIN (ANALYZE) of
-- sum(length(row::text)), which produces and renders EVERY column of EVERY row (a count(*) lets the planner prune the projection).  It creates only pg_temp functions and writes nothing
-- (default_transaction_read_only is switched on after they exist).
-- Rollback thresholds, enforced per call: (1) more than 4,000 ms (half the 8 s statement timeout of the authenticated role);
--   (2) more than 4 x its baseline + 1,000 ms (post mode, baseline of the same call);  (3) any error whatsoever, including a permission error or a timeout;
--   (4) a result with no rows where the baseline had rows.  The statement_timeout of each call is set to the applicable limit, so a runaway call is cancelled at the threshold, not after it.
-- Fail closed: the post run refuses to start unless the baseline token holds all eight baseline calls (see pg_temp.probe_validate_baseline); the wrapper ind-final-641-probe-run.sh turns ANY non-zero exit
-- (connection failure, script error, ROLLBACK_NOW) or a missing completion line into ROLLBACK_NOW.
-- The only tolerated absence: in baseline mode the objects that this migration creates (evidence view, readiness) are reported ABSENT_EXPECTED; in post mode they must exist.
\set ON_ERROR_STOP on
\if :{?probe_mode}
\else
\set probe_mode baseline
\endif
\if :{?probe_baseline}
\else
\set probe_baseline ''
\endif
\if :{?probe_uid}
\else
\set probe_uid ''
\endif
\if :{?probe_fixture}
\else
\set probe_fixture 0
\endif
\if :{?probe_embedded}
\else
\set probe_embedded 0
\endif
SELECT set_config('probe.mode',:'probe_mode',false), set_config('probe.baseline',:'probe_baseline',false), set_config('probe.uid',:'probe_uid',false), set_config('probe.fixture',:'probe_fixture',false) \gset
CREATE OR REPLACE FUNCTION pg_temp.probe_base(p_label text) RETURNS numeric[] LANGUAGE sql STABLE AS $$
 SELECT CASE WHEN e IS NULL THEN NULL ELSE ARRAY[split_part(split_part(e,'=',2),':',1)::numeric, split_part(split_part(e,'=',2),':',2)::numeric] END
 FROM (SELECT (SELECT x FROM unnest(string_to_array(current_setting('probe.baseline'),';')) x WHERE split_part(x,'=',1)=p_label LIMIT 1) e) q $$;
CREATE OR REPLACE FUNCTION pg_temp.probe_limit(p_label text) RETURNS integer LANGUAGE sql STABLE AS $$
 SELECT least(4000, coalesce(round(4*(pg_temp.probe_base(p_label))[1]+1000)::integer, 4000)) $$;
CREATE OR REPLACE FUNCTION pg_temp.probe_run(p_label text, p_sql text, p_absent_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
DECLARE j jsonb; ms numeric; n bigint; lim integer:=pg_temp.probe_limit(p_label); base numeric[]:=pg_temp.probe_base(p_label); v text:='OK';
BEGIN
 BEGIN
  EXECUTE 'EXPLAIN (ANALYZE, TIMING OFF, FORMAT JSON) SELECT sum(length(q::text)) FROM ('||p_sql||') q' INTO j;
  ms:=(j->0->>'Execution Time')::numeric; n:=(SELECT max((x)::bigint) FROM jsonb_path_query(j->0->'Plan'->'Plans'->0,'$.**."Actual Rows"') x);
  n:=coalesce((j->0->'Plan'->'Plans'->0->>'Actual Rows')::bigint,n);
  IF current_setting('probe.mode')='baseline' AND coalesce(n,0)=0 THEN v:='ROLLBACK_NOW empty result in the baseline';
  ELSIF ms>4000 THEN v:='ROLLBACK_NOW over 4000 ms';
  ELSIF base IS NOT NULL AND ms>4*base[1]+1000 THEN v:='ROLLBACK_NOW over 4 x baseline + 1000 ms';
  ELSIF base IS NOT NULL AND base[2]>0 AND coalesce(n,0)=0 THEN v:='ROLLBACK_NOW empty result (baseline had rows)'; END IF;
  RAISE NOTICE 'PROBE|%|%|ms=%|rows=%|limit=%|%',current_setting('probe.mode'),p_label,round(ms,1),n,lim,v;
 EXCEPTION
  WHEN query_canceled THEN v:='ROLLBACK_NOW timeout at the '||lim||' ms limit'; ms:=lim; RAISE NOTICE 'PROBE|%|%|ms=%|rows=|limit=%|%',current_setting('probe.mode'),p_label,lim,lim,v;
  WHEN undefined_function OR undefined_table OR invalid_schema_name THEN
   IF p_absent_ok AND current_setting('probe.mode')='baseline' THEN v:='ABSENT_EXPECTED'; ms:=NULL; RAISE NOTICE 'PROBE|%|%|ms=|rows=|limit=|%',current_setting('probe.mode'),p_label,v;
   ELSE v:='ROLLBACK_NOW '||SQLSTATE||' '||left(SQLERRM,120); RAISE NOTICE 'PROBE|%|%|ms=|rows=|limit=%|%',current_setting('probe.mode'),p_label,lim,v; END IF;
  WHEN OTHERS THEN v:='ROLLBACK_NOW '||SQLSTATE||' '||left(SQLERRM,120); RAISE NOTICE 'PROBE|%|%|ms=|rows=|limit=%|%',current_setting('probe.mode'),p_label,lim,v;
 END;
 IF v LIKE 'ROLLBACK_NOW%' THEN PERFORM set_config('probe.failed',p_label||': '||v,false); END IF;
 IF v='OK' THEN PERFORM set_config('probe.baseline_out',coalesce(nullif(current_setting('probe.baseline_out',true),'')||';','')||p_label||'='||round(ms,1)||':'||coalesce(n,0),false); END IF;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.probe_assert() RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF coalesce(current_setting('probe.failed',true),'')<>'' THEN RAISE EXCEPTION 'ROLLBACK_NOW: %',current_setting('probe.failed') USING ERRCODE='P0001'; END IF; END $$;
-- fail closed: in post mode the baseline token must hold EXACTLY the eight baseline calls, each once and well formed (label=ms:rows, rows > 0); a missing, duplicate, unknown or malformed entry is
-- ROLLBACK_NOW before any call is made - a missing baseline can never fall back silently to the absolute limit alone
CREATE OR REPLACE FUNCTION pg_temp.probe_validate_baseline() RETURNS void LANGUAGE plpgsql AS $$
DECLARE req text[]:=ARRAY['ind_history_months_v1','v_item_consumption_ind_monthly','v_item_consumption_monthly_by_item','v_stock_current_by_item','ind_requirement_core_v1','ind_priority_v1','exception_diagnostics_v1','proc_pec_s5_review_plan'];
 e text[]:=string_to_array(current_setting('probe.baseline'),';'); l text; n integer;
BEGIN
 IF coalesce(array_length(e,1),0)<>array_length(req,1) THEN RAISE EXCEPTION 'ROLLBACK_NOW: baseline token has % entries, % required',coalesce(array_length(e,1),0),array_length(req,1); END IF;
 FOREACH l IN ARRAY req LOOP
  SELECT count(*) INTO n FROM unnest(e) x WHERE x ~ ('^'||l||'=[0-9]+(\.[0-9]+)?:[1-9][0-9]*$');
  IF n<>1 THEN RAISE EXCEPTION 'ROLLBACK_NOW: baseline entry missing, duplicated or malformed for %',l; END IF;
 END LOOP;
END $$;
-- the calls; role: 'svc' = the connecting role (cron / service paths), 'api' = role authenticated with the JWT claims of probe_uid
CREATE OR REPLACE FUNCTION pg_temp.probe_calls() RETURNS TABLE(label text, q text, role text, absent_ok boolean) LANGUAGE plpgsql AS $$
DECLARE m date:=date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date; fy date:=CASE WHEN extract(month FROM now() AT TIME ZONE 'Asia/Kolkata')>=4 THEN make_date(extract(year FROM now() AT TIME ZONE 'Asia/Kolkata')::int,4,1) ELSE make_date(extract(year FROM now() AT TIME ZONE 'Asia/Kolkata')::int-1,4,1) END;
BEGIN
 RETURN QUERY VALUES
  ('evidence_view','SELECT * FROM app_private.v_ind_item_month_evidence','svc',true),
  ('ind_history_months_v1',format('SELECT * FROM app_private.ind_history_months_v1(%L::date,%L::date)',(m-interval '12 months')::date,m),'svc',false),
  ('v_item_consumption_ind_monthly','SELECT * FROM public.v_item_consumption_ind_monthly','api',false),
  ('v_item_consumption_monthly_by_item','SELECT * FROM public.v_item_consumption_monthly_by_item','api',false),
  ('v_stock_current_by_item','SELECT * FROM public.v_stock_current_by_item','api',false),
  ('ind_requirement_core_v1',format('SELECT * FROM app_private.ind_requirement_core_v1(%L::date,%L::date,''hybrid'',true)',m,m),'svc',false),
  ('ind_priority_v1','SELECT periodic_private.ind_priority_v1(true)','svc',false),
  ('exception_diagnostics_v1','SELECT periodic_private.exception_diagnostics_v1(false)','svc',false),
  ('proc_pec_s5_review_plan',format('SELECT * FROM public.proc_pec_s5_review_plan(%L::date,%L::date,5,''normal'',''hybrid'',true)',m,m),'api',false),
  ('ind_fy_close_readiness_v1',format('SELECT app_private.ind_fy_close_readiness_v1(%L::date)',fy),'api',true);
END $$;
CREATE OR REPLACE FUNCTION pg_temp.probe_drive() RETURNS SETOF text LANGUAGE plpgsql AS $$
DECLARE c record; claims text;
BEGIN
 IF current_setting('probe.mode') NOT IN ('baseline','post') THEN RAISE EXCEPTION 'probe_mode must be baseline or post'; END IF;
 IF current_setting('probe.mode')='post' THEN PERFORM pg_temp.probe_validate_baseline(); END IF;
 IF current_setting('probe.uid')='' AND current_setting('probe.fixture')<>'1' THEN RAISE EXCEPTION 'probe_uid (an application user that may use the PEC planner) is required: the authenticated calls are never skipped'; END IF;
 claims:=format('{"sub":"%s","role":"authenticated"}',current_setting('probe.uid'));
 FOR c IN SELECT * FROM pg_temp.probe_calls() LOOP
  RETURN NEXT format('SET statement_timeout=%L',pg_temp.probe_limit(c.label)||'ms');
  IF c.role='api' THEN
   RETURN NEXT format('SELECT set_config(''request.jwt.claims'',%L,false), set_config(''request.jwt.claim.sub'',%L,false), set_config(''request.jwt.claim.role'',''authenticated'',false)',claims,current_setting('probe.uid'));
   RETURN NEXT 'SET ROLE authenticated';
  END IF;
  RETURN NEXT format('SELECT pg_temp.probe_run(%L,%L,%L::boolean)',c.label,c.q,c.absent_ok AND current_setting('probe.mode')='baseline');
  IF c.role='api' THEN RETURN NEXT 'RESET ROLE'; END IF;
  RETURN NEXT 'RESET statement_timeout';
  RETURN NEXT 'SELECT pg_temp.probe_assert()';      -- abort on the FIRST failure
 END LOOP;
END $$;
SELECT set_config('probe.failed','',false), set_config('probe.baseline_out','',false) \gset
SET default_transaction_read_only=on;
SELECT * FROM pg_temp.probe_drive() \gexec
RESET default_transaction_read_only;
-- a baseline run is complete only if every one of the eight calls was OK with rows (the two new objects are absent by design)
DO $$ BEGIN IF current_setting('probe.mode')='baseline' AND coalesce(array_length(string_to_array(current_setting('probe.baseline_out'),';'),1),0)<>8 THEN RAISE EXCEPTION 'ROLLBACK_NOW: the baseline is incomplete (% of 8 calls OK)',coalesce(array_length(string_to_array(current_setting('probe.baseline_out'),';'),1),0); END IF; END $$;
SELECT 'PROBE_BASELINE|'||current_setting('probe.baseline_out') AS probe_baseline_out \gset
\echo :probe_baseline_out
\echo PROBE_ALL_OK :probe_mode
