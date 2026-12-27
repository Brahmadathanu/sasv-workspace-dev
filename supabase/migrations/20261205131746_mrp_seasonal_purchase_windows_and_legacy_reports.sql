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
  if v_plan_start is null or v_plan_end is null then
    raise exception 'Seasonal horizon must have both endpoints';
  end if;

  if v_plan_end < v_plan_start then
    raise exception 'plan_end (%) cannot be before plan_start (%)', v_plan_end, v_plan_start;
  end if;

  -- Serialize activations and prevent ambiguous allocation of one material.
  perform pg_advisory_xact_lock(hashtextextended('sasv.mrp_rm_overlay_season', 0));
  if exists (
    select m.stock_item_id
    from public.inv_stock_item_season_profile m
    join public.season_profile sp on sp.id = m.season_profile_id
    where m.is_active and sp.entity_kind = 'raw_material'
    group by m.stock_item_id having count(*) > 1
  ) then
    raise exception 'Conflicting active seasonal procurement profiles';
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
  normalized_rules as (
    select season_profile_id, month_num,
           weight_used / sum(weight_used) over (partition by season_profile_id) as normalized_weight
    from month_rules
  ),
  allocations as (
    select b.*, mp.season_profile_id, r.month_num, r.normalized_weight,
           make_date(extract(year from b.baseline_month_start)::int, r.month_num, 1) as candidate_month,
           row_number() over (
             partition by b.baseline_month_start, b.product_id, b.rm_stock_item_id
             order by r.month_num desc
           ) as remainder_rank
    from baseline b
    join mapped mp on mp.stock_item_id = b.rm_stock_item_id
    join normalized_rules r on r.season_profile_id = mp.season_profile_id
  ),
  exploded as (
    select
      v_run_id as run_id,
      a.baseline_month_start, a.product_id, a.rm_stock_item_id, a.baseline_qty,
      case when a.candidate_month > a.baseline_month_start
        then (a.candidate_month - interval '1 year')::date else a.candidate_month end as procure_month_start,
      case when a.remainder_rank = 1 then a.baseline_qty - coalesce(
        sum(a.baseline_qty * a.normalized_weight) filter (where a.remainder_rank <> 1)
          over (partition by a.baseline_month_start, a.product_id, a.rm_stock_item_id), 0)
        else a.baseline_qty * a.normalized_weight end as procure_qty,
      a.season_profile_id,
      a.normalized_weight as weight_used
    from allocations a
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

-- A positive window allocation before the active horizon is a planning
-- exception. It remains visible with its original due and window dates.
CREATE VIEW public.v_mrp_rm_seasonal_purchase_timing
WITH (security_invoker = true) AS
WITH source_uom AS (
  SELECT d.month_start, d.top_product_id, d.stock_item_id,
         min(d.required_uom_id) AS required_uom_id
  FROM public.mrp_rm_plan_detail d
  JOIN public.mrp_rm_plan_month_runs r USING (mrp_run_id, month_start)
  JOIN public.v_mrp_horizon_active h ON d.month_start BETWEEN h.horizon_start AND h.horizon_end
  WHERE r.is_active
  GROUP BY d.month_start, d.top_product_id, d.stock_item_id
  HAVING count(DISTINCT d.required_uom_id) = 1
)
SELECT d.overlay_run_id, d.baseline_month_start AS consumption_month,
       d.procure_month_start AS approved_window_month, d.product_id,
       d.rm_stock_item_id, u.required_uom_id, d.season_profile_id, d.procure_qty,
       CASE
         WHEN u.required_uom_id IS NULL THEN 'source_uom_review'
         WHEN d.procure_month_start > d.baseline_month_start THEN 'after_consumption'
         WHEN d.procure_month_start < h.horizon_start THEN 'before_horizon'
         WHEN d.procure_month_start > h.horizon_end THEN 'after_horizon'
         ELSE 'scheduled'
       END AS timing_status
FROM public.mrp_rm_overlay_season_detail d
JOIN public.v_mrp_horizon_active h USING (overlay_run_id)
LEFT JOIN source_uom u ON (u.month_start, u.top_product_id, u.stock_item_id) =
  (d.baseline_month_start, d.product_id, d.rm_stock_item_id);

REVOKE ALL ON public.v_mrp_rm_seasonal_purchase_timing FROM PUBLIC, anon;
GRANT SELECT ON public.v_mrp_rm_seasonal_purchase_timing TO authenticated, service_role;

CREATE OR REPLACE VIEW public.v_mrp_rm_overlay_season_monthly_active AS
SELECT t.approved_window_month AS month_start, t.rm_stock_item_id,
       sum(t.procure_qty) AS overlay_procure_qty, t.overlay_run_id
FROM public.v_mrp_rm_seasonal_purchase_timing t
WHERE t.timing_status = 'scheduled'
GROUP BY t.approved_window_month, t.rm_stock_item_id, t.overlay_run_id;

-- Debit the original consumption month once for every governed allocation.
-- Credit the approved procurement month only when it is usable.
CREATE OR REPLACE VIEW public.v_mrp_rm_procurement_pre_net
WITH (security_invoker = true) AS
WITH timing AS MATERIALIZED (
  SELECT * FROM public.v_mrp_rm_seasonal_purchase_timing
  WHERE required_uom_id IS NOT NULL
), movements AS (
  SELECT consumption_month AS month_start, rm_stock_item_id, required_uom_id,
         procure_qty AS remove_qty, 0::numeric AS add_qty, overlay_run_id
  FROM timing
  UNION ALL
  SELECT approved_window_month, rm_stock_item_id, required_uom_id,
         0::numeric, procure_qty, overlay_run_id
  FROM timing
  WHERE timing_status = 'scheduled'
), adjustment AS (
  SELECT month_start, rm_stock_item_id, required_uom_id,
         sum(remove_qty) AS remove_qty, sum(add_qty) AS add_qty, overlay_run_id
  FROM movements GROUP BY month_start, rm_stock_item_id, required_uom_id, overlay_run_id
)
SELECT coalesce(b.month_start, a.month_start) AS month_start,
       coalesce(b.rm_stock_item_id, a.rm_stock_item_id) AS rm_stock_item_id,
       coalesce(b.required_uom_id, a.required_uom_id) AS required_uom_id,
       coalesce(b.baseline_required_qty, 0::numeric) AS baseline_required_qty,
       coalesce(a.add_qty, 0::numeric) AS overlay_seasonal_qty,
       coalesce(b.baseline_required_qty, 0::numeric) - coalesce(a.remove_qty, 0::numeric) +
         coalesce(a.add_qty, 0::numeric) AS final_required_pre_net_qty,
       a.overlay_run_id AS seasonal_overlay_run_id
FROM public.v_mrp_rm_procurement_pre_net_baseline b
FULL JOIN adjustment a USING (month_start, rm_stock_item_id, required_uom_id);

CREATE OR REPLACE VIEW public.v_mrp_rm_procurement_pre_net_purchase_form
WITH (security_invoker = true) AS
SELECT p.month_start,
       coalesce(m.purchase_stock_item_id, p.rm_stock_item_id) AS rm_stock_item_id,
       p.required_uom_id,
       sum(p.baseline_required_qty * coalesce(m.factor, 1::numeric)) AS baseline_required_qty,
       sum(p.overlay_seasonal_qty * coalesce(m.factor, 1::numeric)) AS overlay_seasonal_qty,
       sum(p.final_required_pre_net_qty * coalesce(m.factor, 1::numeric)) AS final_required_pre_net_qty,
       max(p.seasonal_overlay_run_id::text)::uuid AS seasonal_overlay_run_id,
       bool_or(m.purchase_stock_item_id IS NOT NULL) AS conversion_applied
FROM public.v_mrp_rm_procurement_pre_net p
LEFT JOIN public.inv_rm_form_conversion m
  ON m.consume_stock_item_id = p.rm_stock_item_id
 AND m.is_active
 AND (m.effective_from IS NULL OR m.effective_from <= CURRENT_DATE)
 AND (m.effective_to IS NULL OR m.effective_to >= CURRENT_DATE)
GROUP BY p.month_start, coalesce(m.purchase_stock_item_id, p.rm_stock_item_id), p.required_uom_id;
