-- External reviewer production-data quarantine (server phase A).
-- Do not grant navigation/modules until reviewed read contracts and RPCs pass signed-in acceptance.
-- Applies a restrictive denial to all existing RLS-enabled public tables, without changing staff permissions.
BEGIN;

CREATE TABLE IF NOT EXISTS public.external_reviewer_access_subject (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  purpose text NOT NULL,
  status text NOT NULL DEFAULT 'blocked' CHECK (status IN ('blocked','review_approved')),
  requested_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  notes text
);
ALTER TABLE public.external_reviewer_access_subject ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.external_reviewer_access_subject FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.app_is_external_reviewer()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  SELECT EXISTS (
    SELECT 1
      FROM public.external_reviewer_access_subject e
     WHERE e.user_id = auth.uid()
  );
$function$;

REVOKE ALL ON FUNCTION public.app_is_external_reviewer() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_is_external_reviewer() TO authenticated;

DO $block$
DECLARE v_uid uuid;
BEGIN
  SELECT id INTO STRICT v_uid FROM auth.users WHERE lower(email) = 'reshka@banibro.com';
  INSERT INTO public.external_reviewer_access_subject(user_id, purpose, status, notes)
  VALUES (v_uid, 'Banibro ERP BRS implementation workflow review', 'blocked',
          'No live application module grants permitted until read-only API, RPC, file/exports and UI audit.')
  ON CONFLICT (user_id) DO UPDATE SET status = 'blocked',
      notes = excluded.notes;
END $block$;

DO $block$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT n.nspname AS schema_name, c.relname AS table_name
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public'
       AND c.relkind IN ('r','p')
       AND c.relrowsecurity
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_policy p
       WHERE p.polrelid = format('%I.%I', r.schema_name, r.table_name)::regclass
         AND p.polname = 'external_reviewer_quarantine'
    ) THEN
      EXECUTE format(
        'CREATE POLICY external_reviewer_quarantine ON %I.%I AS RESTRICTIVE FOR ALL TO authenticated USING (NOT (SELECT public.app_is_external_reviewer())) WITH CHECK (NOT (SELECT public.app_is_external_reviewer()))',
        r.schema_name, r.table_name);
    END IF;
  END LOOP;
END $block$;

COMMIT;
