-- #641 R3 server package: FAIL-CLOSED deployment verification (read-only: one REPEATABLE READ transaction that is rolled back).
--
-- USAGE.  Plain SQL, no psql meta commands, so the same text runs through psql or through an SQL API.  Two placeholders are replaced before running (the runner
-- scripts/ind-canonical-641/r3-verify-run.mjs does it; by hand: replace the two tokens below, nothing else):
--     @@PHASE@@     one of pre1 post1 pre2 post2 pre3 post3
--     @@BASELINE@@  post3 only: the BASELINE line printed by the pre3 run (end|run|fingerprint md5|pipeline md5|material_shortages md5); empty for every other phase
-- A token that is not replaced is an invalid input and the run fails.
--
-- VERDICT.  The last result row is `verdict`.  Only the exact text R3_VERIFY_ALL_OK means success.  It is produced only when ALL of these hold:
--   * the phase is valid, exactly one phase row exists;
--   * the checks that RAN are exactly the manifest of that phase: no missing, no duplicated, no unexpected check, and the manifest itself is the reviewed one (digest);
--   * every executed check passed.  A check passes only when its actual value is not NULL and equals its expectation: a wrong response path, a missing table or function,
--     an error, or a missing input gives NULL or an error and therefore FAILS (never a pass).
-- Pins: every applicable production pre-image, deployed post-image (pg_get_functiondef md5 and ACL), preserved rollback definition and R3 ledger version is verified
-- against the ladder below, per phase; nothing is a hardcoded success.
BEGIN ISOLATION LEVEL REPEATABLE READ;
SET LOCAL statement_timeout='170s';
SELECT set_config('request.jwt.claims',json_build_object('sub','dff17104-c02a-4bca-95b1-e8ddff46a9b6','role','authenticated')::text,true);
SELECT set_config('request.headers','',true);

CREATE TEMP TABLE inp(k text PRIMARY KEY, v text) ON COMMIT DROP;
INSERT INTO inp VALUES ('phase','@@PHASE@@'),('baseline','@@BASELINE@@');
CREATE TEMP TABLE ph ON COMMIT DROP AS
 SELECT array_position(ARRAY['pre1','post1','pre2','post2','pre3','post3'],v)-1 AS i, v AS phase FROM inp WHERE k='phase' AND v=ANY(ARRAY['pre1','post1','pre2','post2','pre3','post3']);

-- ---- manifest: which checks must run in which phase (index 0 pre1, 1 post1, 2 pre2, 3 post2, 4 pre3, 5 post3) --------------------------------------------------
CREATE TEMP TABLE manifest(id text PRIMARY KEY, from_i int NOT NULL, to_i int NOT NULL) ON COMMIT DROP;
INSERT INTO manifest VALUES
 ('K00',0,5),('K01',0,5),('K02',0,5),('K03',0,5),('K04',0,5),
 ('I01',0,5),('I02',0,5),('I03',0,5),('I04',0,5),('R01',0,5),('T01',0,5),
 ('F11',1,5),('F12',1,5),('F13',1,5),('F14',1,5),('F15',1,5),('F16',1,5),
 ('F31',3,5),('F32',3,5),('F33',3,5),('F34',3,5),
 ('B00',4,4),
 ('B01',5,5),('P3G_pipeline',5,5),('P3G_material_shortages',5,5),('P3H_pipeline',5,5),('P3H_material_shortages',5,5),('P3A_pipeline',5,5),('P3A_material_shortages',5,5),('P3B_pipeline',5,5),('P3B_material_shortages',5,5),
 ('P3C_pipeline',5,5),('P3C_material_shortages',5,5),('P3D_pipeline',5,5),('P3D_material_shortages',5,5),('P3E',5,5);
CREATE TEMP TABLE manifest_digest ON COMMIT DROP AS SELECT md5(string_agg(id||':'||from_i||'-'||to_i,',' ORDER BY id COLLATE "C")) d FROM manifest;

-- ---- pins ladder: from phase index intro_i on (until the next row of the same object) the object must have this definition md5 and ACL (NULL md5 = must be absent) -----
CREATE TEMP TABLE pins(grp text, obj text, intro_i int, md5 text, acl text) ON COMMIT DROP;
INSERT INTO pins VALUES
 ('P1','app_private.material_readiness_source_fingerprint()',0,'6dff5743872c1dfb6dcf5aaab946f035','{postgres=X/postgres}'),
 ('P1','app_private.material_readiness_source_fingerprint()',1,'94bde875724a260c945cda939241f7ca','{postgres=X/postgres}'),
 ('P1','app_private.material_readiness_tick(boolean)',0,'585c5e9d72d21109e3ca30baa9f139a9','{postgres=X/postgres}'),
 ('P1','app_private.material_readiness_tick(boolean)',1,'20c48dfdcb36d032ac0ff9ffed862e58','{postgres=X/postgres}'),
 ('P1','app_private.refresh_material_readiness_current(text)',0,'5447bda630edf92bb7c53cceee31ec65','{postgres=X/postgres}'),
 ('P1','app_private.refresh_material_readiness_current(text)',1,'9b8b6d093be26080deef0ad198983393','{postgres=X/postgres}'),
 ('P1','app_private.material_readiness_status_v1()',0,'9e612ea1e20752b56b08e5fd577d951f','{postgres=X/postgres}'),
 ('P1','app_private.material_readiness_status_v1()',1,'1fc4d512a71129a6eb6d7b2d7c0eee5e','{postgres=X/postgres}'),
 ('P1','public.ei_material_readiness_request_refresh_v1(text)',0,'d99ce8bac821a5d2b46c8f525c31d775','{postgres=X/postgres,authenticated=X/postgres}'),
 ('P1','public.ei_material_readiness_request_refresh_v1(text)',1,'7b901324f6d7bef9ddd552e0557058f4','{postgres=X/postgres,authenticated=X/postgres}'),
 ('P1','app_private.material_readiness_dependency_set_v2()',0,NULL,NULL),
 ('P1','app_private.material_readiness_dependency_set_v2()',1,'119842498cd56064427f6f9662d3ac17',NULL),
 ('P1','app_private.material_readiness_table_digest_v2(oid,text)',0,NULL,NULL),
 ('P1','app_private.material_readiness_table_digest_v2(oid,text)',1,'cec3e1643ec65a21e6f89dcdde28173f',NULL),
 ('P1','app_private.material_readiness_source_fingerprint_v2(jsonb)',0,NULL,NULL),
 ('P1','app_private.material_readiness_source_fingerprint_v2(jsonb)',1,'28097a365ec8c5928d03a6a5df5796f1',NULL),
 ('P1','app_private.material_readiness_fingerprint_diff(jsonb,jsonb)',0,NULL,NULL),
 ('P1','app_private.material_readiness_fingerprint_diff(jsonb,jsonb)',1,'6b6767e5ef48e2461b286d9c0bd0ec9d',NULL),
 ('CORE','periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)',0,'4deba97365d13ff50d718b973df7689f','{postgres=X/postgres}'),
 ('CORE','periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)',3,'e6ab6b3b99316d079c7c22df80ed26fe','{postgres=X/postgres}'),
 ('CORE','periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)',5,'4830e686700e9f1a6766746861c3243e','{postgres=X/postgres}'),
 ('CORE','periodic_private.render(jsonb,jsonb)',0,'223ffe3093f7d518918f97304146339e','{postgres=X/postgres}'),
 ('CORE','periodic_private.access_v1()',0,'ddf3ed38143fe98c22283d7368bda08f','{postgres=X/postgres}'),
 ('CORE','public.ei_periodic_report_context_v1(text,date)',0,'0cd431183b7f3fbf78f6c13020b97195','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),
 ('CORE','public.proc_pec_s5_unified_plan(date,date,integer,text,text,boolean)',0,'16eee2702ba4eb246e5284d58bad7ef8','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),
 ('P2','periodic_private.material_quantities_v1()',0,NULL,NULL),
 ('P2','periodic_private.material_quantities_v1()',3,'6c2518b17025aa8733a69dd5cf96a7cd','{postgres=X/postgres}'),
 ('P3','periodic_private.factor_v1(jsonb,jsonb)',0,NULL,NULL),
 ('P3','periodic_private.factor_v1(jsonb,jsonb)',5,'c4a12844a501805eae64071957319821','{postgres=X/postgres}'),
 ('P3','periodic_private.unfactor_v1(jsonb,jsonb)',0,NULL,NULL),
 ('P3','periodic_private.unfactor_v1(jsonb,jsonb)',5,'3af465a96db556a986eb40b0f3869808','{postgres=X/postgres}'),
 ('P3','periodic_private.trim_numbers_v1(jsonb,text[])',0,NULL,NULL),
 ('P3','periodic_private.trim_numbers_v1(jsonb,text[])',5,'0b8207b32216182118dcb3f7d8ff0aa1','{postgres=X/postgres}'),
 ('P3','periodic_private.compact_rows_v1(jsonb,text[],text[],jsonb)',0,NULL,NULL),
 ('P3','periodic_private.compact_rows_v1(jsonb,text[],text[],jsonb)',5,'96a74c852467db1e288362ef2bcea277','{postgres=X/postgres}'),
 ('P3','periodic_private.accepts_defaults_v1()',0,NULL,NULL),
 ('P3','periodic_private.accepts_defaults_v1()',5,'04494621e3617c6963ff5e79da4a0c50','{postgres=X/postgres}'),
 ('P3','periodic_private.compact_section_v1(text,jsonb)',0,NULL,NULL),
 ('P3','periodic_private.compact_section_v1(text,jsonb)',5,'87a3ed2ddee4e86e2bfba2a42c0c3c13','{postgres=X/postgres}');
CREATE TEMP TABLE want ON COMMIT DROP AS
 SELECT p.* FROM pins p, ph WHERE p.intro_i=(SELECT max(q.intro_i) FROM pins q WHERE q.obj=p.obj AND q.intro_i<=ph.i);

-- the preserved rollback definitions (app_private.r3_rollback_defs): part, signature, original md5 pin, captured ACL, from phase index
CREATE TEMP TABLE rd(part int, sig text, md5 text, acl text, intro_i int) ON COMMIT DROP;
INSERT INTO rd VALUES
 (1,'app_private.material_readiness_source_fingerprint()','6dff5743872c1dfb6dcf5aaab946f035','{postgres=X/postgres}',1),
 (1,'app_private.material_readiness_status_v1()','9e612ea1e20752b56b08e5fd577d951f','{postgres=X/postgres}',1),
 (1,'app_private.material_readiness_tick(boolean)','585c5e9d72d21109e3ca30baa9f139a9','{postgres=X/postgres}',1),
 (1,'app_private.refresh_material_readiness_current(text)','5447bda630edf92bb7c53cceee31ec65','{postgres=X/postgres}',1),
 (1,'public.ei_material_readiness_request_refresh_v1(text)','d99ce8bac821a5d2b46c8f525c31d775','{postgres=X/postgres,authenticated=X/postgres}',1),
 (2,'periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)','4deba97365d13ff50d718b973df7689f','{postgres=X/postgres}',3),
 (3,'periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)','e6ab6b3b99316d079c7c22df80ed26fe','{postgres=X/postgres}',5);

-- the exact R3 ledger set (everything newer than the last non-R3 version must be exactly this, with these names)
CREATE TEMP TABLE ledger(version text, name text, intro_i int) ON COMMIT DROP;
INSERT INTO ledger VALUES
 ('20261225100000','material_readiness_content_aware_641',1),
 ('20261225110000','material_requirement_quantities_641',3),
 ('20261225120000','periodic_report_payload_compaction_641',5);

-- ---- check runner: a check passes only if its actual value is NOT NULL and equals one of the '#'-separated expectations (or matches '~regex') -------------------------
CREATE TEMP TABLE exec(seq serial, id text, expected text, actual text, ok boolean) ON COMMIT DROP;
CREATE FUNCTION pg_temp.run(p_id text, p_exp_sql text, p_act_sql text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE e text; a text; applicable boolean; BEGIN
 IF NOT EXISTS(SELECT 1 FROM manifest WHERE id=p_id) THEN INSERT INTO exec(id,expected,actual,ok) VALUES(p_id,'(not in the manifest)','UNEXPECTED CHECK',false); RETURN; END IF;
 SELECT EXISTS(SELECT 1 FROM manifest m, ph WHERE m.id=p_id AND ph.i BETWEEN m.from_i AND m.to_i) INTO applicable;
 IF NOT applicable THEN RETURN; END IF;
 BEGIN EXECUTE p_exp_sql INTO e; EXCEPTION WHEN OTHERS THEN INSERT INTO exec(id,expected,actual,ok) VALUES(p_id,NULL,'EXPECTATION ERROR '||SQLSTATE||' '||left(SQLERRM,150),false); RETURN; END;
 BEGIN EXECUTE p_act_sql INTO a; EXCEPTION WHEN OTHERS THEN INSERT INTO exec(id,expected,actual,ok) VALUES(p_id,e,'ERROR '||SQLSTATE||' '||left(SQLERRM,150),false); RETURN; END;
 INSERT INTO exec(id,expected,actual,ok) VALUES(p_id,e,a, e IS NOT NULL AND a IS NOT NULL AND (a=e OR a=ANY(string_to_array(e,'#')) OR (left(e,1)='~' AND a ~ substr(e,2))));
END $$;

-- the stored rollback definitions as text; NONE when the table does not exist (so a required table that is missing fails against the expectation instead of aborting the script)
CREATE FUNCTION pg_temp.rd_actual() RETURNS text LANGUAGE plpgsql AS $$
DECLARE r text; BEGIN
 IF to_regclass('app_private.r3_rollback_defs') IS NULL THEN RETURN 'NONE'; END IF;
 EXECUTE 'SELECT coalesce(string_agg(part||''|''||signature||''|''||def_md5||''|''||coalesce(acl,''NULL'')||''|''||(md5(definition)=def_md5),'';'' ORDER BY part,signature),''NONE'') FROM app_private.r3_rollback_defs' INTO r;
 RETURN r;
END $$;
-- reading a report section as a given account and with a given request header (always restores the owner probe and no header)
-- one report read per distinct (date, section, header, user, original?) inside the transaction: the snapshot and the statement time are fixed for the whole run (all checks run in ONE statement), so a repeated read returns exactly what a fresh read would.
CREATE TEMP TABLE sect_cache(k text PRIMARY KEY, v jsonb) ON COMMIT DROP;
CREATE FUNCTION pg_temp.sect(p_end date, p_section text, p_header text, p_uid text DEFAULT 'dff17104-c02a-4bca-95b1-e8ddff46a9b6', p_orig boolean DEFAULT false) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE c jsonb; r jsonb; ck text:=p_end::text||'|'||p_section||'|'||p_header||'|'||p_uid||'|'||p_orig::text; BEGIN
 SELECT v INTO r FROM sect_cache WHERE k=ck; IF FOUND THEN RETURN r; END IF;
 PERFORM set_config('request.jwt.claims',json_build_object('sub','dff17104-c02a-4bca-95b1-e8ddff46a9b6','role','authenticated')::text,true);
 c:=public.ei_periodic_report_context_v1('daily',p_end);
 PERFORM set_config('request.jwt.claims',json_build_object('sub',p_uid,'role','authenticated')::text,true);
 PERFORM set_config('request.headers',p_header,true);
 BEGIN IF p_orig THEN r:=pg_temp.section_orig_v1(c,periodic_private.access_v1(),p_section,200,0,false); ELSE r:=periodic_private.section_v1(c,periodic_private.access_v1(),p_section,200,0,false); END IF;
 EXCEPTION WHEN OTHERS THEN
  PERFORM set_config('request.jwt.claims',json_build_object('sub','dff17104-c02a-4bca-95b1-e8ddff46a9b6','role','authenticated')::text,true); PERFORM set_config('request.headers','',true); RAISE; END;
 PERFORM set_config('request.jwt.claims',json_build_object('sub','dff17104-c02a-4bca-95b1-e8ddff46a9b6','role','authenticated')::text,true);
 PERFORM set_config('request.headers','',true);
 INSERT INTO sect_cache VALUES(ck,r);
 RETURN r;
END $$;
-- the client's own restoration of one row array (uses the deployed unfactor function); a holder without the marker is returned unchanged
CREATE FUNCTION pg_temp.recon(d jsonb, path text[]) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE n int:=cardinality(path); holder jsonb; lastk text:=path[cardinality(path)]; rws jsonb; BEGIN
 holder:=CASE WHEN n=1 THEN d ELSE d#>path[1:n-1] END;
 IF holder IS NULL OR jsonb_typeof(holder)<>'object' OR NOT holder ? 'rows_encoding' THEN RETURN d; END IF;
 IF holder->>'rows_encoding'<>'DEFAULTS_V1' THEN RAISE EXCEPTION 'unknown rows_encoding %',holder->>'rows_encoding'; END IF;
 SELECT coalesce(jsonb_agg(periodic_private.unfactor_v1(r,holder->'row_defaults') ORDER BY ord),'[]'::jsonb) INTO rws FROM jsonb_array_elements(holder->lastk) WITH ORDINALITY t(r,ord);
 holder:=jsonb_set(holder-'row_defaults'-'rows_encoding',ARRAY[lastk],rws);
 RETURN CASE WHEN n=1 THEN holder ELSE jsonb_set(d,path[1:n-1],holder) END;
END $$;
CREATE FUNCTION pg_temp.recon_all(d jsonb) RETURNS jsonb LANGUAGE sql AS $$
 SELECT pg_temp.recon(pg_temp.recon(pg_temp.recon(d,ARRAY['rows']),ARRAY['blocker_evidence','rows']),ARRAY['independent_material_evidence','rows']) $$;
CREATE FUNCTION pg_temp.baseline_end() RETURNS date LANGUAGE sql AS $$
 SELECT coalesce((SELECT CASE WHEN v ~ '^\d{4}-\d{2}-\d{2}\|' THEN split_part(v,'|',1)::date END FROM inp WHERE k='baseline'),((now() AT TIME ZONE 'Asia/Kolkata')::date-1)) $$;
CREATE FUNCTION pg_temp.bl(n int) RETURNS text LANGUAGE sql AS $$ SELECT split_part(v,'|',n) FROM inp WHERE k='baseline' $$;
-- DYNAMIC REPORT METADATA (investigated 2026-12-25 on production, P3 absent; rehearsal on production found the third source).  Two blocks change between transactions without any change of the readiness run or of the stable report content:
--   pipeline.active_queue_coverage.pipeline_observed_at = statement_timestamp() of the read (wall clock of the request);
--   material_shortages.independent_material_evidence.freshness = the LIVE readiness status (app_private.material_readiness_status_v1(), proven byte-equal on production in one snapshot): upstream job end times, age_seconds and
--     operational_health.checked_at / cron last_ok / tick times change every minute, while run_id, fingerprint and source_changed_at stay fixed for a run (they are compared in the baseline token).
-- norm() removes ONLY those paths and ONLY for the comparison with the earlier baseline.  Every byte of both blocks (and of the whole document) is still compared in ONE snapshot by P3C (compact reconstruction equals the
-- original) and P3H (the new function equals the captured pre-image run in the same statement), and the blocks own semantics are asserted by P3G (the freshness block must EQUAL the live readiness status of the same snapshot).
CREATE FUNCTION pg_temp.norm(d jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$ SELECT d #- '{active_queue_coverage,pipeline_observed_at}' #- '{independent_material_evidence,freshness}' $$;
-- source markers of the two sections beyond the readiness run: the queue snapshot refresh times (pipeline) and the constraint snapshot refresh times (material_shortages)
CREATE FUNCTION pg_temp.qmark(d jsonb, sec text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
 SELECT md5(CASE WHEN sec='pipeline' THEN coalesce(d->'active_queue_coverage'->>'newest_queue_refresh','')||'|'||coalesce(d->'active_queue_coverage'->>'oldest_queue_refresh','')
                 ELSE coalesce(d->>'newest_refresh','')||'|'||coalesce(d->>'oldest_refresh','') END) $$;
CREATE FUNCTION pg_temp.aqc_ok(d jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
 SELECT coalesce((a->>'contract')='PIPELINE_QUEUE_READINESS_V1' AND (a->>'basis')='EXACT_CURRENT_QUEUE_MATCH_NOT_PHYSICAL_STOPPAGE'
   AND (a->>'physical_stoppage_status')='NOT_ESTABLISHED' AND jsonb_typeof(a->'physical_stoppage_count')='null'
   AND (a->>'active_pipeline_rows')::numeric=(a->>'matched_queue_rows')::numeric+(a->>'unmatched_rows')::numeric
   AND (SELECT sum((c->>'batches')::numeric) FROM jsonb_array_elements(a->'coverage_rows') c)=(a->>'active_pipeline_rows')::numeric
   AND (SELECT coalesce(sum((c->>'batches')::numeric) FILTER (WHERE c->>'coverage'='MATCHED_QUEUE_GATES'),0) FROM jsonb_array_elements(a->'coverage_rows') c)=(a->>'matched_queue_rows')::numeric
   AND (a->>'either_gate_flagged')::numeric BETWEEN greatest((a->>'rm_gate_flagged')::numeric,(a->>'pm_gate_flagged')::numeric) AND (a->>'rm_gate_flagged')::numeric+(a->>'pm_gate_flagged')::numeric
   AND (a->>'both_gate_flagged')::numeric=(a->>'rm_gate_flagged')::numeric+(a->>'pm_gate_flagged')::numeric-(a->>'either_gate_flagged')::numeric
   AND (a->>'queue_month') ~ '^\d{4}-\d{2}-01$' AND (a->>'pipeline_observed_at')::timestamptz IS NOT NULL,false) FROM (SELECT d->'active_queue_coverage' a) x $$;
CREATE FUNCTION pg_temp.mev_ok(d jsonb) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT coalesce((m->>'contract')='INDEPENDENT_STAGE_MATERIAL_EVIDENCE_V1' AND (m->>'serving_contract')='MATERIAL_READINESS_SERVING_V1' AND (m->>'scope')='CURRENT_ACTIVE_BATCHES'
   AND jsonb_typeof(m->'physical_shortage_count')='null' AND jsonb_typeof(m->'work_stoppage_count')='null' AND jsonb_typeof(m->'ready_batch_count')='null'
   AND (SELECT sum((s->>'batches')::numeric) FROM jsonb_array_elements(m->'stages') s)=(m->>'active_batches')::numeric
   AND (m->'freshness'->>'run_id')::bigint=(SELECT run_id FROM app_private.material_readiness_control WHERE singleton)
   AND jsonb_typeof(m->'freshness'->'upstream')='object' AND (SELECT count(*) FROM jsonb_each(m->'freshness'->'upstream'))>0
   AND NOT EXISTS (SELECT 1 FROM jsonb_each(m->'freshness'->'upstream') u WHERE jsonb_typeof(u.value)<>'object' OR jsonb_typeof(u.value->'status')<>'string' OR jsonb_typeof(u.value->'ended_at')<>'string')
   AND m->'freshness'=app_private.material_readiness_status_v1()
   AND ((m->>'rows_included')='false' AND jsonb_typeof(m->'rows')='null' OR (m->>'rows_included')='true' AND jsonb_typeof(m->'rows')='array'),false) FROM (SELECT d->'independent_material_evidence' m) x $$;
-- the captured pre-image of section_v1 (rollback definition part 3) installed under a temporary name, so that it can be run in the SAME statement and snapshot as the deployed function
CREATE FUNCTION pg_temp.mk_orig() RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE d text; BEGIN
 IF to_regclass('app_private.r3_rollback_defs') IS NULL THEN RETURN false; END IF;
 EXECUTE 'SELECT definition FROM app_private.r3_rollback_defs WHERE part=3 AND signature=$1' INTO d USING 'periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)';
 IF d IS NULL OR position('periodic_private.section_v1(' in d)=0 THEN RETURN false; END IF;
 EXECUTE regexp_replace(d,'periodic_private\.section_v1\(','pg_temp.section_orig_v1(',''); RETURN true;
END $$;

-- ================================ the checks ====================================================================================================================
-- K: environment, inputs, ledger
-- all checks run inside ONE statement (one statement time for every read)
DO $chk$ BEGIN
PERFORM pg_temp.run('K00',$q$SELECT '1'$q$,$q$SELECT count(*)::text FROM ph$q$);
PERFORM pg_temp.run('K01',$q$SELECT '16#17'$q$,$q$SELECT (current_setting('server_version_num')::int/10000)::text$q$);
PERFORM pg_temp.run('K02',
 $q$SELECT coalesce(string_agg(version||':'||name,',' ORDER BY version),'') FROM ledger,ph WHERE intro_i<=ph.i$q$,
 $q$SELECT coalesce(string_agg(version||':'||name,',' ORDER BY version),'') FROM supabase_migrations.schema_migrations WHERE version>'20261224150000'$q$);
PERFORM pg_temp.run('K03',$q$SELECT '1'$q$,$q$SELECT count(*)::text FROM supabase_migrations.schema_migrations WHERE version='20261224150000' AND name='periodic_pipeline_gate_alias_fix_641'$q$);
PERFORM pg_temp.run('K04',$q$SELECT 'true'$q$,
 $q$SELECT ((SELECT count(*) FROM inp WHERE k='phase' AND v ~ '^(pre1|post1|pre2|post2|pre3|post3)$')=1
    AND (SELECT md5(string_agg(id||':'||from_i||'-'||to_i,',' ORDER BY id COLLATE "C")) FROM manifest)=(SELECT d FROM manifest_digest)
    AND (SELECT md5(string_agg(id||':'||from_i||'-'||to_i,',' ORDER BY id COLLATE "C")) FROM manifest)='e161390f02050667d86f1910c54e475d'
    AND (SELECT CASE WHEN (SELECT i FROM ph)=5 THEN v ~ '^\d{4}-\d{2}-\d{2}\|\d+(\|[0-9a-f]{32}){5}$' ELSE v='' END FROM inp WHERE k='baseline'))::text$q$);
-- I: function images (definition md5 and ACL) for the phase: pre-images before the step, post-images after it, absent where not yet deployed
PERFORM pg_temp.run('I01',$q$SELECT string_agg(obj||'='||coalesce(md5,'ABSENT')||'/'||coalesce(acl,'NULL'),';' ORDER BY obj) FROM want WHERE grp='P1'$q$,
 $q$SELECT string_agg(obj||'='||coalesce(md5(pg_get_functiondef(to_regprocedure(obj))),'ABSENT')||'/'||coalesce((SELECT proacl::text FROM pg_proc WHERE oid=to_regprocedure(obj)),'NULL'),';' ORDER BY obj) FROM (SELECT DISTINCT obj FROM pins WHERE grp='P1') o$q$);
PERFORM pg_temp.run('I02',$q$SELECT string_agg(obj||'='||coalesce(md5,'ABSENT')||'/'||coalesce(acl,'NULL'),';' ORDER BY obj) FROM want WHERE grp='CORE'$q$,
 $q$SELECT string_agg(obj||'='||coalesce(md5(pg_get_functiondef(to_regprocedure(obj))),'ABSENT')||'/'||coalesce((SELECT proacl::text FROM pg_proc WHERE oid=to_regprocedure(obj)),'NULL'),';' ORDER BY obj) FROM (SELECT DISTINCT obj FROM pins WHERE grp='CORE') o$q$);
PERFORM pg_temp.run('I03',$q$SELECT string_agg(obj||'='||coalesce(md5,'ABSENT')||'/'||coalesce(acl,'NULL'),';' ORDER BY obj) FROM want WHERE grp='P2'$q$,
 $q$SELECT string_agg(obj||'='||coalesce(md5(pg_get_functiondef(to_regprocedure(obj))),'ABSENT')||'/'||coalesce((SELECT proacl::text FROM pg_proc WHERE oid=to_regprocedure(obj)),'NULL'),';' ORDER BY obj) FROM (SELECT DISTINCT obj FROM pins WHERE grp='P2') o$q$);
PERFORM pg_temp.run('I04',$q$SELECT string_agg(obj||'='||coalesce(md5,'ABSENT')||'/'||coalesce(acl,'NULL'),';' ORDER BY obj) FROM want WHERE grp='P3'$q$,
 $q$SELECT string_agg(obj||'='||coalesce(md5(pg_get_functiondef(to_regprocedure(obj))),'ABSENT')||'/'||coalesce((SELECT proacl::text FROM pg_proc WHERE oid=to_regprocedure(obj)),'NULL'),';' ORDER BY obj) FROM (SELECT DISTINCT obj FROM pins WHERE grp='P3') o$q$);
-- R: the preserved rollback definitions: exact rows, each stored text intact (md5 of the text equals its recorded md5, which equals the original pin) and the captured ACL
PERFORM pg_temp.run('R01',
 $q$SELECT coalesce(string_agg(part||'|'||sig||'|'||md5||'|'||acl||'|true',';' ORDER BY part,sig),'NONE') FROM rd,ph WHERE intro_i<=ph.i$q$,
 $q$SELECT pg_temp.rd_actual()$q$);
-- T: the new tables exist exactly when expected and are closed to PUBLIC, anon, authenticated and service_role
PERFORM pg_temp.run('T01',
 $q$SELECT CASE WHEN (SELECT i FROM ph)=0 THEN 'ABSENT|ABSENT|0' ELSE 'app_private.r3_rollback_defs|app_private.material_readiness_event|0' END$q$,
 $q$SELECT coalesce(to_regclass('app_private.r3_rollback_defs')::text,'ABSENT')||'|'||coalesce(to_regclass('app_private.material_readiness_event')::text,'ABSENT')||'|'||
   (SELECT count(*) FROM unnest(ARRAY['anon','authenticated','public','service_role']) r, unnest(ARRAY['app_private.r3_rollback_defs','app_private.material_readiness_event']) t
     WHERE to_regclass(t) IS NOT NULL AND has_table_privilege(r,t,'SELECT,INSERT,UPDATE,DELETE'))$q$);
-- F: P1 behaviour (status contract, throttle, cron, fingerprint coherence, event shape, control health)
PERFORM pg_temp.run('F11',$q$SELECT 'active_batches,age_seconds,assessment_date,calculated_at,consecutive_failures,contract,evidence_current,evidence_rows,freshness_state,last_attempt_at,last_attempt_outcome,last_attempt_reason,last_error,last_success_at,last_success_duration_ms,manual_min_interval_s,min_refresh_interval_s,next_eligible_attempt_at,operational_health,pm_book_as_of,reconciled,refresh_in_progress,refresh_phase,refresh_requested_at,refresh_running_since,rm_book_as_of,run_id,source_changed_at,source_changed_detail,source_fingerprint,stale_after_hours,upstream'$q$,
 $q$SELECT string_agg(k,',' ORDER BY k) FROM jsonb_object_keys(app_private.material_readiness_status_v1()) k$q$);
PERFORM pg_temp.run('F12',$q$SELECT '600/300|material_readiness_control_intervals_chk:CHECK ((((min_refresh_interval_s >= 60) AND (min_refresh_interval_s <= 3600)) AND ((manual_min_interval_s >= 60) AND (manual_min_interval_s <= 3600))))'$q$,
 $q$SELECT (SELECT min_refresh_interval_s||'/'||manual_min_interval_s FROM app_private.material_readiness_control WHERE singleton)||'|'||(SELECT conname||':'||pg_get_constraintdef(oid) FROM pg_constraint WHERE conname='material_readiness_control_intervals_chk')$q$);
PERFORM pg_temp.run('F13',$q$SELECT '81:ei_material_readiness_refresh:55 4,22 * * *:true;82:ei_material_readiness_tick:* * * * *:true'$q$,
 $q$SELECT string_agg(jobid||':'||jobname||':'||schedule||':'||active,';' ORDER BY jobid) FROM cron.job WHERE jobid IN (81,82)$q$);
PERFORM pg_temp.run('F14',$q$SELECT 'true'$q$,
 $q$SELECT (count(*)=1 AND bool_and((source_fingerprint->>'version'='2' AND dependency_set IS NOT NULL) OR source_fingerprint->>'version' IS NULL))::text FROM app_private.material_readiness_control$q$);
PERFORM pg_temp.run('F15',$q$SELECT 'id:bigint,at:timestamp with time zone,event:text,reason:text,outcome:text,duration_ms:integer,detail:jsonb'$q$,
 $q$SELECT string_agg(column_name||':'||data_type,',' ORDER BY ordinal_position) FROM information_schema.columns WHERE table_schema='app_private' AND table_name='material_readiness_event'$q$);
PERFORM pg_temp.run('F16',$q$SELECT 'true'$q$,
 $q$SELECT (count(*)=1 AND bool_and(consecutive_failures<3))::text FROM app_private.material_readiness_control$q$);
-- F3x: P2 behaviour
PERFORM pg_temp.run('F31',$q$SELECT 'true'$q$,
 $q$SELECT (r->>'status'='PARTIAL' AND r->'data'->>'state' IN ('ESTABLISHED','PARTIAL') AND r->'data'->>'contract'='MATERIAL_REQUIREMENT_QUANTITIES_V1'
      AND r->'data'->>'readiness_run_id' IS NOT NULL AND r->>'reason'='PLANNING_EVIDENCE_NOT_PHYSICAL_SHORTAGE')::text FROM (SELECT pg_temp.sect(pg_temp.baseline_end(),'material_quantities','') r) x$q$);
PERFORM pg_temp.run('F32',$q$SELECT 'true'$q$,
 $q$SELECT ((pg_temp.sect(pg_temp.baseline_end(),'material_quantities','')->'data'->>'readiness_run_id')::bigint=(SELECT run_id FROM app_private.material_readiness_control WHERE singleton))::text$q$);
PERFORM pg_temp.run('F33',$q$SELECT 'WITHHELD/no data'$q$,
 $q$SELECT (r->>'status')||'/'||CASE WHEN r->'data' IS NULL OR r->'data'='null'::jsonb THEN 'no data' ELSE 'DATA' END FROM (SELECT pg_temp.sect(pg_temp.baseline_end(),'material_quantities','','00000000-0000-0000-0000-000000000001') r) z$q$);
PERFORM pg_temp.run('F34',$q$SELECT 'true'$q$,
 $q$SELECT ((d->'counts'->'RM'->>'materials')::int>0 AND (d->'counts'->'PM'->>'materials')::int>0 AND jsonb_typeof(d->'items'->'RM')='object' AND jsonb_typeof(d->'items'->'PM')='object')::text
    FROM (SELECT pg_temp.sect(pg_temp.baseline_end(),'material_quantities','')->'data' d) x$q$);
-- B/P3: baseline record (pre3) and old-client / new-client compatibility (post3)
PERFORM pg_temp.run('B00',$q$SELECT '~^\d{4}-\d{2}-\d{2}\|\d+(\|[0-9a-f]{32}){5}$'$q$,
 $q$SELECT pg_temp.baseline_end()::text||'|'||(SELECT run_id FROM app_private.material_readiness_control WHERE singleton)||'|'||md5(app_private.material_readiness_source_fingerprint()::text)||'|'||
    md5(pg_temp.norm(p.d)::text)||'|'||md5(pg_temp.norm(m.d)::text)||'|'||pg_temp.qmark(p.d,'pipeline')||'|'||pg_temp.qmark(m.d,'material_shortages')
    FROM (SELECT pg_temp.sect(pg_temp.baseline_end(),'pipeline','')->'data' d) p, (SELECT pg_temp.sect(pg_temp.baseline_end(),'material_shortages','')->'data' d) m$q$);
PERFORM pg_temp.run('B01',$q$SELECT 'true'$q$,$q$SELECT (v ~ '^\d{4}-\d{2}-\d{2}\|\d+(\|[0-9a-f]{32}){5}$')::text FROM inp WHERE k='baseline'$q$);
PERFORM pg_temp.run('P3A_pipeline',$q$SELECT 'ORIGINAL'$q$,
 $q$SELECT CASE WHEN d::text ~ '"(rows_encoding|row_defaults)"' THEN 'ENCODED' ELSE 'ORIGINAL' END FROM (SELECT pg_temp.sect(pg_temp.baseline_end(),'pipeline','')->'data' d) x$q$);
PERFORM pg_temp.run('P3A_material_shortages',$q$SELECT 'ORIGINAL'$q$,
 $q$SELECT CASE WHEN d::text ~ '"(rows_encoding|row_defaults)"' THEN 'ENCODED' ELSE 'ORIGINAL' END FROM (SELECT pg_temp.sect(pg_temp.baseline_end(),'material_shortages','')->'data' d) x$q$);
PERFORM pg_temp.run('P3B_pipeline',$q$SELECT 'COMPACT#UNCHANGED_SMALL'$q$,
 $q$SELECT CASE WHEN jsonb_array_length(o->'rows')<20 THEN CASE WHEN c=o THEN 'UNCHANGED_SMALL' ELSE 'CHANGED_SMALL' END
         WHEN c->>'rows_encoding'='DEFAULTS_V1' AND c ? 'row_defaults' THEN 'COMPACT' ELSE 'NOT_COMPACTED_LARGE' END
    FROM (SELECT pg_temp.sect(pg_temp.baseline_end(),'pipeline','')->'data' o, pg_temp.sect(pg_temp.baseline_end(),'pipeline','{"x-report-encoding":"defaults-v1"}')->'data' c) x$q$);
PERFORM pg_temp.run('P3B_material_shortages',$q$SELECT 'COMPACT#UNCHANGED_SMALL'$q$,
 $q$SELECT CASE WHEN jsonb_array_length(o->'rows')<20 THEN CASE WHEN c=o THEN 'UNCHANGED_SMALL' ELSE 'CHANGED_SMALL' END
         WHEN c->>'rows_encoding'='DEFAULTS_V1' AND c ? 'row_defaults' THEN 'COMPACT' ELSE 'NOT_COMPACTED_LARGE' END
    FROM (SELECT pg_temp.sect(pg_temp.baseline_end(),'material_shortages','')->'data' o, pg_temp.sect(pg_temp.baseline_end(),'material_shortages','{"x-report-encoding":"defaults-v1"}')->'data' c) x$q$);
PERFORM pg_temp.run('P3C_pipeline',$q$SELECT 'LOSSLESS'$q$,
 $q$SELECT CASE WHEN pg_temp.recon_all(c)=o THEN 'LOSSLESS' ELSE 'DIFFERS' END
    FROM (SELECT pg_temp.sect(pg_temp.baseline_end(),'pipeline','')->'data' o, pg_temp.sect(pg_temp.baseline_end(),'pipeline','{"x-report-encoding":"defaults-v1"}')->'data' c) x$q$);
PERFORM pg_temp.run('P3C_material_shortages',$q$SELECT 'LOSSLESS'$q$,
 $q$SELECT CASE WHEN pg_temp.recon_all(c)=o THEN 'LOSSLESS' ELSE 'DIFFERS' END
    FROM (SELECT pg_temp.sect(pg_temp.baseline_end(),'material_shortages','')->'data' o, pg_temp.sect(pg_temp.baseline_end(),'material_shortages','{"x-report-encoding":"defaults-v1"}')->'data' c) x$q$);
-- the original representation against the pre3 baseline: the stable content (everything except the two dynamic paths, see norm()) must be identical unless the source demonstrably changed since
-- (readiness run id, live content fingerprint, a recorded change, or the section's own source refresh times).  An unexplained difference fails.
PERFORM pg_temp.run('P3D_pipeline',$q$SELECT 'EQUAL#SOURCE_CHANGED_NOT_COMPARABLE'$q$,
 $q$SELECT CASE WHEN md5(pg_temp.norm(d)::text)=pg_temp.bl(4) THEN 'EQUAL'
     WHEN (SELECT run_id::text FROM app_private.material_readiness_control WHERE singleton) IS DISTINCT FROM pg_temp.bl(2)
       OR md5(app_private.material_readiness_source_fingerprint()::text) IS DISTINCT FROM pg_temp.bl(3)
       OR (SELECT source_changed_at IS NOT NULL FROM app_private.material_readiness_control WHERE singleton)
       OR pg_temp.qmark(d,'pipeline') IS DISTINCT FROM pg_temp.bl(6) THEN 'SOURCE_CHANGED_NOT_COMPARABLE'
     ELSE 'UNEXPLAINED_DIFFERENCE' END
    FROM (SELECT pg_temp.sect(pg_temp.baseline_end(),'pipeline','')->'data' d) x$q$);
PERFORM pg_temp.run('P3D_material_shortages',$q$SELECT 'EQUAL#SOURCE_CHANGED_NOT_COMPARABLE'$q$,
 $q$SELECT CASE WHEN md5(pg_temp.norm(d)::text)=pg_temp.bl(5) THEN 'EQUAL'
     WHEN (SELECT run_id::text FROM app_private.material_readiness_control WHERE singleton) IS DISTINCT FROM pg_temp.bl(2)
       OR md5(app_private.material_readiness_source_fingerprint()::text) IS DISTINCT FROM pg_temp.bl(3)
       OR (SELECT source_changed_at IS NOT NULL FROM app_private.material_readiness_control WHERE singleton)
       OR pg_temp.qmark(d,'material_shortages') IS DISTINCT FROM pg_temp.bl(7) THEN 'SOURCE_CHANGED_NOT_COMPARABLE'
     ELSE 'UNEXPLAINED_DIFFERENCE' END
    FROM (SELECT pg_temp.sect(pg_temp.baseline_end(),'material_shortages','')->'data' d) x$q$);
-- the dynamic blocks are verified COMPLETELY in one snapshot: the original and the reconstruction of the compact form are equal (P3C, whole document) and both satisfy the blocks' own semantics
PERFORM pg_temp.run('P3G_pipeline',$q$SELECT 'true|true'$q$,
 $q$SELECT pg_temp.aqc_ok(o)::text||'|'||pg_temp.aqc_ok(pg_temp.recon_all(c))::text
    FROM (SELECT pg_temp.sect(pg_temp.baseline_end(),'pipeline','')->'data' o, pg_temp.sect(pg_temp.baseline_end(),'pipeline','{"x-report-encoding":"defaults-v1"}')->'data' c) x$q$);
PERFORM pg_temp.run('P3G_material_shortages',$q$SELECT 'true|true'$q$,
 $q$SELECT pg_temp.mev_ok(o)::text||'|'||pg_temp.mev_ok(pg_temp.recon_all(c))::text
    FROM (SELECT pg_temp.sect(pg_temp.baseline_end(),'material_shortages','')->'data' o, pg_temp.sect(pg_temp.baseline_end(),'material_shortages','{"x-report-encoding":"defaults-v1"}')->'data' c) x$q$);
-- the deployed function without the header (and with unknown or malformed headers) returns EXACTLY what the captured pre-image returns for the same request, run in the same statement
PERFORM pg_temp.run('P3H_pipeline',$q$SELECT 'EQUAL|EQUAL|EQUAL'$q$,
 $q$SELECT CASE WHEN NOT pg_temp.mk_orig() THEN 'NO_PREIMAGE' ELSE (SELECT string_agg(CASE WHEN pg_temp.sect(pg_temp.baseline_end(),'pipeline',h)->'data' = pg_temp.sect(pg_temp.baseline_end(),'pipeline',h,'dff17104-c02a-4bca-95b1-e8ddff46a9b6',true)->'data' THEN 'EQUAL' ELSE 'DIFFERS' END,'|' ORDER BY ord)
    FROM unnest(ARRAY['','{"x-report-encoding":"defaults-v2"}','not json at all']) WITH ORDINALITY t(h,ord)) END$q$);
PERFORM pg_temp.run('P3H_material_shortages',$q$SELECT 'EQUAL|EQUAL|EQUAL'$q$,
 $q$SELECT CASE WHEN NOT pg_temp.mk_orig() THEN 'NO_PREIMAGE' ELSE (SELECT string_agg(CASE WHEN pg_temp.sect(pg_temp.baseline_end(),'material_shortages',h)->'data' = pg_temp.sect(pg_temp.baseline_end(),'material_shortages',h,'dff17104-c02a-4bca-95b1-e8ddff46a9b6',true)->'data' THEN 'EQUAL' ELSE 'DIFFERS' END,'|' ORDER BY ord)
    FROM unnest(ARRAY['','{"x-report-encoding":"defaults-v2"}','not json at all']) WITH ORDINALITY t(h,ord)) END$q$);
-- an unknown or malformed capability header never selects the compact form (both sections)
PERFORM pg_temp.run('P3E',$q$SELECT 'ORIGINAL|ORIGINAL|ORIGINAL|ORIGINAL'$q$,
 $q$SELECT string_agg(CASE WHEN (pg_temp.sect(pg_temp.baseline_end(),s,h)->'data')::text ~ '"(rows_encoding|row_defaults)"' THEN 'ENCODED' ELSE 'ORIGINAL' END,'|' ORDER BY s,h)
    FROM unnest(ARRAY['pipeline','material_shortages']) s, unnest(ARRAY['{"x-report-encoding":"defaults-v2"}','not json at all']) h$q$);

-- ================================ verdict ========================================================================================================================
END $chk$;
CREATE TEMP TABLE verdict ON COMMIT DROP AS
 WITH due AS (SELECT m.id FROM manifest m, ph WHERE ph.i BETWEEN m.from_i AND m.to_i),
 f AS (SELECT
  (SELECT count(*) FROM ph) AS phases,
  (SELECT count(*) FROM exec) AS n_exec,
  (SELECT count(*) FROM due) AS n_due,
  (SELECT coalesce(jsonb_agg(id ORDER BY id),'[]') FROM due WHERE id NOT IN (SELECT id FROM exec)) AS missing,
  (SELECT coalesce(jsonb_agg(DISTINCT id),'[]') FROM exec WHERE id NOT IN (SELECT id FROM due)) AS unexpected,
  (SELECT coalesce(jsonb_agg(id ORDER BY id),'[]') FROM (SELECT id FROM exec GROUP BY id HAVING count(*)>1) z) AS duplicated,
  (SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'expected',left(expected,300),'actual',left(actual,300)) ORDER BY seq),'[]') FROM exec WHERE NOT ok) AS failed)
 SELECT CASE WHEN phases=1 AND n_exec>0 AND n_exec=n_due AND missing='[]' AND unexpected='[]' AND duplicated='[]' AND failed='[]' THEN 'R3_VERIFY_ALL_OK'
        ELSE 'R3_VERIFY_FAILED' END AS verdict, phases, n_exec, n_due, missing, unexpected, duplicated, failed FROM f;
SELECT seq, id, CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END AS result, left(coalesce(actual,'NULL'),160) AS actual FROM exec ORDER BY seq;
-- @@FINAL@@
SELECT (SELECT phase FROM ph) AS phase, v.verdict, v.n_exec AS checks_run, v.n_due AS checks_required, v.missing, v.unexpected, v.duplicated, v.failed,
 (SELECT actual FROM exec WHERE id='B00') AS baseline
FROM verdict v;
ROLLBACK;
