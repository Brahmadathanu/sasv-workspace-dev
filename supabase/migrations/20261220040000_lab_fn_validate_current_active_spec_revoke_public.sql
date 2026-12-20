-- NOT YET APPLIED. Narrow correction: lab.fn_validate_current_active_spec is SECURITY DEFINER and was executable by PUBLIC (hence anon).
-- Only the authenticated lab entry page calls it. Keep authenticated, service_role (today's behaviour) and owner postgres.
-- Rollback: supabase/rollback-evidence/db-stability-20261220/rollback_lab_fn_validate_revoke_public.sql
DO $g$ BEGIN
  IF to_regprocedure('lab.fn_validate_current_active_spec(text,bigint,bigint)') IS NULL THEN RAISE EXCEPTION 'Preimage drift: function missing'; END IF;
  IF NOT has_function_privilege('authenticated','lab.fn_validate_current_active_spec(text,bigint,bigint)','EXECUTE') THEN RAISE EXCEPTION 'Preimage drift: authenticated lacks execute'; END IF;
END $g$;
REVOKE ALL ON FUNCTION lab.fn_validate_current_active_spec(text,bigint,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lab.fn_validate_current_active_spec(text,bigint,bigint) TO authenticated, service_role;
