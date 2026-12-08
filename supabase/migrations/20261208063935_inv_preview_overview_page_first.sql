create function public.inv_explorer_overview_canonical_preview(
  p_source_kind text, p_search text, p_category_code text, p_subcategory_code text,
  p_group_code text, p_subgroup_code text, p_limit integer, p_offset integer
) returns setof jsonb
language plpgsql stable security definer
set search_path=pg_catalog,public
set jit=off
set enable_nestloop=on
as $$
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
      and (p_search is null or b.name ilike '%'||p_search||'%' or b.code ilike '%'||p_search||'%')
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
$$;
revoke all on function public.inv_explorer_overview_canonical_preview(text,text,text,text,text,text,integer,integer)
  from public,anon,authenticated;
grant execute on function public.inv_explorer_overview_canonical_preview(text,text,text,text,text,text,integer,integer)
  to authenticated;
