-- Receiving stock: exclude exact zero quantities before pagination and count; retain negative and unknown quantities.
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
    b.qty_value IS DISTINCT FROM 0::numeric and (btrim(coalesce(p_search,''))='' or strpos(lower(coalesce(b.tally_item_name,'')),lower(btrim(coalesce(p_search,''))))>0 or strpos(lower(coalesce(b.code,'')),lower(btrim(coalesce(p_search,''))))>0 or strpos(lower(coalesce(b.name,'')),lower(btrim(coalesce(p_search,''))))>0 or b.inv_stock_item_id=any(array(select jsonb_array_elements_text((select public.inv_search_stock_items('stock-purchase-explorer',p_search))->'stock_item_ids')::bigint)))
    and (p_category_code is null or p_category_code = 'all' or b.category_code = p_category_code)
    and (p_subcategory_code is null or p_subcategory_code = 'all' or b.subcategory_code = p_subcategory_code)
    and (p_group_code is null or p_group_code = 'all' or b.group_code = p_group_code)
    and (p_subgroup_code is null or p_subgroup_code = 'all' or b.subgroup_code = p_subgroup_code)
    and (p_mapping_status is null or p_mapping_status = 'all' or b.mapping_status = p_mapping_status)
  order by
    case when b.mapping_status = 'mapped' then 0 else 1 end,
    coalesce(b.name, b.tally_item_name), b.inv_stock_item_id, b.godown_name, b.source_key
  limit greatest(coalesce(p_limit, 30), 1)
  offset greatest(coalesce(p_offset, 0), 0);
end;
$function$;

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
    and b.qty_value IS DISTINCT FROM 0::numeric and (btrim(coalesce(p_search,''))='' or strpos(lower(coalesce(b.tally_item_name,'')),lower(btrim(coalesce(p_search,''))))>0 or strpos(lower(coalesce(b.code,'')),lower(btrim(coalesce(p_search,''))))>0 or strpos(lower(coalesce(b.name,'')),lower(btrim(coalesce(p_search,''))))>0 or b.inv_stock_item_id=any(array(select jsonb_array_elements_text((select public.inv_search_stock_items('stock-purchase-explorer',p_search))->'stock_item_ids')::bigint)))
    and (p_category_code is null or p_category_code = 'all' or b.category_code = p_category_code)
    and (p_subcategory_code is null or p_subcategory_code = 'all' or b.subcategory_code = p_subcategory_code)
    and (p_group_code is null or p_group_code = 'all' or b.group_code = p_group_code)
    and (p_subgroup_code is null or p_subgroup_code = 'all' or b.subgroup_code = p_subgroup_code)
    and (p_mapping_status is null or p_mapping_status = 'all' or b.mapping_status = p_mapping_status);
end;
$function$;
