create or replace function public.inv_movement_scope_master_hash(p_name text,p_items bigint[],p_category text,p_group text)
returns text language sql stable set search_path=pg_catalog,public as $$
  with k as materialized (select public.normalise_alias_key(p_name) name_key),
  a as materialized (
    select a.inv_stock_item_id,a.status from k join public.inv_stock_item_alias a on a.alias_key=k.name_key
    where a.source_system='tally'
  ), items as (
    select i.stock_item_id,i.name,i.active,i.default_uom_id,i.category_code,i.group_code
    from public.v_inv_stock_item_with_class i cross join k
    where i.stock_item_id=any(p_items)
       or public.normalise_alias_key(i.name)=k.name_key
       or (i.category_code=p_category and (p_group is null or i.group_code=p_group))
       or i.stock_item_id in (select a.inv_stock_item_id from a)
  )
  select encode(sha256(convert_to(jsonb_build_array(
    coalesce((select jsonb_agg(jsonb_build_array(i.stock_item_id,i.name,i.active,
      i.default_uom_id,i.category_code,i.group_code) order by i.stock_item_id) from items i),'[]'::jsonb),
    coalesce((select jsonb_agg(distinct jsonb_build_array(a.inv_stock_item_id,a.status)
                        order by jsonb_build_array(a.inv_stock_item_id,a.status)) from a),'[]'::jsonb),
    coalesce((select jsonb_agg(distinct a.sku_id order by a.sku_id)
      from public.sku_aliases a join k on public.normalise_alias_key(a.alias_text)=k.name_key),'[]'::jsonb)
  )::text,'UTF8')), 'hex');
$$;
do $$
begin
  if exists (select 1 from public.inv_movement_demand_scope s
    join public.inv_movement_line l using(company,voucher_guid,line_key,voucher_date,line_hash)
    where s.master_hash <> public.inv_movement_scope_master_hash(l.tally_item_name,
        s.affected_items||s.evidence_item_ids,s.category_code,s.group_code)) then
    raise exception 'Existing scope fingerprint parity failed';
  end if;
end
$$;
