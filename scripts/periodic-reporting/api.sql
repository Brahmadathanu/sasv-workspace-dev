-- Disposable fixture only. Never run against a linked Supabase database.
CREATE ROLE fixture_api LOGIN NOINHERIT PASSWORD 'fixture-only';
GRANT anon,authenticated TO fixture_api;
ALTER ROLE authenticated SET statement_timeout='8s';
ALTER ROLE fixture_api SET statement_timeout='8s';
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT (current_setting('request.jwt.claims',true)::jsonb->>'sub')::uuid
$$;
CREATE OR REPLACE FUNCTION public.ei_can_read_executive() RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT auth.uid() IN ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002')
$$;
CREATE OR REPLACE FUNCTION public.app_has_permission(text,text) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT auth.uid()='00000000-0000-0000-0000-000000000001'
$$;
CREATE OR REPLACE FUNCTION public.ei_capabilities() RETURNS jsonb LANGUAGE sql STABLE AS $$
 SELECT jsonb_build_object('entry',jsonb_build_object('view',public.ei_can_read_executive(),'edit',issuer),
 'lenses',(SELECT jsonb_object_agg(k,jsonb_build_object('view',issuer OR k='sales'))
 FROM unnest(ARRAY['finance','sales','production','materials','finished_goods','alerts']) k),
 'specialized',jsonb_build_object('export',jsonb_build_object('view',issuer)),
 'controls',jsonb_build_object('finance_export',issuer))
 FROM (SELECT auth.uid()='00000000-0000-0000-0000-000000000001'::uuid issuer) x
$$;
-- A 9 second insert must survive the 8 second gateway default on generation only.
CREATE FUNCTION periodic_private.test_delay() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.kind='monthly' THEN
   ASSERT current_setting('statement_timeout')='30s';
   PERFORM pg_sleep(9);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER delay_monthly BEFORE INSERT ON periodic_private.snapshots
FOR EACH ROW EXECUTE FUNCTION periodic_private.test_delay();
