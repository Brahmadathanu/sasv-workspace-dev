-- #641 R3 server package: FAIL-CLOSED verification, run BEFORE and AFTER each migration (read-only; every statement runs in a transaction that is rolled back).
--   psql -v phase=pre1|post1|pre2|post2|pre3|post3  [-v baseline_md5=<md5 printed by pre3>]  -f r3-deploy-verify.sql
-- Every check is listed with expected and actual.  The LAST line is R3_VERIFY_ALL_OK or R3_VERIFY_FAILED <n>; anything other than R3_VERIFY_ALL_OK means STOP:
-- an incomplete verification (a check that could not run, an error, a missing line) is a failure, never a pass.
\set ON_ERROR_STOP on
\if :{?phase} \else \echo R3_VERIFY_FAILED no phase given \quit \endif
BEGIN;
SET LOCAL statement_timeout='120s';
SELECT set_config('request.jwt.claims',json_build_object('sub','dff17104-c02a-4bca-95b1-e8ddff46a9b6','role','authenticated')::text,true);
CREATE TEMP TABLE chk(ord serial, name text, expected text, actual text, ok boolean);
CREATE FUNCTION pg_temp.c(n text, e text, a text) RETURNS void LANGUAGE sql AS $$ INSERT INTO chk(name,expected,actual,ok) VALUES(n,e,a,e IS NOT DISTINCT FROM a) $$;
CREATE TEMP TABLE ctx AS SELECT public.ei_periodic_report_context_v1('daily',(now() AT TIME ZONE 'Asia/Kolkata')::date-1) c;
SELECT pg_temp.c('phase is known', 'true', (:'phase' IN ('pre1','post1','pre2','post2','pre3','post3'))::text);

-- ---- pins (pre) and source of truth -------------------------------------------------------------------------------------------------------------------------
SELECT pg_temp.c('production is PostgreSQL 16 or 17','true',(current_setting('server_version_num')::int/10000 IN (16,17))::text);
SELECT pg_temp.c('ledger: no R3 migration newer than the one being applied is recorded','0',
  (SELECT count(*)::text FROM supabase_migrations.schema_migrations WHERE version > '20261224150000' AND version NOT IN ('20261225100000','20261225110000','20261225120000')));
SELECT pg_temp.c('ledger: ' || :'phase' || ' state is as expected',
  CASE WHEN :'phase' IN ('pre1') THEN '0' WHEN :'phase' IN ('post1','pre2') THEN '1' WHEN :'phase'='post2' THEN '2' WHEN :'phase'='pre3' THEN '2' ELSE '3' END,
  (SELECT count(*)::text FROM supabase_migrations.schema_migrations WHERE version IN ('20261225100000','20261225110000','20261225120000')));
SELECT pg_temp.c('pre-image pin: section_v1 (before P2)','4deba97365d13ff50d718b973df7689f',
  CASE WHEN :'phase'='pre1' OR :'phase'='post1' OR :'phase'='pre2' THEN md5(pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure)) ELSE '4deba97365d13ff50d718b973df7689f' END);
SELECT pg_temp.c('pre-image pins: five readiness functions (before P1)','6dff5743872c1dfb6dcf5aaab946f035/585c5e9d72d21109e3ca30baa9f139a9/5447bda630edf92bb7c53cceee31ec65/9e612ea1e20752b56b08e5fd577d951f/d99ce8bac821a5d2b46c8f525c31d775',
  CASE WHEN :'phase'='pre1' THEN concat_ws('/',md5(pg_get_functiondef('app_private.material_readiness_source_fingerprint()'::regprocedure)),md5(pg_get_functiondef('app_private.material_readiness_tick(boolean)'::regprocedure)),
    md5(pg_get_functiondef('app_private.refresh_material_readiness_current(text)'::regprocedure)),md5(pg_get_functiondef('app_private.material_readiness_status_v1()'::regprocedure)),md5(pg_get_functiondef('public.ei_material_readiness_request_refresh_v1(text)'::regprocedure)))
  ELSE '6dff5743872c1dfb6dcf5aaab946f035/585c5e9d72d21109e3ca30baa9f139a9/5447bda630edf92bb7c53cceee31ec65/9e612ea1e20752b56b08e5fd577d951f/d99ce8bac821a5d2b46c8f525c31d775' END);

-- ---- access controls on everything the package adds (every phase after P1) ----------------------------------------------------------------------------------
SELECT pg_temp.c('rollback definitions and event history are closed to PUBLIC, anon and authenticated','0',
  CASE WHEN to_regclass('app_private.r3_rollback_defs') IS NULL THEN '0' ELSE
   (SELECT count(*)::text FROM unnest(ARRAY['anon','authenticated','public']) r, unnest(ARRAY['app_private.r3_rollback_defs','app_private.material_readiness_event']) t
     WHERE to_regclass(t) IS NOT NULL AND has_table_privilege(r,t,'SELECT,INSERT,UPDATE,DELETE')) END);

\if :{?baseline_md5} \else \set baseline_md5 '' \endif

-- ---- P1 post checks -------------------------------------------------------------------------------------------------------------------------------------------
SELECT CASE WHEN :'phase' IN ('post1','pre2','post2','pre3','post3') THEN pg_temp.c('P1: status carries progress and next eligible attempt','true',
  (SELECT (app_private.material_readiness_status_v1() ?& ARRAY['refresh_in_progress','refresh_phase','next_eligible_attempt_at','source_changed_detail','min_refresh_interval_s'])::text)) END;
SELECT CASE WHEN :'phase' IN ('post1','pre2','post2','pre3','post3') THEN pg_temp.c('P1: throttle settings are the owner-approved values','600/300',
  (SELECT min_refresh_interval_s||'/'||manual_min_interval_s FROM app_private.material_readiness_control WHERE singleton)) END;
SELECT CASE WHEN :'phase' IN ('post1','pre2','post2','pre3','post3') THEN pg_temp.c('P1: the cron jobs are unchanged and active','2',
  (SELECT count(*)::text FROM cron.job WHERE jobid IN (81,82) AND active)) END;
SELECT CASE WHEN :'phase' IN ('post1','pre2','post2','pre3','post3') THEN pg_temp.c('P1: fingerprint is the content-aware version once the baseline refresh has run, or the baseline is still pending (never half)','true',
  (SELECT (source_fingerprint->>'version' IN ('2') OR source_fingerprint->>'version' IS NULL)::text FROM app_private.material_readiness_control WHERE singleton)) END;

-- ---- P2 checks ------------------------------------------------------------------------------------------------------------------------------------------------
SELECT CASE WHEN :'phase' IN ('post2','pre3','post3') THEN pg_temp.c('P2: section_v1 serves material_quantities and the document RPC does not call the planner','true',
  (pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure) LIKE '%material_quantities%'
   AND pg_get_functiondef('periodic_private.render(jsonb,jsonb)'::regprocedure) NOT LIKE '%material_quantities%')::text) END;
SELECT CASE WHEN :'phase' IN ('post2','pre3','post3') THEN pg_temp.c('P2: the owner reads quantities (not withheld, not zero-filled), states and counts are present','true',
  (SELECT (r->'data'->>'state' IN ('ESTABLISHED','PARTIAL') AND r->'data'->>'contract'='MATERIAL_REQUIREMENT_QUANTITIES_V1' AND (r->'data'->'counts'->'RM'->>'materials')::int>0
           AND r->'data'->>'readiness_run_id' IS NOT NULL)::text
   FROM (SELECT periodic_private.section_v1((SELECT c FROM ctx),periodic_private.access_v1(),'material_quantities',200,0,false) r) x)) END;
SELECT CASE WHEN :'phase' IN ('post2','pre3','post3') THEN pg_temp.c('P2: source consistency - the quantities state the same assessment run the control row holds','true',
  (SELECT ((periodic_private.material_quantities_v1()->>'readiness_run_id')::bigint = run_id)::text FROM app_private.material_readiness_control WHERE singleton)) END;
SELECT CASE WHEN :'phase' IN ('post2','pre3','post3') THEN set_config('request.jwt.claims',json_build_object('sub','00000000-0000-0000-0000-000000000001','role','authenticated')::text,true) END;
SELECT CASE WHEN :'phase' IN ('post2','pre3','post3') THEN pg_temp.c('P2: an account without procurement access receives WITHHELD and no quantity','WITHHELD/no data',
  (SELECT (r->>'status')||'/'||CASE WHEN r->'data' IS NULL OR r->'data'='null'::jsonb THEN 'no data' ELSE 'DATA' END FROM (SELECT periodic_private.section_v1((SELECT c FROM ctx),periodic_private.access_v1(),'material_quantities',200,0,false) r) z)) END;
SELECT set_config('request.jwt.claims',json_build_object('sub','dff17104-c02a-4bca-95b1-e8ddff46a9b6','role','authenticated')::text,true);

-- ---- P3 checks: old-client compatibility ----------------------------------------------------------------------------------------------------------------------
SELECT CASE WHEN :'phase'='pre3' THEN pg_temp.c('P3: BASELINE original representation (record this md5 and pass it to post3 as baseline_md5)','recorded',
  (SELECT 'recorded' FROM (SELECT md5((r->'data')::text) FROM (SELECT periodic_private.section_v1((SELECT c FROM ctx),periodic_private.access_v1(),'pipeline',200,0,false) r) z) q)) END;
SELECT CASE WHEN :'phase'='pre3' THEN format('BASELINE_MD5 %s', (SELECT md5((r->'data')::text) FROM (SELECT periodic_private.section_v1((SELECT c FROM ctx),periodic_private.access_v1(),'pipeline',200,0,false) r) z)) END AS note;
SELECT CASE WHEN :'phase'='post3' THEN set_config('request.headers','',true) END;
SELECT CASE WHEN :'phase'='post3' THEN pg_temp.c('P3: a caller WITHOUT the header (old PWA, Electron) receives the original representation, byte for byte','true',
  (SELECT ((r->'data') ? 'rows_encoding' = false AND (:'baseline_md5'='' OR md5((r->'data')::text)=:'baseline_md5'))::text FROM (SELECT periodic_private.section_v1((SELECT c FROM ctx),periodic_private.access_v1(),'pipeline',200,0,false) r) z)) END;
SELECT CASE WHEN :'phase'='post3' THEN pg_temp.c('P3: a baseline md5 was supplied (otherwise byte equality was not proven)','true',(:'baseline_md5'<>'')::text) END;
SELECT CASE WHEN :'phase'='post3' THEN set_config('request.headers','{"x-report-encoding":"defaults-v1"}',true) END;
SELECT CASE WHEN :'phase'='post3' THEN pg_temp.c('P3: a caller that asks receives DEFAULTS_V1 when the section is large enough','true',
  (SELECT ((r->'data'->>'rows_encoding')='DEFAULTS_V1' OR coalesce((r->'data'->>'total_rows')::int,0)<20)::text FROM (SELECT periodic_private.section_v1((SELECT c FROM ctx),periodic_private.access_v1(),'pipeline',200,0,false) r) z)) END;
SELECT set_config('request.headers','',true);

-- ---- verdict ------------------------------------------------------------------------------------------------------------------------------------------------------
SELECT ord, name, expected, actual, CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END result FROM chk ORDER BY ord;
SELECT CASE WHEN count(*) FILTER (WHERE NOT ok OR ok IS NULL)=0 AND count(*)>=6 THEN 'R3_VERIFY_ALL_OK' ELSE 'R3_VERIFY_FAILED '||count(*) FILTER (WHERE NOT ok OR ok IS NULL) END AS verdict FROM chk;
ROLLBACK;
