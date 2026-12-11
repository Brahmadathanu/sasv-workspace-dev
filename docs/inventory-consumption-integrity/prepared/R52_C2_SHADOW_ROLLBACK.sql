-- R52 rollback (NEVER EXECUTED): removes the C2 shadow contract (20261211200000) and its certification evidence. Nothing else depends on it.
DO $rb$ BEGIN
  PERFORM pg_advisory_xact_lock(60120261205::bigint);
  DROP VIEW IF EXISTS public.v_inv_c2_stock_mos_shadow;
  DROP TABLE IF EXISTS public.inv_c2_certified_closing;
  DELETE FROM supabase_migrations.schema_migrations WHERE version='20261211200000';
END $rb$;
