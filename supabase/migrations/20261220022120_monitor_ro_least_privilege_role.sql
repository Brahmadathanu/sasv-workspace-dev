-- WP-08: least-privilege read-only monitoring role + aggregate-only monitoring interface.
-- Design: monitor_ro is NOT a member of pg_monitor / pg_read_all_stats (those expose other sessions' query text and
-- stats on every table). It can only EXECUTE a handful of SECURITY DEFINER functions in schema `monitor` that return
-- aggregates (counts, durations, statuses, job names). No table, view, sequence or other-schema privilege is granted.
-- The role is created WITHOUT a password: the owner sets it in the Supabase dashboard (Database > Roles) and stores it as a
-- repository secret, so the credential never appears in SQL, migrations, logs or docs until set there.
-- Rollback: supabase/rollback-evidence/db-stability-20261220/rollback_monitor_ro.sql

DO $g$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='monitor_ro') THEN RAISE EXCEPTION 'Preimage drift: monitor_ro exists'; END IF;
  IF to_regnamespace('monitor') IS NOT NULL THEN RAISE EXCEPTION 'Preimage drift: schema monitor exists'; END IF;
END $g$;

CREATE ROLE monitor_ro LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT CONNECTION LIMIT 2;
ALTER ROLE monitor_ro SET statement_timeout = '10s';
ALTER ROLE monitor_ro SET lock_timeout = '2s';
ALTER ROLE monitor_ro SET idle_in_transaction_session_timeout = '15s';
ALTER ROLE monitor_ro SET default_transaction_read_only = on;

CREATE SCHEMA monitor;
REVOKE ALL ON SCHEMA monitor FROM PUBLIC;
GRANT USAGE ON SCHEMA monitor TO monitor_ro;

CREATE FUNCTION monitor.m1_uptime() RETURNS TABLE(started_at timestamptz, uptime interval, checked_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $f$ select pg_postmaster_start_time(), now()-pg_postmaster_start_time(), now() $f$;

CREATE FUNCTION monitor.m2_cron_health(p_hours integer DEFAULT 24)
RETURNS TABLE(jobid bigint, jobname text, runs integer, failed integer, startup_timeouts integer, max_s numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $f$
  select j.jobid, j.jobname::text, count(*)::int, (count(*) filter (where d.status='failed'))::int,
         (count(*) filter (where d.return_message ilike '%startup timeout%'))::int,
         round(max(extract(epoch from d.end_time-d.start_time))::numeric,1)
  from cron.job j join cron.job_run_details d on d.jobid=j.jobid
   and d.start_time > now() - make_interval(hours => least(greatest(coalesce(p_hours,24),1),168))
  group by j.jobid, j.jobname
  having count(*) filter (where d.status='failed')>0 or max(extract(epoch from d.end_time-d.start_time))>20
  order by 4 desc, 6 desc nulls last
$f$;

CREATE FUNCTION monitor.m3_cron_overlap(p_hours integer DEFAULT 24)
RETURNS TABLE(peak_concurrent integer, peak_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $f$
  with w as (select make_interval(hours => least(greatest(coalesce(p_hours,24),1),168)) i),
  ev as (select start_time t, 1 d from cron.job_run_details, w where start_time > now()-w.i
         union all select coalesce(end_time, now()), -1 from cron.job_run_details, w where start_time > now()-w.i),
  run as (select t, sum(d) over (order by t, d) c from ev)
  select c::int, t from run order by c desc, t desc limit 1
$f$;

CREATE FUNCTION monitor.m4_temp_spill()
RETURNS TABLE(label text, calls bigint, temp_blks_written bigint, total_s bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, extensions
AS $f$
  select coalesce(substring(query from '(?i)^\s*select\s+((?:app_private|public)\.[a-z_0-9]+)\('), 'other'),
         sum(calls)::bigint, sum(s.temp_blks_written)::bigint, round(sum(total_exec_time)/1000)::bigint
  from extensions.pg_stat_statements s group by 1 order by 3 desc limit 10
$f$;

CREATE FUNCTION monitor.m5_job_freshness()
RETURNS TABLE(jobid bigint, jobname text, schedule text, last_ok timestamptz, last_run timestamptz, last_status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $f$
  select j.jobid, j.jobname::text, j.schedule::text,
         (select max(start_time) from cron.job_run_details d where d.jobid=j.jobid and d.status='succeeded' and d.start_time>now()-interval '10 days'),
         l.start_time, l.status::text
  from cron.job j left join lateral (select start_time, status from cron.job_run_details d where d.jobid=j.jobid order by start_time desc limit 1) l on true
  where j.active order by j.jobid
$f$;

CREATE FUNCTION monitor.m6_etl_cleanup()
RETURNS TABLE(run_at timestamptz, outcome text, deleted integer, eligible_remaining bigint, elapsed_ms numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $f$ select run_at, outcome, deleted, eligible_remaining, elapsed_ms from app_private.etl_jobs_cleanup_log order by id desc limit 20 $f$;

CREATE FUNCTION monitor.m6b_etl_queue()
RETURNS TABLE(status text, n bigint, oldest timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $f$ select status::text, count(*), min(created_at) from public.etl_jobs group by status $f$;

CREATE FUNCTION monitor.m8_connections()
RETURNS TABLE(total integer, active integer, longest_active_s numeric, max_connections integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $f$ select count(*)::int, (count(*) filter (where state='active'))::int,
   round(coalesce(max(extract(epoch from now()-query_start)) filter (where state='active' and backend_type='client backend' and pid<>pg_backend_pid()),0)::numeric,1),
   current_setting('max_connections')::int from pg_stat_activity where datname=current_database() $f$;

DO $r$ DECLARE f regprocedure; BEGIN
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p WHERE p.pronamespace='monitor'::regnamespace LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO monitor_ro', f);
  END LOOP;
END $r$;
