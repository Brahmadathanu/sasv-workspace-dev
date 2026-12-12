-- Scoped inventory-ingest RPC timeout. No role/database settings or business logic changes.
DO $guard$
DECLARE f regprocedure := 'public.ingest_inv_movement_day(text,date,text,jsonb,jsonb,boolean)'::regprocedure;
BEGIN
  IF has_function_privilege('anon',f,'EXECUTE') OR has_function_privilege('authenticated',f,'EXECUTE') OR NOT has_function_privilege('service_role',f,'EXECUTE') THEN
    RAISE EXCEPTION 'Inventory ingest RPC permission boundary changed';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p, unnest(coalesce(p.proconfig,ARRAY[]::text[])) c WHERE p.oid=f AND c LIKE 'statement_timeout=%') THEN
    RAISE EXCEPTION 'Existing function-specific timeout requires review';
  END IF;
END $guard$;
ALTER FUNCTION public.ingest_inv_movement_day(text,date,text,jsonb,jsonb,boolean)
  SET statement_timeout TO '45s';
NOTIFY pgrst, 'reload schema';
