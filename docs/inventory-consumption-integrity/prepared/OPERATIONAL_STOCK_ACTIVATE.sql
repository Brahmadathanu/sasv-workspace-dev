\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT FROM app_private.inv_c2_serving_state
    WHERE singleton AND serving_enabled AND status = 'FRESH' AND row_count > 0
      AND now() - materialised_at < max_age
      AND fingerprint = app_private.inv_c2_serving_fingerprint()
  ) THEN
    RAISE EXCEPTION 'A current verified stock generation is required';
  END IF;
  IF NOT EXISTS (SELECT FROM cron.job WHERE jobid = 79 AND jobname = 'inv_c2_serving_refresh' AND active)
     OR EXISTS (SELECT FROM cron.job WHERE jobid = 77 AND active) THEN
    RAISE EXCEPTION 'Inventory scheduler state does not match the approved configuration';
  END IF;
END;
$$;
UPDATE app_private.inv_stock_publication_control SET enabled = true WHERE singleton
RETURNING enabled;
COMMIT;
