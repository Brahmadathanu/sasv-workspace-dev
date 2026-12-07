-- Use the admission times exercised by the 7 December morning coexistence trial.
-- Cron 72 owns days 1–8. The existing coordinator owns days 9–45.
-- The second invocation uses the same reporting-date key and can fill deferred work.
select cron.schedule('inv_movement_retrospective_45d', '20,40 2 * * *',
  $job$select decision, count(*) from public.inv_movement_enqueue_retrospective(p_dry_run => false) group by decision$job$);
