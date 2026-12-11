-- R53 rollback (NEVER EXECUTED): removes the C2 preview RPC, its kill-switch table and the preview permission target (20261211210000).
DO $rb$ BEGIN
  PERFORM pg_advisory_xact_lock(60120261205::bigint);
  DROP FUNCTION IF EXISTS public.inv_c2_stock_mos_preview(text, bigint[]);
  DROP TABLE IF EXISTS app_private.inv_c2_preview_control;
  DELETE FROM public.user_permissions_canonical WHERE target = 'module:inventory-c2-preview';
  DELETE FROM public.permission_targets WHERE key = 'module:inventory-c2-preview';
  DELETE FROM supabase_migrations.schema_migrations WHERE version = '20261211210000';
END $rb$;
