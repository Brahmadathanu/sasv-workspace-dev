-- Installed in production as jobs 81 and 82 (2026-12-19). Existing jobs 36-39, 44, 80 untouched.
SELECT cron.schedule('ei_material_readiness_refresh','55 4,22 * * *',$c$set statement_timeout='4min'; select app_private.refresh_material_readiness_current('SCHEDULED');$c$);
SELECT cron.schedule('ei_material_readiness_tick','* * * * *',$c$set statement_timeout='4min'; select app_private.material_readiness_tick((extract(minute from now())::int % 5)=0);$c$);
-- Monitoring
-- SELECT app_private.material_readiness_status_v1();
-- SELECT jobid,status,return_message,start_time FROM cron.job_run_details WHERE jobid IN (81,82) ORDER BY start_time DESC LIMIT 10;
