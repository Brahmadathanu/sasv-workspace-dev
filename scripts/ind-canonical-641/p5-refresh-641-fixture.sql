-- P5 (#641) test fixture for a DISPOSABLE local database only.  Synthetic data.  The functions P5 relies on are small stand-ins with the production names and
-- signatures; a control table lets a test make one of them fail, sleep or change the stock while a run is going on.  The runner substitutes the fixture's own md5s
-- for the production pins, so the guard logic itself is exercised.
CREATE SCHEMA app_private; CREATE SCHEMA cron;
CREATE ROLE authenticated NOLOGIN;
GRANT USAGE ON SCHEMA app_private TO authenticated;

CREATE TABLE cron.job(jobid bigserial PRIMARY KEY, jobname text UNIQUE, schedule text, command text, active boolean NOT NULL DEFAULT true);
CREATE FUNCTION cron.schedule(n text, s text, c text) RETURNS bigint LANGUAGE sql AS $$ INSERT INTO cron.job(jobname,schedule,command) VALUES(n,s,c) RETURNING jobid $$;
CREATE FUNCTION cron.alter_job(job_id bigint, active boolean DEFAULT NULL) RETURNS void LANGUAGE sql AS $$ UPDATE cron.job SET active=coalesce($2,cron.job.active) WHERE jobid=$1 $$;
CREATE FUNCTION cron.unschedule(job_id bigint) RETURNS boolean LANGUAGE sql AS $$ DELETE FROM cron.job WHERE jobid=$1 RETURNING true $$;
SELECT cron.schedule(n,'0 2,22 * * *','select 1') FROM unnest(ARRAY['refresh_mv_production_priority_queue_current_month_every_4h',
 'refresh_rm_reservation_snapshot_current_month_every_4h','refresh_pm_reservation_snapshot_current_month_every_4h','priority_queue_snapshot_every_4h',
 'refresh_blocker_snapshots_current_month_every_4h','refresh_execution_gate_snapshots_current_month_every_4h','refresh_material_status_snapshots_current_month_every_4h']) n;

CREATE TABLE public.tally_rm_stock_snapshot(id bigserial, as_of_date date, tally_item_name text, qty_value numeric, inserted_at timestamptz DEFAULT now(), source_key text);
CREATE TABLE public.tally_rm_rms_stock_snapshot(LIKE public.tally_rm_stock_snapshot INCLUDING ALL);
CREATE TABLE public.tally_plm_stock_snapshot(LIKE public.tally_rm_stock_snapshot INCLUDING ALL);
CREATE TABLE public.etl_jobs(id bigserial, job_type text, status text, created_at timestamptz DEFAULT now(), finished_at timestamptz, params jsonb);
INSERT INTO public.tally_rm_stock_snapshot(as_of_date,tally_item_name,qty_value) VALUES(current_date,'RM Alpha',10),(current_date,'RM Beta',5);
INSERT INTO public.tally_rm_rms_stock_snapshot(as_of_date,tally_item_name,qty_value) VALUES(current_date,'RM Alpha',0);
INSERT INTO public.tally_plm_stock_snapshot(as_of_date,tally_item_name,qty_value) VALUES(current_date,'PM Cap',100);
INSERT INTO public.etl_jobs(job_type,status,finished_at) VALUES('PARSE_RM_STOCK_SNAPSHOT','done',now()),('PARSE_PLM_STOCK_SNAPSHOT','done',now());

CREATE TABLE public.fixture_fault(step text PRIMARY KEY, mode text NOT NULL);
CREATE FUNCTION public.fixture_step(p text) RETURNS void LANGUAGE plpgsql SET search_path TO 'pg_catalog','pg_temp' AS $$
DECLARE m text;
BEGIN
 SELECT mode INTO m FROM public.fixture_fault WHERE step=p;
 IF m='fail' THEN RAISE EXCEPTION 'injected failure at %',p;
 ELSIF m='sleep' THEN PERFORM pg_sleep(3);
 ELSIF m='mutate' THEN INSERT INTO public.tally_plm_stock_snapshot(as_of_date,tally_item_name,qty_value)
   VALUES((now() AT TIME ZONE 'Asia/Kolkata')::date,'PM Late '||clock_timestamp()::text,1);
 END IF;
END $$;

CREATE TABLE public.fixture_queue_source(id int PRIMARY KEY, label text);
INSERT INTO public.fixture_queue_source VALUES(1,'batch one');
CREATE MATERIALIZED VIEW app_private.mv_production_priority_queue_current_month AS SELECT id,label FROM public.fixture_queue_source;
CREATE UNIQUE INDEX ON app_private.mv_production_priority_queue_current_month(id);

DO $t$ DECLARE n text; BEGIN
 FOREACH n IN ARRAY ARRAY['priority_queue_snapshot_current_month','rm_reservation_snapshot_current_month','pm_reservation_snapshot_current_month',
  'rm_status_snapshot_current_month','pm_status_snapshot_current_month','rm_blockers_snapshot_current_month','pm_blockers_snapshot_current_month'] LOOP
  EXECUTE format('CREATE TABLE public.%I(month_start date, k text, v numeric, built_at timestamptz DEFAULT clock_timestamp())',n);
 END LOOP;
END $t$;

CREATE FUNCTION public.fixture_rebuild(p_table text, p_step text) RETURNS void LANGUAGE plpgsql SET search_path TO 'pg_catalog','pg_temp' AS $$
DECLARE m date:=date_trunc('month',current_date)::date;
BEGIN
 PERFORM public.fixture_step(p_step);
 EXECUTE format('DELETE FROM public.%I WHERE month_start=$1',p_table) USING m;
 EXECUTE format('INSERT INTO public.%I(month_start,k,v) SELECT $1,tally_item_name,qty_value FROM public.tally_rm_stock_snapshot WHERE as_of_date=(SELECT max(as_of_date) FROM public.tally_rm_stock_snapshot)',p_table) USING m;
END $$;

CREATE FUNCTION public.refresh_rm_reservation_snapshot_current_month() RETURNS void LANGUAGE sql SECURITY DEFINER AS $$ SELECT public.fixture_rebuild('rm_reservation_snapshot_current_month','rm_reservation') $$;
CREATE FUNCTION public.refresh_pm_reservation_snapshot_current_month() RETURNS void LANGUAGE sql SECURITY DEFINER AS $$ SELECT public.fixture_rebuild('pm_reservation_snapshot_current_month','pm_reservation') $$;
CREATE FUNCTION public.refresh_rm_status_from_reservation_current_month() RETURNS void LANGUAGE sql AS $$ SELECT public.fixture_rebuild('rm_status_snapshot_current_month','rm_status') $$;
CREATE FUNCTION public.refresh_material_status_snapshots_current_month() RETURNS void LANGUAGE plpgsql AS $$ BEGIN
 PERFORM public.fixture_rebuild('pm_status_snapshot_current_month','status'); PERFORM public.refresh_rm_status_from_reservation_current_month(); END $$;
CREATE FUNCTION public.refresh_priority_queue_snapshot_legacy() RETURNS void LANGUAGE sql SECURITY DEFINER AS $$ SELECT public.fixture_rebuild('priority_queue_snapshot_current_month','queue_snapshot') $$;
CREATE FUNCTION public.refresh_priority_queue_snapshot() RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$ BEGIN PERFORM public.refresh_priority_queue_snapshot_legacy(); END $$;
CREATE FUNCTION public.refresh_blocker_snapshots_current_month() RETURNS void LANGUAGE plpgsql AS $$ BEGIN
 PERFORM public.fixture_rebuild('rm_blockers_snapshot_current_month','blockers'); PERFORM public.fixture_rebuild('pm_blockers_snapshot_current_month','pm_blockers'); END $$;
CREATE TABLE public.fixture_gates(n int);
CREATE FUNCTION public.refresh_execution_gate_snapshots_current_month(p_month_start date DEFAULT date_trunc('month',current_date)::date) RETURNS void LANGUAGE plpgsql AS $$ BEGIN
 PERFORM public.fixture_step('gates'); INSERT INTO public.fixture_gates VALUES(1); END $$;

CREATE TABLE app_private.fixture_readiness(run_id bigint);
INSERT INTO app_private.fixture_readiness VALUES(0);
CREATE FUNCTION app_private.refresh_material_readiness_current(p_reason text DEFAULT 'MANUAL') RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE r bigint; BEGIN
 BEGIN PERFORM public.fixture_step('readiness'); EXCEPTION WHEN others THEN RETURN jsonb_build_object('outcome','FAILED','error',SQLERRM); END;
 UPDATE app_private.fixture_readiness SET run_id=run_id+1 RETURNING run_id INTO r; RETURN jsonb_build_object('outcome','SUCCESS','run_id',r); END $$;

CREATE FUNCTION public.refresh_after_rm_allocation() RETURNS void LANGUAGE plpgsql SET search_path TO 'pg_catalog','public','pg_temp' AS $$ begin perform public.refresh_rm_reservation_snapshot_current_month(); end $$;
REVOKE ALL ON FUNCTION public.refresh_after_rm_allocation() FROM PUBLIC; GRANT EXECUTE ON FUNCTION public.refresh_after_rm_allocation() TO authenticated;

CREATE TABLE app_private.fixture_job_history(jobname text, end_time timestamptz);
CREATE FUNCTION app_private.ei_alerts_reporting_signals(p_closed_bucket timestamptz) RETURNS TABLE(area text, source_transition_at timestamptz)
LANGUAGE sql STABLE SET search_path TO 'pg_catalog','pg_temp' AS $f$
 WITH reports AS (SELECT jobname,end_time FROM app_private.fixture_job_history), domain_events(area,event_at) AS (
   SELECT 'PRODUCTION',end_time FROM reports
     WHERE jobname='refresh_mv_production_priority_queue_current_month_every_4h'
 ) SELECT area,max(event_at) FROM domain_events GROUP BY area;
$f$;
