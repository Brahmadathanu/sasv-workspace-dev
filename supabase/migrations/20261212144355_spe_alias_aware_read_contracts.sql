-- Additive alias-aware Explorer contracts. Existing RPCs remain unchanged.
CREATE OR REPLACE FUNCTION public.fn_consumption_summary_alias(p_from_date date, p_to_date date, p_source_kind text, p_search text, p_category_code text, p_limit integer, p_offset integer)
 RETURNS TABLE(inv_stock_item_id bigint, code text, name text, total_consumed_qty numeric, rm_pm_issue_qty numeric, consumable_out_qty numeric, source_kind text, category_code text, subcategory_code text, group_code text, subgroup_code text)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public', 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
begin
  perform public.require_permission('module:stock-purchase-explorer',false);
  return query
SELECT
  i.id                                AS inv_stock_item_id,
  i.code                              AS code,
  i.name                              AS name,
  COALESCE(SUM(m.total_consumed_qty), 0)     AS total_consumed_qty,
  COALESCE(SUM(m.rm_pm_issue_qty), 0)        AS rm_pm_issue_qty,
  COALESCE(SUM(m.consumable_out_qty), 0)     AS consumable_out_qty,
  MAX(m.source_kind)                  AS source_kind,
  COALESCE(icc.code, '')              AS category_code,
  COALESCE(ics.code, '')              AS subcategory_code,
  COALESCE(icg.code, '')              AS group_code,
  COALESCE(icsg.code, '')             AS subgroup_code
FROM public.v_item_consumption_monthly_by_item m
JOIN public.inv_stock_item i ON i.id = m.inv_stock_item_id
LEFT JOIN public.inv_stock_item_class_map icm ON icm.stock_item_id = i.id
LEFT JOIN public.inv_class_category icc ON icc.id = icm.category_id
LEFT JOIN public.inv_class_subcategory ics ON ics.id = icm.subcategory_id
LEFT JOIN public.inv_class_group icg ON icg.id = icm.group_id
LEFT JOIN public.inv_class_subgroup icsg ON icsg.id = icm.subgroup_id
WHERE (p_from_date IS NULL OR m.month_start_date >= p_from_date)
  AND (p_to_date   IS NULL OR m.month_start_date <= p_to_date)
  AND (p_source_kind IS NULL OR p_source_kind = 'all' OR m.source_kind = p_source_kind)
  AND (btrim(coalesce(p_search,''))='' or strpos(lower(coalesce(i.code,'')),lower(btrim(coalesce(p_search,''))))>0 or strpos(lower(coalesce(i.name,'')),lower(btrim(coalesce(p_search,''))))>0 or i.id=any(array(select jsonb_array_elements_text((select public.inv_search_stock_items('stock-purchase-explorer',p_search))->'stock_item_ids')::bigint)))
  -- treat 'all' as no-op: if p_category_code is NULL or equals 'all' then do not filter by category
  AND (p_category_code IS NULL OR lower(p_category_code) = 'all' OR lower(icc.code) = lower(p_category_code))
GROUP BY i.id, i.code, i.name, icc.code, ics.code, icg.code, icsg.code
ORDER BY i.name
LIMIT COALESCE(p_limit, 30)
OFFSET COALESCE(p_offset, 0);
end;
$function$;
revoke all on function public.fn_consumption_summary_alias(date,date,text,text,text,integer,integer) from public,anon,authenticated;
grant execute on function public.fn_consumption_summary_alias(date,date,text,text,text,integer,integer) to authenticated;

CREATE OR REPLACE FUNCTION public.fn_purchase_summary_alias(p_from_date date DEFAULT NULL::date, p_to_date date DEFAULT NULL::date, p_source_kind text DEFAULT NULL::text, p_search text DEFAULT NULL::text, p_category_code text DEFAULT NULL::text, p_limit integer DEFAULT 100, p_offset integer DEFAULT 0)
 RETURNS SETOF v_purchases_summary_by_item
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public', 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
begin
  perform public.require_permission('module:stock-purchase-explorer',false);
  return query
  select *
  from public.v_purchases_summary_by_item v
  where (p_from_date is null or v.last_purchase_date >= p_from_date)
    and (p_to_date   is null or v.last_purchase_date <= p_to_date)
    and (p_source_kind is null or p_source_kind = 'all' or v.source_kind = p_source_kind)
    and (btrim(coalesce(p_search,''))='' or strpos(lower(coalesce(v.name,'')),lower(btrim(coalesce(p_search,''))))>0 or strpos(lower(coalesce(v.code,'')),lower(btrim(coalesce(p_search,''))))>0 or v.inv_stock_item_id=any(array(select jsonb_array_elements_text((select public.inv_search_stock_items('stock-purchase-explorer',p_search))->'stock_item_ids')::bigint)))
    and (p_category_code is null or p_category_code = 'all' or v.category_code = p_category_code)
  order by v.name
  limit p_limit offset p_offset;
end;
$function$;
revoke all on function public.fn_purchase_summary_alias(date,date,text,text,text,integer,integer) from public,anon,authenticated;
grant execute on function public.fn_purchase_summary_alias(date,date,text,text,text,integer,integer) to authenticated;

CREATE OR REPLACE FUNCTION public.fn_rm_rms_stock_alias(p_as_of_date date DEFAULT NULL::date, p_search text DEFAULT NULL::text, p_category_code text DEFAULT NULL::text, p_subcategory_code text DEFAULT NULL::text, p_group_code text DEFAULT NULL::text, p_subgroup_code text DEFAULT NULL::text, p_mapping_status text DEFAULT NULL::text, p_limit integer DEFAULT 30, p_offset integer DEFAULT 0)
 RETURNS TABLE(as_of_date date, source_kind text, stock_stage text, godown_name text, tally_item_name text, inv_stock_item_id bigint, code text, name text, mapping_status text, category_code text, category_label text, subcategory_code text, subcategory_label text, group_code text, group_label text, subgroup_code text, subgroup_label text, qty_value numeric, rate_value numeric, stock_value numeric, source_key text, inserted_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public', 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
begin
  perform public.require_permission('module:stock-purchase-explorer',false);
  return query
  with base as (
    select *
    from public.v_rm_rms_stock_snapshot_enriched e
    where e.as_of_date = coalesce(
      p_as_of_date,
      (select max(as_of_date) from public.tally_rm_rms_stock_snapshot)
    )
  )
  select
    b.as_of_date,
    b.source_kind,
    b.stock_stage,
    b.godown_name,
    b.tally_item_name,
    b.inv_stock_item_id,
    b.code,
    b.name,
    b.mapping_status,
    b.category_code,
    b.category_label,
    b.subcategory_code,
    b.subcategory_label,
    b.group_code,
    b.group_label,
    b.subgroup_code,
    b.subgroup_label,
    b.qty_value,
    b.rate_value,
    b.stock_value,
    b.source_key,
    b.inserted_at
  from base b
  where
    (btrim(coalesce(p_search,''))='' or strpos(lower(coalesce(b.tally_item_name,'')),lower(btrim(coalesce(p_search,''))))>0 or strpos(lower(coalesce(b.code,'')),lower(btrim(coalesce(p_search,''))))>0 or strpos(lower(coalesce(b.name,'')),lower(btrim(coalesce(p_search,''))))>0 or b.inv_stock_item_id=any(array(select jsonb_array_elements_text((select public.inv_search_stock_items('stock-purchase-explorer',p_search))->'stock_item_ids')::bigint)))
    and (p_category_code is null or p_category_code = 'all' or b.category_code = p_category_code)
    and (p_subcategory_code is null or p_subcategory_code = 'all' or b.subcategory_code = p_subcategory_code)
    and (p_group_code is null or p_group_code = 'all' or b.group_code = p_group_code)
    and (p_subgroup_code is null or p_subgroup_code = 'all' or b.subgroup_code = p_subgroup_code)
    and (p_mapping_status is null or p_mapping_status = 'all' or b.mapping_status = p_mapping_status)
  order by
    case when b.mapping_status = 'mapped' then 0 else 1 end,
    coalesce(b.name, b.tally_item_name)
  limit greatest(coalesce(p_limit, 30), 1)
  offset greatest(coalesce(p_offset, 0), 0);
end;
$function$;
revoke all on function public.fn_rm_rms_stock_alias(date,text,text,text,text,text,text,integer,integer) from public,anon,authenticated;
grant execute on function public.fn_rm_rms_stock_alias(date,text,text,text,text,text,text,integer,integer) to authenticated;

CREATE OR REPLACE FUNCTION public.fn_rm_rms_stock_alias_count(p_as_of_date date DEFAULT NULL::date, p_search text DEFAULT NULL::text, p_category_code text DEFAULT NULL::text, p_subcategory_code text DEFAULT NULL::text, p_group_code text DEFAULT NULL::text, p_subgroup_code text DEFAULT NULL::text, p_mapping_status text DEFAULT NULL::text)
 RETURNS TABLE(count bigint)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public', 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
begin
  perform public.require_permission('module:stock-purchase-explorer',false);
  return query
  select count(*)::bigint
  from public.v_rm_rms_stock_snapshot_enriched b
  where b.as_of_date = coalesce(
      p_as_of_date,
      (select max(as_of_date) from public.tally_rm_rms_stock_snapshot)
    )
    and (btrim(coalesce(p_search,''))='' or strpos(lower(coalesce(b.tally_item_name,'')),lower(btrim(coalesce(p_search,''))))>0 or strpos(lower(coalesce(b.code,'')),lower(btrim(coalesce(p_search,''))))>0 or strpos(lower(coalesce(b.name,'')),lower(btrim(coalesce(p_search,''))))>0 or b.inv_stock_item_id=any(array(select jsonb_array_elements_text((select public.inv_search_stock_items('stock-purchase-explorer',p_search))->'stock_item_ids')::bigint)))
    and (p_category_code is null or p_category_code = 'all' or b.category_code = p_category_code)
    and (p_subcategory_code is null or p_subcategory_code = 'all' or b.subcategory_code = p_subcategory_code)
    and (p_group_code is null or p_group_code = 'all' or b.group_code = p_group_code)
    and (p_subgroup_code is null or p_subgroup_code = 'all' or b.subgroup_code = p_subgroup_code)
    and (p_mapping_status is null or p_mapping_status = 'all' or b.mapping_status = p_mapping_status);
end;
$function$;
revoke all on function public.fn_rm_rms_stock_alias_count(date,text,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.fn_rm_rms_stock_alias_count(date,text,text,text,text,text,text) to authenticated;

CREATE OR REPLACE FUNCTION public.inv_explorer_consumption_alias(p_from_date date, p_to_date date, p_source_kind text, p_search text, p_category_code text, p_subcategory_code text, p_group_code text, p_subgroup_code text, p_limit integer, p_offset integer, p_item bigint DEFAULT NULL::bigint)
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET jit TO 'off'
 SET enable_nestloop TO 'on'
 SET statement_timeout TO '45s'
AS $function$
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
      and (btrim(coalesce(p_search,''))='' or strpos(lower(coalesce(i.name,'')),lower(btrim(coalesce(p_search,''))))>0 or strpos(lower(coalesce(i.code,'')),lower(btrim(coalesce(p_search,''))))>0 or i.stock_item_id=any(array(select jsonb_array_elements_text((select public.inv_search_stock_items('stock-purchase-explorer',p_search))->'stock_item_ids')::bigint)))
    order by i.name,i.stock_item_id
    limit greatest(1,least(coalesce(p_limit,30),100)) offset greatest(0,coalesce(p_offset,0))
  ), history as materialized (
    select m.inv_stock_item_id,m.month_start,
           case when m.month_valid then m.consumed_qty end qty,m.month_status,
           m.month_valid
    from app_private.inv_consumption_month_preview m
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
$function$;
revoke all on function public.inv_explorer_consumption_alias(date,date,text,text,text,text,text,text,integer,integer,bigint) from public,anon,authenticated;
grant execute on function public.inv_explorer_consumption_alias(date,date,text,text,text,text,text,text,integer,integer,bigint) to authenticated;

CREATE OR REPLACE FUNCTION public.inv_explorer_overview_alias(p_source_kind text, p_search text, p_category_code text, p_subcategory_code text, p_group_code text, p_subgroup_code text, p_limit integer, p_offset integer)
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET jit TO 'off'
 SET enable_nestloop TO 'on'
AS $function$
begin
  if auth.uid() is null then
    raise exception 'Authenticated session required' using errcode='42501';
  end if;
  perform public.require_permission('module:stock-purchase-explorer',false);
  return query
  with base as (
    select coalesce(ps.source_kind,ss.source_kind) source_kind,
           coalesce(ps.inv_stock_item_id,ss.inv_stock_item_id) inv_stock_item_id,
           coalesce(ps.code,ss.code) code,coalesce(ps.name,ss.name) name,
           coalesce(ps.category_code,ss.category_code) category_code,
           coalesce(ps.subcategory_code,ss.subcategory_code) subcategory_code,
           coalesce(ps.group_code,ss.group_code) group_code,
           coalesce(ps.subgroup_code,ss.subgroup_code) subgroup_code,
           ss.qty_value current_stock_qty,ss.avg_rate_value current_stock_rate,
           ps.total_purchased_qty,ps.avg_purchase_rate,ps.last_purchase_date
    from public.v_purchases_summary_by_item ps
    full join public.v_stock_current_by_item ss
      on ps.inv_stock_item_id=ss.inv_stock_item_id and ps.source_kind=ss.source_kind
  ), page as materialized (
    select b.* from base b
    where (coalesce(p_source_kind,'all')='all' or b.source_kind=p_source_kind)
      and (coalesce(p_category_code,'all')='all' or b.category_code=p_category_code)
      and (coalesce(p_subcategory_code,'all')='all' or b.subcategory_code=p_subcategory_code)
      and (coalesce(p_group_code,'all')='all' or b.group_code=p_group_code)
      and (coalesce(p_subgroup_code,'all')='all' or b.subgroup_code=p_subgroup_code)
      and (btrim(coalesce(p_search,''))='' or strpos(lower(coalesce(b.name,'')),lower(btrim(coalesce(p_search,''))))>0 or strpos(lower(coalesce(b.code,'')),lower(btrim(coalesce(p_search,''))))>0 or b.inv_stock_item_id=any(array(select jsonb_array_elements_text((select public.inv_search_stock_items('stock-purchase-explorer',p_search))->'stock_item_ids')::bigint)))
    order by b.name,b.inv_stock_item_id,b.source_kind
    limit greatest(1,least(coalesce(p_limit,30),100)) offset greatest(0,coalesce(p_offset,0))
  ), usage as materialized (
    select p.inv_stock_item_id,c.total_consumed_qty,c.months_with_usage
    from (select distinct inv_stock_item_id from page) p
    left join lateral (
      select sum(coalesce(h.total_consumed_qty,0)) total_consumed_qty,
             count(distinct h.month_start_date) months_with_usage
      from public.v_item_consumption_monthly_by_item h
      where h.inv_stock_item_id=p.inv_stock_item_id
      group by h.inv_stock_item_id
    ) c on true
  )
  select to_jsonb(p)||jsonb_build_object('total_consumed_qty',c.total_consumed_qty,
      'months_with_usage',c.months_with_usage,'uom',u.code)
  from page p
  left join usage c on c.inv_stock_item_id=p.inv_stock_item_id
  left join public.inv_stock_item i on i.id=p.inv_stock_item_id
  left join public.inv_uom u on u.id=i.default_uom_id
  order by p.name,p.inv_stock_item_id,p.source_kind;
end;
$function$;
revoke all on function public.inv_explorer_overview_alias(text,text,text,text,text,text,integer,integer) from public,anon,authenticated;
grant execute on function public.inv_explorer_overview_alias(text,text,text,text,text,text,integer,integer) to authenticated;

create function public.inv_explorer_stock_snapshot_alias(p_source_kind text,p_search text,p_category_code text,p_subcategory_code text,p_group_code text,p_subgroup_code text,p_limit integer,p_offset integer) returns setof public.v_stock_current_by_item
language plpgsql stable security invoker set search_path to pg_catalog,public as $$
begin
perform public.require_permission('module:stock-purchase-explorer',false);
return query select b.* from public.v_stock_current_by_item b
where (coalesce(p_source_kind,'all')='all' or b.source_kind=p_source_kind)
and (coalesce(p_category_code,'all')='all' or b.category_code=p_category_code)
and (coalesce(p_subcategory_code,'all')='all' or b.subcategory_code=p_subcategory_code)
and (coalesce(p_group_code,'all')='all' or b.group_code=p_group_code)
and (coalesce(p_subgroup_code,'all')='all' or b.subgroup_code=p_subgroup_code)
and (btrim(coalesce(p_search,''))='' or strpos(lower(coalesce(b.name,'')),lower(btrim(coalesce(p_search,''))))>0 or strpos(lower(coalesce(b.code,'')),lower(btrim(coalesce(p_search,''))))>0 or b.inv_stock_item_id=any(array(select jsonb_array_elements_text((select public.inv_search_stock_items('stock-purchase-explorer',p_search))->'stock_item_ids')::bigint)))
order by b.name,b.inv_stock_item_id,b.source_kind
limit greatest(1,least(coalesce(p_limit,30),100)) offset greatest(0,coalesce(p_offset,0));
end $$;
revoke all on function public.inv_explorer_stock_snapshot_alias(text,text,text,text,text,text,integer,integer) from public,anon,authenticated;
grant execute on function public.inv_explorer_stock_snapshot_alias(text,text,text,text,text,text,integer,integer) to authenticated;
create function public.inv_explorer_overview_legacy_alias(p_source_kind text,p_search text,p_category_code text,p_subcategory_code text,p_group_code text,p_subgroup_code text,p_limit integer,p_offset integer) returns setof public.v_item_supply_overview
language plpgsql stable security invoker set search_path to pg_catalog,public as $$
begin
perform public.require_permission('module:stock-purchase-explorer',false);
return query select b.* from public.v_item_supply_overview b
where (coalesce(p_source_kind,'all')='all' or b.source_kind=p_source_kind)
and (coalesce(p_category_code,'all')='all' or b.category_code=p_category_code)
and (coalesce(p_subcategory_code,'all')='all' or b.subcategory_code=p_subcategory_code)
and (coalesce(p_group_code,'all')='all' or b.group_code=p_group_code)
and (coalesce(p_subgroup_code,'all')='all' or b.subgroup_code=p_subgroup_code)
and (btrim(coalesce(p_search,''))='' or strpos(lower(coalesce(b.name,'')),lower(btrim(coalesce(p_search,''))))>0 or strpos(lower(coalesce(b.code,'')),lower(btrim(coalesce(p_search,''))))>0 or b.inv_stock_item_id=any(array(select jsonb_array_elements_text((select public.inv_search_stock_items('stock-purchase-explorer',p_search))->'stock_item_ids')::bigint)))
order by b.name,b.inv_stock_item_id,b.source_kind
limit greatest(1,least(coalesce(p_limit,30),100)) offset greatest(0,coalesce(p_offset,0));
end $$;
revoke all on function public.inv_explorer_overview_legacy_alias(text,text,text,text,text,text,integer,integer) from public,anon,authenticated;
grant execute on function public.inv_explorer_overview_legacy_alias(text,text,text,text,text,text,integer,integer) to authenticated;
