-- Isolated PostgreSQL only; never run in production.
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.actor',true),'')::uuid $$;
CREATE FUNCTION public.ei_can_read_executive() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT auth.uid() IS NOT NULL AND current_setting('test.entry',true)='yes' $$;
CREATE FUNCTION public.ei_capabilities() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT jsonb_build_object('lenses',jsonb_build_object('sales',jsonb_build_object('view',true),'finance',jsonb_build_object('view',current_setting('test.finance',true)='yes')),'specialized','{}'::jsonb) $$;
CREATE FUNCTION public.ei_sales_period_groups(p_from date,p_to date) RETURNS TABLE(n bigint,n_amb bigint,billed_amount numeric,source_max_inserted_at timestamptz) LANGUAGE sql STABLE AS $$ SELECT 1::bigint,0::bigint,100::numeric,statement_timestamp() WHERE p_from<=p_to $$;
GRANT USAGE ON SCHEMA auth TO authenticated;
