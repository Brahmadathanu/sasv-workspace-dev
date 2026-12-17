\set ON_ERROR_STOP on
-- Dedicated disposable clone only. No production connection.
DO $$ BEGIN ASSERT current_database()='bank_http_fixture'; END $$;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.actor',true),'')::uuid $$;
CREATE OR REPLACE FUNCTION public.app_is_external_reviewer() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT coalesce(current_setting('test.external',true)='yes',false) $$;
CREATE OR REPLACE FUNCTION public.app_has_permission(text,text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT current_setting('test.ops',true)='yes' $$;
CREATE OR REPLACE FUNCTION public.ei_can_read_executive() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT auth.uid() IS NOT NULL AND current_setting('test.entry',true)='yes' $$;
CREATE OR REPLACE FUNCTION public.ei_capabilities() RETURNS jsonb LANGUAGE sql STABLE AS $$
 SELECT jsonb_build_object('entry',jsonb_build_object('view',public.ei_can_read_executive(),'edit',true),
 'lenses', (SELECT jsonb_object_agg(k,jsonb_build_object('view',k='sales' OR current_setting('test.full',true)='yes'))
 FROM unnest(ARRAY['sales','production','materials','finished_goods','alerts','finance']) k),
 'specialized',jsonb_build_object('export',jsonb_build_object('view',current_setting('test.export',true)='yes'),
 'kyc',jsonb_build_object('view',true),'kyc_export',jsonb_build_object('view',true)),
 'controls',jsonb_build_object('finance_export',current_setting('test.finance_export',true)='yes'))
$$;

\set bank_http_fixture true
\ir pipeline_materials_acceptance.sql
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

