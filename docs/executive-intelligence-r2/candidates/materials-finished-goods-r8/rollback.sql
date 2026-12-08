-- ROLLBACK for candidate_migration.sql. NOT APPLIED. Restores the 4-argument installed signatures.
-- Exact installed definitions captured from production on 7 Dec 2026.
BEGIN;
SET LOCAL lock_timeout='5s';
DROP FUNCTION IF EXISTS public.get_mis_inventory_scope_analytics(text,text,text,bigint,bigint,bigint);
DROP FUNCTION IF EXISTS public.get_mis_finished_goods_scope_analytics(text,text,text);
DROP FUNCTION IF EXISTS public.get_mis_inventory_item_page(text,text,integer,integer,text,text,bigint,bigint,bigint,boolean);
DROP FUNCTION IF EXISTS public.get_mis_finished_goods_sku_page(text,text,integer,integer,text,text,boolean);
DROP FUNCTION IF EXISTS app_private.ei_inventory_scope(text,text,text,bigint,bigint,bigint);
DROP FUNCTION IF EXISTS app_private.ei_fg_scope(text,text,text);
DROP FUNCTION IF EXISTS app_private.ei_fg_stock_evidence();

CREATE OR REPLACE FUNCTION public.get_mis_inventory_item_page(p_source_kind text DEFAULT 'all'::text, p_search text DEFAULT ''::text, p_limit integer DEFAULT 25, p_offset integer DEFAULT 0)
 RETURNS TABLE(source_kind text, source_label text, inv_stock_item_id bigint, code text, item_name text, qty_value numeric, avg_rate_value numeric, stock_value numeric, category_label text, subcategory_label text, group_label text, subgroup_label text, total_rows bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'public', 'public', 'pg_temp'
AS $function$
  with base as (
    select
      source_kind,
      category_code,
      case
        when source_kind = 'rm' then 'Raw Material'
        when source_kind = 'plm' then 'Packing Material'
        when source_kind = 'consumable' then 'Consumables'
        when source_kind = 'fuel' then 'Fuel'
        else source_kind
      end as source_label,
      inv_stock_item_id,
      code,
      name as item_name,
      qty_value,
      avg_rate_value,
      CASE WHEN qty_value = 0 THEN 0::numeric WHEN qty_value IS NULL OR avg_rate_value IS NULL OR avg_rate_value <= 0 THEN NULL::numeric ELSE qty_value * avg_rate_value END as stock_value,
      category_label,
      subcategory_label,
      group_label,
      subgroup_label
    from public.v_stock_current_by_item
  ),
  filtered as (
    select *
    from base
    where
      (
        p_source_kind = 'all'
        or (p_source_kind IN ('RM','PM','IND') AND category_code = p_source_kind)
        or (p_source_kind NOT IN ('RM','PM','IND') AND source_kind = p_source_kind)
      )
      and (
        coalesce(trim(p_search), '') = ''
        or code ilike '%' || trim(p_search) || '%'
        or item_name ilike '%' || trim(p_search) || '%'
        or category_label ilike '%' || trim(p_search) || '%'
        or subcategory_label ilike '%' || trim(p_search) || '%'
        or group_label ilike '%' || trim(p_search) || '%'
        or subgroup_label ilike '%' || trim(p_search) || '%'
      )
  ),
  counted as (
    select count(*) as total_rows from filtered
  )
  select
    f.source_kind,
    f.source_label,
    f.inv_stock_item_id,
    f.code,
    f.item_name,
    f.qty_value,
    f.avg_rate_value,
    f.stock_value,
    f.category_label,
    f.subcategory_label,
    f.group_label,
    f.subgroup_label,
    c.total_rows
  from filtered f
  cross join counted c
  where (select app_private.ei_read_lens('materials'))
  order by f.stock_value desc nulls last, f.item_name asc, f.inv_stock_item_id asc, f.source_kind asc
  limit greatest(1, least(coalesce(p_limit, 25), 100))
  offset greatest(0, coalesce(p_offset, 0));
$function$;

CREATE OR REPLACE FUNCTION public.get_mis_finished_goods_sku_page(p_mos_filter text DEFAULT 'all'::text, p_search text DEFAULT ''::text, p_limit integer DEFAULT 25, p_offset integer DEFAULT 0)
 RETURNS TABLE(category_name text, sub_category_name text, product_group_name text, sub_group_name text, product_id integer, item text, sku_id bigint, pack_size numeric, uom text, stock_ik numeric, stock_kkd numeric, stock_ok numeric, stock_overall numeric, forecast_ik numeric, forecast_kkd numeric, forecast_ok numeric, forecast_overall numeric, mos_ik numeric, mos_kkd numeric, mos_ok numeric, mos_overall numeric, stock_value_ik numeric, stock_value_kkd numeric, stock_value_ok numeric, stock_value_overall numeric, shade_flag boolean, mos_status text, classification text, total_rows bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'public', 'public', 'pg_temp'
AS $function$
  with base as (
    select
      category_name,
      sub_category_name,
      product_group_name,
      sub_group_name,
      product_id,
      item,
      sku_id,
      pack_size,
      uom,

      stock_ik,
      stock_kkd,
      stock_ok,
      coalesce(stock_ik, 0) + coalesce(stock_kkd, 0) + coalesce(stock_ok, 0) as stock_overall,

      forecast_ik,
      forecast_kkd,
      forecast_ok,
      coalesce(forecast_ik, 0) + coalesce(forecast_kkd, 0) + coalesce(forecast_ok, 0) as forecast_overall,

      mos_ik,
      mos_kkd,
      mos_ok,
      mos_overall,

      stock_value_ik,
      stock_value_kkd,
      stock_value_ok,
      stock_value_overall,

      shade_flag,

      case
        when coalesce(stock_ik, 0) + coalesce(stock_kkd, 0) + coalesce(stock_ok, 0) = 0
          then 'ZERO_STOCK'
        when mos_overall < 1
          then 'BELOW_1_MONTH'
        when mos_overall >= 1 and mos_overall <= 3
          then 'ONE_TO_THREE_MONTHS'
        when mos_overall > 6
          then 'ABOVE_6_MONTHS'
        else 'NORMAL'
      end as mos_status,

      concat_ws(
        ' › ',
        nullif(category_name, ''),
        nullif(sub_category_name, ''),
        nullif(product_group_name, ''),
        nullif(sub_group_name, '')
      ) as classification

    from public.v_stock_checker
  ),
  filtered as (
    select *
    from base
    where
      (
        p_mos_filter = 'all'
        or (p_mos_filter = 'zero_stock' and mos_status = 'ZERO_STOCK')
        or (p_mos_filter = 'below_1_month' and mos_status = 'BELOW_1_MONTH')
        or (p_mos_filter = 'one_to_three_months' and mos_status = 'ONE_TO_THREE_MONTHS')
        or (p_mos_filter = 'above_6_months' and mos_status = 'ABOVE_6_MONTHS')
        or (p_mos_filter = 'normal' and mos_status = 'NORMAL')
        or (p_mos_filter = 'shaded' and shade_flag is true)
      )
      and (
        coalesce(trim(p_search), '') = ''
        or item ilike '%' || trim(p_search) || '%'
        or sku_id::text ilike '%' || trim(p_search) || '%'
        or category_name ilike '%' || trim(p_search) || '%'
        or sub_category_name ilike '%' || trim(p_search) || '%'
        or product_group_name ilike '%' || trim(p_search) || '%'
        or sub_group_name ilike '%' || trim(p_search) || '%'
        or classification ilike '%' || trim(p_search) || '%'
      )
  ),
  counted as (
    select count(*) as total_rows from filtered
  )
  select
    f.category_name,
    f.sub_category_name,
    f.product_group_name,
    f.sub_group_name,
    f.product_id,
    f.item,
    f.sku_id,
    f.pack_size,
    f.uom,

    f.stock_ik,
    f.stock_kkd,
    f.stock_ok,
    f.stock_overall,

    f.forecast_ik,
    f.forecast_kkd,
    f.forecast_ok,
    f.forecast_overall,

    f.mos_ik,
    f.mos_kkd,
    f.mos_ok,
    f.mos_overall,

    f.stock_value_ik,
    f.stock_value_kkd,
    f.stock_value_ok,
    f.stock_value_overall,

    f.shade_flag,
    f.mos_status,
    f.classification,
    c.total_rows
  from filtered f
  cross join counted c
  where (select app_private.ei_read_lens('finished-goods'))
  order by
    case f.mos_status
      when 'ZERO_STOCK' then 1
      when 'BELOW_1_MONTH' then 2
      when 'NORMAL' then 3
      when 'ONE_TO_THREE_MONTHS' then 4
      when 'ABOVE_6_MONTHS' then 5
      else 6
    end,
    f.stock_value_overall desc nulls last,
    f.item asc,
    f.pack_size asc
  limit greatest(1, least(coalesce(p_limit, 25), 100))
  offset greatest(0, coalesce(p_offset, 0));
$function$;

REVOKE ALL ON FUNCTION public.get_mis_inventory_item_page(text,text,integer,integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_mis_finished_goods_sku_page(text,text,integer,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_mis_inventory_item_page(text,text,integer,integer) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_mis_finished_goods_sku_page(text,text,integer,integer) TO authenticated, service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
