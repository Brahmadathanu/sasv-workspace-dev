-- Material-assessment readiness (#641, R3 server package, part 1 of 3): content-aware source detection, authoritative refresh progress, bounded event history.
--
-- WHY.  Production evidence (25 Dec 2026): the source fingerprint contained `dependencies`, an md5 of relfilenode and pg_stat insert/update/delete counters of 58
-- tables.  Every ETL wave (about 295 snapshot jobs between 05:50 and 09:19 IST, daily) rewrites those tables, flips the counters although the content is identical,
-- and the 30-minute throttle then holds the assessment stale (STALE_SOURCE_CHANGED) for most of the morning.  The fingerprint itself costs about 2 s per 5-minute tick,
-- 1.6 s of it for the object catalogue.
--
-- WHAT.
--  1. material_readiness_dependency_set_v2(): the same recursive catalogue as before, but computed ONCE per refresh and stored (control.dependency_set), not every tick.
--  2. material_readiness_source_fingerprint_v2(set): content digests instead of counters.
--       * tables the views read as "latest as_of_date" (Tally RM/PM/IND stock, SKU stock) are digested over exactly that slice;
--       * the Tally FG transfer MV (what the views read) and the RM/PM issues snapshot are digested over their content;
--       * run metadata (id, inserted_at, source_key, run_id, source_hash, legacy_*) is excluded for those snapshot tables only: a re-import of identical data changes nothing;
--       * every other dependency table is digested over its full row content;
--       * any table above 200 000 estimated rows that has no declared slice falls back to the old counters, so nothing is ever silently ignored;
--       * view and function definitions are digested over the stored set, so a definition change (or a new dependency) is detected.
--  3. The fingerprint carries the per-table digests, so the control row records WHICH inputs changed (source_changed_detail).
--  4. tick: refresh eligibility uses control.min_refresh_interval_s (default 600 s, was a fixed 1800 s).  Nothing waits for ETL jobs: a queued, running, stuck or failed
--     ETL job cannot hold an assessment back, because only content that the assessment reads can invalidate it.
--  5. status: refresh_in_progress / refresh_running_since (advisory-lock probe), refresh_phase, next_eligible_attempt_at, source_changed_detail, min_refresh_interval_s.
--     Existing keys and the freshness_state vocabulary are unchanged.
--  6. ei_material_readiness_request_refresh_v1: same permission, but it now says what actually happened (QUEUED_FOR_NEXT_MINUTE_TICK, ALREADY_QUEUED, REFRESH_RUNNING,
--     TOO_SOON with next_eligible_attempt_at, ALREADY_CURRENT) and enforces control.manual_min_interval_s (default 300 s, was 60 s).
--  7. app_private.material_readiness_event: meaningful transitions only (change first detected, refresh success/failure, accepted manual request); NOT every tick.
--     Retention 90 days, pruned by the tick.  About 20-60 rows a day, about 200 bytes each: under 1.2 MB at the 90-day bound.
--
-- SAFETY.  Guarded by the exact production pre-image md5 of every replaced function; the pre-images are captured into app_private.r3_rollback_defs in the same
-- transaction, and scripts/ind-canonical-641/r3-readiness-641-rollback.sql restores them exactly.  The first tick after deployment sees a new fingerprint version and
-- performs ONE baseline refresh (reason FINGERPRINT_V2_BASELINE).  No grant, owner, cron schedule or search_path changes.
SET LOCAL lock_timeout='15s'; SET LOCAL statement_timeout='5min';

DO $guard$
DECLARE r record; pins constant jsonb:='{
  "app_private.material_readiness_source_fingerprint()":"6dff5743872c1dfb6dcf5aaab946f035",
  "app_private.material_readiness_tick(boolean)":"585c5e9d72d21109e3ca30baa9f139a9",
  "app_private.refresh_material_readiness_current(text)":"5447bda630edf92bb7c53cceee31ec65",
  "app_private.material_readiness_status_v1()":"9e612ea1e20752b56b08e5fd577d951f",
  "public.ei_material_readiness_request_refresh_v1(text)":"d99ce8bac821a5d2b46c8f525c31d775"}'::jsonb;
BEGIN
 CREATE TABLE IF NOT EXISTS app_private.r3_rollback_defs(part int NOT NULL, signature text NOT NULL, definition text NOT NULL, def_md5 text NOT NULL,
   acl text, captured_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(part,signature));
 REVOKE ALL ON app_private.r3_rollback_defs FROM PUBLIC;
 IF EXISTS(SELECT 1 FROM app_private.r3_rollback_defs WHERE part=1) THEN
  RAISE NOTICE 'R3 part 1 already applied'; RETURN;
 END IF;
 FOR r IN SELECT key sig, value #>> '{}' pin FROM jsonb_each(pins) LOOP
  IF md5(pg_get_functiondef(r.sig::regprocedure)) IS DISTINCT FROM r.pin THEN
   RAISE EXCEPTION 'R3 part 1: pre-image of % is not the pinned production definition', r.sig;
  END IF;
 END LOOP;
 INSERT INTO app_private.r3_rollback_defs(part,signature,definition,def_md5,acl)
  SELECT 1,key,pg_get_functiondef(key::regprocedure),value #>> '{}',(SELECT proacl::text FROM pg_proc WHERE oid=key::regprocedure) FROM jsonb_each(pins);
END $guard$;

-- ---- control columns and the bounded event history -------------------------------------------------------------------------------------------------------------
ALTER TABLE app_private.material_readiness_control
 ADD COLUMN IF NOT EXISTS dependency_set jsonb,
 ADD COLUMN IF NOT EXISTS source_changed_detail jsonb,
 ADD COLUMN IF NOT EXISTS min_refresh_interval_s integer NOT NULL DEFAULT 600,
 ADD COLUMN IF NOT EXISTS manual_min_interval_s integer NOT NULL DEFAULT 300;
DO $c$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conname='material_readiness_control_intervals_chk') THEN
  ALTER TABLE app_private.material_readiness_control ADD CONSTRAINT material_readiness_control_intervals_chk
   CHECK (min_refresh_interval_s BETWEEN 60 AND 3600 AND manual_min_interval_s BETWEEN 60 AND 3600);
 END IF;
END $c$;
CREATE TABLE IF NOT EXISTS app_private.material_readiness_event(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(), event text NOT NULL,
 reason text, outcome text, duration_ms integer, detail jsonb);
CREATE INDEX IF NOT EXISTS material_readiness_event_at_idx ON app_private.material_readiness_event(at);
REVOKE ALL ON app_private.material_readiness_event FROM PUBLIC;

-- ---- dependency set (stored, rebuilt at every refresh) ----------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_private.material_readiness_dependency_set_v2() RETURNS jsonb
LANGUAGE sql STABLE SET search_path TO 'pg_catalog' AS $f$
 SELECT jsonb_build_object('version',2,
  'tables',coalesce(jsonb_agg(jsonb_build_object('oid',oid::bigint,'name',name) ORDER BY name) FILTER (WHERE kind='table'),'[]'::jsonb),
  'views',coalesce(jsonb_agg(jsonb_build_object('oid',oid::bigint,'name',name) ORDER BY name) FILTER (WHERE kind='view'),'[]'::jsonb),
  'functions',coalesce(jsonb_agg(jsonb_build_object('oid',oid::bigint,'name',name) ORDER BY name,oid) FILTER (WHERE kind='function'),'[]'::jsonb))
 FROM app_private.material_readiness_dependency_catalog()
 WHERE name NOT IN ('public.external_reviewer_access_subject','public.user_permissions_canonical') -- permission tables: not material evidence (as before)
$f$;

-- ---- content digest of one table (named slice, metadata excluded for snapshot tables) -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_private.material_readiness_table_digest_v2(p_oid oid, p_name text) RETURNS text
LANGUAGE plpgsql STABLE SET search_path TO 'pg_catalog' AS $f$
DECLARE rel regclass; excl text[]:=NULL; w text:=''; est bigint; h text; expr text:='t::text';
BEGIN
 -- a dropped or replaced table is a change (the stored set is re-resolved by the refresh it triggers); never an error that would stop the tick
 IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=p_oid) THEN RETURN 'MISSING'; END IF;
 rel:=p_oid::regclass;
 CASE p_name
  WHEN 'public.tally_rm_stock_snapshot','public.tally_plm_stock_snapshot' THEN
   excl:=ARRAY['id','inserted_at','source_key']; w:=format('WHERE t.as_of_date=(SELECT max(as_of_date) FROM %s)',rel);
  WHEN 'public.tally_ind_stock_snapshot' THEN
   excl:=ARRAY['id','inserted_at','source_key','run_id','source_hash','legacy_origin','legacy_id']; w:=format('WHERE t.as_of_date=(SELECT max(as_of_date) FROM %s)',rel);
  WHEN 'public.sku_stock_snapshot' THEN
   w:=format('WHERE t.as_of_date=(SELECT max(as_of_date) FROM %s WHERE as_of_date<=current_date)',rel);
  WHEN 'public.tally_rm_pm_issues_snapshot','app_private.mv_tally_fg_transfer_snapshot_latest' THEN
   excl:=ARRAY['id','inserted_at','source_key'];
  WHEN 'public.tally_fg_transfer_snapshot' THEN
   RETURN 'DERIVED_SEE_MV'; -- the views read app_private.mv_tally_fg_transfer_snapshot_latest, which is digested instead
  ELSE
   SELECT reltuples::bigint INTO est FROM pg_class WHERE oid=p_oid;
   IF est>200000 THEN -- an undeclared large table: counters, never ignored
    SELECT 'COUNTERS:'||c.relfilenode||':'||coalesce(s.n_tup_ins,0)||'/'||coalesce(s.n_tup_upd,0)||'/'||coalesce(s.n_tup_del,0) INTO h
      FROM pg_class c LEFT JOIN pg_stat_user_tables s ON s.relid=c.oid WHERE c.oid=p_oid;
    RETURN h;
   END IF;
 END CASE;
 IF excl IS NOT NULL THEN -- the row text of every column except the run metadata (measured 3.2x cheaper than a jsonb conversion on the 47 000-row issues snapshot, same content)
  SELECT 'ROW('||string_agg(format('t.%I',attname),',' ORDER BY attnum)||')::text' INTO expr FROM pg_attribute
   WHERE attrelid=p_oid AND attnum>0 AND NOT attisdropped AND attname<>ALL(excl);
 END IF;
 EXECUTE format('SELECT md5(coalesce(string_agg(h,%L ORDER BY h),%L)) FROM (SELECT md5(%s) h FROM %s t %s) x','','',expr,rel,w) INTO h;
 RETURN h;
END $f$;

CREATE OR REPLACE FUNCTION app_private.material_readiness_source_fingerprint_v2(p_set jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path TO 'pg_catalog' SET "TimeZone" TO 'Asia/Kolkata' AS $f$
DECLARE tabs jsonb; defs text; master text; snaps jsonb;
BEGIN
 SELECT coalesce(jsonb_object_agg(x->>'name',app_private.material_readiness_table_digest_v2((x->>'oid')::oid,x->>'name')),'{}'::jsonb) INTO tabs
   FROM jsonb_array_elements(coalesce(p_set->'tables','[]'::jsonb)) x;
 SELECT coalesce(jsonb_object_agg(key,value),'{}'::jsonb) INTO snaps FROM jsonb_each(tabs)
   WHERE key IN ('public.tally_rm_stock_snapshot','public.tally_plm_stock_snapshot','public.tally_ind_stock_snapshot','public.sku_stock_snapshot',
                 'public.tally_rm_pm_issues_snapshot','app_private.mv_tally_fg_transfer_snapshot_latest');
 SELECT md5(coalesce(string_agg(key||':'||(value #>> '{}'),';' ORDER BY key),'')) INTO master FROM jsonb_each(tabs)
   WHERE key NOT IN (SELECT jsonb_object_keys(snaps));
 SELECT md5(coalesce(string_agg(n||':'||d,';' ORDER BY n),'')) INTO defs FROM (
   SELECT (x->>'name')||'#'||(x->>'oid') n, coalesce(
     (SELECT md5(string_agg(rw.ev_action::text,'|' ORDER BY rw.rulename)) FROM pg_rewrite rw WHERE rw.ev_class=(x->>'oid')::oid),'MISSING') d
   FROM jsonb_array_elements(coalesce(p_set->'views','[]'::jsonb)) x
   UNION ALL
   SELECT (x->>'name')||'#'||(x->>'oid'), coalesce((SELECT md5(p.prosrc||coalesce(p.proconfig::text,'')) FROM pg_proc p WHERE p.oid=(x->>'oid')::oid),'MISSING')
   FROM jsonb_array_elements(coalesce(p_set->'functions','[]'::jsonb)) x) z;
 RETURN jsonb_build_object('version',2,
  'assessment_date',(now() AT TIME ZONE 'Asia/Kolkata')::date,
  'pipeline',(SELECT md5(coalesce(string_agg(product_id||'|'||batch_number||'|'||primary_state,';' ORDER BY product_id,batch_number),''))
              FROM public.v_batch_canonical_in_process_keyed WHERE primary_state<>'TRANSFERRED_ONLY'),
  'stock',(SELECT md5(format('%s|%s|%s',count(*),coalesce(sum(qty_value),0),coalesce(sum(avg_rate_value),0))) FROM public.v_stock_current_by_item),
  'stock_items',(SELECT md5(coalesce(string_agg(coalesce(source_kind,'')||'|'||coalesce(inv_stock_item_id::text,'')||'|'||coalesce(code,'')||'|'||coalesce(qty_value::text,'')||'|'||coalesce(avg_rate_value::text,''),';' ORDER BY source_kind,inv_stock_item_id,code),'')) FROM public.v_stock_current_by_item),
  'definitions',defs,'master',master,'snapshots',snaps);
END $f$;

-- same name and signature as before, now on the stored set: used by the tick (cheap) and by anything that read the old function
CREATE OR REPLACE FUNCTION app_private.material_readiness_source_fingerprint() RETURNS jsonb
LANGUAGE sql STABLE SET search_path TO 'pg_catalog' SET "TimeZone" TO 'Asia/Kolkata' AS $f$
 SELECT app_private.material_readiness_source_fingerprint_v2(coalesce((SELECT dependency_set FROM app_private.material_readiness_control WHERE singleton),
   app_private.material_readiness_dependency_set_v2()))
$f$;

-- which inputs differ between two fingerprints (for the control row and the event history)
CREATE OR REPLACE FUNCTION app_private.material_readiness_fingerprint_diff(a jsonb, b jsonb) RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path TO 'pg_catalog' AS $f$
 SELECT coalesce(array_agg(k ORDER BY k),ARRAY[]::text[]) FROM (
  SELECT key k FROM jsonb_each(coalesce(b,'{}'::jsonb)) e WHERE key<>'snapshots' AND e.value IS DISTINCT FROM coalesce(a,'{}'::jsonb)->key
  UNION ALL
  SELECT 'snapshots.'||key FROM jsonb_each(coalesce(b->'snapshots','{}'::jsonb)) e WHERE e.value IS DISTINCT FROM coalesce(a->'snapshots','{}'::jsonb)->key
  UNION ALL
  SELECT 'snapshots.'||key FROM jsonb_each(coalesce(a->'snapshots','{}'::jsonb)) e WHERE NOT (coalesce(b->'snapshots','{}'::jsonb) ? key)) z
$f$;

-- ---- refresh: stores the dependency set, records meaningful events ---------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_private.refresh_material_readiness_current(p_reason text DEFAULT 'MANUAL'::text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'pg_temp' SET "TimeZone" TO 'Asia/Kolkata' AS $f$
DECLARE t0 timestamptz:=clock_timestamp(); fp jsonb; dset jsonb; rid bigint; pipe bigint; ev bigint; bad bigint; mism bigint; claims bigint;
 up jsonb:='{}'::jsonb; ms integer; rmd date; pmd date; dist_rm int; dist_pm int;
BEGIN
 IF NOT pg_try_advisory_xact_lock(hashtext('ei_material_readiness_refresh')) THEN
  RETURN jsonb_build_object('outcome','SKIPPED_REFRESH_IN_PROGRESS');
 END IF;
 BEGIN
  dset:=app_private.material_readiness_dependency_set_v2();
  fp:=app_private.material_readiness_source_fingerprint_v2(dset);
  SELECT run_id+1 INTO rid FROM app_private.material_readiness_control WHERE singleton;
  DELETE FROM app_private.material_readiness_current;
  INSERT INTO app_private.material_readiness_current(product_id,batch_number,primary_state,rm_planning_status,pm_planning_status,
   rm_evidence_status,pm_evidence_status,mandatory_bom_lines,recorded_bom_outstanding_lines,rm_issue_review_lines,
   outstanding_book_deficit_lines,unresolved_outstanding_lines,pm_mandatory_lines,pm_book_evidence_gaps,pm_gross_book_deficit_lines,
   pm_gross_population_contention_lines,pm_approx_groups,pm_issue_unit_gaps,intermediate_storage,packing_observed,
   rm_book_as_of,pm_book_as_of,confirmed_physical_shortage,confirmed_work_stoppage,run_id)
  SELECT product_id,batch_number,primary_state,rm_planning_status,pm_planning_status,rm_evidence_status,pm_evidence_status,
   mandatory_bom_lines,recorded_bom_outstanding_lines,rm_issue_review_lines,outstanding_book_deficit_lines,unresolved_outstanding_lines,
   pm_mandatory_lines,pm_book_evidence_gaps,pm_gross_book_deficit_lines,pm_gross_population_contention_lines,pm_approx_groups,
   pm_issue_unit_gaps,intermediate_storage,packing_observed,rm_book_as_of,pm_book_as_of,confirmed_physical_shortage,confirmed_work_stoppage,rid
  FROM periodic_private.v_independent_stage_material_evidence;
  SELECT count(*) INTO pipe FROM public.v_batch_canonical_in_process_keyed WHERE primary_state<>'TRANSFERRED_ONLY';
  SELECT count(*) INTO ev FROM app_private.material_readiness_current;
  SELECT count(*) INTO bad FROM app_private.material_readiness_current
   WHERE nullif(btrim(batch_number),'') IS NULL OR primary_state IS NULL OR rm_planning_status IS NULL OR pm_planning_status IS NULL;
  SELECT count(*) INTO mism FROM ((SELECT product_id,batch_number,primary_state FROM public.v_batch_canonical_in_process_keyed WHERE primary_state<>'TRANSFERRED_ONLY'
    EXCEPT ALL SELECT product_id,batch_number,primary_state FROM app_private.material_readiness_current)
   UNION ALL (SELECT product_id,batch_number,primary_state FROM app_private.material_readiness_current
    EXCEPT ALL SELECT product_id,batch_number,primary_state FROM public.v_batch_canonical_in_process_keyed WHERE primary_state<>'TRANSFERRED_ONLY')) m;
  SELECT count(*) INTO claims FROM app_private.material_readiness_current WHERE confirmed_physical_shortage IS NOT NULL OR confirmed_work_stoppage IS NOT NULL;
  IF pipe=0 OR pipe<>ev OR bad<>0 OR mism<>0 OR claims<>0 THEN
   RAISE EXCEPTION 'MATERIAL_READINESS_RECONCILIATION_FAILED pipeline=% evidence=% invalid=% mismatched=% unsupported_claims=%',pipe,ev,bad,mism,claims;
  END IF;
  SELECT count(DISTINCT rm_book_as_of),count(DISTINCT pm_book_as_of),min(rm_book_as_of),min(pm_book_as_of) INTO dist_rm,dist_pm,rmd,pmd FROM app_private.material_readiness_current;
  IF to_regclass('cron.job_run_details') IS NOT NULL THEN
   EXECUTE $q$SELECT coalesce(jsonb_object_agg(jobid::text,jsonb_build_object('status',status,'ended_at',end_time)),'{}')
    FROM (SELECT DISTINCT ON (jobid) jobid,status,end_time FROM cron.job_run_details WHERE jobid IN (8,9,23,24,25,27,36,37,38,39,44) ORDER BY jobid,start_time DESC) x$q$ INTO up;
  END IF;
  ms:=(extract(epoch FROM clock_timestamp()-t0)*1000)::int;
  UPDATE app_private.material_readiness_control SET run_id=rid,last_attempt_at=now(),last_attempt_outcome='SUCCESS',last_attempt_reason=p_reason,
   last_error=NULL,last_duration_ms=ms,consecutive_failures=0,last_success_at=now(),last_success_reason=p_reason,last_success_duration_ms=ms,
   calculated_at=now(),assessment_date=(now() AT TIME ZONE 'Asia/Kolkata')::date,
   rm_book_as_of=CASE WHEN dist_rm=1 THEN rmd END,pm_book_as_of=CASE WHEN dist_pm=1 THEN pmd END,
   active_batches=pipe,evidence_rows=ev,reconciled=true,source_fingerprint=fp,dependency_set=dset,source_changed_at=NULL,source_changed_fingerprint=NULL,
   source_changed_detail=NULL,upstream=up
  WHERE singleton;
  INSERT INTO app_private.material_readiness_event(event,reason,outcome,duration_ms,detail)
   VALUES('REFRESH',p_reason,'SUCCESS',ms,jsonb_build_object('run_id',rid,'rows',ev));
  RETURN jsonb_build_object('outcome','SUCCESS','run_id',rid,'rows',ev,'duration_ms',ms);
 EXCEPTION WHEN OTHERS THEN
  ms:=(extract(epoch FROM clock_timestamp()-t0)*1000)::int;
  UPDATE app_private.material_readiness_control SET last_attempt_at=now(),last_attempt_outcome='FAILED',last_attempt_reason=p_reason,
   last_error=left(SQLERRM,500),last_duration_ms=ms,consecutive_failures=consecutive_failures+1 WHERE singleton;
  INSERT INTO app_private.material_readiness_event(event,reason,outcome,duration_ms,detail)
   VALUES('REFRESH',p_reason,'FAILED',ms,jsonb_build_object('error',left(SQLERRM,300)));
  RAISE WARNING 'material readiness refresh failed (previous assessment preserved): %',SQLERRM;
  RETURN jsonb_build_object('outcome','FAILED','error',left(SQLERRM,500),'duration_ms',ms);
 END;
END $f$;

-- ---- tick -----------------------------------------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_private.material_readiness_tick(p_check_sources boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'pg_temp' SET "TimeZone" TO 'Asia/Kolkata' AS $f$
DECLARE c app_private.material_readiness_control; fp jsonb; changed text[]; first_detect boolean; next_at timestamptz;
BEGIN
 SELECT * INTO c FROM app_private.material_readiness_control WHERE singleton;
 IF c.refresh_requested_at IS NOT NULL AND (c.last_attempt_at IS NULL OR c.refresh_requested_at>c.last_attempt_at) THEN
  RETURN app_private.refresh_material_readiness_current('MANUAL_REQUEST');
 END IF;
 IF c.last_success_at IS NULL THEN RETURN app_private.refresh_material_readiness_current('INITIAL'); END IF;
 IF c.last_attempt_outcome='FAILED' AND now()-c.last_attempt_at>interval '15 minutes' THEN
  RETURN app_private.refresh_material_readiness_current('RETRY_AFTER_FAILURE');
 END IF;
 IF NOT p_check_sources THEN RETURN jsonb_build_object('outcome','IDLE'); END IF;
 -- one baseline refresh when moving from the counter-based fingerprint (no version key) to the content-aware one
 IF c.source_fingerprint->>'version' IS DISTINCT FROM '2' OR c.dependency_set IS NULL THEN
  RETURN app_private.refresh_material_readiness_current('FINGERPRINT_V2_BASELINE');
 END IF;
 BEGIN
  fp:=app_private.material_readiness_source_fingerprint_v2(c.dependency_set);
 EXCEPTION WHEN OTHERS THEN -- the stored set can no longer be read: that is itself a change, never a silent failure of the check
  fp:=jsonb_build_object('version',2,'unreadable',left(SQLERRM,200));
 END;
 IF fp IS DISTINCT FROM c.source_fingerprint THEN
  changed:=app_private.material_readiness_fingerprint_diff(c.source_fingerprint,fp);
  first_detect:=c.source_changed_at IS NULL;
  UPDATE app_private.material_readiness_control SET source_changed_fingerprint=fp,source_changed_at=coalesce(source_changed_at,now()),
   source_changed_detail=jsonb_build_object('changed_inputs',to_jsonb(changed),'detected_at',coalesce(source_changed_at,now()),'checked_at',now()) WHERE singleton;
  IF first_detect THEN
   INSERT INTO app_private.material_readiness_event(event,reason,detail) VALUES('SOURCE_CHANGED_DETECTED','CONTENT',jsonb_build_object('changed_inputs',to_jsonb(changed)));
  END IF;
  next_at:=c.last_attempt_at+make_interval(secs=>c.min_refresh_interval_s);
  IF now()>=next_at THEN RETURN app_private.refresh_material_readiness_current('SOURCE_CHANGED'); END IF;
  RETURN jsonb_build_object('outcome','SOURCE_CHANGED_THROTTLED','next_eligible_attempt_at',next_at);
 END IF;
 UPDATE app_private.material_readiness_control SET source_changed_fingerprint=NULL,source_changed_at=NULL,source_changed_detail=NULL WHERE singleton AND source_changed_at IS NOT NULL;
 -- bounded history: prune once something is older than the 90-day window
 IF EXISTS(SELECT 1 FROM app_private.material_readiness_event WHERE at<now()-interval '90 days' LIMIT 1) THEN
  DELETE FROM app_private.material_readiness_event WHERE at<now()-interval '90 days';
 END IF;
 RETURN jsonb_build_object('outcome','NO_CHANGE');
END $f$;

-- ---- status (existing keys kept; progress and eligibility added) ----------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_private.material_readiness_status_v1() RETURNS jsonb
LANGUAGE sql STABLE SET search_path TO 'pg_catalog' SET "TimeZone" TO 'Asia/Kolkata' AS $f$
 SELECT jsonb_build_object('contract',c.contract,
  'freshness_state',s.state,'evidence_current',s.state='CURRENT','run_id',c.run_id,
  'calculated_at',c.calculated_at,'age_seconds',CASE WHEN c.calculated_at IS NOT NULL THEN extract(epoch FROM now()-c.calculated_at)::int END,
  'assessment_date',c.assessment_date,'rm_book_as_of',c.rm_book_as_of,'pm_book_as_of',c.pm_book_as_of,
  'active_batches',c.active_batches,'evidence_rows',c.evidence_rows,'reconciled',c.reconciled,
  'last_attempt_at',c.last_attempt_at,'last_attempt_outcome',c.last_attempt_outcome,'last_attempt_reason',c.last_attempt_reason,
  'last_error',c.last_error,'consecutive_failures',c.consecutive_failures,'last_success_at',c.last_success_at,
  'last_success_duration_ms',c.last_success_duration_ms,'source_fingerprint',c.source_fingerprint,'source_changed_at',c.source_changed_at,
  'upstream',c.upstream,'refresh_requested_at',c.refresh_requested_at,'stale_after_hours',26,'operational_health',h.j,
  'refresh_in_progress',l.running,'refresh_running_since',l.since,
  'refresh_phase',CASE WHEN l.running THEN 'RUNNING'
     WHEN c.refresh_requested_at IS NOT NULL AND (c.last_attempt_at IS NULL OR c.refresh_requested_at>c.last_attempt_at) THEN 'QUEUED'
     WHEN c.source_changed_at IS NOT NULL AND now()<c.last_attempt_at+make_interval(secs=>c.min_refresh_interval_s) THEN 'WAITING_FOR_ELIGIBILITY'
     WHEN c.source_changed_at IS NOT NULL OR s.state IN ('STALE_DATE','NOT_ESTABLISHED') THEN 'DUE_AT_NEXT_TICK'
     ELSE 'IDLE' END,
  'next_eligible_attempt_at',CASE WHEN c.source_changed_at IS NOT NULL OR c.last_attempt_outcome='FAILED' THEN
     greatest(now(),c.last_attempt_at+CASE WHEN c.last_attempt_outcome='FAILED' THEN interval '15 minutes' ELSE make_interval(secs=>c.min_refresh_interval_s) END) END,
  'min_refresh_interval_s',c.min_refresh_interval_s,'manual_min_interval_s',c.manual_min_interval_s,'source_changed_detail',c.source_changed_detail)
 FROM app_private.material_readiness_control c
 CROSS JOIN LATERAL (SELECT app_private.periodic_operational_health() j OFFSET 0) h
 CROSS JOIN LATERAL (SELECT EXISTS(SELECT 1 FROM pg_locks k WHERE k.locktype='advisory' AND k.granted AND k.objsubid=1
     AND k.classid=(((hashtext('ei_material_readiness_refresh')::bigint)>>32)&4294967295)::oid
     AND k.objid=((hashtext('ei_material_readiness_refresh')::bigint)&4294967295)::oid) running,
   (SELECT min(a.xact_start) FROM pg_locks k JOIN pg_stat_activity a ON a.pid=k.pid WHERE k.locktype='advisory' AND k.granted AND k.objsubid=1
     AND k.classid=(((hashtext('ei_material_readiness_refresh')::bigint)>>32)&4294967295)::oid
     AND k.objid=((hashtext('ei_material_readiness_refresh')::bigint)&4294967295)::oid) since OFFSET 0) l
 CROSS JOIN LATERAL (SELECT CASE
  WHEN c.last_success_at IS NULL THEN 'NOT_ESTABLISHED'
  WHEN c.last_attempt_outcome='FAILED' THEN 'STALE_REFRESH_FAILED'
  WHEN c.assessment_date IS DISTINCT FROM (now() AT TIME ZONE 'Asia/Kolkata')::date THEN 'STALE_DATE'
  WHEN now()-c.last_success_at>interval '26 hours' THEN 'STALE_AGE'
  WHEN c.source_changed_at IS NOT NULL THEN 'STALE_SOURCE_CHANGED'
  WHEN h.j->>'tick_ok' IS DISTINCT FROM 'true' OR h.j->>'refresh_result_ok' IS DISTINCT FROM 'true' THEN 'STALE_AGE'
  ELSE 'CURRENT' END state) s
$f$;

-- ---- explicit refresh request: honest outcome, permission, concurrency and rate limit ------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ei_material_readiness_request_refresh_v1(p_reason text DEFAULT NULL::text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'pg_temp' AS $f$
DECLARE c app_private.material_readiness_control; st jsonb; state text; next_at timestamptz;
BEGIN
 IF auth.uid() IS NULL OR NOT (public.app_has_permission('module:production-execution-queue','edit')
    OR public.app_has_permission('module:mrp-material-board','edit')) THEN RAISE insufficient_privilege; END IF;
 SELECT * INTO c FROM app_private.material_readiness_control WHERE singleton FOR UPDATE; -- serialises concurrent requests
 st:=app_private.material_readiness_status_v1();
 next_at:=c.last_attempt_at+make_interval(secs=>c.manual_min_interval_s);
 state:=CASE
  WHEN (st->>'refresh_in_progress')::boolean THEN 'REFRESH_RUNNING'
  WHEN c.refresh_requested_at IS NOT NULL AND (c.last_attempt_at IS NULL OR c.refresh_requested_at>c.last_attempt_at) THEN 'ALREADY_QUEUED'
  WHEN st->>'freshness_state'='CURRENT' THEN 'ALREADY_CURRENT'
  WHEN c.last_attempt_at IS NOT NULL AND now()<next_at THEN 'TOO_SOON'
  ELSE 'QUEUED_FOR_NEXT_MINUTE_TICK' END;
 IF state='QUEUED_FOR_NEXT_MINUTE_TICK' THEN
  UPDATE app_private.material_readiness_control SET refresh_requested_at=now(),refresh_requested_by=auth.uid(),refresh_request_reason=left(p_reason,200) WHERE singleton;
  INSERT INTO app_private.material_readiness_event(event,reason,detail) VALUES('MANUAL_REQUEST',left(p_reason,200),jsonb_build_object('by',auth.uid()));
  st:=app_private.material_readiness_status_v1();
 END IF;
 RETURN st||jsonb_build_object('request_state',state)||CASE WHEN state='TOO_SOON' THEN jsonb_build_object('request_next_eligible_at',next_at) ELSE '{}'::jsonb END;
END $f$;

-- ---- verification of the applied state (aborts the transaction on any mismatch) --------------------------------------------------------------------------------
DO $post$
DECLARE s jsonb;
BEGIN
 IF (SELECT count(*) FROM app_private.r3_rollback_defs WHERE part=1)<>5 THEN RAISE EXCEPTION 'R3 part 1: pre-image capture incomplete'; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc WHERE oid IN ('app_private.material_readiness_tick(boolean)'::regprocedure,'app_private.refresh_material_readiness_current(text)'::regprocedure,
   'public.ei_material_readiness_request_refresh_v1(text)'::regprocedure) AND NOT prosecdef) THEN RAISE EXCEPTION 'R3 part 1: SECURITY DEFINER lost'; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc WHERE oid='public.ei_material_readiness_request_refresh_v1(text)'::regprocedure AND proacl::text NOT LIKE '%authenticated=X/postgres%') THEN
  RAISE EXCEPTION 'R3 part 1: request_refresh ACL changed'; END IF;
 s:=app_private.material_readiness_status_v1();
 IF NOT (s ? 'refresh_in_progress' AND s ? 'next_eligible_attempt_at' AND s ? 'refresh_phase' AND s ? 'freshness_state' AND s ? 'operational_health') THEN
  RAISE EXCEPTION 'R3 part 1: status keys missing'; END IF;
 IF (s->>'refresh_in_progress')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'R3 part 1: refresh unexpectedly running during apply'; END IF;
END $post$;
