-- Block external reviewer access to private storage objects and mutable bucket metadata.
-- Complements the public-table quarantine; does not alter internal employee access.
BEGIN;
DO $block$
DECLARE v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY['objects','buckets','buckets_analytics'] LOOP
    IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
               WHERE n.nspname='storage' AND c.relname=v_table AND c.relrowsecurity)
       AND NOT EXISTS (SELECT 1 FROM pg_policy p
               WHERE p.polrelid=format('storage.%I',v_table)::regclass
                 AND p.polname='external_reviewer_storage_quarantine') THEN
      EXECUTE format(
        'CREATE POLICY external_reviewer_storage_quarantine ON storage.%I AS RESTRICTIVE FOR ALL TO authenticated USING (NOT (SELECT public.app_is_external_reviewer())) WITH CHECK (NOT (SELECT public.app_is_external_reviewer()))',
        v_table);
    END IF;
  END LOOP;
END $block$;
COMMIT;