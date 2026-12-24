-- Reduced stock_checker_query carrying the exact production patch anchors (loaded through `sed 's/$/\r/'` => CRLF as in production).
CREATE OR REPLACE FUNCTION public.stock_checker_query(p_filters jsonb, p_page integer DEFAULT 1, p_page_size integer DEFAULT 50, p_sort_col text DEFAULT NULL::text, p_sort_dir text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_page int := greatest(coalesce(p_page, 1), 1);
  v_size int := greatest(1, least(coalesce(p_page_size, 50), 500));
  v_off  int := (v_page - 1) * v_size;
  v_sort_col text := lower(coalesce(p_sort_col, ''));
  v_sort_dir text := lower(coalesce(p_sort_dir, ''));
  f_product_id int := nullif(coalesce(p_filters->>'product_id',''), '')::int;
  f_category_id int := nullif(coalesce(p_filters->>'category_id',''), '')::int;
  q_samples boolean := coalesce((p_filters #>> '{quick,samples}')::boolean, false);
  v_count bigint := 0;
  v_snap date := null;
  v_sum_ik numeric := 0;
  v_sum_kkd numeric := 0;
  v_sum_ok numeric := 0;
  v_sum_ov numeric := 0;
  v_rows jsonb := '[]'::jsonb;
begin
  -- validate sort dir
  if v_sort_dir not in ('asc','desc') then
    v_sort_dir := '';
  end if;

  select max(as_of_date) into v_snap
  from public.sku_stock_snapshot
  where as_of_date <= current_date;

  with base as (
    select *
    from public.v_stock_checker v
    where
      (f_product_id is null or v.product_id = f_product_id)
      and (f_category_id is null or v.category_id = f_category_id)
      and (not q_samples or exists (select 1 from public.product_skus ps where ps.id = v.sku_id and ps.is_sample is true))
  ),
  stats as (
    select
      count(*)::bigint as c,
      coalesce(sum(stock_value_ik),0)::numeric as s_ik,
      coalesce(sum(stock_value_kkd),0)::numeric as s_kkd,
      coalesce(sum(stock_value_ok),0)::numeric as s_ok,
      coalesce(sum(stock_value_overall),0)::numeric as s_ov
    from base
  ),
  ordered as (
    select b.*, row_number() over (order by b.item asc, b.pack_size asc, b.product_id asc, b.sku_id asc) as rn
    from base b
  ),
  page_rows as (
    select * from ordered order by rn offset v_off limit v_size
  )
  select
    (select c from stats),
    (select s_ik from stats),
    (select s_kkd from stats),
    (select s_ok from stats),
    (select s_ov from stats),
    coalesce(jsonb_agg((to_jsonb(page_rows) - 'rn') order by rn), '[]'::jsonb)
  into v_count, v_sum_ik, v_sum_kkd, v_sum_ok, v_sum_ov, v_rows
  from page_rows;

  return jsonb_build_object(
    'count', v_count,
    'page', v_page,
    'page_size', v_size,
    'snapshot_date', v_snap,
    'totals', jsonb_build_object(
      'value_ik', v_sum_ik,
      'value_kkd', v_sum_kkd,
      'value_ok', v_sum_ok,
      'value_overall', v_sum_ov
    ),
    'rows', v_rows
  );
end;
$function$;
REVOKE ALL ON FUNCTION public.stock_checker_query(jsonb,integer,integer,text,text) FROM PUBLIC, anon;   -- production ACL: postgres, authenticated, service_role only
GRANT EXECUTE ON FUNCTION public.stock_checker_query(jsonb,integer,integer,text,text) TO authenticated, service_role;
