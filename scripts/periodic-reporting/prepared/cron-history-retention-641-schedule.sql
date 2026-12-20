-- Executed live 20 December 2026; added separately, without altering any existing cron job.
-- To disable: SELECT cron.unschedule('sasv_cron_history_retention_daily');
SELECT cron.schedule('sasv_cron_history_retention_daily','17 14 * * *',$job$SET statement_timeout='15s'; SET lock_timeout='2s';
-- Approved retention 30/90 days. Run one bounded transaction; preserve newest run per job/user/command/status including last successful and latest failure evidence.
-- Never touch running, unknown or incomplete statuses. No VACUUM FULL. Cron scheduling separate.
WITH keep AS MATERIALIZED (
 SELECT max(runid) runid FROM cron.job_run_details GROUP BY jobid,username,command,status
), candidates AS MATERIALIZED (
 SELECT d.runid FROM cron.job_run_details d
 WHERE d.end_time IS NOT NULL
 AND ((d.status='succeeded' AND d.end_time<now()-interval '30 days')
 OR (d.status IN ('failed','cancelled','canceled') AND d.end_time<now()-interval '90 days'))
 AND NOT EXISTS(SELECT 1 FROM keep k WHERE k.runid=d.runid)
 ORDER BY d.runid LIMIT 5000
), removed AS (
 DELETE FROM cron.job_run_details d USING candidates c WHERE d.runid=c.runid
 AND d.end_time IS NOT NULL
 AND ((d.status='succeeded' AND d.end_time<now()-interval '30 days')
 OR (d.status IN ('failed','cancelled','canceled') AND d.end_time<now()-interval '90 days'))
 RETURNING d.status
)
SELECT status,count(*) removed FROM removed GROUP BY status;
$job$) AS job_id WHERE NOT EXISTS(SELECT 1 FROM cron.job WHERE jobname='sasv_cron_history_retention_daily');