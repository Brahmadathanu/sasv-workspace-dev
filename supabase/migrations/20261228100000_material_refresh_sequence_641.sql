-- Periodic Reporting (#641), P5: one material refresh, in the right order, published as complete generations.
--
-- WHY.  The scheduled refreshes each read the result of another but ran almost in reverse (blockers, then status, then reservations, then the queue).  The stored
-- copies therefore disagreed whenever stock had moved, and the report silently dropped the materials whose copies disagreed.  See
-- docs/executive-intelligence-r2/IND_641_MANAGEMENT_DESIGN_PLAN_20261225.md, sections 2.4 and 10.1.
--
-- WHAT.  app_private.run_material_refresh_v1 runs, in ONE transaction:  priority queue view (concurrently, so readers are not blocked)  ->  RM and PM reservations
-- ->  RM and PM status  ->  queue snapshot  ->  blocker sets (report inputs, so before publication)  ->  readiness assessment  ->  publish the generation
-- ->  execution gates (not a report input; a failure there does not undo the publication).  A run is published only if every step before publication succeeded and
-- the stock content did not change while it ran.  A generation record holds the stock dates, a content digest and a stamp (rows and hash) of every rebuilt set, so a
-- reader can tell whether the sets still belong to the published generation.
--   app_private.material_refresh_tick() runs every minute: it starts a run when the RM/PM stock content has changed and no stock load is running (waiting at most
-- 60 minutes), or when a run has been requested (twice daily, or after an RM issue allocation).  Failures are recorded and retried three times (5, 15, 45 min).
-- No limit on runs per day: a genuine change is always processed.
--   The old separate jobs are DISABLED, not deleted.  public.refresh_after_rm_allocation() now requests a run (served within a minute) instead of running a partial,
-- differently ordered refresh that did not include packing materials and could not finish inside the 8 second request limit.
--
-- SAFETY.  Exact pre-image md5 of every function relied on or replaced; pre-images and cron states captured into app_private.r3_rollback_defs (part 5).
-- Rollback: scripts/ind-canonical-641/p5-refresh-641-rollback.sql.  No report contract changes; the released client is unaffected.
SET LOCAL lock_timeout='15s'; SET LOCAL statement_timeout='5min';

DO $guard$
DECLARE r record; pins constant jsonb:='{
  "public.refresh_after_rm_allocation()":"227173485cc3c34b9285abe7a8b04928",
  "app_private.ei_alerts_reporting_signals(timestamptz)":"e6d5da5f330127a606a4abe811e40dfb",
  "public.refresh_rm_reservation_snapshot_current_month()":"15a48bb42486a97f3184ff5fd05fd848",
  "public.refresh_pm_reservation_snapshot_current_month()":"f89f8911db9bd29a0ed89c7047cef9a5",
  "public.refresh_material_status_snapshots_current_month()":"c20b11aeff00282303f76677b082b348",
  "public.refresh_rm_status_from_reservation_current_month()":"6be51d83e1b08838eed02d2894864c9a",
  "public.refresh_priority_queue_snapshot()":"21fb1706db4004b619dbb6be662b6de3",
  "public.refresh_priority_queue_snapshot_legacy()":"63a3c93f4777709e3e136b150a071ed1",
  "public.refresh_blocker_snapshots_current_month()":"4419500d44fbe4a71c5e626db61d726d",
  "public.refresh_execution_gate_snapshots_current_month(date)":"7760afadb8f3ad9dc0d3f557c1146f99",
  "app_private.refresh_material_readiness_current(text)":"9b8b6d093be26080deef0ad198983393"}'::jsonb;
BEGIN
 CREATE TABLE IF NOT EXISTS app_private.r3_rollback_defs(part int NOT NULL, signature text NOT NULL, definition text NOT NULL, def_md5 text NOT NULL,
   acl text, captured_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(part,signature));
 REVOKE ALL ON app_private.r3_rollback_defs FROM PUBLIC;
 IF EXISTS(SELECT 1 FROM app_private.r3_rollback_defs WHERE part=5) THEN RAISE EXCEPTION 'P5 is already applied'; END IF;
 FOR r IN SELECT key sig, value #>> '{}' pin FROM jsonb_each(pins) LOOP
  IF md5(pg_get_functiondef(r.sig::regprocedure)) IS DISTINCT FROM r.pin THEN
   RAISE EXCEPTION 'P5: pre-image of % is not the pinned production definition', r.sig;
  END IF;
 END LOOP;
 IF NOT EXISTS(SELECT 1 FROM pg_index i WHERE i.indrelid='app_private.mv_production_priority_queue_current_month'::regclass AND i.indisunique AND i.indpred IS NULL)
  THEN RAISE EXCEPTION 'P5: the priority queue view has no unique index, so it cannot be refreshed without blocking readers'; END IF;
 -- only the two definitions that are replaced are stored; the others are only relied on
 INSERT INTO app_private.r3_rollback_defs(part,signature,definition,def_md5,acl)
  SELECT 5,key,pg_get_functiondef(key::regprocedure),value #>> '{}',(SELECT proacl::text FROM pg_proc WHERE oid=key::regprocedure)
  FROM jsonb_each(pins) WHERE key IN ('public.refresh_after_rm_allocation()','app_private.ei_alerts_reporting_signals(timestamptz)');
 INSERT INTO app_private.r3_rollback_defs(part,signature,definition,def_md5)
  SELECT 5,'cron:'||jobname,jsonb_build_object('schedule',schedule,'command',command,'active',active)::text,md5(command) FROM cron.job
  WHERE jobname IN ('refresh_mv_production_priority_queue_current_month_every_4h','refresh_rm_reservation_snapshot_current_month_every_4h',
   'refresh_pm_reservation_snapshot_current_month_every_4h','priority_queue_snapshot_every_4h','refresh_blocker_snapshots_current_month_every_4h',
   'refresh_execution_gate_snapshots_current_month_every_4h','refresh_material_status_snapshots_current_month_every_4h');
 IF (SELECT count(*) FROM app_private.r3_rollback_defs WHERE part=5 AND signature LIKE 'cron:%')<>7 THEN
  RAISE EXCEPTION 'P5: expected the seven separate refresh jobs'; END IF;
END $guard$;

CREATE TABLE app_private.material_refresh_generation(
 generation_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 reason text NOT NULL,
 queue_month date NOT NULL,
 started_at timestamptz NOT NULL,
 published_at timestamptz NOT NULL,
 content_digest text NOT NULL,
 rm_stock_as_of date, rms_stock_as_of date, pm_stock_as_of date,
 loads jsonb NOT NULL DEFAULT '[]'::jsonb,
 readiness_run_id bigint,
 set_stamps jsonb NOT NULL,
 step_ms jsonb NOT NULL,
 gates_outcome text);
CREATE TABLE app_private.material_refresh_event(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, at timestamptz NOT NULL DEFAULT clock_timestamp(),
 event text NOT NULL, generation_id bigint, reason text, detail jsonb);
CREATE INDEX material_refresh_event_at_idx ON app_private.material_refresh_event(at);
-- requests are insert-only so that asking for a run never waits for a run that is in progress
CREATE TABLE app_private.material_refresh_request(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, requested_at timestamptz NOT NULL DEFAULT now(), reason text NOT NULL);
CREATE TABLE app_private.material_refresh_state(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 served_request_id bigint NOT NULL DEFAULT 0,
 change_seen_at timestamptz,
 failed_digest text,
 consecutive_failures int NOT NULL DEFAULT 0,
 next_retry_at timestamptz,
 last_error text);
INSERT INTO app_private.material_refresh_state DEFAULT VALUES;
REVOKE ALL ON app_private.material_refresh_generation,app_private.material_refresh_event,app_private.material_refresh_request,app_private.material_refresh_state FROM PUBLIC;

-- The RM, RM-receiving and PM stock that a run would read: dates, item names and quantities.  Re-loading identical data gives the same digest.
CREATE FUNCTION app_private.material_stock_digest_v1(OUT digest text, OUT rm_as_of date, OUT rms_as_of date, OUT pm_as_of date)
LANGUAGE plpgsql STABLE SET search_path TO 'pg_catalog','pg_temp' AS $f$
BEGIN
 SELECT max(as_of_date) INTO rm_as_of FROM public.tally_rm_stock_snapshot;
 SELECT max(as_of_date) INTO rms_as_of FROM public.tally_rm_rms_stock_snapshot;
 SELECT max(as_of_date) INTO pm_as_of FROM public.tally_plm_stock_snapshot;
 SELECT md5(concat_ws('#',rm_as_of,rms_as_of,pm_as_of,string_agg(k,E'\x1f' ORDER BY k COLLATE "C"))) INTO digest FROM (
   SELECT concat_ws('|','RM',tally_item_name,qty_value) k FROM public.tally_rm_stock_snapshot WHERE as_of_date=rm_as_of
   UNION ALL SELECT concat_ws('|','RMS',to_jsonb(s)-'id'-'inserted_at'-'source_key'-'as_of_date') FROM public.tally_rm_rms_stock_snapshot s WHERE as_of_date=rms_as_of
   UNION ALL SELECT concat_ws('|','PM',tally_item_name,qty_value) FROM public.tally_plm_stock_snapshot WHERE as_of_date=pm_as_of) x;
END $f$;

-- A stock load created within the last hour that has not finished.  Older queued jobs are abandoned and never hold a run back.
CREATE FUNCTION app_private.material_stock_loads_running_v1() RETURNS boolean
LANGUAGE sql STABLE SET search_path TO 'pg_catalog','pg_temp' AS $f$
 SELECT EXISTS(SELECT 1 FROM public.etl_jobs WHERE job_type IN ('PARSE_RM_STOCK_SNAPSHOT','PARSE_RM_RMS_STOCK_SNAPSHOT','PARSE_PLM_STOCK_SNAPSHOT')
   AND status::text IN ('queued','in_progress') AND created_at>now()-interval '60 minutes')
$f$;

-- Rows and an order-independent hash of every rebuilt set for one month.  A reader compares this with the generation's stamp.
CREATE FUNCTION app_private.material_set_stamps_v1(p_month date) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path TO 'pg_catalog','pg_temp' SET TimeZone TO 'UTC' SET DateStyle TO 'ISO, YMD' SET extra_float_digits TO '1' AS $f$
DECLARE t text; s text; out jsonb:='{}'::jsonb;
BEGIN
 FOREACH t IN ARRAY ARRAY['priority_queue_snapshot_current_month','rm_reservation_snapshot_current_month','pm_reservation_snapshot_current_month',
   'rm_status_snapshot_current_month','pm_status_snapshot_current_month','rm_blockers_snapshot_current_month','pm_blockers_snapshot_current_month'] LOOP
  EXECUTE format('SELECT count(*)::text||'':''||coalesce(sum(hashtextextended(x::text,0)::numeric),0)::text FROM public.%I x WHERE x.month_start=$1',t) INTO s USING p_month;
  out:=out||jsonb_build_object(t,s);
 END LOOP;
 RETURN out;
END $f$;

CREATE FUNCTION app_private.run_material_refresh_v1(p_reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp' SET TimeZone TO 'Asia/Kolkata' AS $f$
DECLARE
 t0 timestamptz:=clock_timestamp(); t1 timestamptz; ms jsonb:='{}'::jsonb; mth date:=date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date;
 d0 record; d1 record; rq bigint; rd jsonb; gid bigint; stamps jsonb; loads jsonb; gates text:='OK'; err text; st text; retry_no int;
BEGIN
 IF NOT pg_try_advisory_xact_lock(hashtext('ei_material_refresh_sequence')) THEN RETURN jsonb_build_object('outcome','SKIPPED_IN_PROGRESS'); END IF;
 SELECT coalesce(max(id),0) INTO rq FROM app_private.material_refresh_request;
 d0:=app_private.material_stock_digest_v1();
 BEGIN
  -- wait for a readiness refresh already in flight, and keep others out until this run commits
  PERFORM pg_advisory_xact_lock(hashtext('ei_material_readiness_refresh'));
  t1:=clock_timestamp(); REFRESH MATERIALIZED VIEW CONCURRENTLY app_private.mv_production_priority_queue_current_month;
  ms:=ms||jsonb_build_object('queue_view',(extract(epoch FROM clock_timestamp()-t1)*1000)::int);
  t1:=clock_timestamp(); PERFORM public.refresh_rm_reservation_snapshot_current_month();
  ms:=ms||jsonb_build_object('rm_reservation',(extract(epoch FROM clock_timestamp()-t1)*1000)::int);
  t1:=clock_timestamp(); PERFORM public.refresh_pm_reservation_snapshot_current_month();
  ms:=ms||jsonb_build_object('pm_reservation',(extract(epoch FROM clock_timestamp()-t1)*1000)::int);
  t1:=clock_timestamp(); PERFORM public.refresh_material_status_snapshots_current_month();
  ms:=ms||jsonb_build_object('status',(extract(epoch FROM clock_timestamp()-t1)*1000)::int);
  t1:=clock_timestamp(); PERFORM public.refresh_priority_queue_snapshot();
  ms:=ms||jsonb_build_object('queue_snapshot',(extract(epoch FROM clock_timestamp()-t1)*1000)::int);
  t1:=clock_timestamp(); PERFORM public.refresh_blocker_snapshots_current_month();
  ms:=ms||jsonb_build_object('blockers',(extract(epoch FROM clock_timestamp()-t1)*1000)::int);
  t1:=clock_timestamp(); rd:=app_private.refresh_material_readiness_current('PIPELINE');
  IF rd->>'outcome' IS DISTINCT FROM 'SUCCESS' THEN RAISE EXCEPTION 'readiness step did not succeed: %',coalesce(rd->>'error',rd->>'outcome'); END IF;
  ms:=ms||jsonb_build_object('readiness',(extract(epoch FROM clock_timestamp()-t1)*1000)::int);
  d1:=app_private.material_stock_digest_v1();
  IF d1.digest IS DISTINCT FROM d0.digest THEN RAISE EXCEPTION USING errcode='P0R01', message='stock changed during the run'; END IF;
  stamps:=app_private.material_set_stamps_v1(mth);
  SELECT coalesce(jsonb_agg(jsonb_build_object('job',id,'type',job_type,'finished_at',finished_at) ORDER BY job_type),'[]') INTO loads FROM (
    SELECT DISTINCT ON (job_type) id,job_type,finished_at FROM public.etl_jobs
    WHERE job_type IN ('PARSE_RM_STOCK_SNAPSHOT','PARSE_RM_RMS_STOCK_SNAPSHOT','PARSE_PLM_STOCK_SNAPSHOT') AND status::text='done'
    ORDER BY job_type,finished_at DESC NULLS LAST) j;
  INSERT INTO app_private.material_refresh_generation(reason,queue_month,started_at,published_at,content_digest,rm_stock_as_of,rms_stock_as_of,pm_stock_as_of,
     loads,readiness_run_id,set_stamps,step_ms)
   VALUES(p_reason,mth,t0,clock_timestamp(),d0.digest,d0.rm_as_of,d0.rms_as_of,d0.pm_as_of,loads,(rd->>'run_id')::bigint,stamps,ms)
   RETURNING generation_id INTO gid;
 EXCEPTION WHEN query_canceled OR others THEN
  -- everything the run wrote is rolled back; the previous generation stays published.  The failure is recorded outside the failed work.
  GET STACKED DIAGNOSTICS err=MESSAGE_TEXT, st=RETURNED_SQLSTATE;
  IF st='P0R01' THEN
   INSERT INTO app_private.material_refresh_event(event,reason,detail) VALUES('STOCK_CHANGED_DURING_RUN',p_reason,jsonb_build_object('digest',d0.digest));
   RETURN jsonb_build_object('outcome','STOCK_CHANGED_DURING_RUN');
  END IF;
  UPDATE app_private.material_refresh_state SET
    consecutive_failures=CASE WHEN failed_digest IS NOT DISTINCT FROM d0.digest THEN consecutive_failures+1 ELSE 1 END,
    failed_digest=d0.digest, served_request_id=greatest(served_request_id,rq), last_error=left(err,500)
   RETURNING consecutive_failures INTO retry_no;
  UPDATE app_private.material_refresh_state SET next_retry_at=now()+make_interval(mins=>CASE retry_no WHEN 1 THEN 5 WHEN 2 THEN 15 ELSE 45 END);
  INSERT INTO app_private.material_refresh_event(event,reason,detail) VALUES('FAILED',p_reason,jsonb_build_object('error',left(err,300),'sqlstate',st,'attempt',retry_no,'step_ms',ms));
  RAISE WARNING 'material refresh failed (previous generation kept): %',err;
  RETURN jsonb_build_object('outcome','FAILED','error',left(err,500),'attempt',retry_no);
 END;
 -- execution gates serve other screens, not the report: after publication, and a failure here does not undo it
 BEGIN
  PERFORM public.refresh_execution_gate_snapshots_current_month();
 EXCEPTION WHEN query_canceled OR others THEN
  GET STACKED DIAGNOSTICS err=MESSAGE_TEXT; gates:='FAILED';
  INSERT INTO app_private.material_refresh_event(event,generation_id,reason,detail) VALUES('GATES_FAILED',gid,p_reason,jsonb_build_object('error',left(err,300)));
 END;
 UPDATE app_private.material_refresh_generation SET gates_outcome=gates WHERE generation_id=gid;
 UPDATE app_private.material_refresh_state SET served_request_id=greatest(served_request_id,rq),change_seen_at=NULL,failed_digest=NULL,
   consecutive_failures=0,next_retry_at=NULL,last_error=NULL;
 INSERT INTO app_private.material_refresh_event(event,generation_id,reason,detail)
   VALUES('PUBLISHED',gid,p_reason,jsonb_build_object('step_ms',ms,'total_ms',(extract(epoch FROM clock_timestamp()-t0)*1000)::int,
     'runs_today',(SELECT count(*) FROM app_private.material_refresh_generation WHERE (published_at AT TIME ZONE 'Asia/Kolkata')::date=(now() AT TIME ZONE 'Asia/Kolkata')::date)));
 DELETE FROM app_private.material_refresh_event WHERE at<now()-interval '90 days';
 DELETE FROM app_private.material_refresh_request WHERE requested_at<now()-interval '90 days';
 DELETE FROM app_private.material_refresh_generation WHERE published_at<now()-interval '90 days' AND generation_id<>gid;
 RETURN jsonb_build_object('outcome','PUBLISHED','generation_id',gid,'gates',gates);
END $f$;

CREATE FUNCTION app_private.material_refresh_request_run_v1(p_reason text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp' AS $f$
 -- one unserved request is enough: it is served once, after the run in progress
 INSERT INTO app_private.material_refresh_request(reason)
 SELECT p_reason WHERE NOT EXISTS(SELECT 1 FROM app_private.material_refresh_request r, app_private.material_refresh_state s
   WHERE r.id>s.served_request_id AND r.requested_at>now()-interval '1 second')
$f$;

CREATE FUNCTION app_private.material_refresh_tick() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp' SET TimeZone TO 'Asia/Kolkata' AS $f$
DECLARE s app_private.material_refresh_state; g app_private.material_refresh_generation; d record; mth date:=date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date;
 pending text; changed boolean; failing boolean;
BEGIN
 SELECT * INTO s FROM app_private.material_refresh_state;
 SELECT * INTO g FROM app_private.material_refresh_generation ORDER BY generation_id DESC LIMIT 1;
 SELECT reason INTO pending FROM app_private.material_refresh_request WHERE id>s.served_request_id ORDER BY id DESC LIMIT 1;
 d:=app_private.material_stock_digest_v1();
 changed:=g.generation_id IS NULL OR d.digest IS DISTINCT FROM g.content_digest OR g.queue_month<>mth;
 failing:=s.consecutive_failures>0;
 IF NOT changed AND pending IS NULL AND NOT failing THEN
  IF s.change_seen_at IS NOT NULL THEN UPDATE app_private.material_refresh_state SET change_seen_at=NULL; END IF;
  RETURN jsonb_build_object('outcome','NO_CHANGE');
 END IF;
 IF failing AND pending IS NULL AND d.digest IS NOT DISTINCT FROM s.failed_digest THEN
  IF s.consecutive_failures>3 THEN RETURN jsonb_build_object('outcome','RETRIES_USED_UP'); END IF;
  IF now()<s.next_retry_at THEN RETURN jsonb_build_object('outcome','BACKOFF','next_retry_at',s.next_retry_at); END IF;
 END IF;
 IF app_private.material_stock_loads_running_v1() THEN
  IF s.change_seen_at IS NULL THEN
   UPDATE app_private.material_refresh_state SET change_seen_at=now(); RETURN jsonb_build_object('outcome','WAITING_FOR_LOAD');
  ELSIF s.change_seen_at>now()-interval '60 minutes' THEN RETURN jsonb_build_object('outcome','WAITING_FOR_LOAD');
  END IF;
 END IF;
 RETURN app_private.run_material_refresh_v1(CASE WHEN failing THEN 'RETRY' WHEN g.generation_id IS NULL THEN 'INITIAL'
   WHEN g.queue_month<>mth THEN 'NEW_MONTH' WHEN d.digest IS DISTINCT FROM g.content_digest THEN 'STOCK_CHANGED' ELSE pending END);
END $f$;

REVOKE ALL ON FUNCTION app_private.material_stock_digest_v1(),app_private.material_stock_loads_running_v1(),app_private.material_set_stamps_v1(date),
 app_private.run_material_refresh_v1(text),app_private.material_refresh_request_run_v1(text),app_private.material_refresh_tick() FROM PUBLIC;

-- The RM issue allocation console: same name, same permission.  Now asks for one complete run instead of a partial one.
CREATE OR REPLACE FUNCTION public.refresh_after_rm_allocation()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $f$
begin
  perform app_private.material_refresh_request_run_v1('RM_ALLOCATION');
end;
$f$;

-- The management alerts read "production queue refreshed" from the old job's history; they now also read published generations.
DO $alerts$
DECLARE fn constant regprocedure:='app_private.ei_alerts_reporting_signals(timestamptz)'; d text; a text; n int;
BEGIN
 d:=replace(pg_get_functiondef(fn),E'\r','');
 a:='WHERE jobname=''refresh_mv_production_priority_queue_current_month_every_4h''';
 n:=(length(d)-length(replace(d,a,'')))/length(a);
 IF n<>1 THEN RAISE EXCEPTION 'P5: alerts anchor found % times, expected once',n; END IF;
 d:=replace(d,a,a||E'\n   UNION ALL SELECT ''PRODUCTION'',max(published_at) FROM app_private.material_refresh_generation\n     WHERE published_at>p_closed_bucket-interval ''2 days'' AND published_at<=p_closed_bucket');
 EXECUTE d;
END $alerts$;

DO $cron$
DECLARE r record;
BEGIN
 FOR r IN SELECT jobid FROM cron.job j WHERE EXISTS(SELECT 1 FROM app_private.r3_rollback_defs d WHERE d.part=5 AND d.signature='cron:'||j.jobname) LOOP
  PERFORM cron.alter_job(r.jobid, active:=false);
 END LOOP;
 PERFORM cron.schedule('ei_material_refresh_tick','* * * * *',$c$set statement_timeout='5min'; select app_private.material_refresh_tick();$c$);
 PERFORM cron.schedule('ei_material_refresh_scheduled_0330_IST','0 22 * * *',$c$select app_private.material_refresh_request_run_v1('SCHEDULED');$c$);
 PERFORM cron.schedule('ei_material_refresh_scheduled_1130_IST','0 6 * * *',$c$select app_private.material_refresh_request_run_v1('SCHEDULED');$c$);
END $cron$;
