-- R54 rollback (NEVER EXECUTED): restores the Receipt 51 RPC body (live path only) and removes the C2 serving layer (20261211220000).
-- Run the R54 restore of the RPC from supabase/migrations/20261211210000_inv_c2_preview_access.sql (CREATE OR REPLACE) first, then this block.
DO $rb$ BEGIN
  PERFORM pg_advisory_xact_lock(60120261205::bigint);
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'inv_c2_serving_refresh';
  DROP TRIGGER IF EXISTS inv_c2_serving_invalidate_ins ON public.inv_c2_certified_closing;
  DROP TRIGGER IF EXISTS inv_c2_serving_invalidate_upd ON public.inv_c2_certified_closing;
  DROP TRIGGER IF EXISTS inv_c2_serving_invalidate_del ON public.inv_c2_certified_closing;
  DROP FUNCTION IF EXISTS app_private.inv_c2_serving_refresh(boolean);
  DROP FUNCTION IF EXISTS app_private.inv_c2_serving_invalidate();
  DROP FUNCTION IF EXISTS app_private.inv_c2_serving_fingerprint();
  DROP TABLE IF EXISTS app_private.inv_c2_serving;
  DROP TABLE IF EXISTS app_private.inv_c2_serving_state;
  DELETE FROM supabase_migrations.schema_migrations WHERE version = '20261211220000';
END $rb$;
-- Fast, non-destructive alternative: UPDATE app_private.inv_c2_serving_state SET serving_enabled = false;  (RPC reads the live path immediately)
