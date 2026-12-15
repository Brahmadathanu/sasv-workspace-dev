create role anon;
create role authenticated; create role service_role bypassrls; create schema app_private; select version();
-- Disposable empty PostgreSQL only. Mocks auth context and source relations.
-- Only for an empty, throwaway cluster. Never apply fixtures as migrations.
create schema auth;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('test.jwt',true),''),'{}')::jsonb$$;
grant usage on schema auth,app_private to authenticated,service_role;
create table user_permissions_canonical(user_id uuid,target text,can_view bool,can_edit bool);
create table external_reviewer_access_subject(user_id uuid);
create table products(id bigint,item text,status text,uom_base text,conversion_to_base numeric,malayalam_name text);
create table product_skus(id bigint,product_id bigint,pack_size numeric,uom text,is_active bool,is_sample bool);
create table regions(id int,code text);
insert into regions values (1,'IK'),(2,'OK');
create table godowns(id int,region_id int);
insert into godowns values (1,1),(2,2),(3,1);
create table v_sku_stock_current(sku_id bigint,godown_id int,qty_units numeric,as_of_date date);
create table v_sales_monthly_clean(sku_id bigint,region_id int,month_start date,qty_clean numeric);
create table sku_forecast_monthly_base(sku_id bigint,region_id int,godown_id int,month_start date,y_hat numeric);
create table forecast_demand_overrides(id bigint,sku_id bigint,region_id int,godown_id int,month_start date,delta_units numeric,reason text,source text,is_active boolean,created_by uuid,created_at timestamp,updated_at timestamp);
create table forecast_marketing_monthly_target(sku_id bigint,region_id int,month_start date,fallback_godown_id int,target_units numeric);
create table mrp_plm_fill_plan_monthly(id int);
create table v_sku_plm_requirement_unit(sku_id bigint,stock_item_id bigint,stock_item_name text,uom_id bigint,uom_code text,qty_required_unit_final numeric,is_optional boolean);
create function mrp_plm_fill_plan_rebuild_range_fast(date,date,bigint[],boolean,boolean) returns int language sql as $$select 1$$;
create function forecast_upsert_monthly_base(jsonb,bigint) returns int language sql as $$select 1$$;
revoke execute on function mrp_plm_fill_plan_rebuild_range_fast(date,date,bigint[],boolean,boolean),forecast_upsert_monthly_base(jsonb,bigint) from public;
grant execute on function mrp_plm_fill_plan_rebuild_range_fast(date,date,bigint[],boolean,boolean),forecast_upsert_monthly_base(jsonb,bigint) to authenticated,service_role;
create function test_month() returns date language sql stable as $$select (date_trunc('month',current_date)+case when extract(day from current_date)>25 then interval '1 month' else interval '0' end)::date$$;
-- Isolated copies of deployed permission helpers, PLM consumer and effective view (2026-12-15).
-- Data sources, identity and job function stubs are defined separately.
CREATE OR REPLACE FUNCTION public.app_has_permission(p_target text, p_mode text DEFAULT 'view'::text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE v_uid uuid:=auth.uid();
BEGIN
 IF v_uid IS NULL THEN RETURN false; END IF;
 IF public.app_is_external_reviewer() AND p_target IN (
   'module:production-route-manager','module:costing-control-center',
   'module:material-cost-manager','module:cost-build-manager',
   'module:view-logs','module:wip-stock'
 ) THEN RETURN false; END IF;
 RETURN public.app_has_permission_core(v_uid,p_target,p_mode);
END;
$function$
;
CREATE OR REPLACE FUNCTION public.app_is_external_reviewer()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.external_reviewer_access_subject e WHERE e.user_id = auth.uid());
$function$
;
CREATE OR REPLACE FUNCTION public.app_has_permission_core(p_user_id uuid, p_target text, p_mode text DEFAULT 'view'::text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_allowed boolean := false;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN false;
  END IF;

  IF p_mode NOT IN ('view', 'edit') THEN
    RAISE EXCEPTION 'Invalid mode: %, expected view or edit', p_mode;
  END IF;

  SELECT
    CASE
      WHEN p_mode = 'view' THEN can_view
      WHEN p_mode = 'edit' THEN can_edit
      ELSE false
    END
  INTO v_allowed
  FROM public.user_permissions_canonical
  WHERE user_id = p_user_id
    AND target = p_target;

  RETURN COALESCE(v_allowed, false);
END;
$function$
;
CREATE OR REPLACE FUNCTION public.plm_requirement_for_fill_plan(p_product_id bigint, p_bulk_base_qty numeric)
 RETURNS TABLE(stock_item_id bigint, stock_item_name text, uom_id bigint, uom_code text, qty_required_total numeric)
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'public', 'pg_temp'
AS $function$
begin
  if coalesce(p_bulk_base_qty,0) <= 0 then
    return;
  end if;

  return query
  with fp as (
    -- collapse calc_fill_plan output to total units per sku
    select
      f.sku_id,
      sum(f.units_to_fill)::numeric as units_to_fill
    from public.calc_fill_plan(
           p_product_id,
           p_bulk_base_qty,
           false,       -- p_allow_overshoot
           false        -- p_debug
         ) f
    group by f.sku_id
  ),
  sku_plm as (
    select
      fp.sku_id,
      fp.units_to_fill,
      r.stock_item_id,
      r.stock_item_name,
      r.uom_id,
      r.uom_code,
      r.qty_required_unit_final,
      r.is_optional
    from fp
    join public.v_sku_plm_requirement_unit r
      on r.sku_id = fp.sku_id
  )
  select
    sku_plm.stock_item_id,
    max(sku_plm.stock_item_name) as stock_item_name,
    sku_plm.uom_id,
    max(sku_plm.uom_code)        as uom_code,
    sum(sku_plm.units_to_fill * sku_plm.qty_required_unit_final)::numeric
      as qty_required_total
  from sku_plm
  group by sku_plm.stock_item_id, sku_plm.uom_id;
end;
$function$
;
CREATE OR REPLACE FUNCTION app_private.ei_reporting_job()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
  SELECT auth.uid() IS NULL AND coalesce(auth.jwt()->>'is_anonymous','false') <> 'true'
     AND (current_setting('role')='service_role'
          OR (current_setting('role')='none' AND session_user IN ('postgres','service_role')));
$function$
;
CREATE OR REPLACE FUNCTION app_private.ei_origin_read(VARIADIC p_targets text[])
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
  SELECT auth.uid() IS NOT NULL
     AND coalesce(auth.jwt()->>'is_anonymous','false') <> 'true'
     AND EXISTS (SELECT 1 FROM unnest(p_targets) AS t(target)
       WHERE public.app_has_permission(t.target,'view'));
$function$
;
create view v_forecast_baseline_effective with (security_invoker=true) as  WITH active_override AS (
         SELECT o.id,
            o.sku_id,
            o.region_id,
            o.godown_id,
            o.month_start,
            o.delta_units,
            o.reason,
            o.source,
            o.is_active,
            o.created_by,
            o.created_at,
            o.updated_at
           FROM forecast_demand_overrides o
          WHERE o.is_active AND NOT (NOT o.source IS DISTINCT FROM 'MARKETING'::text AND (EXISTS ( SELECT 1
                   FROM forecast_marketing_monthly_target m
                  WHERE m.sku_id = o.sku_id AND m.region_id = o.region_id AND m.month_start = o.month_start)))
        ), regional_baseline AS (
         SELECT m.sku_id,
            m.region_id,
            m.month_start,
            m.fallback_godown_id,
            m.target_units,
            b.godown_id,
            b.y_hat,
            COALESCE(sum(GREATEST(b.y_hat, 0::numeric)) OVER (PARTITION BY m.sku_id, m.region_id, m.month_start), 0::numeric) AS regional_total
           FROM forecast_marketing_monthly_target m
             JOIN product_skus s ON s.id = m.sku_id AND s.is_active
             JOIN products p_1 ON p_1.id = s.product_id AND p_1.status = 'Active'::text
             LEFT JOIN sku_forecast_monthly_base b ON b.sku_id = m.sku_id AND b.region_id = m.region_id AND b.month_start = m.month_start
        ), proportional_uplift AS (
         SELECT r_1.sku_id,
            r_1.region_id,
            r_1.month_start,
            r_1.fallback_godown_id,
            r_1.target_units,
            r_1.godown_id,
            r_1.y_hat,
            r_1.regional_total,
                CASE
                    WHEN r_1.regional_total > 0::numeric THEN floor(GREATEST(r_1.target_units - r_1.regional_total, 0::numeric) * GREATEST(r_1.y_hat, 0::numeric) / r_1.regional_total)
                    ELSE 0::numeric
                END AS rounded_uplift,
            row_number() OVER (PARTITION BY r_1.sku_id, r_1.region_id, r_1.month_start ORDER BY (r_1.godown_id = r_1.fallback_godown_id) DESC NULLS LAST, r_1.y_hat DESC NULLS LAST, r_1.godown_id) AS remainder_rank
           FROM regional_baseline r_1
          WHERE r_1.target_units > r_1.regional_total
        ), marketing_uplift AS (
         SELECT p_1.sku_id,
            p_1.region_id,
            p_1.month_start,
                CASE
                    WHEN p_1.regional_total > 0::numeric THEN p_1.godown_id
                    ELSE p_1.fallback_godown_id
                END AS godown_id,
            sum(p_1.rounded_uplift +
                CASE
                    WHEN p_1.remainder_rank = 1 THEN GREATEST(p_1.target_units - p_1.regional_total, 0::numeric) - p_1.distributed
                    ELSE 0::numeric
                END) AS uplift
           FROM ( SELECT p_2.sku_id,
                    p_2.region_id,
                    p_2.month_start,
                    p_2.fallback_godown_id,
                    p_2.target_units,
                    p_2.godown_id,
                    p_2.y_hat,
                    p_2.regional_total,
                    p_2.rounded_uplift,
                    p_2.remainder_rank,
                    sum(p_2.rounded_uplift) OVER (PARTITION BY p_2.sku_id, p_2.region_id, p_2.month_start) AS distributed
                   FROM proportional_uplift p_2) p_1
          GROUP BY p_1.sku_id, p_1.region_id, p_1.month_start, (
                CASE
                    WHEN p_1.regional_total > 0::numeric THEN p_1.godown_id
                    ELSE p_1.fallback_godown_id
                END)
        ), base AS (
         SELECT b.sku_id,
            b.region_id,
            b.godown_id,
            b.month_start,
            b.y_hat AS demand_baseline,
            COALESCE(o.delta_units, 0::numeric) AS override_delta,
            GREATEST(0::numeric, b.y_hat + COALESCE(o.delta_units, 0::numeric)) AS demand_effective
           FROM sku_forecast_monthly_base b
             LEFT JOIN active_override o ON o.sku_id = b.sku_id AND o.region_id = b.region_id AND o.godown_id = b.godown_id AND o.month_start = b.month_start AND o.is_active = true
        ), override_only AS (
         SELECT o.sku_id,
            o.region_id,
            o.godown_id,
            o.month_start,
            0::numeric AS demand_baseline,
            o.delta_units AS override_delta,
            GREATEST(0::numeric, o.delta_units) AS demand_effective
           FROM forecast_demand_overrides o
             LEFT JOIN sku_forecast_monthly_base b ON b.sku_id = o.sku_id AND b.region_id = o.region_id AND b.godown_id = o.godown_id AND b.month_start = o.month_start
          WHERE o.is_active = true AND b.sku_id IS NULL
        ), all_rows AS (
         SELECT base.sku_id,
            base.region_id,
            base.godown_id,
            base.month_start,
            base.demand_baseline,
            base.override_delta,
            base.demand_effective
           FROM base
        UNION ALL
         SELECT override_only.sku_id,
            override_only.region_id,
            override_only.godown_id,
            override_only.month_start,
            override_only.demand_baseline,
            override_only.override_delta,
            override_only.demand_effective
           FROM override_only
        ), demand AS (
         SELECT COALESCE(r_1.sku_id, m.sku_id) AS sku_id,
            COALESCE(r_1.region_id, m.region_id) AS region_id,
            COALESCE(r_1.godown_id, m.godown_id) AS godown_id,
            COALESCE(r_1.month_start, m.month_start) AS month_start,
            COALESCE(r_1.demand_baseline, 0::numeric) AS demand_baseline,
            COALESCE(r_1.override_delta, 0::numeric) + COALESCE(m.uplift, 0::numeric) AS override_delta,
            GREATEST(0::numeric, COALESCE(r_1.demand_baseline, 0::numeric) + COALESCE(r_1.override_delta, 0::numeric) + COALESCE(m.uplift, 0::numeric)) AS demand_effective
           FROM all_rows r_1
             FULL JOIN marketing_uplift m USING (sku_id, region_id, godown_id, month_start)
        )
 SELECT r.sku_id,
    r.region_id,
    r.godown_id,
    r.month_start,
    r.demand_baseline,
    r.override_delta,
    r.demand_effective,
    ps.product_id,
    COALESCE(NULLIF(btrim(p.item), ''::text), NULLIF(btrim(p.malayalam_name), ''::text), 'Product #'::text || ps.product_id::text) AS item,
    ps.pack_size,
    ps.uom,
    TRIM(BOTH FROM (((COALESCE(NULLIF(btrim(p.item), ''::text), NULLIF(btrim(p.malayalam_name), ''::text), 'Product #'::text || ps.product_id::text) || ' '::text) || ps.pack_size::text) || ' '::text) || ps.uom) AS sku_label
   FROM demand r
     JOIN product_skus ps ON ps.id = r.sku_id
     JOIN products p ON p.id = ps.product_id;
create table fixtures as select * from jsonb_to_recordset($data$[{"id": 295, "pid": 247, "item": "Sahacharadi Thailam", "uom_base": "Kg", "pack_size": "100", "uom": "mL", "conversion_to_base": "0.00091", "pairs": [["IK", 1021, 99, 224, 1047, 12], ["OK", 175, 24, 54, 243, 10]]}, {"id": 296, "pid": 247, "item": "Sahacharadi Thailam", "uom_base": "Kg", "pack_size": "200", "uom": "mL", "conversion_to_base": "0.00091", "pairs": [["IK", 2268, 154, 349, 1687, 12], ["OK", 816, 63, 143, 668, 12]]}, {"id": 297, "pid": 247, "item": "Sahacharadi Thailam", "uom_base": "Kg", "pack_size": "450", "uom": "mL", "conversion_to_base": "0.00091", "pairs": [["IK", 0, 57, 124, 475, 12], ["OK", 0, 21, 54, 165, 9]]}, {"id": 299, "pid": 247, "item": "Sahacharadi Thailam", "uom_base": "Kg", "pack_size": "5000", "uom": "mL", "conversion_to_base": "0.00091", "pairs": [["IK", 0, 4, 9, 14, 8], ["OK", 0, 2, 5, 0, 0]]}]$data$) x(id bigint,pid bigint,item text,uom_base text,pack_size numeric,uom text,conversion_to_base numeric,pairs jsonb);
insert into v_sku_plm_requirement_unit select * from jsonb_to_recordset($data$[{"sku_id": 294, "stock_item_id": 1250, "stock_item_name": "100 ML x 70 Nos - Carton", "uom_id": 5, "uom_code": "Nos", "qty_required_unit_final": "0.0125000000"}, {"sku_id": 294, "stock_item_id": 1446, "stock_item_name": "25 MM ROPP Cap", "uom_id": 5, "uom_code": "Nos", "qty_required_unit_final": "1.0000000000"}, {"sku_id": 294, "stock_item_id": 2691, "stock_item_name": "60 ML PET Bottle - Natural", "uom_id": 5, "uom_code": "Nos", "qty_required_unit_final": "1.0000000000"}, {"sku_id": 298, "stock_item_id": 1345, "stock_item_name": "2 L HDPE Jerry Can - Milky White", "uom_id": 5, "uom_code": "Nos", "qty_required_unit_final": "1.0000000000"}, {"sku_id": 299, "stock_item_id": 1428, "stock_item_name": "5 L HDPE Jerry Can - Milky White", "uom_id": 5, "uom_code": "Nos", "qty_required_unit_final": "1.0000000000"}, {"sku_id": 295, "stock_item_id": 1444, "stock_item_name": "100 ML PET Bottle - Natural", "uom_id": 5, "uom_code": "Nos", "qty_required_unit_final": "1.0000000000"}, {"sku_id": 295, "stock_item_id": 1250, "stock_item_name": "100 ML x 70 Nos - Carton", "uom_id": 5, "uom_code": "Nos", "qty_required_unit_final": "0.0142860000"}, {"sku_id": 295, "stock_item_id": 1446, "stock_item_name": "25 MM ROPP Cap", "uom_id": 5, "uom_code": "Nos", "qty_required_unit_final": "1.0000000000"}, {"sku_id": 295, "stock_item_id": 1727, "stock_item_name": "Label - Sahacharadi Thailam 100 ML", "uom_id": 5, "uom_code": "Nos", "qty_required_unit_final": "1.0000000000"}, {"sku_id": 296, "stock_item_id": 1460, "stock_item_name": "200 ML PET Bottle - Natural", "uom_id": 5, "uom_code": "Nos", "qty_required_unit_final": "1.0000000000"}, {"sku_id": 296, "stock_item_id": 1334, "stock_item_name": "200 ML x 24 Nos - Carton", "uom_id": 5, "uom_code": "Nos", "qty_required_unit_final": "0.0416670000"}, {"sku_id": 296, "stock_item_id": 1363, "stock_item_name": "28 MM ROPP Cap", "uom_id": 5, "uom_code": "Nos", "qty_required_unit_final": "1.0000000000"}, {"sku_id": 296, "stock_item_id": 1728, "stock_item_name": "Label - Sahacharadi Thailam 200 ML", "uom_id": 5, "uom_code": "Nos", "qty_required_unit_final": "1.0000000000"}, {"sku_id": 297, "stock_item_id": 1363, "stock_item_name": "28 MM ROPP Cap", "uom_id": 5, "uom_code": "Nos", "qty_required_unit_final": "1.0000000000"}, {"sku_id": 297, "stock_item_id": 1263, "stock_item_name": "450 ML PET Bottle - Ribbed Natural", "uom_id": 5, "uom_code": "Nos", "qty_required_unit_final": "1.0000000000"}, {"sku_id": 297, "stock_item_id": 1260, "stock_item_name": "450 ML x 12 Nos - Carton", "uom_id": 5, "uom_code": "Nos", "qty_required_unit_final": "0.0833330000"}, {"sku_id": 297, "stock_item_id": 1729, "stock_item_name": "Label - Sahacharadi Thailam 450 ML", "uom_id": 5, "uom_code": "Nos", "qty_required_unit_final": "1.0000000000"}]$data$) x(sku_id bigint,stock_item_id bigint,stock_item_name text,uom_id bigint,uom_code text,qty_required_unit_final numeric);
insert into products select distinct pid,item,'Active',uom_base,conversion_to_base from fixtures;
insert into product_skus select id,pid,pack_size,uom,true,false from fixtures;
create view facts_fixture as select f.*,r.id region_id,(j->>1)::numeric stock,(j->>2)::numeric raw,(j->>3)::numeric eff,(j->>4)::numeric sold,(j->>5)::int nz from fixtures f cross join lateral jsonb_array_elements(f.pairs) j join regions r on r.code=j->>0;
insert into v_sku_stock_current select id,region_id,stock,current_date from facts_fixture;
insert into sku_forecast_monthly_base select id,region_id,region_id,test_month(),raw from facts_fixture;
insert into forecast_marketing_monthly_target select id,region_id,test_month(),region_id,eff from facts_fixture where eff>raw;
insert into v_sales_monthly_clean select id,region_id,test_month()-k*interval '1 month',case when k=1 then sold-(nz-1)*trunc(sold/nz,8) else trunc(sold/nz,8) end from facts_fixture cross join lateral generate_series(1,nz) k;
create view v_fill_inputs as select f.id sku_id,pid product_id,code region_code,null::text godown_code,stock stock_units,raw forecast_units_pm,pack_size*conversion_to_base net_per_unit_base,sold/12 avg_sales_12m,nz nonzero_months_12m from facts_fixture f join regions r on r.id=f.region_id;
grant select,insert,update,delete on sku_forecast_monthly_base,mrp_plm_fill_plan_monthly to authenticated;
grant all on sku_forecast_monthly_base,mrp_plm_fill_plan_monthly to service_role;
alter table sku_forecast_monthly_base enable row level security;
alter table mrp_plm_fill_plan_monthly enable row level security;
create policy sku_forecast_monthly_base_authenticated_crud on sku_forecast_monthly_base for all to authenticated using ((select auth.uid()) is not null) with check ((select auth.uid()) is not null);
create policy mrp_plm_fill_plan_monthly_authenticated_crud on mrp_plm_fill_plan_monthly for all to authenticated using ((select auth.uid()) is not null) with check ((select auth.uid()) is not null);
create policy external_reviewer_quarantine on mrp_plm_fill_plan_monthly as restrictive to authenticated using (not (select app_is_external_reviewer()));
create policy external_reviewer_quarantine on sku_forecast_monthly_base as restrictive to authenticated using (not (select app_is_external_reviewer()));
alter table forecast_marketing_monthly_target enable row level security;
alter table forecast_demand_overrides enable row level security;
grant select on forecast_marketing_monthly_target,forecast_demand_overrides to authenticated;
create policy console on forecast_marketing_monthly_target for select to authenticated using (app_has_permission('module:forecast-console','view'));
create policy console on forecast_demand_overrides for select to authenticated using (app_has_permission('module:forecast-console','view'));
insert into user_permissions_canonical values
('00000000-0000-0000-0000-000000000002','module:forecast-console',true,true),
('00000000-0000-0000-0000-000000000003','module:fill-planner',true,false),
('00000000-0000-0000-0000-000000000004','module:fill-planner',true,true),
('00000000-0000-0000-0000-000000000005','module:fill-planner',true,true),
('00000000-0000-0000-0000-000000000005','module:forecast-console',true,true);
insert into external_reviewer_access_subject values ('00000000-0000-0000-0000-000000000004');
analyze;
