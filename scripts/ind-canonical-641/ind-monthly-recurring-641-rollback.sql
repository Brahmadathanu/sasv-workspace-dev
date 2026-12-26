-- Rollback of 20261223183000_ind_monthly_recurring_acquisition_641.sql: stops the recurring job and removes the wrapper.
-- Already acquired consumption data is kept.
BEGIN;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM cron.job WHERE jobname='ind_monthly_consumption_closed_months_daily') THEN
  PERFORM cron.unschedule('ind_monthly_consumption_closed_months_daily');
 END IF;
END $$;
DROP FUNCTION IF EXISTS app_private.ind_enqueue_closed_months_v1();
DELETE FROM supabase_migrations.schema_migrations WHERE version='20261223183000';
COMMIT;
