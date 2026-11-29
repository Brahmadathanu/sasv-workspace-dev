BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = pg_catalog, public;

-- Freeze assignment writes while checking collisions and copying effective access.
LOCK TABLE public.permission_targets, public.user_permissions_canonical IN SHARE ROW EXCLUSIVE MODE;

DO $transition_preflight$
BEGIN
  IF (SELECT count(*) FROM public.permission_targets
      WHERE is_assignable AND key IN ('module:executive-mis-dashboard','role:ei-debtor-kyc',
        'role:ei-debtor-commercial')) <> 3 THEN
    RAISE EXCEPTION 'EI transition requires the three existing assignable targets';
  END IF;
  IF EXISTS (SELECT 1 FROM public.user_permissions_canonical
       WHERE target='module:executive-mis-dashboard' AND can_edit AND can_view IS DISTINCT FROM true) THEN
    RAISE EXCEPTION 'Resolve anomalous edit-only EI entry assignments before cutover' USING ERRCODE='23514';
  END IF;
END;
$transition_preflight$;

INSERT INTO public.permission_targets (key, kind, label, is_assignable, meta)
SELECT target, 'role', 'Executive Intelligence — ' || label, true,
       jsonb_build_object('module_key','executive-mis-dashboard','confidential',true,
                          'ei_group',group_name,'ei_key',capability)
FROM (VALUES
  ('role:ei-lens-overview','lenses','overview','Overview'),
  ('role:ei-lens-materials','lenses','materials','Materials Inventory'),
  ('role:ei-lens-finished-goods','lenses','finished_goods','Finished Goods'),
  ('role:ei-lens-production','lenses','production','Production Performance'),
  ('role:ei-lens-sales','lenses','sales','Sales Performance'),
  ('role:ei-lens-finance','lenses','finance','Finance'),
  ('role:ei-lens-alerts','lenses','alerts','Management Alerts'),
  ('role:ei-debtor-lifecycle','specialized','lifecycle','Debtor lifecycle and verification'),
  ('role:ei-debtor-master','specialized','master','Debtor classification master'),
  ('role:ei-debtor-identity','specialized','identity','Debtor identity and aliases'),
  ('role:ei-debtor-audit','specialized','audit','Debtor audit history'),
  ('role:ei-export','specialized','export','Data export')
) AS targets(target,group_name,capability,label);

UPDATE public.permission_targets
SET meta = coalesce(meta,'{}') || jsonb_build_object('ei_group','specialized','ei_key',
  CASE key WHEN 'role:ei-debtor-kyc' THEN 'kyc' ELSE 'commercial' END)
WHERE key IN ('role:ei-debtor-kyc','role:ei-debtor-commercial');

-- Legacy module view gave every lens read. Copy mode to analytical targets.
-- Legacy KYC and commercial privileges supply only the previously effective operations.
-- Review the sensitive-role rows in the transition receipt before applying.
WITH legacy AS MATERIALIZED (
  SELECT user_id, coalesce(can_edit,false) AS module_edit,
    public.app_has_permission_core(user_id,'role:ei-debtor-kyc','view')
      OR public.app_has_permission_core(user_id,'role:ei-debtor-kyc','edit') AS kyc,
    public.app_has_permission_core(user_id,'role:ei-debtor-kyc','edit') AS kyc_edit,
    public.app_has_permission_core(user_id,'role:ei-debtor-commercial','view')
      OR public.app_has_permission_core(user_id,'role:ei-debtor-commercial','edit') AS commercial
  FROM public.user_permissions_canonical
  WHERE target='module:executive-mis-dashboard' AND can_view
), grants AS (
  SELECT user_id, t.key AS target, module_edit AS can_edit
  FROM legacy CROSS JOIN public.permission_targets t
  WHERE t.meta->>'ei_group'='lenses' AND t.key IN (
    'role:ei-lens-overview','role:ei-lens-materials','role:ei-lens-finished-goods',
    'role:ei-lens-production','role:ei-lens-sales','role:ei-lens-finance','role:ei-lens-alerts')
  UNION ALL SELECT user_id,'role:ei-export',false FROM legacy
  UNION ALL SELECT user_id,'role:ei-debtor-lifecycle',true FROM legacy WHERE kyc_edit
  UNION ALL SELECT user_id,'role:ei-debtor-master',kyc_edit FROM legacy WHERE kyc
  UNION ALL SELECT user_id,'role:ei-debtor-identity',kyc_edit FROM legacy WHERE kyc
  UNION ALL SELECT user_id,'role:ei-debtor-audit',false FROM legacy WHERE kyc OR commercial
), copied AS (
  INSERT INTO public.user_permissions_canonical(user_id,target,can_view,can_edit)
  SELECT user_id,target,true,can_edit FROM grants RETURNING target,can_edit
)
SELECT target,count(*) FILTER (WHERE NOT can_edit) AS view_only,count(*) FILTER (WHERE can_edit) AS full_use
FROM copied GROUP BY target ORDER BY target;

CREATE FUNCTION app_private.ei_has_capability(p_target text,p_mode text DEFAULT 'view')
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT auth.uid() IS NOT NULL
     AND coalesce(auth.jwt()->>'is_anonymous','false') <> 'true'
     AND (coalesce(public.app_has_permission('module:executive-mis-dashboard','view'),false)
          OR coalesce(public.app_has_permission('module:executive-mis-dashboard','edit'),false))
     AND (p_target IS NULL OR coalesce(public.app_has_permission(p_target,p_mode),false)
          OR (p_mode='view' AND coalesce(public.app_has_permission(p_target,'edit'),false)));
$$;

-- SET ROLE survives SECURITY DEFINER. current_user alone would trust the function owner.
CREATE FUNCTION app_private.ei_reporting_job()
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT auth.uid() IS NULL AND coalesce(auth.jwt()->>'is_anonymous','false') <> 'true'
     AND (current_setting('role')='service_role'
          OR (current_setting('role')='none' AND session_user IN ('postgres','service_role')));
$$;

CREATE FUNCTION app_private.ei_read_lens(p_lens text)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT app_private.ei_reporting_job() OR app_private.ei_has_capability('role:ei-lens-' || p_lens);
$$;

REVOKE ALL ON FUNCTION app_private.ei_has_capability(text,text),app_private.ei_reporting_job(),
  app_private.ei_read_lens(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION app_private.ei_has_capability(text,text),app_private.ei_reporting_job(),
  app_private.ei_read_lens(text) TO authenticated,service_role;

CREATE FUNCTION public.ei_capabilities()
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  WITH flags AS (
    SELECT meta->>'ei_group' AS group_name, meta->>'ei_key' AS capability,
           app_private.ei_has_capability(key,'view') AS can_view,
           app_private.ei_has_capability(key,'edit') AS can_edit
    FROM public.permission_targets
    WHERE is_assignable AND meta->>'module_key'='executive-mis-dashboard'
      AND meta->>'ei_group' IN ('lenses','specialized')
  ), grouped AS (
    SELECT group_name,jsonb_object_agg(capability,jsonb_build_object('view',can_view,'edit',can_edit)) AS capabilities
    FROM flags GROUP BY group_name
  )
  SELECT jsonb_build_object(
    'entry',jsonb_build_object('view',app_private.ei_has_capability(NULL),
      'edit',app_private.ei_has_capability(NULL) AND public.app_has_permission('module:executive-mis-dashboard','edit')),
    'scope','all',
    'lenses',(SELECT capabilities FROM grouped WHERE group_name='lenses'),
    'specialized',(SELECT capabilities FROM grouped WHERE group_name='specialized'),
    'allowed_source_sections',coalesce((SELECT jsonb_agg(capability ORDER BY capability)
      FROM flags WHERE group_name='lenses' AND capability NOT IN ('overview','alerts') AND can_view),'[]'),
    'controls',jsonb_build_object(
      'finance_export',app_private.ei_has_capability('role:ei-lens-finance')
        AND app_private.ei_has_capability('role:ei-export'),
      'debtor_lifecycle',app_private.ei_has_capability('role:ei-debtor-kyc','edit')
        AND app_private.ei_has_capability('role:ei-debtor-lifecycle','edit'),
      'debtor_balance',app_private.ei_has_capability('role:ei-debtor-kyc')
        AND app_private.ei_has_capability('role:ei-lens-finance')),
    'alert_handling_supported',false);
$$;
REVOKE ALL ON FUNCTION public.ei_capabilities() FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.ei_capabilities() TO authenticated;

CREATE OR REPLACE FUNCTION public.ei_can_read_executive()
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT app_private.ei_reporting_job() OR app_private.ei_has_capability(NULL);
$$;

CREATE OR REPLACE FUNCTION public.ei_can_read_sales()
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT app_private.ei_read_lens('sales');
$$;

CREATE OR REPLACE FUNCTION public.ei_sales_access()
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path=pg_catalog AS $$
BEGIN
  IF NOT app_private.ei_read_lens('sales') THEN
    RAISE EXCEPTION 'Sales access denied' USING ERRCODE='42501';
  END IF;
  RETURN jsonb_build_object('executive',app_private.ei_has_capability(NULL),'sales',true);
END;
$$;

CREATE OR REPLACE FUNCTION app_private.ei_debtor_require(p_target text,p_mode text)
RETURNS void LANGUAGE plpgsql STABLE SET search_path=pg_catalog AS $$
BEGIN
  IF NOT app_private.ei_has_capability(p_target,p_mode) THEN
    RAISE EXCEPTION 'Debtor access denied' USING ERRCODE='42501';
  END IF;
END;
$$;

-- Stock and production operational view rights continue through their originating modules.
-- EI-specific reporting views and RPCs enforce their own lens independently.
DO $boundaries$
DECLARE
  boundary record;
  definition text;
  original constant text := 'public.ei_can_read_executive()';
BEGIN
  FOR boundary IN SELECT * FROM (VALUES
    ('v_mis_finance_tab_summary','finance'),
    ('v_mis_financial_position','finance'),
    ('v_mis_expense_position','finance'),
    ('v_mis_finance_outstanding_detail','finance'),
    ('v_mis_finance_outstanding_party_summary','finance'),
    ('v_mis_inventory_position','materials'),
    ('v_mis_inventory_tab_summary','materials'),
    ('v_mis_fg_inventory_position','finished-goods'),
    ('v_mis_finished_goods_tab_summary','finished-goods'),
    ('v_mis_production_position','production'),
    ('v_mis_production_tab_summary','production'),
    ('v_mis_batch_pipeline','production'),
    ('v_mis_sales_position','sales'),
    ('v_mis_sales_tab_summary','sales')
  ) AS views(relation_name,lens) LOOP
    -- Deparse with public excluded to obtain schema-qualified predicates and references.
    PERFORM set_config('search_path','pg_catalog',true);
    definition := pg_get_viewdef(format('public.%I',boundary.relation_name)::regclass);
    IF strpos(definition,original)=0 THEN RAISE EXCEPTION 'EI view authorization drift on %',boundary.relation_name; END IF;
    EXECUTE format('CREATE OR REPLACE VIEW public.%I AS %s',boundary.relation_name,
      replace(definition,original,format('app_private.ei_read_lens(%L)',boundary.lens)));
  END LOOP;

  FOR boundary IN SELECT * FROM (VALUES
    ('public.get_mis_finance_party_page(text,text,integer,integer,integer,integer,bigint,bigint,bigint,text,text,bigint)','finance'),
    ('app_private.ei_debtor_ageing_date(date,text,integer[],integer,integer)','finance'),
    ('public.get_mis_inventory_item_page(text,text,integer,integer)','materials'),
    ('public.get_mis_finished_goods_sku_page(text,text,integer,integer)','finished-goods'),
    ('public.get_mis_sales_product_page(text,integer,integer)','sales')
  ) AS functions(signature,lens) LOOP
    definition := pg_get_functiondef(boundary.signature::regprocedure);
    IF strpos(definition,original)=0 THEN RAISE EXCEPTION 'EI RPC authorization drift on %',boundary.signature; END IF;
    EXECUTE replace(definition,original,format('app_private.ei_read_lens(%L)',boundary.lens));
  END LOOP;
END;
$boundaries$;

-- Finance-only users must be able to use the same snapshot date as Overview.
CREATE FUNCTION app_private.ei_finance_snapshot_date()
RETURNS date LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT financial_position_date FROM app_private.mv_mis_executive_summary
  WHERE (SELECT app_private.ei_read_lens('finance')) LIMIT 1;
$$;
REVOKE ALL ON FUNCTION app_private.ei_finance_snapshot_date() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION app_private.ei_finance_snapshot_date() TO authenticated,service_role;

DO $finance_date$
DECLARE
  definition text := pg_get_functiondef('app_private.ei_debtor_ageing_date(date,text,integer[],integer,integer)'::regprocedure);
  original constant text := '(select financial_position_date from public.mv_mis_executive_summary limit 1)';
BEGIN
  IF strpos(definition,original)=0 THEN RAISE EXCEPTION 'EI Finance snapshot date drift'; END IF;
  EXECUTE replace(definition,original,'app_private.ei_finance_snapshot_date()');
END;
$finance_date$;

DO $debtor_policies$
DECLARE
  relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['state','district','godown_district','area','type'] LOOP
    EXECUTE format('ALTER POLICY ei_debtor_finance_read ON public.%I USING ((SELECT
      app_private.ei_read_lens(''finance'') OR app_private.ei_has_capability(''role:ei-debtor-kyc'')
      OR app_private.ei_has_capability(''role:ei-debtor-master'') OR
      app_private.ei_has_capability(''role:ei-debtor-commercial'')))','ei_debtor_'||relation);
  END LOOP;
  FOREACH relation IN ARRAY ARRAY['ei_debtor','ei_debtor_alias','ei_debtor_classification','ei_debtor_kyc'] LOOP
    EXECUTE format('ALTER POLICY ei_debtor_finance_read ON public.%I USING ((SELECT app_private.ei_read_lens(''finance'')))',relation);
  END LOOP;
END;
$debtor_policies$;

-- Finance uses the projected classification identifiers and lifecycle in its
-- existing view. Seal underlying alias history, notes and attribution.
ALTER VIEW public.v_mis_finance_outstanding_detail SET (security_invoker=false);
ALTER VIEW public.v_mis_financial_position SET (security_invoker=false);
ALTER VIEW public.v_mis_expense_position SET (security_invoker=false);
ALTER VIEW app_private.ei_debtor_classification_effective SET (security_invoker=false);
REVOKE SELECT ON public.ei_debtor,public.ei_debtor_alias,public.ei_debtor_classification,
  app_private.ei_debtor_classification_effective FROM PUBLIC,anon,authenticated;
REVOKE SELECT (debtor_id,lifecycle_status) ON public.ei_debtor_kyc FROM PUBLIC,anon,authenticated;

-- Preserve canonical view columns and NULL denied source values, including dates.
CREATE OR REPLACE VIEW public.mv_mis_executive_summary
WITH (security_invoker=false,security_barrier=true) AS
SELECT s.mis_summary_id,
  CASE WHEN a.finance AND a.sales AND a.materials AND a.finished_goods AND a.production THEN s.report_generated_date END AS report_generated_date,
  CASE WHEN a.finance THEN s.financial_position_date END AS financial_position_date,
  CASE WHEN a.finance THEN s.payables_sundry_creditors END AS payables_sundry_creditors,
  CASE WHEN a.finance THEN s.receivables_sundry_debtors END AS receivables_sundry_debtors,
  CASE WHEN a.finance THEN s.net_sundry_position END AS net_sundry_position,
  CASE WHEN a.finance THEN s.expense_position_date END AS expense_position_date,
  CASE WHEN a.finance THEN s.financial_year_start END AS financial_year_start,
  CASE WHEN a.finance THEN s.direct_expenses_fy_position END AS direct_expenses_fy_position,
  CASE WHEN a.finance THEN s.indirect_expenses_fy_position END AS indirect_expenses_fy_position,
  CASE WHEN a.finance THEN s.total_expenses_fy_position END AS total_expenses_fy_position,
  CASE WHEN a.sales THEN s.sales_position_date END AS sales_position_date,
  CASE WHEN a.sales THEN s.sales_month_start END AS sales_month_start,
  CASE WHEN a.sales THEN s.sales_month_end END AS sales_month_end,
  CASE WHEN a.sales THEN s.sales_value_latest_day END AS sales_value_latest_day,
  CASE WHEN a.sales THEN s.sales_value_month_to_date END AS sales_value_month_to_date,
  CASE WHEN a.sales THEN s.sales_units_latest_day END AS sales_units_latest_day,
  CASE WHEN a.sales THEN s.sales_units_month_to_date END AS sales_units_month_to_date,
  CASE WHEN a.materials THEN s.raw_material_inventory_value END AS raw_material_inventory_value,
  CASE WHEN a.materials THEN s.packing_material_inventory_value END AS packing_material_inventory_value,
  CASE WHEN a.materials THEN s.consumables_inventory_value END AS consumables_inventory_value,
  CASE WHEN a.materials THEN s.fuel_inventory_value END AS fuel_inventory_value,
  CASE WHEN a.materials THEN s.manufacturing_inventory_value END AS manufacturing_inventory_value,
  CASE WHEN a.finished_goods THEN s.fg_inventory_value_overall END AS fg_inventory_value_overall,
  CASE WHEN a.finished_goods THEN s.fg_stock_units_overall END AS fg_stock_units_overall,
  CASE WHEN a.finished_goods THEN s.fg_items_below_1_month_cover END AS fg_items_below_1_month_cover,
  CASE WHEN a.finished_goods THEN s.fg_items_above_6_month_cover END AS fg_items_above_6_month_cover,
  CASE WHEN a.production THEN s.active_pipeline_batch_count END AS active_pipeline_batch_count,
  CASE WHEN a.production THEN s.not_initiated_batch_count END AS not_initiated_batch_count,
  CASE WHEN a.production THEN s.work_in_process_batch_count END AS work_in_process_batch_count,
  CASE WHEN a.production THEN s.finished_goods_bulk_batch_count END AS finished_goods_bulk_batch_count,
  CASE WHEN a.production THEN s.bottled_stock_batch_count END AS bottled_stock_batch_count,
  CASE WHEN a.production THEN s.overdue_work_in_process_batch_count END AS overdue_work_in_process_batch_count,
  CASE WHEN a.production THEN s.production_report_month_start END AS production_report_month_start,
  CASE WHEN a.production THEN s.production_report_month_end END AS production_report_month_end,
  CASE WHEN a.production THEN s.planning_month_start END AS planning_month_start,
  CASE WHEN a.production THEN s.planning_period_status END AS planning_period_status,
  CASE WHEN a.production THEN s.planned_production_base_qty END AS planned_production_base_qty,
  CASE WHEN a.production THEN s.bulk_produced_base_qty END AS bulk_produced_base_qty,
  CASE WHEN a.production THEN s.transferred_to_finished_goods_base_qty END AS transferred_to_finished_goods_base_qty,
  CASE WHEN a.production THEN s.transferred_to_finished_goods_value END AS transferred_to_finished_goods_value,
  CASE WHEN a.production THEN s.bulk_production_achievement_pct END AS bulk_production_achievement_pct,
  CASE WHEN a.production THEN s.fg_transfer_achievement_pct END AS fg_transfer_achievement_pct,
  CASE WHEN a.finance AND a.sales AND a.materials AND a.finished_goods AND a.production THEN s.mv_refreshed_at END AS mv_refreshed_at,
  CASE WHEN a.finance AND a.sales AND a.materials AND a.finished_goods AND a.production THEN s.executive_summary_note END AS executive_summary_note
FROM app_private.mv_mis_executive_summary s
CROSS JOIN (SELECT
  app_private.ei_read_lens('finance') AS finance,
  app_private.ei_read_lens('sales') AS sales,
  app_private.ei_read_lens('materials') AS materials,
  app_private.ei_read_lens('finished-goods') AS finished_goods,
  app_private.ei_read_lens('production') AS production) a
WHERE (SELECT app_private.ei_read_lens('overview'));

-- On the actor-checked private mutations, enforce grants at the actual write.

CREATE OR REPLACE FUNCTION app_private.ei_debtor_save(p_id bigint, p_revision bigint, p_class jsonb, p_profile jsonb, p_action text, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  k public.ei_debtor_kyc%rowtype;
  c public.ei_debtor_classification%rowtype;
  v_actor uuid := auth.uid();
  v_next text;
  v_valid boolean;
  v_state_id bigint;
  v_derived_state_id bigint;
  v_profile jsonb;
begin
  perform app_private.ei_debtor_require('role:ei-debtor-kyc','edit');
  perform app_private.ei_debtor_set_reason(p_reason);
  if p_action is null or p_action not in ('SAVE','ACTIVATE','INACTIVATE') then
    raise exception 'Invalid lifecycle action' using errcode='22023';
  end if;
  if p_action in ('ACTIVATE','INACTIVATE') then
    perform app_private.ei_debtor_require('role:ei-debtor-lifecycle','edit');
  end if;
  perform 1 from public.ei_debtor where id=p_id for update;
  if not found then raise exception 'Unknown debtor' using errcode='22023'; end if;
  select * into k from public.ei_debtor_kyc where debtor_id=p_id;
  perform app_private.ei_debtor_check_revision(coalesce(k.revision,0),p_revision);
  v_next := coalesce(k.lifecycle_status,'DRAFT');
  if (p_action='ACTIVATE' and v_next='ACTIVE')
     or (p_action='INACTIVATE' and (v_next<>'ACTIVE' or p_class is not null or p_profile is not null)) then
    raise exception 'Invalid lifecycle transition' using errcode='22023';
  end if;

  select * into c from public.ei_debtor_classification where debtor_id=p_id;
  if p_class is not null then
    perform app_private.ei_debtor_validate_keys(p_class,array['region_id','godown_id','district_id','area_id','type_id','state_id']);
    c := jsonb_populate_record(null::public.ei_debtor_classification,p_class);
    if c.district_id is not null then
      select d.state_id into v_derived_state_id from public.ei_debtor_district d
        where d.id=c.district_id;
    else
      select st.id into v_derived_state_id from public.ei_debtor_state st
        where st.region_id=c.region_id and st.state_name='Kerala';
    end if;
    if p_class ? 'state_id' then
      v_state_id := (p_class->>'state_id')::bigint;
      if v_derived_state_id is not null and v_state_id is distinct from v_derived_state_id then
        raise exception 'State does not match region or district' using errcode='23514';
      end if;
      if c.district_id is null and v_derived_state_id is null then
        c.draft_state_id := v_state_id;
      end if;
    end if;
  end if;
  if p_action='ACTIVATE' then v_next := 'ACTIVE';
  elsif p_action='INACTIVATE' then v_next := 'INACTIVE'; end if;
  if p_class is not null or v_next='ACTIVE' then
    perform app_private.ei_debtor_lock_hierarchy(c);
  end if;
  if p_class is not null then
    insert into public.ei_debtor_classification(debtor_id,region_id,godown_id,district_id,area_id,type_id,draft_state_id,reason,updated_by)
    values(p_id,c.region_id,c.godown_id,c.district_id,c.area_id,c.type_id,c.draft_state_id,btrim(p_reason),v_actor)
    on conflict(debtor_id) do update
      set region_id=excluded.region_id,godown_id=excluded.godown_id,district_id=excluded.district_id,
          area_id=excluded.area_id,type_id=excluded.type_id,draft_state_id=excluded.draft_state_id,reason=excluded.reason,
          updated_by=v_actor,updated_at=now(),revision=ei_debtor_classification.revision+1;
  end if;
  select is_valid into v_valid from app_private.ei_debtor_classification_effective where debtor_id=p_id;
  if v_next='ACTIVE' and not coalesce(v_valid,false) then
    raise exception 'Complete valid region, godown, state, district, area and debtor type required' using errcode='23514';
  end if;
  if p_profile is not null then
    perform app_private.ei_debtor_validate_keys(p_profile,array[
      'business_name','contact_person','phone','alternate_phone','email','address_line_1','address_line_2',
      'locality','postal_code','state_name','country_name','gstin','notes','verification_status']);
    if exists (select 1 from jsonb_each(p_profile) q where jsonb_typeof(q.value) not in ('string','null')) then
      raise exception 'Profile values must be strings or null' using errcode='22023';
    end if;
    v_profile := app_private.ei_debtor_normalize_profile(p_profile);
    if v_profile ? 'verification_status'
       and coalesce(v_profile->>'verification_status','UNVERIFIED')
           is distinct from coalesce(k.verification_status,'UNVERIFIED') then
      perform app_private.ei_debtor_require('role:ei-debtor-lifecycle','edit');
    end if;
    k := jsonb_populate_record(k,v_profile);
  end if;
  insert into public.ei_debtor_kyc(
    debtor_id,business_name,contact_person,phone,alternate_phone,email,address_line_1,address_line_2,
    locality,postal_code,state_name,country_name,gstin,notes,verification_status,lifecycle_status,revision,
    status_reason,activated_at,activated_by,inactivated_at,inactivated_by,updated_by)
  values(p_id,k.business_name,k.contact_person,k.phone,k.alternate_phone,k.email,k.address_line_1,k.address_line_2,
    k.locality,k.postal_code,k.state_name,k.country_name,k.gstin,k.notes,coalesce(k.verification_status,'UNVERIFIED'),
    v_next,p_revision+1,btrim(p_reason),
    case when p_action='ACTIVATE' then now() else k.activated_at end,
    case when p_action='ACTIVATE' then v_actor else k.activated_by end,
    case p_action when 'INACTIVATE' then now() when 'ACTIVATE' then null else k.inactivated_at end,
    case p_action when 'INACTIVATE' then v_actor when 'ACTIVATE' then null else k.inactivated_by end,v_actor)
  on conflict(debtor_id) do update set
    business_name=excluded.business_name,contact_person=excluded.contact_person,phone=excluded.phone,
    alternate_phone=excluded.alternate_phone,email=excluded.email,address_line_1=excluded.address_line_1,
    address_line_2=excluded.address_line_2,locality=excluded.locality,postal_code=excluded.postal_code,
    state_name=excluded.state_name,country_name=excluded.country_name,gstin=excluded.gstin,notes=excluded.notes,
    verification_status=excluded.verification_status,lifecycle_status=excluded.lifecycle_status,
    revision=excluded.revision,status_reason=excluded.status_reason,activated_at=excluded.activated_at,
    activated_by=excluded.activated_by,inactivated_at=excluded.inactivated_at,inactivated_by=excluded.inactivated_by,
    updated_by=v_actor,updated_at=now();
  return jsonb_build_object('debtor_id',p_id,'revision',p_revision+1,'status',v_next,
                            'classification_valid',coalesce(v_valid,false));
end;
$function$;

CREATE OR REPLACE FUNCTION app_private.ei_debtor_alias_set(
  p_id bigint,p_party text,p_active boolean,p_revision bigint,p_reason text
) returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_key text := lower(btrim(p_party));
  v_alias public.ei_debtor_alias%rowtype;
  v_name text;
begin
  perform app_private.ei_debtor_require('role:ei-debtor-identity','edit');
  perform app_private.ei_debtor_set_reason(p_reason);
  if nullif(v_key,'') is null or p_active is null then
    raise exception 'Ledger alias and active flag required' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('ei-debtor-alias:'||v_key,0));
  perform 1 from public.ei_debtor where id=p_id for key share;
  if not found then raise exception 'Unknown debtor' using errcode='22023'; end if;
  select * into v_alias from public.ei_debtor_alias where party_key=v_key;
  if found and v_alias.debtor_id<>p_id then
    raise exception 'Ledger alias already belongs to another debtor' using errcode='23505';
  end if;
  perform app_private.ei_debtor_check_revision(coalesce(v_alias.revision,0),p_revision);
  if v_alias.is_primary or p_active is not distinct from v_alias.is_active or (p_revision=0 and not p_active) then
    raise exception 'Invalid alias transition' using errcode='22023';
  end if;
  if p_revision=0 then
    v_name := app_private.ei_debtor_observed_name(v_key);
    if v_name is null then raise exception 'Unknown Tally debtor ledger' using errcode='22023'; end if;
    insert into public.ei_debtor_alias(party_key,debtor_id,source_name) values(v_key,p_id,v_name) returning * into v_alias;
  else
    update public.ei_debtor_alias set is_active=p_active,revision=revision+1
    where party_key=v_key returning * into v_alias;
  end if;
  return to_jsonb(v_alias);
end;
$$;

CREATE OR REPLACE FUNCTION app_private.ei_debtor_master_set(
  p_kind text,p_id bigint,p_godown_id integer,p_revision bigint,p_data jsonb,p_reason text
) returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_result jsonb;
  v_parent bigint;
  v_active boolean;
  v_state public.ei_debtor_state%rowtype;
begin
  perform app_private.ei_debtor_require('role:ei-debtor-master','edit');
  perform app_private.ei_debtor_set_reason(p_reason);
  if p_revision is null or p_revision<0 or (p_kind is distinct from 'coverage' and
    (p_godown_id is not null or ((p_id is null)<>(p_revision=0)))) then
    raise exception 'Invalid master identity or revision' using errcode='22023';
  end if;
  if p_data ? 'is_active' and jsonb_typeof(p_data->'is_active')<>'boolean' then
    raise exception 'is_active must be boolean' using errcode='22023';
  end if;
  v_active := (p_data->>'is_active')::boolean;
  case p_kind
    when 'state' then
      perform app_private.ei_debtor_validate_keys(p_data,array['is_active']);
      if p_revision=0 or v_active is null then
        raise exception 'State maintenance requires an existing State and is_active' using errcode='22023';
      end if;
      update public.ei_debtor_state st set is_active=v_active,revision=st.revision+1
      where id=p_id and revision=p_revision returning to_jsonb(st) into v_result;
    when 'district' then
      perform app_private.ei_debtor_validate_keys(p_data,
        case when p_revision=0 then array['region_id','state_id','state_name','district_name','is_active']
             else array['state_name','state_id','district_name','is_active'] end);
      if p_revision=0 then
        select * into v_state from public.ei_debtor_state st where st.region_id=(p_data->>'region_id')::int and st.is_active
          and (case when p_data?'state_id' then st.id=(p_data->>'state_id')::bigint else lower(st.state_name)=lower(btrim(p_data->>'state_name')) end) for share;
        if not found or (p_data->>'state_name' is not null and lower(v_state.state_name)<>lower(btrim(p_data->>'state_name'))) then raise exception 'Invalid state' using errcode='23514'; end if;
        insert into public.ei_debtor_district as d(region_id,state_id,state_name,district_name,is_active)
        values ((p_data->>'region_id')::int,v_state.id,v_state.state_name,
                btrim(p_data->>'district_name'),coalesce(v_active,true))
        returning to_jsonb(d) into v_result;
      else
        if exists(select 1 from public.ei_debtor_district d where d.id=p_id and ((p_data?'state_id' and (p_data->>'state_id')::bigint is distinct from d.state_id) or (p_data?'state_name' and lower(btrim(p_data->>'state_name')) is distinct from lower(d.state_name)))) then raise exception 'District state is immutable' using errcode='23514'; end if;
        if v_active then
          perform 1 from public.ei_debtor_state st join public.ei_debtor_district d on d.state_id=st.id
            where d.id=p_id and st.is_active for share of st;
          if not found then raise exception 'Active State required' using errcode='23514'; end if;
        end if;
        update public.ei_debtor_district d
        set district_name=case when p_data?'district_name' then btrim(p_data->>'district_name') else d.district_name end,
            is_active=coalesce(v_active,d.is_active),revision=d.revision+1
        where id=p_id and revision=p_revision returning to_jsonb(d) into v_result;
      end if;
    when 'coverage' then
      perform app_private.ei_debtor_validate_keys(p_data,array['is_active']);
      if p_id is null or p_godown_id is null then
        raise exception 'District and godown IDs required' using errcode='22023';
      end if;
      if coalesce(v_active,true) then
        perform 1 from public.godowns g where g.id=p_godown_id for share;
        perform 1 from public.ei_debtor_state st join public.ei_debtor_district d on d.state_id=st.id
          where d.id=p_id and st.is_active for share of st;
        if not found then raise exception 'Active State required' using errcode='23514'; end if;
        perform 1 from public.ei_debtor_district d join public.godowns g on g.region_id=d.region_id
          where d.id=p_id and g.id=p_godown_id and d.is_active for share of d;
        if not found then raise exception 'Coverage requires a district in the godown region' using errcode='23514'; end if;
      end if;
      if p_revision=0 then
        insert into public.ei_debtor_godown_district as gd(godown_id,district_id,is_active)
        values (p_godown_id,p_id,coalesce(v_active,true)) returning to_jsonb(gd) into v_result;
      else
        update public.ei_debtor_godown_district gd set is_active=coalesce(v_active,gd.is_active),revision=gd.revision+1
        where godown_id=p_godown_id and district_id=p_id and revision=p_revision returning to_jsonb(gd) into v_result;
      end if;
    when 'area' then
      perform app_private.ei_debtor_validate_keys(p_data,
        case when p_revision=0 then array['district_id','area_name','is_active'] else array['area_name','is_active'] end);
      if p_revision=0 then
        v_parent := (p_data->>'district_id')::bigint;
      elsif v_active then
        select district_id into v_parent from public.ei_debtor_area where id=p_id;
      end if;
      if p_revision=0 or v_active then
        perform 1 from public.ei_debtor_state st join public.ei_debtor_district d on d.state_id=st.id
          where d.id=v_parent and st.is_active for share of st;
        if not found then raise exception 'Active State required' using errcode='23514'; end if;
        perform 1 from public.ei_debtor_district where id=v_parent and is_active for share;
        if not found then raise exception 'Active district required' using errcode='23514'; end if;
      end if;
      if p_revision=0 then
        insert into public.ei_debtor_area as a(district_id,area_name,is_active)
        values(v_parent,btrim(p_data->>'area_name'),coalesce(v_active,true)) returning to_jsonb(a) into v_result;
      else
        update public.ei_debtor_area a
        set area_name=case when p_data?'area_name' then btrim(p_data->>'area_name') else a.area_name end,
            is_active=coalesce(v_active,a.is_active),revision=a.revision+1
        where id=p_id and revision=p_revision returning to_jsonb(a) into v_result;
      end if;
    when 'type' then
      perform app_private.ei_debtor_validate_keys(p_data,
        case when p_revision=0 then array['code','name','definition','is_active'] else array['name','definition','is_active'] end);
      if p_revision=0 then
        insert into public.ei_debtor_type as t(code,name,definition,is_active)
        values(upper(btrim(p_data->>'code')),btrim(p_data->>'name'),btrim(p_data->>'definition'),coalesce(v_active,true))
        returning to_jsonb(t) into v_result;
      else
        update public.ei_debtor_type t
        set name=case when p_data?'name' then btrim(p_data->>'name') else t.name end,
            definition=case when p_data?'definition' then btrim(p_data->>'definition') else t.definition end,
            is_active=coalesce(v_active,t.is_active),revision=t.revision+1
        where id=p_id and revision=p_revision returning to_jsonb(t) into v_result;
      end if;
    else
      raise exception 'Unknown master kind' using errcode='22023';
  end case;
  if v_result is null then raise exception 'Stale master revision' using errcode='40001'; end if;
  return v_result;
end;
$$;

CREATE OR REPLACE FUNCTION app_private.ei_debtor_audit_page(
  p_entity text,p_id bigint,p_limit integer,p_offset integer
) returns jsonb language plpgsql stable security definer set search_path = pg_catalog, public as $$
declare
  v_result jsonb;
begin
  perform app_private.ei_debtor_require('role:ei-debtor-audit','view');
  if p_entity in ('ei_debtor_type_terms','ei_debtor_terms_override') then
    perform app_private.ei_debtor_require('role:ei-debtor-commercial','view');
  elsif p_entity in ('ei_debtor','ei_debtor_alias') then
    perform app_private.ei_debtor_require('role:ei-debtor-identity','view');
  elsif p_entity in ('ei_debtor_state','ei_debtor_district','ei_debtor_godown_district','ei_debtor_area','ei_debtor_type') then
    perform app_private.ei_debtor_require('role:ei-debtor-master','view');
  elsif p_entity in ('ei_debtor_classification','ei_debtor_kyc') then
    perform app_private.ei_debtor_require('role:ei-debtor-kyc','view');
  else
    raise exception 'Unknown audit entity' using errcode='22023';
  end if;
  perform app_private.ei_debtor_page_check(p_limit,p_offset,200);
  with page as (
    select * from public.ei_debtor_audit a where a.entity_name=p_entity and (p_id is null or a.entity_id=p_id)
    order by a.id desc limit p_limit offset p_offset
  )
  select jsonb_build_object('total_rows',(select count(*) from public.ei_debtor_audit a
    where a.entity_name=p_entity and (p_id is null or a.entity_id=p_id)),
    'rows',coalesce(jsonb_agg(to_jsonb(page) order by id desc),'[]')) into v_result from page;
  return v_result;
end;
$$;

CREATE OR REPLACE FUNCTION app_private.ei_debtor_profile(p_id bigint)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog, public as $$
declare
  v_result jsonb;
begin
  perform app_private.ei_debtor_require('role:ei-debtor-kyc','view');
  select jsonb_build_object('identity',to_jsonb(d),'classification',to_jsonb(c)-'is_valid','profile',to_jsonb(k),
    'revision',coalesce(k.revision,0),'status',coalesce(k.lifecycle_status,'DRAFT'),
    'classification_valid',coalesce(c.is_valid,false),
    'aliases',CASE WHEN app_private.ei_has_capability('role:ei-debtor-identity') THEN (select coalesce(jsonb_agg(to_jsonb(a) order by a.is_primary desc,a.party_key),'[]')
               from public.ei_debtor_alias a where a.debtor_id=d.id) END)
  into v_result
  from public.ei_debtor d
  left join app_private.ei_debtor_classification_effective c on c.debtor_id=d.id
  left join public.ei_debtor_kyc k on k.debtor_id=d.id
  where d.id=p_id;
  return v_result;
end;
$$;

CREATE OR REPLACE FUNCTION public.ei_debtor_lookups()
returns jsonb language plpgsql stable set search_path = pg_catalog, public as $$
begin
  if not (app_private.ei_has_capability('role:ei-lens-finance')
       or app_private.ei_has_capability('role:ei-debtor-kyc')
       or app_private.ei_has_capability('role:ei-debtor-master')
       or app_private.ei_has_capability('role:ei-debtor-commercial')) then
    raise exception 'Classification lookup access denied' using errcode='42501';
  end if;
  return jsonb_build_object(
    'regions',(select coalesce(jsonb_agg(to_jsonb(r) order by code),'[]') from public.regions r),
    'godowns',(select coalesce(jsonb_agg(to_jsonb(g) order by code),'[]') from public.godowns g),
    'states',(select coalesce(jsonb_agg(to_jsonb(st) order by state_name,id),'[]') from public.ei_debtor_state st),
    'districts',(select coalesce(jsonb_agg(to_jsonb(d) order by state_name,district_name,id),'[]') from public.ei_debtor_district d),
    'coverage',(select coalesce(jsonb_agg(to_jsonb(c) order by godown_id,district_id),'[]') from public.ei_debtor_godown_district c),
    'areas',(select coalesce(jsonb_agg(to_jsonb(a) order by area_name,id),'[]') from public.ei_debtor_area a),
    'types',(select coalesce(jsonb_agg(to_jsonb(t) order by name,id),'[]') from public.ei_debtor_type t));
end;
$$;

CREATE OR REPLACE FUNCTION public.ei_debtor_register_page(p_search text DEFAULT ''::text, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0, p_sort text DEFAULT 'name_asc'::text, p_region_id integer DEFAULT NULL::integer, p_godown_id integer DEFAULT NULL::integer, p_district_id bigint DEFAULT NULL::bigint, p_area_id bigint DEFAULT NULL::bigint, p_type_id bigint DEFAULT NULL::bigint, p_partition text DEFAULT 'all'::text, p_state_id bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_result jsonb;
  v_finance boolean := app_private.ei_has_capability('role:ei-lens-finance');
begin
  perform app_private.ei_debtor_require('role:ei-debtor-kyc','view');
  if p_sort is null or p_sort not in ('name_asc','name_desc','balance_asc','balance_desc') then raise exception 'Invalid sort' using errcode='22023'; end if;
  if not v_finance and p_sort in ('balance_asc','balance_desc') then
    raise exception 'Finance permission required for balance sorting' using errcode='42501';
  end if;
  perform app_private.ei_debtor_page_check(p_limit,p_offset,200);
  perform app_private.ei_debtor_partition_check(p_partition,p_region_id,p_godown_id,p_district_id,p_area_id,p_type_id,p_state_id);
  with outstanding as materialized (
    select coalesce(d.debtor_id,matched.debtor_id) as debtor_id,
      lower(btrim(d.party_name)) as party_key,d.party_name,d.report_date,d.bill_count,
      d.signed_outstanding_tally_value,d.kyc_status
    from public.v_mis_finance_outstanding_party_summary d
    left join public.ei_debtor_alias matched on matched.party_key=lower(btrim(d.party_name))
    where v_finance and d.group_name='Sundry Debtors'
  ), registered as (
    select a.debtor_id,max(o.report_date) as report_date,sum(o.bill_count)::bigint as bill_count,
      coalesce(sum(o.signed_outstanding_tally_value),0) as signed_amount
    from public.ei_debtor_alias a join outstanding o on o.party_key=a.party_key and a.is_active
    group by a.debtor_id
  ), candidates as (
    select e.id as debtor_id,e.ledger_name,lower(btrim(e.ledger_name)) as party_key,
      r.report_date,case when v_finance then coalesce(r.bill_count,0) end as bill_count,
      case when v_finance then coalesce(r.signed_amount,0) end as signed_amount,
      app_private.ei_debtor_effective_status(k.lifecycle_status,c.is_valid) as kyc_status,
      c.region_id,c.godown_id,c.district_id,c.area_id,c.type_id,c.state_id,c.state_name,coalesce(nullif(btrim(k.business_name),''),e.ledger_name) as display_name
    from public.ei_debtor e
    left join registered r on r.debtor_id=e.id
    left join app_private.ei_debtor_classification_effective c on c.debtor_id=e.id
    left join public.ei_debtor_kyc k on k.debtor_id=e.id
    union all
    select null,min(o.party_name),o.party_key,max(o.report_date),sum(o.bill_count)::bigint,
      coalesce(sum(o.signed_outstanding_tally_value),0),'UNMAPPED',null,null,null,null,null,null,null,min(o.party_name)
    from outstanding o where o.debtor_id is null and nullif(o.party_key,'') is not null group by o.party_key
  ), scoped as materialized (
    select * from candidates e where (e.ledger_name ilike '%'||coalesce(btrim(p_search),'')||'%' or e.display_name ilike '%'||coalesce(btrim(p_search),'')||'%'
      or exists (select 1 from public.ei_debtor_alias a where a.debtor_id=e.debtor_id
                 and a.source_name ilike '%'||coalesce(btrim(p_search),'')||'%'))
      and app_private.ei_debtor_filter(e.kyc_status,e.region_id,e.godown_id,e.district_id,e.area_id,e.type_id,
        p_region_id,p_godown_id,p_district_id,p_area_id,p_type_id,p_partition,e.state_id,p_state_id)
  ), ordered as (
    select scoped.*,row_number() over (order by
      case when p_sort='name_desc' then party_key end desc,
      case when p_sort='balance_asc' then abs(signed_amount) end,
      case when p_sort='balance_desc' then abs(signed_amount) end desc,
      party_key,debtor_id) as sort_position
    from scoped
  ), page as (
    select * from ordered order by sort_position limit p_limit offset p_offset
  )
  select jsonb_build_object('total_rows',(select count(*) from scoped),
    'rows',coalesce(jsonb_agg(to_jsonb(page)-'sort_position' order by sort_position),'[]')) into v_result from page;
  return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.ei_management_alerts()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE result jsonb;
BEGIN
 IF NOT app_private.ei_has_capability('role:ei-lens-alerts') THEN RAISE EXCEPTION 'Executive access denied' USING ERRCODE='42501'; END IF;
 WITH allowed AS MATERIALIZED (
 SELECT app_private.ei_has_capability('role:ei-lens-materials') AS materials,
        app_private.ei_has_capability('role:ei-lens-production') AS production,
        app_private.ei_has_capability('role:ei-lens-finished-goods') AS finished_goods,
        app_private.ei_has_capability('role:ei-lens-finance') AS finance,
        app_private.ei_has_capability('role:ei-debtor-kyc') AS kyc
 ), inventory AS (
 SELECT CASE WHEN count(*)=1 THEN max(report_date) END AS report_date,CASE WHEN count(*)=1 THEN max(valuation_gap_item_count) END AS valuation_gap_item_count,CASE WHEN count(*)=1 THEN max(unclassified_item_count) END AS unclassified_item_count,CASE WHEN count(*)=1 THEN max(duplicate_item_row_count) END AS duplicate_item_row_count,CASE WHEN count(*)=1 THEN max(missing_item_id_count) END AS missing_item_id_count FROM public.v_mis_inventory_tab_summary WHERE (SELECT materials FROM allowed)
 ), pipeline AS (
 SELECT CASE WHEN count(*)=1 THEN max(overdue_work_in_process_batch_count) END AS overdue_work_in_process_batch_count FROM public.v_mis_batch_pipeline WHERE (SELECT production FROM allowed)
 ), fg AS (
 SELECT count(*) AS observed_groups,count(*) FILTER(WHERE recon_status='MISSING_LOG') AS missing_log_groups,max(transfer_date) AS evidence_date
 FROM public.v_fg_transfer_reconciliation WHERE transfer_date>=date_trunc('month',current_date)::date AND transfer_date<=current_date AND (SELECT finished_goods FROM allowed)
 ), debtor_kyc AS (
 SELECT max(report_date) AS evidence_date,
   count(DISTINCT coalesce('debtor:'||debtor_id,'ledger:'||nullif(lower(btrim(party_name)),'')))
     FILTER (WHERE group_name='Sundry Debtors' AND kyc_status<>'ACTIVE') AS findings,
   coalesce(sum(outstanding_amount_tally_value) FILTER (WHERE group_name='Sundry Debtors' AND kyc_status<>'ACTIVE'),0)
     * CASE WHEN sum(outstanding_amount_tally_value) FILTER (WHERE group_name='Sundry Debtors')<0 THEN -1 ELSE 1 END AS exposure_amount
 FROM public.v_mis_finance_outstanding_detail WHERE (SELECT finance FROM allowed)
 ), alerts AS (
 SELECT v.key,v.label,i.report_date AS evidence_date,v.findings FROM inventory i CROSS JOIN LATERAL (VALUES
 ('inventory.valuation_gap','Inventory valuation gaps',i.valuation_gap_item_count),
 ('inventory.unclassified','Unclassified inventory',i.unclassified_item_count),
 ('inventory.duplicate_identity','Duplicate inventory identities',i.duplicate_item_row_count),
 ('inventory.missing_identity','Missing inventory identities',i.missing_item_id_count)) v(key,label,findings) WHERE (SELECT materials FROM allowed)
 UNION ALL SELECT 'production.overdue_wip','Overdue work in process',current_date,overdue_work_in_process_batch_count FROM pipeline WHERE (SELECT production FROM allowed)
 UNION ALL SELECT 'fg.missing_log','FG transfer groups missing production log',evidence_date,CASE WHEN observed_groups>0 THEN missing_log_groups END FROM fg WHERE (SELECT finished_goods FROM allowed)
 UNION ALL SELECT 'finance.debtor_kyc_incomplete','Outstanding debtors without active KYC',evidence_date,
   CASE WHEN evidence_date IS NOT NULL THEN findings END FROM debtor_kyc WHERE (SELECT finance FROM allowed)
 )
 SELECT jsonb_build_object('catalogue','INVENTORY_WIP_FG_INTEGRITY','coverage','PARTIAL_CATALOGUE','rows',coalesce(jsonb_agg(to_jsonb(alerts)||jsonb_build_object('state',CASE WHEN findings IS NULL THEN 'UNAVAILABLE' WHEN findings>0 THEN 'REVIEW' ELSE 'CLEAR' END,'severity','REVIEW_ONLY') || CASE WHEN key='finance.debtor_kyc_incomplete' THEN jsonb_build_object(
   'exposure_amount',(SELECT CASE WHEN evidence_date IS NOT NULL THEN exposure_amount END FROM debtor_kyc),
   'deep_link',CASE WHEN (SELECT kyc FROM allowed) THEN jsonb_build_object('lens','finance','panel','debtor-kyc','partition','unclassified') END) ELSE '{}'::jsonb END
 ORDER BY key),'[]'::jsonb)) INTO result FROM alerts;
 RETURN result;
END $function$;

CREATE OR REPLACE FUNCTION public.get_mis_production_value_summary(p_report_month date, p_as_of_date date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_month date;
  v_cutoff date;
  v_run bigint;
  v_valuation date;
  v_result jsonb;
BEGIN
  IF NOT app_private.ei_has_capability('role:ei-lens-production') THEN
    RAISE EXCEPTION 'MIS view permission required' USING ERRCODE = '42501';
  END IF;
  IF p_report_month IS NULL OR p_report_month <> date_trunc('month',p_report_month::timestamp)::date THEN
    RAISE EXCEPTION 'report month must be the first of the month' USING ERRCODE = '22023';
  END IF;
  v_month := p_report_month;
  v_cutoff := least(
    coalesce(p_as_of_date, (now() at time zone 'Asia/Kolkata')::date),
    (now() at time zone 'Asia/Kolkata')::date,
    (v_month + interval '1 month - 1 day')::date
  );
  IF v_cutoff < v_month THEN
    RAISE EXCEPTION 'as-of date before report month' USING ERRCODE = '22023';
  END IF;
  -- Adjacent previous month: do not accept a draft or arbitrary client run ID.
  -- The bounded preview is not a frozen valuation snapshot: historical
  -- source adjustments after the cutoff are NOT automatically reconstructed.
  SELECT s.approved_run_id,s.approved_run_valuation_date
    INTO v_run,v_valuation
  FROM costing.v_costing_period_run_status s
  WHERE s.period_start = (v_month - interval '1 month')::date
    AND s.approved_run_id IS NOT NULL;
  IF v_run IS NULL THEN
    RETURN jsonb_build_object(
      'report_month',v_month,'as_of_date',v_cutoff,
      'status','NO_PREVIOUS_MONTH_APPROVED_COST','plan_status','LIVE_INDICATIVE',
      'completed_reference_value',NULL,'plan_achievement_pct',NULL,
      'comparability','NOT_COMPARABLE'
    );
  END IF;

  WITH
  rm AS (
    SELECT product_id,min(rm_cost_per_base_unit) r,max(rm_cost_per_base_unit) max_r
    FROM costing.sku_material_cost_snapshot WHERE refresh_run_id=v_run GROUP BY product_id
  ),
  labour AS (
    SELECT product_id,
           product_direct_labour_allocation/nullif(monthly_product_base_qty,0) r
    FROM costing.product_direct_labour_workload_snapshot WHERE refresh_run_id=v_run
  ),
  production_oh AS (
    SELECT product_id,min(production_overhead_cost_per_base_uom) r,
           max(production_overhead_cost_per_base_uom) max_r
    FROM costing.sku_production_overhead_allocation_snapshot
    WHERE refresh_run_id=v_run GROUP BY product_id
  ),
  qc AS (
    SELECT product_id,qc_cost_per_product_base_uom r
    FROM costing.product_qc_allocation_snapshot WHERE refresh_run_id=v_run
  ),
  conv AS (
    SELECT product_id,min(internal_conversion_cost_per_product_base_uom) r,
           max(internal_conversion_cost_per_product_base_uom) max_r
    FROM costing.sku_internal_material_conversion_snapshot
    WHERE refresh_run_id=v_run GROUP BY product_id
  ),
  stores AS (
    SELECT a.product_id,
           sum(a.monthly_sku_allocation_amount*w.rm_workload_units /
                nullif(w.unified_workload_units,0)) /
             nullif(sum(w.monthly_sku_base_qty),0) r,
           count(*) filter (where a.allocation_status <> 'READY'
             or w.allocation_status <> 'READY' or w.monthly_sku_base_qty <= 0
             or w.unified_workload_units <= 0 or w.rm_workload_units < 0
             or w.pm_workload_units < 0
             or abs(w.rm_workload_units+w.pm_workload_units-w.unified_workload_units)>0.000001)
             invalid_count
    FROM costing.sku_materials_stores_allocation_snapshot a
    JOIN costing.sku_materials_stores_workload_snapshot w
      ON w.refresh_run_id=a.refresh_run_id AND w.sku_id=a.sku_id
    WHERE a.refresh_run_id=v_run
    GROUP BY a.product_id
  ),
  rate AS (
    SELECT p.id product_id,p.uom_base base_uom,
      CASE WHEN rm.r>0 AND rm.r=rm.max_r AND l.r>=0
         AND oh.r>=0 AND oh.r=oh.max_r AND q.r>=0
         AND c.r>=0 AND c.r=c.max_r AND s.r>=0 AND s.invalid_count=0
        THEN rm.r+l.r+oh.r+q.r+c.r+s.r ELSE NULL END per_base
    FROM public.products p
    LEFT JOIN rm ON rm.product_id=p.id
    LEFT JOIN labour l ON l.product_id=p.id
    LEFT JOIN production_oh oh ON oh.product_id=p.id
    LEFT JOIN qc q ON q.product_id=p.id
    LEFT JOIN conv c ON c.product_id=p.id
    LEFT JOIN stores s ON s.product_id=p.id
  ),
  -- Live product planning view was measured >6s in read-only EXPLAIN ANALYZE
  -- under a bounded test; invoking it makes the authenticated 8s RPC time out.
  -- G7 does not yet have an approved frozen plan. Do NOT substitute a stale
  -- forecast or an ungoverned override sum. Therefore publish plan as NULL.
  -- When the governed sealed plan exists, use that immutable read model here.
  receipt AS (
    SELECT l.id,l.product_id,l.qty_base qty,l.uom
    FROM public.fg_bulk_stock_ledger l
    WHERE l.movement_date >= v_month::timestamp AT TIME ZONE 'Asia/Kolkata'
      AND l.movement_date < (v_cutoff+1)::timestamp AT TIME ZONE 'Asia/Kolkata'
      AND l.source_table='daily_work_log'
      AND l.reason_code='FG bulk storage' AND l.qty_base>0
  ),
  priced_receipt AS (
    SELECT rec.*, CASE WHEN rec.uom=r.base_uom THEN rec.qty*r.per_base END value
    FROM receipt rec LEFT JOIN rate r ON r.product_id=rec.product_id
  ),
  -- Historical corrections exist. If an update/delete is present during the
  -- report range, withhold receipt monetary subtotal pending event lineage parity.
  correction AS (
    SELECT count(*) n FROM public.fg_bulk_stock_ledger l
    WHERE l.movement_date >= v_month::timestamp AT TIME ZONE 'Asia/Kolkata'
      AND l.movement_date < (v_cutoff+1)::timestamp AT TIME ZONE 'Asia/Kolkata'
      AND l.source_table='daily_work_log'
      AND l.reason_code IN ('FG bulk storage (update)',
           'FG bulk storage (delete)','FG bulk storage (In Storage)')
  ),
  -- The full reconciliation view requires very expensive historical aggregation.
  -- Use the latest complete Tally voucher snapshot observed by requested as-of.
  -- This yields Tally book amount, NOT log-matching/valuation exception evidence.
  transfer_snapshot AS (
    SELECT max(t.as_of_date) as_of_date
    FROM public.tally_fg_transfer_voucher_lines t
    WHERE t.as_of_date<=v_cutoff
  ),
  transfer AS (
    SELECT t.transfer_amount book_transfer_value,t.voucher_date,
           t.as_of_date
    FROM public.tally_fg_transfer_voucher_lines t
    JOIN transfer_snapshot s ON t.as_of_date=s.as_of_date
    WHERE t.voucher_date>=v_month AND t.voucher_date<=v_cutoff
  )
  SELECT jsonb_build_object(
      'report_month',v_month,'as_of_date',v_cutoff,
      'approved_cost_run_id',v_run,'approved_cost_valuation_date',v_valuation,
      'status','BULK_RECEIPT_COVERED_REFERENCE','plan_status','UNAVAILABLE_PENDING_FROZEN_PLAN',
      'component_policy','RM_STORES_PM_EXCLUDED',
      'planned_product_count',NULL,
      'planned_unvalued_count',NULL,
      'planned_reference_covered_value',NULL,
      'receipt_event_count',(SELECT count(*) FROM priced_receipt),
      'receipt_unvalued_count',(SELECT count(*) FROM priced_receipt WHERE value IS NULL),
      'receipt_correction_event_count',(SELECT n FROM correction),
      'receipt_reference_covered_value',
        CASE WHEN (SELECT n FROM correction)=0
             THEN (SELECT sum(value) FROM priced_receipt) ELSE NULL END,
      'receipt_value_status',
        CASE WHEN (SELECT n FROM correction)>0 THEN 'BLOCKED_CORRECTION_LINEAGE'
             WHEN (SELECT count(*) FROM priced_receipt WHERE value IS NULL)>0
             THEN 'PARTIAL_COVERAGE' ELSE 'COVERED_SUBTOTAL' END,
      'tally_fg_transfer_book_value',(SELECT sum(book_transfer_value) FROM transfer),
      'transfer_line_count',(SELECT count(*) FROM transfer),
      'tally_snapshot_as_of',(SELECT as_of_date FROM transfer_snapshot),
      'transfer_reconciliation_status','NOT_CHECKED_BY_BOOK_TOTAL',
      'transfer_missing_amount_lines',(SELECT count(*) FROM transfer
        WHERE book_transfer_value IS NULL),
      'completed_reference_value',NULL,
      'completed_status','NOT_VERIFIED',
      'plan_achievement_pct',NULL,
      'comparability','NOT_COMPARABLE'
  ) INTO v_result;
  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION app_private.ei_sales_refresh_job_status()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE result jsonb;
BEGIN
 IF NOT app_private.ei_read_lens('sales')
 THEN RAISE EXCEPTION 'Sales access denied' USING ERRCODE='42501'; END IF;
 SELECT jsonb_build_object('status',CASE WHEN NOT j.active THEN 'DISABLED' WHEN h.runid IS NULL THEN 'NO_RECORDED_RUN' ELSE h.status END,
 'active',j.active,'last_started_at',h.start_time,'last_finished_at',h.end_time)
 INTO result FROM cron.job j LEFT JOIN LATERAL (
 SELECT runid,status,start_time,end_time FROM cron.job_run_details h
 WHERE h.jobid=j.jobid AND h.username=j.username AND h.command=j.command
 ORDER BY h.runid DESC LIMIT 1
 ) h ON true WHERE j.jobid=17 AND j.username='postgres' AND j.command='select public.refresh_sales_monthly();';
 RETURN coalesce(result,jsonb_build_object('status','UNAVAILABLE_JOB_IDENTITY'));
END $function$;

-- Add one optional named argument to the canonical endpoint.
DROP FUNCTION public.get_mis_finance_bill_page(text,text,date,text,integer[],integer,integer,integer,integer,integer,integer,bigint,bigint,bigint,text,bigint);

create function public.get_mis_finance_bill_page(
  p_group_filter text default 'all',p_party text default null,p_as_of date default null,
  p_basis text default 'bill_date',p_bounds integer[] default array[30,60,90],
  p_age_min integer default null,p_age_max integer default null,p_limit integer default 100,p_offset integer default 0,
  p_region_id integer default null,p_godown_id integer default null,p_district_id bigint default null,
  p_area_id bigint default null,p_type_id bigint default null,p_partition text default 'all',p_state_id bigint default null, p_export boolean default false
) returns jsonb language plpgsql stable set search_path = pg_catalog, public as $$
declare
  v_date date := app_private.ei_debtor_ageing_date(p_as_of,p_basis,p_bounds,p_age_min,p_age_max);
  v_result jsonb;
begin
  if p_export is null then
    raise exception 'Invalid export flag' using errcode='22023';
  end if;
  if p_export and not app_private.ei_has_capability('role:ei-export') then
    raise exception 'Export access denied' using errcode='42501';
  end if;
  if p_group_filter is null or p_group_filter not in ('all','payables','receivables') then
    raise exception 'Invalid finance group' using errcode='22023';
  end if;
  perform app_private.ei_debtor_page_check(p_limit,p_offset,500);
  perform app_private.ei_debtor_partition_check(p_partition,p_region_id,p_godown_id,p_district_id,p_area_id,p_type_id,p_state_id);
  with scoped as materialized (
    select (b.bill).*,b.age as age_days,b.bucket_no,
      (b.bill).outstanding_amount_tally_value*b.company_polarity as company_amount,
      (b.bill).outstanding_amount_tally_value*b.party_polarity as party_amount
    from app_private.ei_debtor_ageing_bills(v_date,p_bounds,p_age_min,p_age_max,
      p_group_filter,'',p_party,p_region_id,p_godown_id,p_district_id,p_area_id,p_type_id,p_partition,p_state_id) b
    where b.selected
  ), page as (
    select * from scoped
    order by mis_group_name,party_name,age_days desc nulls last,bill_id limit p_limit offset p_offset
  )
  select jsonb_build_object('as_of',v_date,'total_rows',(select count(*) from scoped),
    'groups',(select coalesce(jsonb_agg(to_jsonb(g) order by group_name),'[]') from (
      select group_name,count(*) as bill_count,sum(outstanding_amount_tally_value) as signed_amount,
        sum(company_amount) as company_amount,sum(party_amount) as party_amount
      from scoped group by group_name) g),
    'rows',coalesce(jsonb_agg(to_jsonb(page) order by mis_group_name,party_name,age_days desc nulls last,bill_id),'[]'))
  into v_result from page;
  return v_result;
end;
$$;

REVOKE ALL ON FUNCTION public.get_mis_finance_bill_page(text,text,date,text,integer[],integer,integer,integer,integer,integer,integer,bigint,bigint,bigint,text,bigint,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.get_mis_finance_bill_page(text,text,date,text,integer[],integer,integer,integer,integer,integer,integer,bigint,bigint,bigint,text,bigint,boolean) TO authenticated,service_role;

-- The underlying Tally policies formerly admitted every signed-in identity.
-- Keep ETL write authority and the service worker ACLs from the existing policies.
CREATE FUNCTION app_private.ei_origin_read(VARIADIC p_targets text[])
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT auth.uid() IS NOT NULL
     AND coalesce(auth.jwt()->>'is_anonymous','false') <> 'true'
     AND EXISTS (SELECT 1 FROM unnest(p_targets) AS t(target)
       WHERE public.app_has_permission(t.target,'view'));
$$;
REVOKE ALL ON FUNCTION app_private.ei_origin_read(text[]) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION app_private.ei_origin_read(text[]) TO authenticated,service_role;

CREATE FUNCTION app_private.ei_read_material_stock()
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT app_private.ei_read_lens('materials') OR app_private.ei_origin_read(
    'module:stock-purchase-explorer','module:stock-checker','module:procurement-execution-console',
    'module:procurement-planning-workbench','module:production-planning-workbench',
    'module:material-cost-manager','module:cost-build-manager','module:costing-control-center',
    'module:tally-inv-mapping','module:manage-stock-items','module:mrp-material-board',
    'module:supply-batch-plan','module:rm-rebuild-dashboard','module:pm-rebuild-dashboard');
$$;
CREATE FUNCTION app_private.ei_read_fg_stock()
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT app_private.ei_read_lens('finished-goods') OR app_private.ei_origin_read(
    'module:stock-checker','module:forecast-console','module:fill-planner','module:production-planning-workbench',
    'module:supply-batch-plan','module:stockouts-risk','module:sop-dashboard','module:sales-runrate');
$$;
REVOKE ALL ON FUNCTION app_private.ei_read_material_stock(),app_private.ei_read_fg_stock() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION app_private.ei_read_material_stock(),app_private.ei_read_fg_stock() TO authenticated,service_role;

DO $stock_policies$
DECLARE
  relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['tally_rm_stock_snapshot','tally_plm_stock_snapshot',
    'tally_consumables_stock_snapshot','tally_fuel_stock_snapshot'] LOOP
    EXECUTE format('ALTER POLICY %I ON public.%I USING ((SELECT app_private.ei_read_material_stock()))',
      relation||'_authenticated_read',relation);
  END LOOP;
END;
$stock_policies$;
ALTER POLICY sku_stock_snapshot_authenticated_read ON public.sku_stock_snapshot
  USING ((SELECT app_private.ei_read_fg_stock()));

-- Finance consumes the guarded report projections for their selected groups and periods.
DROP POLICY tally_group_outstanding_snapshot_authenticated_read ON public.tally_group_outstanding_snapshot;
ALTER POLICY tally_expenses_snapshot_authenticated_read ON public.tally_expenses_snapshot
  USING ((SELECT app_private.ei_origin_read('module:costing-control-center','module:cost-build-manager')));
ALTER POLICY tally_sales_vreg_snapshot_authenticated_read ON public.tally_sales_vreg_snapshot
  USING ((SELECT app_private.ei_read_lens('sales') OR app_private.ei_origin_read('module:sales-data-viewer','module:sales-viewer','module:sales-runrate')));
ALTER POLICY tally_fg_transfer_voucher_lines_authenticated_read ON public.tally_fg_transfer_voucher_lines
  USING ((SELECT app_private.ei_read_lens('production') OR app_private.ei_read_lens('finished-goods')
    OR app_private.ei_origin_read('module:fg-transfer-reconciliation','role:fg-transfer-reconciliation')));

-- Keep the existing classification queue and supplier-name projection at their
-- originating boundaries. Their callers don't need the underlying report rows.
ALTER FUNCTION public.sales_item_scope_review(date,date,integer,integer) SECURITY DEFINER;
ALTER POLICY sales_item_scope_read ON public.sales_item_scope
  USING ((SELECT public.ei_can_read_sales() OR app_private.ei_origin_read('module:sales-item-classification')));

DO $classification$
DECLARE
  definition text;
  original constant text :=
    'COALESCE(public.app_has_permission(''module:executive-mis-dashboard''::text, ''view''::text), false)';
BEGIN
  definition := pg_get_viewdef('public.v_sales_item_classification'::regclass);
  IF strpos(definition,original)=0 THEN RAISE EXCEPTION 'Sales classification authorization drift'; END IF;
  EXECUTE 'CREATE OR REPLACE VIEW public.v_sales_item_classification AS ' ||
    replace(definition,original,'public.ei_can_read_sales()');
END;
$classification$;

-- Materialized views cannot have RLS. Keep one canonical materialization and
-- guard the public projections according to the fields each one publishes.
REVOKE SELECT ON app_private.sales_monthly,app_private.mv_tally_fg_transfer_snapshot_latest FROM PUBLIC,anon,authenticated;
ALTER FUNCTION public.ei_sales_refresh_status() SECURITY DEFINER;
-- Sales receives the existing bounded coverage projection. Operations users
-- continue to see the full job log, including diagnostics, under their own access.
ALTER FUNCTION public.ei_sales_coverage(date) SECURITY DEFINER;
ALTER POLICY etl_jobs_read_all ON public.etl_jobs
  USING ((SELECT app_private.ei_origin_read('module:operations-control','module:operations-monitor')
    OR public.is_etl_admin(auth.uid())));
GRANT EXECUTE ON FUNCTION app_private.ei_sales_refresh_job_status() TO service_role;
REVOKE EXECUTE ON FUNCTION public.refresh_sales_monthly(),public.refresh_sales_monthly_both() FROM PUBLIC,anon,authenticated;

DO $shared$
DECLARE
  boundary record;
  definition text;
BEGIN
  FOR boundary IN SELECT * FROM (VALUES
    ('sales_monthly',
      $gate$app_private.ei_read_lens('sales') OR app_private.ei_origin_read('module:sales-data-viewer','module:sales-viewer','module:sales-runrate')$gate$,false),
    ('v_sdv_sales_enriched',
      $gate$app_private.ei_origin_read('module:sales-data-viewer','module:sales-viewer','module:sales-runrate') OR app_private.ei_reporting_job()$gate$,false),
    ('v_sdv_dim_month',
      $gate$app_private.ei_origin_read('module:sales-data-viewer','module:sales-viewer','module:sales-runrate') OR app_private.ei_reporting_job()$gate$,false),
    ('v_sdv_freshness',
      $gate$app_private.ei_origin_read('module:sales-data-viewer','module:sales-viewer','module:sales-runrate') OR app_private.ei_reporting_job()$gate$,false),
    ('v_sales_monthly_clean',
      $gate$app_private.ei_origin_read('module:forecast-console','module:fill-planner') OR app_private.ei_reporting_job()$gate$,false),
    ('v_fill_inputs',
      $gate$app_private.ei_origin_read('module:fill-planner') OR app_private.ei_reporting_job()$gate$,true),
    ('v_sku_recent_stats',
      $gate$app_private.ei_origin_read('module:stock-checker','module:forecast-console','module:fill-planner',
        'module:production-planning-workbench','module:supply-batch-plan') OR app_private.ei_reporting_job()$gate$,false),
    ('v_industries_monthly_sku_valued',
      $gate$app_private.ei_origin_read('module:sales-data-viewer','module:sales-viewer') OR app_private.ei_reporting_job()$gate$,false),
    ('v_stock_checker',$gate$app_private.ei_read_fg_stock()$gate$,false),
    ('v_stock_current_by_item',$gate$app_private.ei_read_material_stock()$gate$,true),
    ('v_tally_fg_transfer_normalized',
      $gate$app_private.ei_origin_read('module:fg-transfer-reconciliation','role:fg-transfer-reconciliation',
        'module:production-execution-queue','module:production-planning-workbench','module:supply-batch-plan',
        'module:procurement-execution-console','module:procurement-planning-workbench','module:wip-stock',
        'module:fg-bulk-stock','module:bottled-stock','module:manage-bmr','module:plant-occupancy',
        'module:bmr-card-not-initiated','module:mis-batch-governance','module:mis-batch-stage-signer',
        'module:mis-fg-bulk-packing','module:mis-fg-excess-adjustment')
        OR app_private.ei_read_lens('production') OR app_private.ei_read_lens('finished-goods')$gate$,false),
    ('v_fg_transfer_reconciliation',
      $gate$app_private.ei_origin_read('module:fg-transfer-reconciliation','role:fg-transfer-reconciliation')
        OR app_private.ei_read_lens('production') OR app_private.ei_read_lens('finished-goods')$gate$,true),
    ('v_batch_canonical_in_process_keyed',
      $gate$app_private.ei_origin_read('module:production-execution-queue','module:production-planning-workbench',
        'module:procurement-execution-console','module:procurement-planning-workbench','module:supply-batch-plan',
        'module:wip-stock','module:fg-bulk-stock','module:bottled-stock','module:manage-bmr',
        'module:plant-occupancy','module:bmr-card-not-initiated','module:mis-batch-governance',
        'module:mis-batch-stage-signer','module:mis-fg-bulk-packing','module:mis-fg-excess-adjustment')
        OR app_private.ei_read_lens('production')$gate$,true),
    ('v_proc_vendor_alias_unmapped_from_outstanding',
      $gate$app_private.ei_origin_read('module:vendor-master','module:procurement-execution-console')
        OR app_private.ei_reporting_job()$gate$,false)
  ) AS views(relation_name,predicate,invoker) LOOP
    PERFORM set_config('search_path','pg_catalog',true);
    definition := pg_get_viewdef(format('public.%I',boundary.relation_name)::regclass);
    EXECUTE format('CREATE OR REPLACE VIEW public.%I WITH (security_barrier=true,security_invoker=%s)
      AS SELECT source.* FROM (%s) source WHERE (SELECT %s)',boundary.relation_name,boundary.invoker,
      rtrim(definition,E';\n '),boundary.predicate);
    EXECUTE format('REVOKE SELECT ON public.%I FROM PUBLIC,anon',boundary.relation_name);
  END LOOP;
END;
$shared$;

NOTIFY pgrst, 'reload schema';
COMMIT;
