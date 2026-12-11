-- External reviewer isolation for lab, HR, costing, regulatory and private application schemas.
-- Covers direct RLS access and mutations made by legacy SECURITY DEFINER functions.
-- Ordinary employees/service processes are unaffected (only registered external JWT subjects are blocked).
BEGIN;
DO $block$
DECLARE rec record;
BEGIN
 FOR rec IN
   SELECT n.nspname AS schema_name,c.relname AS table_name,c.relrowsecurity AS rls_enabled
   FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname IN ('lab','hr','costing','regulatory','app_private','costing_retention')
     AND c.relkind IN ('r','p')
 LOOP
   IF rec.rls_enabled AND NOT EXISTS (
       SELECT 1 FROM pg_policy p WHERE p.polrelid=format('%I.%I',rec.schema_name,rec.table_name)::regclass
       AND p.polname='external_reviewer_private_quarantine'
   ) THEN
     EXECUTE format('CREATE POLICY external_reviewer_private_quarantine ON %I.%I AS RESTRICTIVE FOR ALL TO authenticated USING (NOT (SELECT public.app_is_external_reviewer())) WITH CHECK (NOT (SELECT public.app_is_external_reviewer()))',
       rec.schema_name,rec.table_name);
   END IF;

   IF NOT EXISTS (
      SELECT 1 FROM pg_trigger t WHERE
        t.tgrelid=format('%I.%I',rec.schema_name,rec.table_name)::regclass
        AND t.tgname='external_reviewer_reject_dml' AND NOT t.tgisinternal
   ) THEN
     EXECUTE format('CREATE TRIGGER external_reviewer_reject_dml BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON %I.%I FOR EACH STATEMENT EXECUTE FUNCTION public.app_external_reviewer_reject_dml()',
       rec.schema_name,rec.table_name);
   END IF;
 END LOOP;
END $block$;
COMMIT;