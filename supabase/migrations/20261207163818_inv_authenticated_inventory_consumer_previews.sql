-- Read-only opt-in contracts. Live planner quantities are diagnostics in these previews.
create function public.proc_pec_inventory_plan_preview(
  p_planner text,p_start date,p_end date,p_class integer,p_rm_scope text,
  p_method text,p_compare_history boolean
) returns setof jsonb
language plpgsql stable security definer set search_path=pg_catalog,public as $$
begin
  if auth.uid() is null then
    raise exception 'Authenticated session required' using errcode='42501';
  end if;
  perform public.require_permission('module:procurement-execution-console',false);
  if p_planner is null or p_planner not in ('s4','s5') or p_method is null or p_method not in ('plan','hybrid') then
    raise exception 'Invalid planner or method';
  end if;
  return query
  with plan as materialized (
    select obj from public.proc_pec_s4_new_pr_plan(p_start,p_end,p_class,p_rm_scope) obj where p_planner='s4'
    union all
    select obj from public.proc_pec_s5_unified_plan(p_start,p_end,p_class,p_rm_scope,'plan',false) obj where p_planner='s5'
  ), rates as materialized (
    select r.* from public.v_inv_consumption_rate_scoped r
    where p_planner='s4' or p_method='hybrid' or p_compare_history is true
  ), candidates as (
    select obj,(obj->>'stock_item_id')::bigint item_id,(obj->>'uom_id')::bigint uom_id
    from plan where p_planner='s5' or not coalesce((obj->>'consumption_only')::boolean,false)
    union all
    select jsonb_build_object('stock_item_id',i.stock_item_id,'stock_item_name',i.name,'uom_code',u.code,
      'coverage_months',12*extract(year from age(p_end,p_start))+extract(month from age(p_end,p_start))+1,
      'consumption_only',true),i.stock_item_id,i.default_uom_id
    from rates r
    join public.v_inv_stock_item_with_class i on i.stock_item_id=r.inv_stock_item_id and i.active
    join public.inv_stock_item si on si.id=i.stock_item_id
    left join public.inv_uom u on u.id=i.default_uom_id
    where (p_planner='s4' or p_method='hybrid') and r.replenishment_avg_12m>0 and i.category_id=p_class
      and (p_class<>1 or (
        i.subcategory_code not in ('finished_bulk_material','semifinished_goods') and
        (p_rm_scope='all' or (p_rm_scope='jit')=(si.rm_procurement_mode is not distinct from 'jit_procured'))
      ))
      and not exists (select 1 from plan p where (p.obj->>'stock_item_id')::bigint=i.stock_item_id
        and (p_planner='s5' or not coalesce((p.obj->>'consumption_only')::boolean,false)))
  )
  select jsonb_build_object(
    'stock_item_id',p.item_id,'stock_item_name',p.obj->'stock_item_name','uom_id',p.uom_id,'uom_code',p.obj->'uom_code',
    'mrp_net_qty',p.obj->'mrp_net_qty','planned_gross_qty',p.obj->'planned_gross_qty',
    'plan_months',p.obj->'plan_months','coverage_months',p.obj->'coverage_months',
    'outstanding_indent_qty',p.obj->'outstanding_indent_qty','consumption_only',p.obj->'consumption_only',
    'usage_12m',case when p.uom_id=i.default_uom_id then r.replenishment_avg_12m*12 end,
    'period_consumption',case when p.uom_id=i.default_uom_id
         then r.replenishment_avg_12m*(p.obj->>'coverage_months')::integer end,
    'consumption_status',case
      when p_planner='s5' and p_method='plan' and p_compare_history is not true then 'DISABLED'
      when p.uom_id is distinct from i.default_uom_id then 'UOM_REVIEW'
      else coalesce(r.window_status_12m,'NO_DATA') end,
    'stock_qty',null,'physical_stock_status','PHYSICAL_STOCK_UNVERIFIED',
    'gate','PHYSICAL_STOCK_UNVERIFIED','recommended_qty',null)
  from candidates p
  join public.inv_stock_item i on i.id=p.item_id
  left join rates r on r.inv_stock_item_id=p.item_id
  order by p.obj->>'stock_item_name',p.item_id,p.uom_id;
end;
$$;
revoke all on function public.proc_pec_inventory_plan_preview(text,date,date,integer,text,text,boolean) from public,anon,authenticated;
grant execute on function public.proc_pec_inventory_plan_preview(text,date,date,integer,text,text,boolean) to authenticated;

-- MOS uses only a verified physical numerator. Keep observed data outside the MOS calculation.
create function public.inv_material_rates_canonical_preview(p_module text,p_item bigint)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
begin
  if auth.uid() is null or p_module is null or p_module not in ('stock-purchase-explorer','mrp-material-board') then
    raise exception 'Inventory preview access denied' using errcode='42501';
  end if;
  perform public.require_permission('module:'||p_module,false);
  return (
    select jsonb_build_object(
      'uom',u.code,'anchor_month',r.anchor_month,
      'avg_3m',r.replenishment_avg_3m,'avg_6m',r.replenishment_avg_6m,'avg_12m',r.replenishment_avg_12m,
      'status_3m',r.window_status_3m,'status_6m',r.window_status_6m,'status_12m',r.window_status_12m,
      'physical_stock_qty',null,'mos_months',null,'physical_stock_status','PHYSICAL_STOCK_UNVERIFIED')
    from public.v_inv_consumption_rate_scoped r
    join public.inv_stock_item i on i.id=r.inv_stock_item_id and i.active
    left join public.inv_uom u on u.id=i.default_uom_id
    where r.inv_stock_item_id=p_item
  );
end;
$$;
revoke all on function public.inv_material_rates_canonical_preview(text,bigint) from public,anon,authenticated;
grant execute on function public.inv_material_rates_canonical_preview(text,bigint) to authenticated;

create function public.inv_explorer_consumption_canonical_preview(
  p_from_date date,p_to_date date,p_source_kind text,p_search text,p_category_code text,
  p_subcategory_code text,p_group_code text,p_subgroup_code text,p_limit integer,p_offset integer,
  p_item bigint default null
) returns setof jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
begin
  if auth.uid() is null then
    raise exception 'Authenticated session required' using errcode='42501';
  end if;
  perform public.require_permission('module:stock-purchase-explorer',false);
  return query
  with bounds as (
    select date_trunc('month',coalesce(p_from_date,current_month-interval '12 months'))::date first_month,
           date_trunc('month',coalesce(p_to_date,current_month-interval '1 day'))::date last_month,
           (p_from_date is not null and extract(day from p_from_date)<>1)
             or (p_to_date is not null and p_to_date<>(date_trunc('month',p_to_date)+interval '1 month - 1 day')::date) partial,
           current_month
    from (select date_trunc('month',now() at time zone 'Asia/Kolkata')::date current_month) f
  ), matching as materialized (
    select i.*,u.code uom,
           case i.category_code when 'RM' then 'rm' when 'PM' then 'plm'
             else case when i.group_code='fuel' then 'fuel' else 'consumable' end end source_kind,
           count(*) over () total_count
    from public.v_inv_stock_item_with_class i
    left join public.inv_uom u on u.id=i.default_uom_id
    where i.active and i.category_code in ('RM','PM','IND')
      and (p_item is null or i.stock_item_id=p_item)
      and (coalesce(p_category_code,'all')='all' or p_category_code=i.category_code)
      and (coalesce(p_subcategory_code,'all')='all' or p_subcategory_code=i.subcategory_code)
      and (coalesce(p_group_code,'all')='all' or p_group_code=i.group_code)
      and (coalesce(p_subgroup_code,'all')='all' or p_subgroup_code=i.subgroup_code)
      and (coalesce(p_source_kind,'all')='all' or p_source_kind=
          case i.category_code when 'RM' then 'rm' when 'PM' then 'plm'
            else case when i.group_code='fuel' then 'fuel' else 'consumable' end end)
      and (p_search is null or i.name ilike '%'||p_search||'%' or i.code ilike '%'||p_search||'%')
    order by i.name,i.stock_item_id
    limit greatest(1,least(coalesce(p_limit,30),100)) offset greatest(0,coalesce(p_offset,0))
  ), history as materialized (
    select m.inv_stock_item_id,m.month_start,
           case when m.month_valid then m.consumed_qty end qty,m.month_status,
           m.month_valid
    from public.v_inv_consumption_month_scoped m
    join matching i on i.stock_item_id=m.inv_stock_item_id
    cross join bounds b
    where m.month_start between b.first_month and b.last_month
  ), summaries as (
    select h.inv_stock_item_id,min(h.month_start) first_month,max(h.month_start) last_month,
           sum(h.qty) qty,count(*) filter(where h.qty>0) months_with_usage,
           count(*) months,bool_and(h.month_valid) valid,
           min(h.month_status) filter(where not h.month_valid) held_status
    from history h group by h.inv_stock_item_id
  ), audited as (
    select i.*,s.first_month,s.last_month,s.months_with_usage,s.qty,
      case when b.partial then 'PARTIAL_MONTH_RANGE'
           when b.last_month>=b.current_month then 'INCOMPLETE_MONTH'
           when s.months is null or s.first_month<>b.first_month or s.last_month<>b.last_month
                or s.months<>1+12*extract(year from age(b.last_month,b.first_month))+extract(month from age(b.last_month,b.first_month))
             then 'INCOMPLETE_HISTORICAL_WINDOW'
           when not s.valid then s.held_status
           when s.qty=0 then 'VERIFIED_ZERO' else 'VALID' end consumption_status
    from matching i left join summaries s on s.inv_stock_item_id=i.stock_item_id cross join bounds b
  )
  select out.obj from (
    select i.name sort_name,i.stock_item_id item,null::date sort_month,
      jsonb_build_object('inv_stock_item_id',i.stock_item_id,'code',i.code,'name',i.name,'uom',i.uom,
        'category_code',i.category_code,'subcategory_code',i.subcategory_code,'group_code',i.group_code,
        'subgroup_code',i.subgroup_code,'source_kind',i.source_kind,
        'total_count',i.total_count,'consumption_status',i.consumption_status,
        'total_consumed_qty',v.qty,
        'rm_pm_issue_qty',case when i.category_code in ('RM','PM') then v.qty when v.qty is not null then 0 end,
        'consumable_out_qty',case when i.category_code='IND' then v.qty when v.qty is not null then 0 end,
        'months_with_usage',case when v.qty is not null then i.months_with_usage end,
        'first_month',i.first_month,'last_month',i.last_month) obj
    from audited i
    cross join lateral (select case when i.consumption_status in ('VALID','VERIFIED_ZERO') then i.qty end qty) v
    where p_item is null
    union all
    select i.name,i.stock_item_id,h.month_start,
      jsonb_build_object('month_start_date',h.month_start,'month_label',to_char(h.month_start,'YYYY-MM'),
        'month_status',case when b.partial then 'PARTIAL_MONTH_RANGE' else h.month_status end,
        'total_consumed_qty',v.qty,
        'rm_pm_issue_qty',case when i.category_code in ('RM','PM') then v.qty when v.qty is not null then 0 end,
        'consumable_out_qty',case when i.category_code='IND' then v.qty when v.qty is not null then 0 end)
    from matching i join history h on h.inv_stock_item_id=i.stock_item_id cross join bounds b
    cross join lateral (select case when not b.partial then h.qty end qty) v
    where p_item is not null
  ) out order by out.sort_name,out.item,out.sort_month;
end;
$$;
revoke all on function public.inv_explorer_consumption_canonical_preview(date,date,text,text,text,text,text,text,integer,integer,bigint) from public,anon,authenticated;
grant execute on function public.inv_explorer_consumption_canonical_preview(date,date,text,text,text,text,text,text,integer,integer,bigint) to authenticated;
