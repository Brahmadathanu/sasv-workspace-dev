-- Supplemental upstream fixtures for the existing exact R3/R4 replay.
-- Shared projections use typed sanitized source rows. All governed reporting,
-- Finance and KYC boundaries are installed from their registered migrations.
GRANT USAGE ON SCHEMA app_private TO service_role;
ALTER TABLE public.etl_jobs ENABLE ROW LEVEL SECURITY;
CREATE POLICY etl_jobs_read_all ON public.etl_jobs FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) IS NOT NULL);
CREATE FUNCTION public.is_etl_admin(p_user uuid) RETURNS boolean STABLE LANGUAGE sql AS $$
  SELECT p_user='00000000-0000-0000-0000-000000000098'::uuid
$$;
INSERT INTO public.etl_jobs(id,job_type,vreg_date_extracted,status,created_at)
VALUES (1,'UPSERT_VREG_SALES',current_date,'done',now());
CREATE SCHEMA costing;
CREATE SCHEMA extensions;
CREATE EXTENSION btree_gist WITH SCHEMA extensions;
CREATE TABLE costing.scheme_master (id bigint primary key,scheme_name text,is_active boolean);
INSERT INTO costing.scheme_master VALUES (1,'Fixture scheme',true);
INSERT INTO public.regions VALUES (31,'OK','Outside Kerala');
UPDATE public.regions SET name='Inside Kerala' WHERE code='IK';
INSERT INTO public.godowns VALUES (52,'HO_OK','Fixture outside',31);
UPDATE public.godowns SET code='HO_IK' WHERE id=41;

CREATE FUNCTION public.app_has_permission_core(p_user_id uuid,p_target text,p_mode text DEFAULT 'view')
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT coalesce((SELECT CASE p_mode WHEN 'view' THEN can_view WHEN 'edit' THEN can_edit END
    FROM public.user_permissions_canonical WHERE user_id=p_user_id AND target=p_target),false)
$$;
CREATE OR REPLACE FUNCTION public.app_has_permission(t text,m text)
RETURNS boolean LANGUAGE sql SET search_path=pg_catalog AS $$
  SELECT public.app_has_permission_core(auth.uid(),t,m)
$$;
CREATE FUNCTION public.is_admin() RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT auth.uid()='00000000-0000-0000-0000-000000000099'::uuid
$$;
ALTER TABLE public.permission_targets ENABLE ROW LEVEL SECURITY;
CREATE POLICY pt_read_authenticated ON public.permission_targets FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) IS NOT NULL);
ALTER TABLE public.user_permissions_canonical ENABLE ROW LEVEL SECURITY;
CREATE POLICY upc_select_admin_or_self ON public.user_permissions_canonical FOR SELECT TO authenticated
  USING (public.is_admin() OR user_id=(SELECT auth.uid()));
CREATE POLICY upc_admin_insert ON public.user_permissions_canonical FOR INSERT TO authenticated
  WITH CHECK (public.is_admin());
CREATE POLICY upc_admin_update ON public.user_permissions_canonical FOR UPDATE TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY upc_admin_delete ON public.user_permissions_canonical FOR DELETE TO authenticated
  USING (public.is_admin());
GRANT SELECT,INSERT,UPDATE,DELETE ON public.user_permissions_canonical TO authenticated;

CREATE TABLE public.tally_fg_transfer_voucher_lines(as_of_date date,transfer_amount numeric,voucher_date date);
CREATE TABLE public.tally_rm_stock_snapshot(id integer);
CREATE TABLE public.tally_plm_stock_snapshot(id integer);
CREATE TABLE public.tally_consumables_stock_snapshot(id integer);
CREATE TABLE public.tally_fuel_stock_snapshot(id integer);
CREATE TABLE public.sku_stock_snapshot(id integer);
INSERT INTO public.tally_rm_stock_snapshot VALUES (1);
INSERT INTO public.sku_stock_snapshot VALUES (1);
CREATE MATERIALIZED VIEW app_private.mv_tally_fg_transfer_snapshot_latest AS
  SELECT transfer_date FROM public.v_fg_transfer_reconciliation;
CREATE VIEW public.v_tally_fg_transfer_normalized AS
  SELECT * FROM app_private.mv_tally_fg_transfer_snapshot_latest;
GRANT SELECT ON public.v_tally_fg_transfer_normalized,app_private.mv_tally_fg_transfer_snapshot_latest TO authenticated;
DO $$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['tally_group_outstanding_snapshot','tally_expenses_snapshot',
    'tally_sales_vreg_snapshot','tally_fg_transfer_voucher_lines','tally_rm_stock_snapshot',
    'tally_plm_stock_snapshot','tally_consumables_stock_snapshot','tally_fuel_stock_snapshot','sku_stock_snapshot'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',relation);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING ((SELECT auth.uid()) IS NOT NULL)',
      relation||'_authenticated_read',relation);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated,service_role',relation);
  END LOOP;
END $$;

CREATE VIEW public.sales_monthly WITH (security_invoker=true) AS SELECT * FROM app_private.sales_monthly;
CREATE VIEW public.v_sdv_sales_enriched AS SELECT * FROM app_private.sales_monthly;
CREATE VIEW public.v_sdv_dim_month AS SELECT DISTINCT month_start FROM app_private.sales_monthly;
CREATE VIEW public.v_sdv_freshness AS SELECT max(source_max_inserted_at) AS fresh FROM app_private.sales_monthly;
CREATE VIEW public.v_sales_monthly_clean AS SELECT sku_id,qty_units FROM app_private.sales_monthly;
CREATE VIEW public.v_fill_inputs AS SELECT * FROM public.v_sales_monthly_clean;
CREATE VIEW public.v_sku_recent_stats AS SELECT sku_id,avg(qty_units) AS qty FROM app_private.sales_monthly GROUP BY sku_id;
CREATE VIEW public.v_industries_monthly_sku_valued AS SELECT sku_id,qty_units FROM app_private.sales_monthly;
CREATE VIEW public.v_proc_vendor_alias_unmapped_from_outstanding AS
  SELECT DISTINCT vendor_name FROM public.tally_group_outstanding_snapshot;
CREATE FUNCTION public.refresh_sales_monthly() RETURNS void LANGUAGE sql AS
  $$REFRESH MATERIALIZED VIEW app_private.sales_monthly$$;
CREATE FUNCTION public.refresh_sales_monthly_both() RETURNS void LANGUAGE sql AS
  $$SELECT public.refresh_sales_monthly()$$;
GRANT EXECUTE ON FUNCTION public.refresh_sales_monthly(), public.refresh_sales_monthly_both() TO service_role;

-- Production-value cache lookup is the only branch reached on an empty cost fixture.
CREATE TABLE costing.v_costing_period_run_status(period_start date,approved_run_id bigint,approved_run_valuation_date date);
GRANT SELECT ON public.sales_monthly,public.v_sdv_sales_enriched,public.v_sdv_dim_month,public.v_sdv_freshness,
  public.v_sales_monthly_clean,public.v_fill_inputs,public.v_sku_recent_stats,public.v_industries_monthly_sku_valued,
  public.v_proc_vendor_alias_unmapped_from_outstanding TO authenticated;

INSERT INTO public.tally_group_outstanding_snapshot(id,as_of_date,group_name,bill_date_text,bill_ref,vendor_name,outstanding_amount_value,source_key)
VALUES (901,current_date,'Sundry Debtors','14-Oct-26','BILL','Acme Co. LTD',-975,'fixture-contact'),
       (902,current_date,'Sundry Debtors','14-Oct-26','BILL','Second Ledger',-25,'fixture-second');

-- Captured production Admin Console RPC definitions. Identities and audit rows
-- are synthetic and confined to the ephemeral test database.
ALTER TABLE public.user_permissions_canonical ADD COLUMN meta jsonb NOT NULL DEFAULT '{}';
CREATE TABLE auth.users(id uuid primary key,email text);
INSERT INTO auth.users VALUES
  ('00000000-0000-0000-0000-000000000040','ei-test-user@example.test');
CREATE TYPE public.hub_access_level AS ENUM ('none','view','use');
CREATE TABLE public.admin_audit(action_type text,admin_user_id uuid,target_user_id uuid,details text);
INSERT INTO public.permission_targets(key,kind,label)
  VALUES ('module:admin-console','module','Admin Console');
INSERT INTO public.user_permissions_canonical(user_id,target,can_view,can_edit)
  VALUES ('00000000-0000-0000-0000-000000000099','module:admin-console',true,true);
CREATE OR REPLACE FUNCTION public.is_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1
    from public.user_permissions_canonical p
    where p.user_id = auth.uid()
      and p.target  = 'module:admin-console'
      and p.can_view = true
  );
$function$;

CREATE OR REPLACE FUNCTION public.revoke_user_access(p_user_id uuid, p_utility_key text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_target text;
begin
  if not public.is_admin() then
    raise exception 'Access denied: Admin privileges required';
  end if;

  v_target := public.normalize_target_key(p_utility_key);

  delete from public.user_permissions_canonical
  where user_id = p_user_id and target = v_target;

  insert into public.admin_audit(action_type, admin_user_id, target_user_id, details)
  values (
    'REVOKE',
    auth.uid(),
    p_user_id,
    'revoked via revoke_user_access: ' || v_target
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.normalize_target_key(p_key text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'public', 'public', 'pg_temp'
AS $function$
declare
  raw text := lower(trim(coalesce(p_key,'')));
  prefix text;
  slug text;
begin
  if raw = '' then
    raise exception 'Empty target key';
  end if;

  if raw like 'module:%' then
    prefix := 'module:';
    slug := substr(raw, 8);
  elsif raw like 'role:%' then
    prefix := 'role:';
    slug := substr(raw, 6);
  else
    prefix := 'module:';
    slug := raw;
  end if;

  slug := lower(trim(slug));

  -- Convert underscores/spaces to hyphens
  slug := replace(slug, '_', '-');
  slug := replace(slug, ' ', '-');

  -- Remove any characters other than a-z, 0-9, hyphen
  slug := regexp_replace(slug, '[^a-z0-9\-]+', '', 'g');

  -- Collapse multiple hyphens
  slug := regexp_replace(slug, '\-+', '-', 'g');

  -- Trim hyphens
  slug := trim(both '-' from slug);

  if slug = '' then
    raise exception 'Invalid target key after normalization: %', p_key;
  end if;

  return prefix || slug;
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_user_access_by_email_key(p_email text, p_utility_key text, p_level hub_access_level)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_user uuid;
  v_target text;
  v_can_view boolean;
  v_can_edit boolean;
  v_action text;
begin
  if not public.is_admin() then
    raise exception 'Access denied: Admin privileges required';
  end if;

  select id into v_user
  from auth.users
  where lower(email) = lower(p_email)
  limit 1;

  if v_user is null then
    raise exception 'User with email % not found (has the user signed in at least once?)', p_email;
  end if;

  v_target := public.normalize_target_key(p_utility_key);

  if p_level = 'use' then
    v_can_view := true;  v_can_edit := true;  v_action := 'GRANT';
  elsif p_level = 'view' then
    v_can_view := true;  v_can_edit := false; v_action := 'GRANT';
  elsif p_level = 'none' then
    delete from public.user_permissions_canonical
    where user_id = v_user and target = v_target;

    -- audit (server guaranteed)
    insert into public.admin_audit(action_type, admin_user_id, target_user_id, details)
    values (
      'REVOKE',
      auth.uid(),
      v_user,
      'revoked via set_user_access_by_email_key: ' || v_target
    );

    return;
  else
    raise exception 'Invalid level %', p_level;
  end if;

  insert into public.user_permissions_canonical(user_id, target, can_view, can_edit, meta)
  values (
    v_user, v_target, v_can_view, v_can_edit,
    jsonb_build_object('granted_by', auth.uid(), 'via', 'set_user_access_by_email_key')
  )
  on conflict (user_id, target)
  do update set
    can_view = excluded.can_view,
    can_edit = excluded.can_edit,
    meta = coalesce(public.user_permissions_canonical.meta,'{}'::jsonb) || excluded.meta;

  -- audit (server guaranteed)
  insert into public.admin_audit(action_type, admin_user_id, target_user_id, details)
  values (
    v_action,
    auth.uid(),
    v_user,
    'set ' || v_target || ' to ' || p_level::text || ' via set_user_access_by_email_key'
  );
end;
$function$;
REVOKE ALL ON FUNCTION public.set_user_access_by_email_key(text,text,public.hub_access_level),
  public.revoke_user_access(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.set_user_access_by_email_key(text,text,public.hub_access_level),
  public.revoke_user_access(uuid,text) TO authenticated;
