BEGIN;
CREATE OR REPLACE VIEW public.v_mrp_rm_procurement_pre_net_purchase_form WITH (security_invoker=true) AS
SELECT b.month_start,
    b.rm_stock_item_id,
    b.required_uom_id,
    b.baseline_required_qty,
    COALESCE(o.overlay_procure_qty, 0::numeric) AS overlay_seasonal_qty,
    b.baseline_required_qty + COALESCE(o.overlay_procure_qty, 0::numeric) AS final_required_pre_net_qty,
    o.overlay_run_id AS seasonal_overlay_run_id,
    b.conversion_applied
   FROM v_mrp_rm_procurement_pre_net_baseline_purchase_form b
     LEFT JOIN v_mrp_rm_overlay_season_monthly_active o ON o.month_start = b.month_start AND o.rm_stock_item_id = b.rm_stock_item_id;

CREATE OR REPLACE VIEW public.v_mrp_rm_procurement_pre_net WITH (security_invoker=true) AS
SELECT b.month_start,
    b.rm_stock_item_id,
    b.required_uom_id,
    b.baseline_required_qty,
    COALESCE(o.overlay_procure_qty, 0::numeric) AS overlay_seasonal_qty,
    b.baseline_required_qty + COALESCE(o.overlay_procure_qty, 0::numeric) AS final_required_pre_net_qty,
    o.overlay_run_id AS seasonal_overlay_run_id
   FROM v_mrp_rm_procurement_pre_net_baseline b
     LEFT JOIN v_mrp_rm_overlay_season_monthly_active o ON o.month_start = b.month_start AND o.rm_stock_item_id = b.rm_stock_item_id;

CREATE OR REPLACE VIEW public.v_mrp_rm_overlay_season_monthly_active AS
SELECT m.month_start,
    m.rm_stock_item_id,
    m.overlay_procure_qty,
    m.overlay_run_id
   FROM v_mrp_rm_overlay_season_monthly m
     JOIN mrp_rm_overlay_season_runs r ON r.overlay_run_id = m.overlay_run_id
  WHERE r.is_active = true;

CREATE OR REPLACE FUNCTION public.mrp_rm_overlay_season_build(p_plan_start date, p_plan_end date, p_built_by text DEFAULT NULL::text, p_notes text DEFAULT NULL::text, p_activate boolean DEFAULT true)
 RETURNS TABLE(overlay_run_id uuid, plan_start date, plan_end date, detail_rows bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_plan_start date := date_trunc('month', p_plan_start)::date;
  v_plan_end   date := date_trunc('month', p_plan_end)::date;
  v_run_id uuid := gen_random_uuid();
  v_rows bigint := 0;
begin
  if v_plan_end < v_plan_start then
    raise exception 'plan_end (%) cannot be before plan_start (%)', v_plan_end, v_plan_start;
  end if;

  -- Only one active run at a time
  if coalesce(p_activate, true) then
    update public.mrp_rm_overlay_season_runs
    set is_active = false
    where is_active = true;
  end if;

  insert into public.mrp_rm_overlay_season_runs(
    overlay_run_id, plan_start, plan_end, built_at, built_by, notes, is_active
  )
  values (
    v_run_id, v_plan_start, v_plan_end, now(), p_built_by, p_notes, coalesce(p_activate, true)
  );

  with baseline as (
    select
      d.month_start as baseline_month_start,
      d.top_product_id as product_id,
      d.stock_item_id as rm_stock_item_id,
      sum(d.required_qty) as baseline_qty,
      min(d.required_uom_id) as required_uom_id
    from public.mrp_rm_plan_detail d
    join public.mrp_rm_plan_month_runs r
      on r.mrp_run_id = d.mrp_run_id
     and r.month_start = d.month_start
     and r.is_active = true
    where d.month_start between v_plan_start and v_plan_end
    group by 1,2,3
  ),
  mapped as (
    select m.stock_item_id, m.season_profile_id
    from public.inv_stock_item_season_profile m
    join public.season_profile sp on sp.id = m.season_profile_id
    where m.is_active = true
      and sp.entity_kind = 'raw_material'
  ),
  weights as (
    select w.season_profile_id, w.month_num, w.weight::numeric as weight_used
    from public.season_profile_weight w
    where w.weight is not null and w.weight > 0
  ),
  months_fallback as (
    select
      m.season_profile_id,
      m.month_num,
      (1.0 / nullif(count(*) over (partition by m.season_profile_id), 0))::numeric as weight_used
    from public.season_profile_month m
    where m.is_active = true
  ),
  month_rules as (
    select * from weights
    union all
    select f.*
    from months_fallback f
    where not exists (
      select 1 from weights w where w.season_profile_id = f.season_profile_id
    )
  ),
  exploded as (
    select
      v_run_id::uuid as run_id,  -- ✅ rename to avoid ambiguity (best practice)
      b.baseline_month_start,
      b.product_id,
      b.rm_stock_item_id,
      b.baseline_qty,
      make_date(extract(year from b.baseline_month_start)::int, r.month_num, 1)::date as procure_month_start,
      (b.baseline_qty * r.weight_used)::numeric as procure_qty,
      mp.season_profile_id,
      r.weight_used
    from baseline b
    join mapped mp on mp.stock_item_id = b.rm_stock_item_id
    join month_rules r on r.season_profile_id = mp.season_profile_id
  )
  insert into public.mrp_rm_overlay_season_detail(
    overlay_run_id,
    baseline_month_start,
    product_id,
    rm_stock_item_id,
    baseline_qty,
    procure_month_start,
    procure_qty,
    season_profile_id,
    weight_used,
    created_at
  )
  select
    e.run_id,                      -- ✅ fully qualified (no ambiguity)
    e.baseline_month_start,
    e.product_id,
    e.rm_stock_item_id,
    e.baseline_qty,
    e.procure_month_start,
    e.procure_qty,
    e.season_profile_id,
    e.weight_used,
    now()
  from exploded e;

  get diagnostics v_rows = row_count;

  -- return row
  overlay_run_id := v_run_id;
  plan_start := v_plan_start;
  plan_end := v_plan_end;
  detail_rows := v_rows;
  return next;
end;
$function$;

DROP VIEW public.v_mrp_rm_seasonal_purchase_timing;
COMMIT;
