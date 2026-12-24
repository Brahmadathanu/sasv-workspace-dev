-- Disposable fixture only (never a linked database): PostgREST connection role, claim-based identity and permission stand-ins, and the minimal PR tables
-- of the S5 writer.  Included by ind-final-641-http-prep.sql inside the migrated fixture transaction.
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='fixture_api_ind641f') THEN CREATE ROLE fixture_api_ind641f LOGIN NOINHERIT PASSWORD 'fixture-only'; END IF; END $$;
GRANT anon, authenticated, service_role TO fixture_api_ind641f;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA app_private TO authenticated, service_role;   -- as in production; PostgREST exposes only public
-- the identity and the module permission come from the signed token's claims, exactly where production reads them
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid $$;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
CREATE OR REPLACE FUNCTION public.require_permission(p_module text, p_edit boolean) RETURNS void LANGUAGE plpgsql STABLE AS $$
BEGIN IF auth.uid() IS DISTINCT FROM '00000000-0000-0000-0000-0000000000f1'::uuid THEN RAISE EXCEPTION 'Permission denied' USING ERRCODE='42501'; END IF; END $$;
CREATE OR REPLACE FUNCTION public.app_has_permission(text,text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT auth.uid()='00000000-0000-0000-0000-0000000000f1'::uuid $$;
CREATE OR REPLACE FUNCTION public.ei_can_read_executive() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT auth.uid()='00000000-0000-0000-0000-0000000000f1'::uuid $$;
-- the S5 PR tables (minimal) for the deployed writer
CREATE TABLE public.proc_pr_header(pr_id bigserial PRIMARY KEY, pr_number text, status text, effective_from_date date, horizon_start_month date, horizon_end_month date,
  material_class_id integer, generation_filters jsonb, notes text, created_by uuid, updated_by uuid);
CREATE TABLE public.proc_pr_ccf_generation_evidence(pr_id bigint, material_class_id integer, stock_item_id bigint, uom_id bigint, baseline_mrp_qty numeric, recommended_qty numeric, decision text, evidence jsonb);
CREATE TABLE public.proc_pr_line(pr_id bigint, material_class_id integer, stock_item_id bigint, uom_id bigint, system_suggested_qty numeric, requested_qty numeric, manual_delta_qty numeric, manual_reason text);
GRANT SELECT ON public.proc_pr_header, public.proc_pr_ccf_generation_evidence, public.proc_pr_line TO service_role;
-- grants of the deployed planner entry points, as in production
REVOKE ALL ON FUNCTION public.proc_pec_s5_review_plan(date,date,integer,text,text,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.proc_pec_s5_review_plan(date,date,integer,text,text,boolean) TO authenticated;
REVOKE ALL ON FUNCTION public.proc_pec_s5_unified_plan(date,date,integer,text,text,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.proc_pec_s5_unified_plan(date,date,integer,text,text,boolean) TO authenticated;
GRANT SELECT ON public.inv_stock_item_alias TO authenticated, service_role;
GRANT SELECT ON public.v_stock_current_by_item, public.v_item_consumption_ind_monthly TO authenticated, service_role;
-- the executive entry and lens capabilities of the editor, from the token (as the periodic API harness does)
CREATE OR REPLACE FUNCTION public.ei_capabilities() RETURNS jsonb LANGUAGE sql STABLE AS $$
 SELECT jsonb_build_object('entry',jsonb_build_object('view',public.ei_can_read_executive(),'edit',issuer),
 'lenses',(SELECT jsonb_object_agg(k,jsonb_build_object('view',issuer)) FROM unnest(ARRAY['finance','sales','production','materials','finished_goods','alerts']) k),
 'specialized',jsonb_build_object('export',jsonb_build_object('view',issuer)),
 'controls',jsonb_build_object('finance_export',issuer))
 FROM (SELECT auth.uid()='00000000-0000-0000-0000-0000000000f1'::uuid issuer) x $$;
-- table reads of the invoker (production: authenticated reads the inventory tables under RLS); the two unit maps stay unreadable to the API roles, as in production
GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated, service_role;
REVOKE ALL ON public.inv_tally_uom_alias, public.inv_item_tally_uom_map FROM authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.inv_stock_item_alias TO authenticated, service_role;
