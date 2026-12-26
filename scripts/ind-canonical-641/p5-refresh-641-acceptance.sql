-- P5 (#641) acceptance.  Disposable database only: fixture + migration already loaded by the runner.  Every check raises on failure.
\set ON_ERROR_STOP 1
CREATE FUNCTION pg_temp.ok(c boolean, m text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF c IS NOT TRUE THEN RAISE EXCEPTION 'P5 FAIL: %',m; END IF; RAISE NOTICE 'ok %',m; END $$;
CREATE FUNCTION pg_temp.gen() RETURNS bigint LANGUAGE sql AS $$ SELECT coalesce(max(generation_id),0) FROM app_private.material_refresh_generation $$;
CREATE FUNCTION pg_temp.tick() RETURNS text LANGUAGE sql AS $$ SELECT app_private.material_refresh_tick()->>'outcome' $$;

SELECT pg_temp.ok((SELECT count(*) FROM cron.job WHERE active AND jobname LIKE 'ei_material_refresh%')=3,'three new jobs scheduled');
SELECT pg_temp.ok((SELECT count(*) FROM cron.job WHERE NOT active)=7,'seven old jobs disabled, not deleted');
SELECT pg_temp.ok((SELECT prosecdef FROM pg_proc WHERE oid='public.refresh_after_rm_allocation()'::regprocedure),'manual path queues with definer rights');
SELECT pg_temp.ok(has_function_privilege('authenticated','public.refresh_after_rm_allocation()','execute') AND NOT has_function_privilege('authenticated','app_private.run_material_refresh_v1(text)','execute')
  AND NOT has_function_privilege('authenticated','app_private.material_refresh_tick()','execute'),'permissions: signed-in may request, not run');

-- 7: first run publishes one generation; every set is stamped
SELECT pg_temp.ok(pg_temp.tick()='PUBLISHED','initial run publishes');
SELECT pg_temp.ok((SELECT count(*) FROM jsonb_object_keys((SELECT set_stamps FROM app_private.material_refresh_generation)))=7,'seven sets stamped');
SELECT pg_temp.ok((SELECT set_stamps=app_private.material_set_stamps_v1(queue_month) FROM app_private.material_refresh_generation),'stamps match the sets');
SET TimeZone='Pacific/Auckland'; SET DateStyle='German';
SELECT pg_temp.ok((SELECT set_stamps=app_private.material_set_stamps_v1(queue_month) FROM app_private.material_refresh_generation),'stamps independent of the reader session settings');
RESET TimeZone; RESET DateStyle;
SELECT pg_temp.ok((SELECT area='PRODUCTION' AND source_transition_at IS NOT NULL FROM app_private.ei_alerts_reporting_signals(now()+interval '1 second')),'alerts see the published generation');
SELECT pg_temp.ok((SELECT count(*) FROM public.fixture_gates)=1,'gates rebuilt after publication');

-- 8/10: nothing changed, identical reload
SELECT pg_temp.ok(pg_temp.tick()='NO_CHANGE','unchanged source starts no run');
INSERT INTO public.tally_rm_stock_snapshot(as_of_date,tally_item_name,qty_value,source_key) SELECT as_of_date,tally_item_name,qty_value,'reload' FROM public.tally_rm_stock_snapshot WHERE tally_item_name='RM Alpha';
DELETE FROM public.tally_rm_stock_snapshot WHERE tally_item_name='RM Alpha' AND source_key IS NULL;
SELECT pg_temp.ok(pg_temp.tick()='NO_CHANGE','identical reload starts no run');

-- one class only, and a late / still running load
UPDATE public.tally_plm_stock_snapshot SET qty_value=90;
INSERT INTO public.etl_jobs(job_type,status) VALUES('PARSE_RM_STOCK_SNAPSHOT','queued');
SELECT pg_temp.ok(pg_temp.tick()='WAITING_FOR_LOAD','waits while a load is running');
UPDATE app_private.material_refresh_state SET change_seen_at=now()-interval '61 minutes';
SELECT pg_temp.ok(pg_temp.tick()='PUBLISHED','publishes after waiting');
SELECT pg_temp.ok(pg_temp.gen()=2,'runs after 60 minutes with one class loaded');
SELECT pg_temp.ok(pg_temp.tick()='NO_CHANGE','settled');
UPDATE public.tally_rm_stock_snapshot SET qty_value=qty_value+1;
UPDATE public.etl_jobs SET created_at=now()-interval '2 hours' WHERE status='queued';
SELECT pg_temp.ok(pg_temp.tick()='PUBLISHED','publishes the late load');
SELECT pg_temp.ok(pg_temp.gen()=3,'late load arrives: runs again; an abandoned queued job does not hold it');
-- a failed load leaves the last good stock and date
INSERT INTO public.etl_jobs(job_type,status,finished_at) VALUES('PARSE_PLM_STOCK_SNAPSHOT','error',now());
SELECT pg_temp.ok(pg_temp.tick()='NO_CHANGE','failed load is never treated as new stock');

-- more than five runs in a day are still processed
DO $$ BEGIN FOR i IN 1..4 LOOP UPDATE public.tally_plm_stock_snapshot SET qty_value=qty_value+1; PERFORM app_private.material_refresh_tick(); END LOOP; END $$;
SELECT pg_temp.ok(pg_temp.gen()=7,'every genuine change processed beyond five a day');

-- 8/9: failure at every step leaves the previous generation and its sets untouched
DO $$
DECLARE s text; before jsonb; after jsonb; g bigint; o jsonb;
BEGIN
 FOREACH s IN ARRAY ARRAY['rm_reservation','pm_reservation','status','rm_status','queue_snapshot','blockers','pm_blockers','readiness'] LOOP
  g:=pg_temp.gen(); before:=app_private.material_set_stamps_v1(date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date);
  UPDATE public.tally_plm_stock_snapshot SET qty_value=qty_value+1;
  INSERT INTO public.fixture_fault VALUES(s,'fail');
  o:=app_private.material_refresh_tick();
  after:=app_private.material_set_stamps_v1(date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date);
  PERFORM pg_temp.ok(o->>'outcome'='FAILED' AND pg_temp.gen()=g AND before=after,'failure at '||s||' keeps the previous complete generation');
  DELETE FROM public.fixture_fault;
  PERFORM pg_temp.ok(app_private.material_refresh_tick()->>'outcome'='BACKOFF','retry waits after failure at '||s);
  UPDATE app_private.material_refresh_state SET next_retry_at=now();
  PERFORM pg_temp.ok(app_private.material_refresh_tick()->>'outcome'='PUBLISHED','retry succeeds after '||s);
 END LOOP;
END $$;
-- a failure in the gates does not undo the publication
INSERT INTO public.fixture_fault VALUES('gates','fail');
UPDATE public.tally_plm_stock_snapshot SET qty_value=qty_value+1;
SELECT pg_temp.ok(pg_temp.tick()='PUBLISHED','run publishes although the gates fail');
SELECT pg_temp.ok((SELECT gates_outcome FROM app_private.material_refresh_generation ORDER BY generation_id DESC LIMIT 1)='FAILED','gate failure recorded, generation published');
DELETE FROM public.fixture_fault;

-- retries used up, then new content and a scheduled request are each processed
INSERT INTO public.fixture_fault VALUES('blockers','fail');
UPDATE public.tally_plm_stock_snapshot SET qty_value=qty_value+1;
DO $$ BEGIN FOR i IN 1..4 LOOP PERFORM app_private.material_refresh_tick(); UPDATE app_private.material_refresh_state SET next_retry_at=now(); END LOOP; END $$;
SELECT pg_temp.ok(pg_temp.tick()='RETRIES_USED_UP','three retries then wait');
SELECT app_private.material_refresh_request_run_v1('SCHEDULED');
SELECT pg_temp.ok(pg_temp.tick()='FAILED','a scheduled request tries again');
SELECT pg_temp.ok(pg_temp.tick()='RETRIES_USED_UP','and does not loop');
DELETE FROM public.fixture_fault;
UPDATE public.tally_plm_stock_snapshot SET qty_value=qty_value+1;
SELECT pg_temp.ok(pg_temp.tick()='PUBLISHED','new content is processed after retries were used up');

-- stock changing during a run: not published, run again
INSERT INTO public.fixture_fault VALUES('blockers','mutate');
UPDATE public.tally_plm_stock_snapshot SET qty_value=qty_value+1;
SELECT pg_temp.gen() AS g \gset
SELECT pg_temp.ok(pg_temp.tick()='STOCK_CHANGED_DURING_RUN','change during run detected');
SELECT pg_temp.ok(pg_temp.gen()=:g,'stock changed during the run: not published');
DELETE FROM public.fixture_fault;
SELECT pg_temp.ok(pg_temp.tick()='PUBLISHED','publishes on the next minute');
SELECT pg_temp.ok((SELECT consecutive_failures FROM app_private.material_refresh_state)=0,'runs again, not counted as a failure');

-- manual refresh: queued once, served once
SET ROLE authenticated; SELECT public.refresh_after_rm_allocation(); SELECT public.refresh_after_rm_allocation(); RESET ROLE;
SELECT pg_temp.ok((SELECT count(*) FROM app_private.material_refresh_request r, app_private.material_refresh_state s WHERE r.id>s.served_request_id)=1,'two requests in a moment are one');
SELECT pg_temp.ok(pg_temp.tick()='PUBLISHED','request starts a run');
SELECT pg_temp.ok(pg_temp.tick()='NO_CHANGE','request served exactly once');

-- month change: the new month is built in full before publication, the old month rows stay
UPDATE app_private.material_refresh_generation SET queue_month=(queue_month-interval '1 month')::date;
SELECT pg_temp.ok(pg_temp.tick()='PUBLISHED','publishes for the new month');
SELECT pg_temp.ok((SELECT reason FROM app_private.material_refresh_generation ORDER BY generation_id DESC LIMIT 1)='NEW_MONTH','month change runs');
-- an external rebuild of one set is detectable from the stamp
SELECT public.refresh_rm_reservation_snapshot_current_month();
SELECT pg_temp.ok((SELECT set_stamps<>app_private.material_set_stamps_v1(queue_month) FROM app_private.material_refresh_generation ORDER BY generation_id DESC LIMIT 1),'a set rebuilt outside a run no longer matches its stamp');
\echo P5_ACCEPTANCE_PASS
