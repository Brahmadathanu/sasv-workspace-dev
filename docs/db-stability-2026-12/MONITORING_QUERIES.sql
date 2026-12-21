-- WP-08 monitoring pack: native, read-only. Run as postgres / via the dashboard SQL editor. No objects are created.

-- M1 unclean restarts: postmaster start time (alert if it changes unexpectedly); compare with the last recorded value
select pg_postmaster_start_time() as started, now()-pg_postmaster_start_time() as uptime;

-- M2 cron failures and slow runs in the last 24 h (failed, 'job startup timeout', or > 20 s)
select j.jobid, j.jobname, count(*) runs, count(*) filter (where d.status='failed') failed,
       count(*) filter (where d.return_message ilike '%startup timeout%') startup_timeouts,
       round(max(extract(epoch from d.end_time-d.start_time))::numeric,1) max_s
from cron.job j join cron.job_run_details d on d.jobid=j.jobid and d.start_time>now()-interval '24 hours'
group by 1,2 having count(*) filter (where d.status='failed')>0 or max(extract(epoch from d.end_time-d.start_time))>20 order by failed desc, max_s desc;

-- M3 concurrency: jobs overlapping in time (more than 4 running at once breaches the guidance of <=8 and our 1 GB host)
select a.start_time::timestamp(0) t, count(*) overlapping
from cron.job_run_details a join cron.job_run_details b on b.start_time<=a.start_time and coalesce(b.end_time,now())>a.start_time
where a.start_time>now()-interval '24 hours' group by 1 having count(*)>4 order by 2 desc, 1 desc limit 20;

-- M4 temp-file spill by statement (top 10) — the main WP-03 target metric (blocks x 8 kB)
select left(regexp_replace(query,'\s+',' ','g'),80) q, calls, temp_blks_written, round(total_exec_time/1000) total_s
from pg_stat_statements order by temp_blks_written desc limit 10;

-- M5 serving freshness: materialized-view refresh success age (job 48 must show a success within ~12 h)
select jobid, max(start_time) filter (where status='succeeded') last_ok, max(start_time) last_run
from cron.job_run_details where jobid in (48,52,53,69,79,81) group by 1 order by 1;

-- M6 ETL clean-up progress and safety (app_private.etl_jobs_cleanup_log)
select run_at, outcome, deleted, eligible_remaining, elapsed_ms from app_private.etl_jobs_cleanup_log order by id desc limit 15;
select status, count(*) from public.etl_jobs group by 1 order by 2 desc;

-- M7 table bloat / autovacuum health once stats repopulate (>=24 h after a restart)
select relname, n_live_tup, n_dead_tup, round(100.0*n_dead_tup/greatest(n_live_tup+n_dead_tup,1),1) dead_pct, last_autovacuum
from pg_stat_user_tables where n_dead_tup>10000 order by n_dead_tup desc limit 15;

-- M8 connections vs limit
select count(*) total, count(*) filter (where state='active') active, current_setting('max_connections') max_conn from pg_stat_activity;

-- Dashboard (Reports → Database): memory, swap, CPU, disk IO budget; set alerts there for memory > 85 % and swap growth.
