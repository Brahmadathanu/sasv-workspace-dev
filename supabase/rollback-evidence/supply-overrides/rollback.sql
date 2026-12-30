-- Restores the three Supply Overrides functions and v_product_bulk_adjusted_to_base exactly as they were before 20261230091736_supply_overrides_apply_reliability.sql.
-- Definitions only: grants, policies, tables and data are untouched, and overrides already applied stay valid.
-- The ledger row is removed when the ledger exists. After this, Apply is again likely to exceed the 8 second limit.
BEGIN;
SET LOCAL lock_timeout = '3s';

CREATE OR REPLACE FUNCTION public.apply_production_overrides(p_from date, p_to date)
 RETURNS TABLE(inserted_count integer, updated_count integer, deactivated_count integer)
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'public', 'pg_temp'
AS $function$
declare
  v_inserted int := 0;
  v_updated  int := 0;
  v_deact    int := 0;
begin
  -- 1) Aggregate staging rows in window
  with src as (
    select
      s.product_id,
      s.month_start,
      sum(s.delta_units)::numeric as delta_units,
      coalesce(string_agg(coalesce(s.note,''), '; ' order by s.id),
               'Supply override import') as reason
    from public.production_overrides_staging s
    where s.month_start between p_from and p_to
    group by s.product_id, s.month_start
  ),
  up as (
    insert into public.production_qty_overrides
      (product_id, month_start, delta_units, reason, is_active, created_at, updated_at)
    select
      src.product_id, src.month_start, src.delta_units, left(src.reason, 500),
      true, now(), now()
    from src
    on conflict on constraint uq_pqo_active_triple
    do update set
      delta_units = excluded.delta_units,
      reason      = excluded.reason,
      is_active   = true,
      updated_at  = now()
    returning (xmax = 0) as inserted  -- true if inserted, false if updated
  )
  select
    coalesce(sum(case when inserted then 1 else 0 end), 0),
    coalesce(sum(case when inserted then 0 else 1 end), 0)
  into v_inserted, v_updated
  from up;

  -- 2) Deactivate any active overrides in the window that are NOT present in staging this time
  with deact as (
    update public.production_qty_overrides p
       set is_active = false,
           updated_at = now()
     where p.is_active = true
       and p.month_start between p_from and p_to
       and not exists (
             select 1
               from public.production_overrides_staging s
              where s.month_start between p_from and p_to
                and s.product_id = p.product_id
                and s.month_start = p.month_start
           )
    returning 1
  )
  select count(*) into v_deact from deact;

  -- 3) Return counts
  inserted_count    := coalesce(v_inserted, 0);
  updated_count     := coalesce(v_updated, 0);
  deactivated_count := coalesce(v_deact, 0);
  return next;

end;
$function$;

CREATE OR REPLACE FUNCTION public.apply_manual_plan_set(p_set_id bigint, p_from date, p_to date, p_threshold numeric DEFAULT 0.01)
 RETURNS TABLE(inserted_count integer, updated_count integer, deactivated_count integer)
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'public', 'pg_temp'
AS $function$
DECLARE
  v_from date;
  v_to   date;
BEGIN
  -- Derive window from set if caller passed NULLs
  SELECT MIN(month_start), MAX(month_start)
    INTO v_from, v_to
  FROM public.manual_plan_lines
  WHERE set_id = p_set_id;

  v_from := COALESCE(p_from, v_from);
  v_to   := COALESCE(p_to,   v_to);

  -- Safety: if set has no lines, exit with zeros
  IF v_from IS NULL OR v_to IS NULL THEN
    inserted_count := 0; updated_count := 0; deactivated_count := 0;
    RETURN;
  END IF;

  -- clear staging in window
  DELETE FROM public.production_overrides_staging
   WHERE month_start BETWEEN v_from AND v_to;

  -- stage deltas
  INSERT INTO public.production_overrides_staging (product_id, month_start, delta_qty, delta_units, note)
  SELECT k.product_id, k.month_start, d.delta_qty, d.delta_qty, CONCAT('Manual set #', p_set_id)
  FROM (
    SELECT product_id, month_start
    FROM public.manual_plan_lines
    WHERE set_id = p_set_id AND month_start BETWEEN v_from AND v_to
    UNION
    SELECT product_id, month_start
    FROM public.v_product_bulk_consolidated_effective
    WHERE month_start BETWEEN v_from AND v_to
  ) k
  LEFT JOIN (
    SELECT product_id, month_start, SUM(proposed_qty) AS proposed_qty
    FROM public.manual_plan_lines
    WHERE set_id = p_set_id
    GROUP BY 1,2
  ) m ON m.product_id = k.product_id AND m.month_start = k.month_start
  LEFT JOIN (
    SELECT product_id, month_start, final_make_qty
    FROM public.v_product_bulk_consolidated_effective
  ) s ON s.product_id = k.product_id AND s.month_start = k.month_start
  CROSS JOIN LATERAL (
    SELECT COALESCE(m.proposed_qty,0) - COALESCE(s.final_make_qty,0) AS delta_qty
  ) d
  WHERE ABS(d.delta_qty) >= p_threshold;

  -- apply to live overrides
  RETURN QUERY SELECT * FROM public.apply_production_overrides(v_from, v_to);
END;
$function$;

CREATE OR REPLACE FUNCTION public.rollback_manual_plan_apply(p_from date DEFAULT NULL::date, p_set_id bigint DEFAULT NULL::bigint, p_to date DEFAULT NULL::date)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'public', 'pg_temp'
AS $function$
DECLARE
  v_from date;
  v_to   date;
  v_cnt  int := 0;
BEGIN
  IF p_set_id IS NULL THEN
    RAISE EXCEPTION 'p_set_id is required';
  END IF;

  -- derive the set's window from its lines when p_from / p_to are NULL
  SELECT COALESCE(p_from, MIN(month_start)),
         COALESCE(p_to,   MAX(month_start))
    INTO v_from, v_to
  FROM manual_plan_lines
  WHERE set_id = p_set_id;

  -- empty set window ⇒ nothing to do
  IF v_from IS NULL OR v_to IS NULL THEN
    RETURN 0;
  END IF;

  -- Delete only those overrides created from this set (reason starts with 'Manual set #<id>')
  DELETE FROM public.production_qty_overrides
   WHERE month_start BETWEEN v_from AND v_to
     AND reason LIKE 'Manual set #' || p_set_id || '%';

  GET DIAGNOSTICS v_cnt = ROW_COUNT;

  -- Set the manual plan set status back to 'draft'
  -- (Assumes `manual_plan_sets` has columns `id`, `status`, and `updated_at`)
  UPDATE public.manual_plan_sets
     SET status = 'draft',
         updated_at = now()
   WHERE id = p_set_id;

  RETURN COALESCE(v_cnt, 0);
END;
$function$;

DO $view$
DECLARE
  d text := pg_get_viewdef('public.v_product_bulk_adjusted_to_base'::regclass);
BEGIN
  EXECUTE 'CREATE OR REPLACE VIEW public.v_product_bulk_adjusted_to_base AS '
    || regexp_replace(d, 'FROM app_private\.bulk_need_after_wip\(\) n\([^)]*\)', 'FROM public.v_product_bulk_net_to_make_after_wip n');
  IF md5(pg_get_viewdef('public.v_product_bulk_adjusted_to_base'::regclass)) <> '6d8d528d303756dda9287e40752af66b' THEN
    RAISE EXCEPTION 'v_product_bulk_adjusted_to_base was not restored to the reviewed version';
  END IF;
END
$view$;
DROP FUNCTION app_private.bulk_need_after_wip();

DO $ledger$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name = 'supply_overrides_apply_reliability';
  END IF;
END
$ledger$;

COMMIT;
