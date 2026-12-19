-- WP-07 security hardening (DB stability programme, 2026-12-19). Narrowing only; no privilege is added.
-- Live ACL audit found `authenticated` holding PG17 MAINTAIN (the right to REFRESH MATERIALIZED VIEW) on
-- app_private.mv_tally_fg_transfer_snapshot_latest. A signed-in user could therefore trigger a refresh outside the
-- governed cron schedule. Cron (postgres) and SECURITY DEFINER callers are unaffected. SELECT is not touched.
-- (mv_stock_purchase_value_base is corrected in 20261219092854.) Rollback: supabase/rollback-evidence/db-stability-20261219/rollback_wp07_maintain.sql
DO $guard$ BEGIN
 IF to_regclass('app_private.mv_tally_fg_transfer_snapshot_latest') IS NULL THEN RAISE EXCEPTION 'Preimage drift: MV missing'; END IF;
END $guard$;
REVOKE MAINTAIN ON TABLE app_private.mv_tally_fg_transfer_snapshot_latest FROM authenticated, service_role, PUBLIC, anon;
