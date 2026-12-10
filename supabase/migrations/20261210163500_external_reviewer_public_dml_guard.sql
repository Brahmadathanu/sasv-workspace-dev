-- Deny app-data mutations by registered external reviewers even inside older SECURITY DEFINER RPCs.
-- Statement-level triggers run once per DML statement rather than once per affected row.
-- Internal staff/service operations remain unchanged; this is an external-identity-only safeguard.
BEGIN;

CREATE OR REPLACE FUNCTION public.app_external_reviewer_reject_dml()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, public
AS $function$
BEGIN
  IF auth.uid() IS NOT NULL AND public.app_is_external_reviewer() THEN
    RAISE EXCEPTION 'External reviewer accounts are not permitted to modify SASV records'
      USING ERRCODE = '42501';
  END IF;
  RETURN NULL;
END;
$function$;

DO $block$
DECLARE r record;
BEGIN
  FOR r IN SELECT n.nspname AS schema_name, c.relname AS table_name
             FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
            WHERE n.nspname='public' AND c.relkind IN ('r','p')
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_trigger t
        WHERE t.tgrelid=format('%I.%I',r.schema_name,r.table_name)::regclass
          AND t.tgname='external_reviewer_reject_dml' AND NOT t.tgisinternal) THEN
      EXECUTE format(
        'CREATE TRIGGER external_reviewer_reject_dml BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON %I.%I FOR EACH STATEMENT EXECUTE FUNCTION public.app_external_reviewer_reject_dml()',
        r.schema_name,r.table_name);
    END IF;
  END LOOP;
END $block$;

COMMIT;