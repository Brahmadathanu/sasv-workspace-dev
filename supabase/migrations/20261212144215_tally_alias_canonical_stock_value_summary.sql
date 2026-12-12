alter table public.inv_stock_item_tally_master_alias drop column source_group;
create function public.fn_stock_purchase_value_summary_canonical(p_source_kind text default 'all',p_search text default null,p_category_code text default 'all',p_subcategory_code text default 'all',p_group_code text default 'all',p_subgroup_code text default 'all')
returns table(row_type text,section_key text,section_label text,source_kind text,stock_stage text,item_count bigint,stock_value numeric)
language plpgsql stable security definer set search_path to pg_catalog,public,app_private as $$
declare q text:=lower(btrim(coalesce(p_search,''))); ids bigint[];
begin
perform app_private.inv_tally_master_alias_require_access('stock-purchase-explorer');
if length(q)>256 then raise exception 'Search exceeds 256 characters' using errcode='22023'; end if;
if q<>'' then select array(select jsonb_array_elements_text(public.inv_search_stock_items('stock-purchase-explorer',q)->'stock_item_ids')::bigint) into ids; end if;
return query
with filtered as (
 select b.stock_value v,case when c.category_code in ('RM','PM','IND') then c.category_code else 'UNCLASSIFIED' end k
 from public.mv_stock_purchase_value_base b left join public.v_inv_stock_item_with_class c on c.stock_item_id=b.inv_stock_item_id
 where (p_source_kind is null or p_source_kind='all' or b.source_kind=p_source_kind)
 and (q='' or b.inv_stock_item_id=any(ids) or strpos(lower(coalesce(b.name,'')),q)>0 or strpos(lower(coalesce(b.code,'')),q)>0)
 and (p_category_code is null or p_category_code='all' or c.category_code=case when p_category_code='PLM' then 'PM' else p_category_code end or (p_category_code='UNCLASSIFIED' and (c.category_code is null or c.category_code not in ('RM','PM','IND'))))
 and (p_subcategory_code is null or p_subcategory_code='all' or c.subcategory_code=p_subcategory_code)
 and (p_group_code is null or p_group_code='all' or c.group_code=p_group_code)
 and (p_subgroup_code is null or p_subgroup_code='all' or c.subgroup_code=p_subgroup_code)
), splits as (select k,count(*) n,round(coalesce(sum(v),0),2) val from filtered group by k),
result as (
 select 'total'::text rt,'total_inventory'::text sk,'Total Inventory Stock Value'::text sl,coalesce(sum(n),0)::bigint n,coalesce(sum(val),0)::numeric val,0 ord from splits
 union all select 'split',k,case k when 'RM' then 'Raw Material' when 'PM' then 'Packing Material' when 'IND' then 'Indirect Materials & Utilities' else 'Unclassified' end,n,val,case k when 'RM' then 1 when 'PM' then 2 when 'IND' then 3 else 4 end from splits)
select rt,sk,sl,'all'::text,'all'::text,n,val from result order by ord;
end $$;
revoke all on function public.fn_stock_purchase_value_summary_canonical(text,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.fn_stock_purchase_value_summary_canonical(text,text,text,text,text,text) to authenticated;
