-- WP-08: m5_job_freshness took ~4.9 s (one cron history scan per job). Single pass over 10 days (full monitoring cycle now ~0.8 s).
CREATE OR REPLACE FUNCTION monitor.m5_job_freshness()
RETURNS TABLE(jobid bigint, jobname text, schedule text, last_ok timestamptz, last_run timestamptz, last_status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $f$
  with r as (
    select d.jobid, max(d.start_time) filter (where d.status='succeeded') ok, max(d.start_time) last_run,
           (array_agg(d.status order by d.start_time desc))[1] st
    from cron.job_run_details d where d.start_time > now() - interval '10 days' group by d.jobid)
  select j.jobid, j.jobname::text, j.schedule::text, r.ok, r.last_run, r.st::text
  from cron.job j left join r on r.jobid=j.jobid where j.active order by j.jobid
$f$;
REVOKE ALL ON FUNCTION monitor.m5_job_freshness() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION monitor.m5_job_freshness() TO monitor_ro;
