-- Supply Overrides: apply, re-apply and undo as single, fast, all-or-nothing operations.
--
-- Why: apply_manual_plan_set read v_product_bulk_consolidated_effective twice in one statement. The planner expects about 11 rows from its
-- forecast recursion and gets about 7,000, so each read ran a nested loop over some 12.5 million row pairs, and the authenticated 8 s limit cancelled the request.
--
-- Business rule (owner decision, 30 December 2026): the plan quantity REPLACES the system quantity, up, down or zero, as it always has.
-- "The higher of forecast and marketing target" is applied earlier, in v_forecast_baseline_effective, and is not repeated here.
-- A product that is NOT in the plan keeps the system quantity. Before this change it was silently cut to zero.
--
-- One system quantity for everyone: the forecast and stock views below v_product_bulk_adjusted_to_base check the row policies of the person asking, even
-- when read through that owner-rights view. A person without Forecast Console therefore saw a system quantity WITHOUT marketing targets, and
-- because an override is stored as a difference, their apply would not have produced the plan quantity for anyone else, nor in batch planning.
--
-- What changes
--   app_private.bulk_need_after_wip()  new. Net bulk need per product and month, calculated once with owner rights, for signed-in staff with
--                               access (the rule these views already use), never for external reviewers. Targets, forecasts and stock stay as restricted as before.
--   v_product_bulk_adjusted_to_base    reads that function; nothing else in the view changes.
--   apply_manual_plan_set       one read of the calculation; the baseline is the system quantity WITHOUT the overrides being replaced, so repeating
--                               an apply gives the same result with no undo first; carry between months follows the plan, so every month of a
--                               multi-month plan ends at its plan quantity; plan status is set in the same transaction; only the plan's own months are touched.
--   apply_production_overrides  a second deactivation of the same product and month no longer fails on uq_pqo_active_triple.
--   rollback_manual_plan_apply  matches exactly this plan (undoing plan 2 also deleted overrides of plans 20 to 29); also finds overrides of lines
--                               deleted since the apply.
--   All three refuse a caller without Edit on Supply Overrides with a clear error. Row policies would otherwise change 0 rows and look like success.
--
-- Unchanged: signatures, result columns, existing grants, owners, caller rights, row policies, traded-product triggers, indexes, timeouts and all data.
-- Installed desktop versions keep working: their undo before re-apply, second RPC (null dates) and status update remain valid and change nothing further.
-- Rollback: supabase/rollback-evidence/supply-overrides/rollback.sql
BEGIN;
SET LOCAL lock_timeout = '3s';

DO $guard$
DECLARE
  r record;
  h text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('public.apply_manual_plan_set(bigint,date,date,numeric)', '814b3688fbb8ddb0104b2fbd7c640532'),
    ('public.apply_production_overrides(date,date)',           'ffc838dfcb7e2d6c0e875477845a9ca9'),
    ('public.rollback_manual_plan_apply(date,bigint,date)',    '8cd8e6e6e4f820322508fc56ca865466')) v(sig, expected)
  LOOP
    h := md5(replace(pg_get_functiondef(r.sig::regprocedure), chr(13), ''));
    IF h <> r.expected THEN
      RAISE EXCEPTION '% is not the reviewed version (found %)', r.sig, h;
    END IF;
  END LOOP;
END
$guard$;

CREATE FUNCTION app_private.bulk_need_after_wip()
 RETURNS TABLE(product_id bigint, month_start date, net_bulk_after_wip numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER ROWS 5000
 SET search_path TO 'pg_catalog'
 -- The planner cannot estimate the forecast recursion (11 rows expected, about 7,000 real) and would otherwise choose a nested loop.
 SET enable_nestloop TO 'off'
AS $function$
  SELECT n.product_id, n.month_start, n.net_bulk_after_wip
  FROM public.v_product_bulk_net_to_make_after_wip n
  WHERE (SELECT app_private.can_read('any'))
    AND NOT (SELECT public.app_is_external_reviewer());
$function$;
REVOKE ALL ON FUNCTION app_private.bulk_need_after_wip() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.bulk_need_after_wip() TO authenticated, service_role;

DO $view$
DECLARE
  d text := pg_get_viewdef('public.v_product_bulk_adjusted_to_base'::regclass);
  c text := 'FROM v_product_bulk_net_to_make_after_wip n';
BEGIN
  IF md5(d) <> '6d8d528d303756dda9287e40752af66b' OR length(d) - length(replace(d, c, '')) <> length(c) THEN
    RAISE EXCEPTION 'v_product_bulk_adjusted_to_base is not the reviewed version (found %)', md5(d);
  END IF;
  EXECUTE 'CREATE OR REPLACE VIEW public.v_product_bulk_adjusted_to_base AS '
    || replace(d, c, 'FROM app_private.bulk_need_after_wip() n(product_id, month_start, net_bulk_after_wip)');
END
$view$;

CREATE OR REPLACE FUNCTION public.apply_production_overrides(p_from date, p_to date)
 RETURNS TABLE(inserted_count integer, updated_count integer, deactivated_count integer)
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
  IF coalesce(auth.role(), '') IN ('authenticated', 'anon')
     AND NOT public.app_has_permission('module:supply-overrides', 'edit') THEN
    RAISE EXCEPTION 'You need Edit permission for Supply Overrides to do this.' USING ERRCODE = '42501';
  END IF;

  -- 1) Staged rows become the active overrides.
  WITH up AS (
    INSERT INTO public.production_qty_overrides
      (product_id, month_start, delta_units, reason, is_active, created_by, created_at, updated_at)
    SELECT s.product_id, s.month_start, sum(s.delta_units)::numeric,
           left(coalesce(string_agg(coalesce(s.note, ''), '; ' ORDER BY s.id), 'Supply override import'), 500),
           true, auth.uid(), now(), now()
    FROM public.production_overrides_staging s
    WHERE s.month_start BETWEEN p_from AND p_to
    GROUP BY s.product_id, s.month_start
    ON CONFLICT ON CONSTRAINT uq_pqo_active_triple
    DO UPDATE SET delta_units = excluded.delta_units, reason = excluded.reason, updated_at = now()
    RETURNING (xmax = 0) AS inserted
  )
  SELECT count(*) FILTER (WHERE inserted), count(*) FILTER (WHERE NOT inserted)
  INTO inserted_count, updated_count
  FROM up;

  -- 2) Active overrides in the window that are not staged are switched off. The table holds one inactive row per product and month,
  --    so an older inactive row gives way to the one being switched off now.
  DELETE FROM public.production_qty_overrides old
  USING public.production_qty_overrides p
  WHERE NOT old.is_active
    AND p.is_active
    AND p.product_id = old.product_id
    AND p.month_start = old.month_start
    AND p.month_start BETWEEN p_from AND p_to
    AND NOT EXISTS (SELECT 1 FROM public.production_overrides_staging s
                    WHERE s.product_id = p.product_id AND s.month_start = p.month_start);

  UPDATE public.production_qty_overrides p
     SET is_active = false, updated_at = now()
   WHERE p.is_active
     AND p.month_start BETWEEN p_from AND p_to
     AND NOT EXISTS (SELECT 1 FROM public.production_overrides_staging s
                     WHERE s.product_id = p.product_id AND s.month_start = p.month_start);
  GET DIAGNOSTICS deactivated_count = ROW_COUNT;

  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.apply_manual_plan_set(p_set_id bigint, p_from date, p_to date, p_threshold numeric DEFAULT 0.01)
 RETURNS TABLE(inserted_count integer, updated_count integer, deactivated_count integer)
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
  v_first      date;    -- first month of the live planning window
  v_last       date;    -- last month of the live planning window
  v_months     date[];  -- plan months inside that window: the only months changed
  v_bad_month  date;
  v_unplanned  text;
  v_products   bigint[];
  v_row_months date[];
  v_deltas     numeric[];
  v_month      date;
  r            record;
BEGIN
  IF p_set_id IS NULL THEN
    RAISE EXCEPTION 'p_set_id is required' USING ERRCODE = '22004';
  END IF;
  IF coalesce(auth.role(), '') IN ('authenticated', 'anon')
     AND NOT public.app_has_permission('module:supply-overrides', 'edit') THEN
    RAISE EXCEPTION 'You need Edit permission for Supply Overrides to do this.' USING ERRCODE = '42501';
  END IF;

  -- One apply or undo at a time: plans share the override and staging rows of a month.
  PERFORM pg_advisory_xact_lock(hashtextextended('sasv.supply_overrides_apply', 0));

  PERFORM 1 FROM public.manual_plan_sets s WHERE s.id = p_set_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This plan no longer exists. Refresh the plan list.' USING ERRCODE = 'P0002';
  END IF;

  SELECT min(l.month_start) FILTER (WHERE extract(day FROM l.month_start) <> 1)
    INTO v_bad_month
  FROM public.manual_plan_lines l
  WHERE l.set_id = p_set_id
    AND l.month_start BETWEEN coalesce(p_from, l.month_start) AND coalesce(p_to, l.month_start);
  IF NOT EXISTS (SELECT 1 FROM public.manual_plan_lines l
                 WHERE l.set_id = p_set_id
                   AND l.month_start BETWEEN coalesce(p_from, l.month_start) AND coalesce(p_to, l.month_start)) THEN
    RAISE EXCEPTION 'This plan has no lines to apply.' USING ERRCODE = '22023';
  END IF;
  IF v_bad_month IS NOT NULL THEN
    RAISE EXCEPTION 'Plan month % is not the first day of a month. Correct that line and apply again.', v_bad_month
      USING ERRCODE = '22023';
  END IF;

  WITH RECURSIVE plan AS MATERIALIZED (
    SELECT l.product_id, l.month_start, l.proposed_qty AS target
    FROM public.manual_plan_lines l
    WHERE l.set_id = p_set_id
      AND l.month_start BETWEEN coalesce(p_from, l.month_start) AND coalesce(p_to, l.month_start)
  ), need AS MATERIALIZED (
    -- The one expensive read. need_qty and the batch sizes do not depend on overrides.
    SELECT c.product_id::bigint AS product_id, c.month_start, c.need_qty,
           c.preferred_batch_size, c.min_batch_size, c.max_batch_size
    FROM public.v_product_bulk_consolidated c
  ), horizon AS (
    SELECT min(n.month_start) AS first_m, max(n.month_start) AS last_m FROM need n
  ), plan_month AS MATERIALIZED (
    SELECT DISTINCT p.month_start FROM plan p JOIN horizon h ON p.month_start BETWEEN h.first_m AND h.last_m
  ), kept AS (
    -- Overrides that stay: months outside this plan, except leftovers of this same plan (removed below).
    SELECT o.product_id, o.month_start, sum(o.delta_units) AS delta
    FROM public.production_qty_overrides o
    WHERE o.is_active
      AND NOT EXISTS (SELECT 1 FROM plan_month m WHERE m.month_start = o.month_start)
      AND NOT (p_from IS NULL AND p_to IS NULL AND o.reason ~ ('^Manual set #' || p_set_id || '(\D|$)'))
    GROUP BY o.product_id, o.month_start
  ), input AS MATERIALIZED (
    SELECT n.*, p.target, coalesce(k.delta, 0) AS kept_delta
    FROM need n
    LEFT JOIN plan p ON p.product_id = n.product_id AND p.month_start = n.month_start
    LEFT JOIN kept k ON k.product_id = n.product_id AND k.month_start = n.month_start
  ), walk AS (
    -- Same carry and batch rounding as v_product_bulk_adjusted_to_base (kept equal by the parity test), with this plan in place.
    SELECT i.product_id, (min(i.month_start) - interval '1 month')::date AS month_start,
           NULL::numeric AS planned, NULL::numeric AS target, 0::numeric AS carry
    FROM input i
    GROUP BY i.product_id
    UNION ALL
    SELECT i.product_id, i.month_start, q.planned, i.target,
           greatest(w.carry + coalesce(i.target, greatest(q.planned + i.kept_delta, 0)) - i.need_qty, 0)
    FROM walk w
    JOIN input i ON i.product_id = w.product_id AND i.month_start = (w.month_start + interval '1 month')::date
    CROSS JOIN LATERAL (SELECT greatest(i.need_qty - w.carry, 0) AS n) a
    CROSS JOIN LATERAL (
      SELECT coalesce((SELECT ceil(a.n / s.size) * s.size
                       FROM (VALUES (1, i.preferred_batch_size), (2, i.min_batch_size), (3, i.max_batch_size)) s(rank, size)
                       WHERE s.size IS NOT NULL
                       ORDER BY ceil(a.n / s.size) * s.size - a.n, s.rank
                       LIMIT 1), a.n) AS planned) q
  ), eligible AS MATERIALIZED (
    -- Same products as v_product_bulk_consolidated_effective: active, manufactured, with an active pack size.
    SELECT p.id AS product_id
    FROM public.products p
    WHERE p.status = 'Active' AND p.is_traded_product IS NOT TRUE
      AND EXISTS (SELECT 1 FROM public.product_skus k WHERE k.product_id = p.id AND k.is_active)
  ), result AS MATERIALIZED (
    SELECT w.product_id, w.month_start, w.target - w.planned AS delta
    FROM walk w
    JOIN eligible e ON e.product_id = w.product_id
    WHERE w.target IS NOT NULL
  )
  SELECT h.first_m, h.last_m,
         (SELECT array_agg(m.month_start ORDER BY m.month_start) FROM plan_month m),
         (SELECT string_agg(coalesce(pr.item, 'Product ' || x.product_id) || ' (' || to_char(x.month_start, 'Mon YYYY') || ')', ', '
                            ORDER BY pr.item, x.month_start)
            FROM plan x
            JOIN plan_month m ON m.month_start = x.month_start
            LEFT JOIN result z ON z.product_id = x.product_id AND z.month_start = x.month_start
            LEFT JOIN public.products pr ON pr.id = x.product_id
           WHERE x.target > 0 AND z.product_id IS NULL),
         a.products, a.months, a.deltas
    INTO v_first, v_last, v_months, v_unplanned, v_products, v_row_months, v_deltas
  FROM horizon h
  CROSS JOIN (SELECT array_agg(z.product_id ORDER BY z.product_id, z.month_start) AS products,
                     array_agg(z.month_start ORDER BY z.product_id, z.month_start) AS months,
                     array_agg(z.delta ORDER BY z.product_id, z.month_start) AS deltas
              FROM result z
              WHERE abs(z.delta) >= coalesce(p_threshold, 0)) a;

  IF v_first IS NULL THEN
    RAISE EXCEPTION 'The system production plan is empty, so there is nothing to compare this plan with. Run the forecast first.'
      USING ERRCODE = '55000';
  END IF;
  -- Months before the window are history and stay as they were applied; their system quantity can no longer be calculated.
  IF v_months IS NULL OR EXISTS (SELECT 1 FROM public.manual_plan_lines l
                                 WHERE l.set_id = p_set_id AND l.month_start > v_last
                                   AND l.month_start BETWEEN coalesce(p_from, l.month_start) AND coalesce(p_to, l.month_start)) THEN
    RAISE EXCEPTION 'This plan has months outside the current planning window (% to %).',
      to_char(v_first, 'Mon YYYY'), to_char(v_last, 'Mon YYYY')
      USING ERRCODE = '22023', HINT = 'Past months cannot be applied again. Later months become available as the window moves.';
  END IF;
  IF v_unplanned IS NOT NULL THEN
    RAISE EXCEPTION 'These products are not in the production plan, so their quantity would never reach batch planning: %.', v_unplanned
      USING ERRCODE = '22023', HINT = 'Check that each product is active and manufactured, or set its quantity to 0. Nothing was applied.';
  END IF;

  DELETE FROM public.production_overrides_staging s WHERE s.month_start = ANY (v_months);
  INSERT INTO public.production_overrides_staging (product_id, month_start, delta_qty, delta_units, note, uploaded_by)
  SELECT u.product_id, u.month_start, u.delta, u.delta, 'Manual set #' || p_set_id, auth.uid()
  FROM unnest(v_products, v_row_months, v_deltas) u(product_id, month_start, delta);

  inserted_count := 0; updated_count := 0; deactivated_count := 0;

  -- Leftovers of this plan in current months whose lines were deleted since the last apply.
  IF p_from IS NULL AND p_to IS NULL THEN
    DELETE FROM public.production_qty_overrides o
     WHERE o.is_active
       AND o.month_start >= v_first
       AND o.month_start <> ALL (v_months)
       AND o.reason ~ ('^Manual set #' || p_set_id || '(\D|$)');
    GET DIAGNOSTICS deactivated_count = ROW_COUNT;
  END IF;

  -- Month by month, so that a month between two plan months is never touched.
  FOREACH v_month IN ARRAY v_months LOOP
    SELECT * INTO r FROM public.apply_production_overrides(v_month, v_month);
    inserted_count    := inserted_count + r.inserted_count;
    updated_count     := updated_count + r.updated_count;
    deactivated_count := deactivated_count + r.deactivated_count;
  END LOOP;

  UPDATE public.manual_plan_sets s SET status = 'applied', updated_at = now() WHERE s.id = p_set_id;

  -- A plan whose overrides were all replaced by this one is no longer applied.
  UPDATE public.manual_plan_sets s SET status = 'draft', updated_at = now()
   WHERE s.id <> p_set_id
     AND s.status = 'applied'
     AND EXISTS (SELECT 1 FROM public.manual_plan_lines l WHERE l.set_id = s.id AND l.month_start = ANY (v_months))
     AND NOT EXISTS (SELECT 1 FROM public.production_qty_overrides o
                     WHERE o.is_active AND o.reason ~ ('^Manual set #' || s.id || '(\D|$)'));

  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.rollback_manual_plan_apply(p_from date DEFAULT NULL::date, p_set_id bigint DEFAULT NULL::bigint, p_to date DEFAULT NULL::date)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
  v_cnt int;
BEGIN
  IF p_set_id IS NULL THEN
    RAISE EXCEPTION 'p_set_id is required' USING ERRCODE = '22004';
  END IF;
  IF coalesce(auth.role(), '') IN ('authenticated', 'anon')
     AND NOT public.app_has_permission('module:supply-overrides', 'edit') THEN
    RAISE EXCEPTION 'You need Edit permission for Supply Overrides to do this.' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('sasv.supply_overrides_apply', 0));

  PERFORM 1 FROM public.manual_plan_sets s WHERE s.id = p_set_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This plan no longer exists. Refresh the plan list.' USING ERRCODE = 'P0002';
  END IF;

  -- Exactly this plan's overrides, whether or not their plan lines still exist.
  DELETE FROM public.production_qty_overrides o
   WHERE o.reason ~ ('^Manual set #' || p_set_id || '(\D|$)')
     AND o.month_start BETWEEN coalesce(p_from, o.month_start) AND coalesce(p_to, o.month_start);
  GET DIAGNOSTICS v_cnt = ROW_COUNT;

  UPDATE public.manual_plan_sets s SET status = 'draft', updated_at = now() WHERE s.id = p_set_id;

  RETURN v_cnt;
END;
$function$;

COMMIT;
