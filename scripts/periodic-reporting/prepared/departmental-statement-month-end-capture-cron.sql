-- INSTALLED IN PRODUCTION 18 Dec 2026 as cron jobid 80 (guarded, reversible). Jobs 36,37,38,39,44 are not touched.
-- 18:31 UTC = 00:01 IST, inside the 15-minute capture window. Three idempotent attempts (00:01, 00:06, 00:11 IST):
-- a transient failure is retried inside the window, a later attempt returns ALREADY_CAPTURED, and a window miss raises (visible failed run).
-- Capture sources are live ledgers/work-log/BMR tables (no snapshot refresh dependency), so data is current at 00:01 IST.
DO $$ BEGIN
 ASSERT (SELECT count(*) FROM cron.job WHERE jobid IN (36,37,38,39,44))=5;
 ASSERT to_regprocedure('periodic_private.scheduled_month_end_capture(timestamptz)') IS NOT NULL;
 ASSERT NOT EXISTS(SELECT 1 FROM cron.job WHERE jobname='ei_periodic_month_end_capture');
END $$;
SELECT cron.schedule('ei_periodic_month_end_capture','31,36,41 18 * * *','SELECT periodic_private.scheduled_month_end_capture();');
-- ROLLBACK: SELECT cron.unschedule('ei_periodic_month_end_capture');
-- MONITOR (any failed or missing run): SELECT status,start_time,return_message FROM cron.job_run_details WHERE jobid=(SELECT jobid FROM cron.job WHERE jobname='ei_periodic_month_end_capture') ORDER BY start_time DESC LIMIT 6;
-- A missing capture is never silent in reports: the WIP stage reads NOT_ESTABLISHED / NO_MONTH_END_CAPTURE and no total is shown.
