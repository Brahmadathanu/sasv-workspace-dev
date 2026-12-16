\set ON_ERROR_STOP on
-- Disposable cluster only. Simulate PostgREST's transaction-scoped JWT claims and SET ROLE.
-- Use trusted fixture actors, never real JWTs. This checks SQL authorization, not token signatures.
BEGIN;
CREATE ROLE periodic_test_gateway NOLOGIN NOINHERIT;
GRANT authenticated,anon TO periodic_test_gateway;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT (current_setting('request.jwt.claims',true)::jsonb->>'sub')::uuid
$$;
-- Fixed fixture rights from actor identity, independent of test session flags.
CREATE OR REPLACE FUNCTION public.ei_can_read_executive() RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT auth.uid() IN ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002')
$$;
CREATE OR REPLACE FUNCTION public.ei_capabilities() RETURNS jsonb LANGUAGE sql STABLE AS $$
 SELECT jsonb_build_object('entry',jsonb_build_object('view',public.ei_can_read_executive(),'edit',issuer),
  'lenses',jsonb_build_object('finance',jsonb_build_object('view',issuer),'sales','{"view":true}'::jsonb),
  'specialized',jsonb_build_object('export',jsonb_build_object('view',issuer)),
  'controls',jsonb_build_object('finance_export',issuer))
 FROM (SELECT auth.uid()='00000000-0000-0000-0000-000000000001'::uuid issuer) a
$$;
SET LOCAL SESSION AUTHORIZATION periodic_test_gateway;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims='{"role":"authenticated","sub":"00000000-0000-0000-0000-000000000001"}';
DO $$
DECLARE id uuid; s jsonb;
BEGIN
 ASSERT session_user='periodic_test_gateway' AND current_user='authenticated';
 ASSERT public.ei_periodic_report_context_v1('monthly','2026-11-30')->>'kind'='monthly';
 ASSERT public.ei_periodic_report_section_v1('monthly','2026-11-30','payments')->>'status'='COMING_SOON';
 id:=public.ei_periodic_generate_v1('monthly','2026-11-30');
 ASSERT public.ei_periodic_page_v1(id,'collections')->>'reason'='SOURCE_INTEGRATION_PENDING';
 ASSERT public.ei_periodic_page_v1(id,'profitability')->>'status'='WITHHELD';
 ASSERT public.ei_periodic_publish_v1(id) IS NOT NULL;
 ASSERT public.ei_periodic_retrieve_v1(id)->>'publication_state'='PUBLISHED';
 PERFORM set_config('request.jwt.claims','{"role":"authenticated","sub":"00000000-0000-0000-0000-000000000002"}',true);
 s:=public.ei_periodic_report_section_v1('monthly','2026-11-30','collections');
 ASSERT s->>'status'='WITHHELD' AND NOT s?'reason';
 BEGIN PERFORM public.ei_periodic_retrieve_v1(id); RAISE EXCEPTION 'wrong issuer'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.ei_periodic_generate_v1('weekly','2026-12-13'); RAISE EXCEPTION 'viewer'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claims','{"role":"authenticated","sub":"00000000-0000-0000-0000-000000000003"}',true);
 BEGIN PERFORM public.ei_periodic_report_context_v1('daily','2026-12-14'); RAISE EXCEPTION 'entry'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET LOCAL ROLE anon;
DO $$ BEGIN
 ASSERT NOT EXISTS (SELECT FROM pg_proc WHERE pronamespace='public'::regnamespace
   AND proname LIKE 'ei_periodic_%' AND has_function_privilege(current_user,oid,'EXECUTE'));
END $$;
ROLLBACK;
