SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname='ei_r8_management_alerts_dispatch';
DROP FUNCTION app_private.ei_alerts_dispatch(integer);
DROP FUNCTION app_private.ei_alerts_reporting_signals(timestamptz);
DROP TABLE app_private.ei_alerts_dispatch_receipt;
