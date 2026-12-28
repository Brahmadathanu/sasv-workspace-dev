-- Stock & Purchase Explorer: server-side sorting and name display mode for the five list reads.
-- Additive defaulted parameters p_sort, p_sort_dir, p_name_mode. Old argument lists keep working (installed Electron).
-- With the defaults every list keeps its earlier order; Purchase History only gains a tie-break.

-- Alias text shown for an item, joined the way the client prints it. Invoker list functions cannot read the alias table.
CREATE FUNCTION app_private.spe_alias_labels()
RETURNS TABLE(item_id bigint, label text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public' AS $f$
BEGIN
  PERFORM public.require_permission('module:stock-purchase-explorer', false);
  RETURN QUERY
  SELECT a.inv_stock_item_id, string_agg(DISTINCT btrim(a.alias_text), ' / ' ORDER BY btrim(a.alias_text))
    FROM public.inv_stock_item_tally_master_alias a
   WHERE a.active AND btrim(coalesce(a.alias_text, '')) <> ''
   GROUP BY a.inv_stock_item_id;
END
$f$;

-- Certified quantity and MOS exactly as the screen shows them (same gates as inv_operational_stock).
-- No rows when certification is off or stale; sorting then uses the reported quantity, as the screen does.
CREATE FUNCTION app_private.spe_displayed_stock()
RETURNS TABLE(item_id bigint, qty numeric, mos numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'app_private' AS $f$
DECLARE st app_private.inv_c2_serving_state;
BEGIN
  PERFORM public.require_permission('module:stock-purchase-explorer', false);
  IF NOT EXISTS (SELECT 1 FROM app_private.inv_stock_publication_control WHERE singleton AND enabled) THEN RETURN; END IF;
  SELECT * INTO st FROM app_private.inv_c2_serving_state WHERE singleton;
  IF NOT coalesce(st.serving_enabled AND st.status = 'FRESH' AND st.row_count > 0
       AND statement_timestamp() - st.materialised_at < st.max_age
       AND st.fingerprint = app_private.inv_c2_serving_fingerprint(), false) THEN RETURN; END IF;
  RETURN QUERY
  SELECT x.stock_item_id,
         CASE WHEN (x.stock_status = 'VERIFIED_BOOK_STOCK' AND x.stock_qty > 0)
                OR (x.stock_status = 'VERIFIED_ZERO_STOCK' AND x.stock_qty = 0)
                OR (x.stock_status = 'NEGATIVE_BOOK_STOCK' AND x.stock_qty < 0) THEN x.stock_qty END,
         CASE WHEN ((x.stock_status = 'VERIFIED_BOOK_STOCK' AND x.stock_qty > 0)
                OR (x.stock_status = 'VERIFIED_ZERO_STOCK' AND x.stock_qty = 0))
               AND x.mos_status = 'AVAILABLE' AND x.mos_months >= 0 THEN x.mos_months END
    FROM app_private.inv_c2_serving x
   WHERE x.generation = st.generation;
END
$f$;

REVOKE ALL ON FUNCTION app_private.spe_alias_labels() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_private.spe_displayed_stock() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_private.spe_alias_labels() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION app_private.spe_displayed_stock() TO authenticated, service_role;

-- ── Stock Snapshot ───────────────────────────────────────────────────────────
DROP FUNCTION public.inv_explorer_stock_snapshot_alias(text,text,text,text,text,text,integer,integer) RESTRICT;
CREATE FUNCTION public.inv_explorer_stock_snapshot_alias(p_source_kind text, p_search text, p_category_code text, p_subcategory_code text, p_group_code text, p_subgroup_code text, p_limit integer, p_offset integer, p_sort text DEFAULT 'name', p_sort_dir text DEFAULT 'asc', p_name_mode text DEFAULT 'name')
 RETURNS SETOF v_stock_current_by_item
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
#variable_conflict use_column
declare
  v_sort text := coalesce(p_sort,'name');
  v_dir text := coalesce(p_sort_dir,'asc');
  v_mode text := coalesce(p_name_mode,'name');
begin
perform public.require_permission('module:stock-purchase-explorer',false);
if v_sort not in ('name','code','classification','stock','mos','rate') or v_dir not in ('asc','desc') or v_mode not in ('name','name_alias','alias') then
  raise exception 'Unsupported sort request' using errcode='22023';
end if;
return query
with stk as materialized (
  select s.item_id, s.qty, s.mos from app_private.spe_displayed_stock() s where v_sort in ('stock','mos')
), al as materialized (
  select a.item_id, a.label from app_private.spe_alias_labels() a where v_sort='name' and v_mode='alias'
)
select b.* from public.v_stock_current_by_item b
left join stk on stk.item_id=b.inv_stock_item_id
left join al on al.item_id=b.inv_stock_item_id
cross join lateral (select
  (case v_sort when 'stock' then coalesce(stk.qty,b.qty_value) when 'mos' then stk.mos when 'rate' then b.avg_rate_value end)::numeric sk_num,
  case v_sort when 'name' then coalesce(al.label,b.name) when 'code' then b.code
    when 'classification' then case when b.category_label is not null then concat_ws(' > ',b.category_label,b.subcategory_label,b.group_label,b.subgroup_label) end end sk_txt
) k
where (coalesce(p_source_kind,'all')='all' or b.source_kind=p_source_kind)
and (coalesce(p_category_code,'all')='all' or b.category_code=p_category_code)
and (coalesce(p_subcategory_code,'all')='all' or b.subcategory_code=p_subcategory_code)
and (coalesce(p_group_code,'all')='all' or b.group_code=p_group_code)
and (coalesce(p_subgroup_code,'all')='all' or b.subgroup_code=p_subgroup_code)
and (btrim(coalesce(p_search,''))='' or strpos(lower(coalesce(b.name,'')),lower(btrim(coalesce(p_search,''))))>0 or strpos(lower(coalesce(b.code,'')),lower(btrim(coalesce(p_search,''))))>0 or b.inv_stock_item_id=any(array(select jsonb_array_elements_text((select public.inv_search_stock_items('stock-purchase-explorer',p_search))->'stock_item_ids')::bigint)))
order by
  case when v_dir='desc' then k.sk_num end desc nulls last, case when v_dir='asc' then k.sk_num end asc nulls last,
  case when v_dir='desc' then k.sk_txt end desc nulls last, case when v_dir='asc' then k.sk_txt end asc nulls last,
  b.name,b.inv_stock_item_id,b.source_kind
limit greatest(1,least(coalesce(p_limit,30),100)) offset greatest(0,coalesce(p_offset,0));
end $function$;

-- ── Purchase History ─────────────────────────────────────────────────────────
DROP FUNCTION public.fn_purchase_summary_alias(date,date,text,text,text,integer,integer) RESTRICT;
CREATE FUNCTION public.fn_purchase_summary_alias(p_from_date date DEFAULT NULL::date, p_to_date date DEFAULT NULL::date, p_source_kind text DEFAULT NULL::text, p_search text DEFAULT NULL::text, p_category_code text DEFAULT NULL::text, p_limit integer DEFAULT 100, p_offset integer DEFAULT 0, p_sort text DEFAULT 'name', p_sort_dir text DEFAULT 'asc', p_name_mode text DEFAULT 'name')
 RETURNS SETOF v_purchases_summary_by_item
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public', 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
declare
  v_sort text := coalesce(p_sort,'name');
  v_dir text := coalesce(p_sort_dir,'asc');
  v_mode text := coalesce(p_name_mode,'name');
begin
  perform public.require_permission('module:stock-purchase-explorer',false);
  if v_sort not in ('name','code','classification','purchased_qty','purchase_rate','last_purchase','transactions') or v_dir not in ('asc','desc') or v_mode not in ('name','name_alias','alias') then
    raise exception 'Unsupported sort request' using errcode='22023';
  end if;
  return query
  with al as materialized (
    select a.item_id, a.label from app_private.spe_alias_labels() a where v_sort='name' and v_mode='alias'
  )
  select v.*
  from public.v_purchases_summary_by_item v
  left join al on al.item_id=v.inv_stock_item_id
  cross join lateral (select
    (case v_sort when 'purchased_qty' then v.total_purchased_qty when 'purchase_rate' then v.avg_purchase_rate
       when 'last_purchase' then (v.last_purchase_date - date '2000-01-01')::numeric when 'transactions' then v.purchase_lines::numeric end)::numeric sk_num,
    case v_sort when 'name' then coalesce(al.label,v.name) when 'code' then v.code
      when 'classification' then case when v.category_label is not null then concat_ws(' > ',v.category_label,v.subcategory_label,v.group_label,v.subgroup_label) end end sk_txt
  ) k
  where (p_from_date is null or v.last_purchase_date >= p_from_date)
    and (p_to_date   is null or v.last_purchase_date <= p_to_date)
    and (p_source_kind is null or p_source_kind = 'all' or v.source_kind = p_source_kind)
    and (btrim(coalesce(p_search,''))='' or strpos(lower(coalesce(v.name,'')),lower(btrim(coalesce(p_search,''))))>0 or strpos(lower(coalesce(v.code,'')),lower(btrim(coalesce(p_search,''))))>0 or v.inv_stock_item_id=any(array(select jsonb_array_elements_text((select public.inv_search_stock_items('stock-purchase-explorer',p_search))->'stock_item_ids')::bigint)))
    and (p_category_code is null or p_category_code = 'all' or v.category_code = p_category_code)
  order by
    case when v_dir='desc' then k.sk_num end desc nulls last, case when v_dir='asc' then k.sk_num end asc nulls last,
    case when v_dir='desc' then k.sk_txt end desc nulls last, case when v_dir='asc' then k.sk_txt end asc nulls last,
    v.name, v.inv_stock_item_id, v.source_kind
  limit p_limit offset p_offset;
end;
$function$;

-- ── Raw Material – Receiving Stock (mapped rows stay first) ──────────────────
DROP FUNCTION public.fn_rm_rms_stock_alias(date,text,text,text,text,text,text,integer,integer) RESTRICT;
CREATE FUNCTION public.fn_rm_rms_stock_alias(p_as_of_date date DEFAULT NULL::date, p_search text DEFAULT NULL::text, p_category_code text DEFAULT NULL::text, p_subcategory_code text DEFAULT NULL::text, p_group_code text DEFAULT NULL::text, p_subgroup_code text DEFAULT NULL::text, p_mapping_status text DEFAULT NULL::text, p_limit integer DEFAULT 30, p_offset integer DEFAULT 0, p_sort text DEFAULT 'name', p_sort_dir text DEFAULT 'asc', p_name_mode text DEFAULT 'name')
 RETURNS TABLE(as_of_date date, source_kind text, stock_stage text, godown_name text, tally_item_name text, inv_stock_item_id bigint, code text, name text, mapping_status text, category_code text, category_label text, subcategory_code text, subcategory_label text, group_code text, group_label text, subgroup_code text, subgroup_label text, qty_value numeric, rate_value numeric, stock_value numeric, source_key text, inserted_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public', 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
declare
  v_sort text := coalesce(p_sort,'name');
  v_dir text := coalesce(p_sort_dir,'asc');
  v_mode text := coalesce(p_name_mode,'name');
begin
  perform public.require_permission('module:stock-purchase-explorer',false);
  if v_sort not in ('name','code','classification','qty','rate','value') or v_dir not in ('asc','desc') or v_mode not in ('name','name_alias','alias') then
    raise exception 'Unsupported sort request' using errcode='22023';
  end if;
  return query
  with base as (
    select *
    from public.v_rm_rms_stock_snapshot_enriched e
    where e.as_of_date = coalesce(
      p_as_of_date,
      (select max(as_of_date) from public.tally_rm_rms_stock_snapshot)
    )
  ), al as materialized (
    select a.item_id, a.label from app_private.spe_alias_labels() a where v_sort='name' and v_mode='alias'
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
  left join al on al.item_id=b.inv_stock_item_id
  cross join lateral (select
    (case v_sort when 'qty' then b.qty_value when 'rate' then b.rate_value when 'value' then b.stock_value end)::numeric sk_num,
    case v_sort when 'name' then coalesce(al.label,b.name,b.tally_item_name) when 'code' then b.code
      when 'classification' then case when b.category_label is not null then concat_ws(' > ',b.category_label,b.subcategory_label,b.group_label,b.subgroup_label) end end sk_txt
  ) k
  where
    b.qty_value IS DISTINCT FROM 0::numeric and (btrim(coalesce(p_search,''))='' or strpos(lower(coalesce(b.tally_item_name,'')),lower(btrim(coalesce(p_search,''))))>0 or strpos(lower(coalesce(b.code,'')),lower(btrim(coalesce(p_search,''))))>0 or strpos(lower(coalesce(b.name,'')),lower(btrim(coalesce(p_search,''))))>0 or b.inv_stock_item_id=any(array(select jsonb_array_elements_text((select public.inv_search_stock_items('stock-purchase-explorer',p_search))->'stock_item_ids')::bigint)))
    and (p_category_code is null or p_category_code = 'all' or b.category_code = p_category_code)
    and (p_subcategory_code is null or p_subcategory_code = 'all' or b.subcategory_code = p_subcategory_code)
    and (p_group_code is null or p_group_code = 'all' or b.group_code = p_group_code)
    and (p_subgroup_code is null or p_subgroup_code = 'all' or b.subgroup_code = p_subgroup_code)
    and (p_mapping_status is null or p_mapping_status = 'all' or b.mapping_status = p_mapping_status)
  order by
    case when b.mapping_status = 'mapped' then 0 else 1 end,
    case when v_dir='desc' then k.sk_num end desc nulls last, case when v_dir='asc' then k.sk_num end asc nulls last,
    case when v_dir='desc' then k.sk_txt end desc nulls last, case when v_dir='asc' then k.sk_txt end asc nulls last,
    coalesce(b.name, b.tally_item_name), b.inv_stock_item_id, b.godown_name, b.source_key
  limit greatest(coalesce(p_limit, 30), 1)
  offset greatest(coalesce(p_offset, 0), 0);
end;
$function$;

-- ── Overview ─────────────────────────────────────────────────────────────────
DROP FUNCTION public.inv_explorer_overview_alias(text,text,text,text,text,text,integer,integer) RESTRICT;
CREATE FUNCTION public.inv_explorer_overview_alias(p_source_kind text, p_search text, p_category_code text, p_subcategory_code text, p_group_code text, p_subgroup_code text, p_limit integer, p_offset integer, p_sort text DEFAULT 'name', p_sort_dir text DEFAULT 'asc', p_name_mode text DEFAULT 'name')
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET jit TO 'off'
 SET enable_nestloop TO 'on'
AS $function$
declare
  v_sort text := coalesce(p_sort,'name');
  v_dir text := coalesce(p_sort_dir,'asc');
  v_mode text := coalesce(p_name_mode,'name');
begin
  if auth.uid() is null then
    raise exception 'Authenticated session required' using errcode='42501';
  end if;
  perform public.require_permission('module:stock-purchase-explorer',false);
  if v_sort not in ('name','code','classification','stock','mos','rate','purchased_qty','purchase_rate','consumed','usage_months','last_purchase') or v_dir not in ('asc','desc') or v_mode not in ('name','name_alias','alias') then
    raise exception 'Unsupported sort request' using errcode='22023';
  end if;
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
  ), stk as materialized (
    select s.item_id, s.qty, s.mos from app_private.spe_displayed_stock() s where v_sort in ('stock','mos')
  ), al as materialized (
    select a.item_id, a.label from app_private.spe_alias_labels() a where v_sort='name' and v_mode='alias'
  ), used as materialized (
    -- usage for every item only when the order depends on it
    select h.inv_stock_item_id,sum(coalesce(h.total_consumed_qty,0)) total_consumed_qty,
           count(distinct h.month_start_date) months_with_usage
    from public.v_item_consumption_monthly_by_item h
    where v_sort in ('consumed','usage_months')
    group by h.inv_stock_item_id
  ), cls as materialized (
    select m.stock_item_id, concat_ws(' > ',c.label,s.label,g.label,sg.label) label
    from public.inv_stock_item_class_map m
    join public.inv_class_category c on c.id=m.category_id
    left join public.inv_class_subcategory s on s.id=m.subcategory_id
    left join public.inv_class_group g on g.id=m.group_id
    left join public.inv_class_subgroup sg on sg.id=m.subgroup_id
    where v_sort='classification'
  ), page as materialized (
    select b.*, row_number() over (order by
        case when v_dir='desc' then k.sk_num end desc nulls last, case when v_dir='asc' then k.sk_num end asc nulls last,
        case when v_dir='desc' then k.sk_txt end desc nulls last, case when v_dir='asc' then k.sk_txt end asc nulls last,
        b.name,b.inv_stock_item_id,b.source_kind) sort_rank
    from base b
    left join stk on stk.item_id=b.inv_stock_item_id
    left join al on al.item_id=b.inv_stock_item_id
    left join used on used.inv_stock_item_id=b.inv_stock_item_id
    left join cls on cls.stock_item_id=b.inv_stock_item_id
    cross join lateral (select
      (case v_sort when 'stock' then coalesce(stk.qty,b.current_stock_qty) when 'mos' then stk.mos
         when 'rate' then b.current_stock_rate when 'purchased_qty' then b.total_purchased_qty
         when 'purchase_rate' then b.avg_purchase_rate when 'consumed' then used.total_consumed_qty
         when 'usage_months' then used.months_with_usage::numeric
         when 'last_purchase' then (b.last_purchase_date - date '2000-01-01')::numeric end)::numeric sk_num,
      case v_sort when 'name' then coalesce(al.label,b.name) when 'code' then b.code
        when 'classification' then cls.label end sk_txt
    ) k
    where (coalesce(p_source_kind,'all')='all' or b.source_kind=p_source_kind)
      and (coalesce(p_category_code,'all')='all' or b.category_code=p_category_code)
      and (coalesce(p_subcategory_code,'all')='all' or b.subcategory_code=p_subcategory_code)
      and (coalesce(p_group_code,'all')='all' or b.group_code=p_group_code)
      and (coalesce(p_subgroup_code,'all')='all' or b.subgroup_code=p_subgroup_code)
      and (btrim(coalesce(p_search,''))='' or strpos(lower(coalesce(b.name,'')),lower(btrim(coalesce(p_search,''))))>0 or strpos(lower(coalesce(b.code,'')),lower(btrim(coalesce(p_search,''))))>0 or b.inv_stock_item_id=any(array(select jsonb_array_elements_text((select public.inv_search_stock_items('stock-purchase-explorer',p_search))->'stock_item_ids')::bigint)))
    order by sort_rank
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
  select (to_jsonb(p) - 'sort_rank')||jsonb_build_object('total_consumed_qty',c.total_consumed_qty,
      'months_with_usage',c.months_with_usage,'uom',u.code)
  from page p
  left join usage c on c.inv_stock_item_id=p.inv_stock_item_id
  left join public.inv_stock_item i on i.id=p.inv_stock_item_id
  left join public.inv_uom u on u.id=i.default_uom_id
  order by p.sort_rank;
end;
$function$;

-- ── Consumption ──────────────────────────────────────────────────────────────
DROP FUNCTION public.inv_explorer_consumption_alias(date,date,text,text,text,text,text,text,integer,integer,bigint) RESTRICT;
CREATE FUNCTION public.inv_explorer_consumption_alias(p_from_date date, p_to_date date, p_source_kind text, p_search text, p_category_code text, p_subcategory_code text, p_group_code text, p_subgroup_code text, p_limit integer, p_offset integer, p_item bigint DEFAULT NULL::bigint, p_sort text DEFAULT 'name', p_sort_dir text DEFAULT 'asc', p_name_mode text DEFAULT 'name')
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET jit TO 'off'
 SET enable_nestloop TO 'on'
 SET statement_timeout TO '45s'
AS $function$
declare
  v_sort text := coalesce(p_sort,'name');
  v_dir text := coalesce(p_sort_dir,'asc');
  v_mode text := coalesce(p_name_mode,'name');
  v_limit integer := greatest(1,least(coalesce(p_limit,30),100));
  v_offset integer := greatest(0,coalesce(p_offset,0));
  v_by_history boolean;
begin
  if auth.uid() is null then
    raise exception 'Authenticated session required' using errcode='42501';
  end if;
  perform public.require_permission('module:stock-purchase-explorer',false);
  if v_sort not in ('name','code','classification','consumed','rm_pm','consumables','usage_months','first_month','last_month') or v_dir not in ('asc','desc') or v_mode not in ('name','name_alias','alias') then
    raise exception 'Unsupported sort request' using errcode='22023';
  end if;
  -- these orders depend on monthly history, so every matching item is totalled before the page is cut
  v_by_history := p_item is null and v_sort in ('consumed','rm_pm','consumables','usage_months','first_month','last_month');
  return query
  with bounds as (
    select date_trunc('month',coalesce(p_from_date,current_month-interval '12 months'))::date first_month,
           date_trunc('month',coalesce(p_to_date,current_month-interval '1 day'))::date last_month,
           (p_from_date is not null and extract(day from p_from_date)<>1)
             or (p_to_date is not null and p_to_date<>(date_trunc('month',p_to_date)+interval '1 month - 1 day')::date) partial,
           current_month
    from (select date_trunc('month',now() at time zone 'Asia/Kolkata')::date current_month) f
  ), al as materialized (
    select a.item_id, a.label from app_private.spe_alias_labels() a where v_sort='name' and v_mode='alias'
  ), filtered as materialized (
    select i.*,u.code uom,
           case i.category_code when 'RM' then 'rm' when 'PM' then 'plm'
             else case when i.group_code='fuel' then 'fuel' else 'consumable' end end source_kind,
           count(*) over () total_count,
           case v_sort when 'name' then coalesce(al.label,i.name) when 'code' then i.code
             when 'classification' then concat_ws(' > ',i.category_label,i.subcategory_label,i.group_label,i.subgroup_label) end sk_txt
    from public.v_inv_stock_item_with_class i
    left join public.inv_uom u on u.id=i.default_uom_id
    left join al on al.item_id=i.stock_item_id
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
  ), matching as materialized (
    select f.* from filtered f
    order by
      case when v_dir='desc' then f.sk_txt end desc nulls last, case when v_dir='asc' then f.sk_txt end asc nulls last,
      f.name,f.stock_item_id
    limit case when v_by_history then null else v_limit end
    offset case when v_by_history then 0 else v_offset end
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
  ), ranked as (
    select a.*, v.qty shown_qty, row_number() over (order by
        case when v_dir='desc' then k.sk_num end desc nulls last, case when v_dir='asc' then k.sk_num end asc nulls last,
        case when v_dir='desc' then a.sk_txt end desc nulls last, case when v_dir='asc' then a.sk_txt end asc nulls last,
        a.name,a.stock_item_id) sort_rank
    from audited a
    cross join lateral (select case when a.consumption_status in ('VALID','VERIFIED_ZERO') then a.qty end qty) v
    cross join lateral (select (case v_sort
        when 'consumed' then v.qty
        when 'rm_pm' then case when a.category_code in ('RM','PM') then v.qty when v.qty is not null then 0 end
        when 'consumables' then case when a.category_code='IND' then v.qty when v.qty is not null then 0 end
        when 'usage_months' then case when v.qty is not null then a.months_with_usage::numeric end
        when 'first_month' then (a.first_month - date '2000-01-01')::numeric
        when 'last_month' then (a.last_month - date '2000-01-01')::numeric end)::numeric sk_num) k
  )
  select out.obj from (
    select i.sort_rank,null::date sort_month,
      jsonb_build_object('inv_stock_item_id',i.stock_item_id,'code',i.code,'name',i.name,'uom',i.uom,
        'category_code',i.category_code,'subcategory_code',i.subcategory_code,'group_code',i.group_code,
        'subgroup_code',i.subgroup_code,'source_kind',i.source_kind,
        'total_count',i.total_count,'consumption_status',i.consumption_status,
        'total_consumed_qty',i.shown_qty,
        'rm_pm_issue_qty',case when i.category_code in ('RM','PM') then i.shown_qty when i.shown_qty is not null then 0 end,
        'consumable_out_qty',case when i.category_code='IND' then i.shown_qty when i.shown_qty is not null then 0 end,
        'months_with_usage',case when i.shown_qty is not null then i.months_with_usage end,
        'first_month',i.first_month,'last_month',i.last_month) obj
    from ranked i
    where p_item is null
      and (not v_by_history or (i.sort_rank > v_offset and i.sort_rank <= v_offset + v_limit))
    union all
    select 0::bigint,h.month_start,
      jsonb_build_object('month_start_date',h.month_start,'month_label',to_char(h.month_start,'YYYY-MM'),
        'month_status',case when b.partial then 'PARTIAL_MONTH_RANGE' else h.month_status end,
        'total_consumed_qty',v.qty,
        'rm_pm_issue_qty',case when i.category_code in ('RM','PM') then v.qty when v.qty is not null then 0 end,
        'consumable_out_qty',case when i.category_code='IND' then v.qty when v.qty is not null then 0 end)
    from matching i join history h on h.inv_stock_item_id=i.stock_item_id cross join bounds b
    cross join lateral (select case when not b.partial then h.qty end qty) v
    where p_item is not null
  ) out order by out.sort_rank,out.sort_month;
end;
$function$;

-- ── Grants (same audience as before) ─────────────────────────────────────────
REVOKE ALL ON FUNCTION public.inv_explorer_stock_snapshot_alias(text,text,text,text,text,text,integer,integer,text,text,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_purchase_summary_alias(date,date,text,text,text,integer,integer,text,text,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_rm_rms_stock_alias(date,text,text,text,text,text,text,integer,integer,text,text,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.inv_explorer_overview_alias(text,text,text,text,text,text,integer,integer,text,text,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.inv_explorer_consumption_alias(date,date,text,text,text,text,text,text,integer,integer,bigint,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inv_explorer_stock_snapshot_alias(text,text,text,text,text,text,integer,integer,text,text,text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_purchase_summary_alias(date,date,text,text,text,integer,integer,text,text,text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_rm_rms_stock_alias(date,text,text,text,text,text,text,integer,integer,text,text,text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.inv_explorer_overview_alias(text,text,text,text,text,text,integer,integer,text,text,text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.inv_explorer_consumption_alias(date,date,text,text,text,text,text,text,integer,integer,bigint,text,text,text) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
