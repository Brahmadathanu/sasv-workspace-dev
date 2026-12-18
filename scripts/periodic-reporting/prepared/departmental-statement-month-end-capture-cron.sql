-- Guarded, reversible. Apply only after the departmental migration is live. Requires pg_cron.
-- Adds ONE new job; jobs 36,37,38,39,44 are not touched. 18:31 UTC = 00:01 IST, inside the 15-minute capture window.
DO $$ BEGIN
 ASSERT (SELECT count(*) FROM cron.job WHERE jobid IN (36,37,38,39,44))=5;
 ASSERT to_regprocedure('periodic_private.scheduled_month_end_capture(timestamptz)') IS NOT NULL;
 ASSERT NOT EXISTS(SELECT 1 FROM cron.job WHERE jobname='ei_periodic_month_end_capture');
END $$;
SELECT cron.schedule('ei_periodic_month_end_capture','31 18 * * *','SELECT periodic_private.scheduled_month_end_capture(timestamptz)');
-- ROLLBACK: SELECT cron.unschedule('ei_periodic_month_end_capture');
