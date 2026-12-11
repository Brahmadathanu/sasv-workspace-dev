-- C2 stock/MOS controlled PREVIEW access. Read-only RPC for authorised reviewers only; the default stock readers are unchanged and
-- a client must opt in with ?inventoryStock=c2. Requires BOTH the module permission of the calling screen AND the new
-- module:inventory-c2-preview permission (assigned by the owner). Server kill switch: app_private.inv_c2_preview_control.enabled.
-- Quantities are COMPANY-WIDE (certification scope); the RPC reports that scope and no godown-level value.
DO $perm$
BEGIN
  IF to_regclass('public.permission_targets') IS NOT NULL THEN
    INSERT INTO public.permission_targets(key, kind, label, is_assignable, sort_order, meta)
    VALUES ('module:inventory-c2-preview', 'module', 'Inventory C2 stock and MOS preview', true, 900, '{}'::jsonb)
    ON CONFLICT (key) DO NOTHING;
  END IF;
END
$perm$;

CREATE SCHEMA IF NOT EXISTS app_private;
CREATE TABLE IF NOT EXISTS app_private.inv_c2_preview_control (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  enabled boolean NOT NULL DEFAULT true,
  changed_at timestamptz NOT NULL DEFAULT now());
INSERT INTO app_private.inv_c2_preview_control(singleton, enabled) VALUES (true, true) ON CONFLICT DO NOTHING;
REVOKE ALL ON app_private.inv_c2_preview_control FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.inv_c2_stock_mos_preview(p_module text, p_item_ids bigint[] DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
SET statement_timeout TO '30s'
AS $f$
DECLARE v_enabled boolean; v_rows jsonb; v_summary jsonb;
BEGIN
  IF auth.uid() IS NULL OR p_module IS NULL OR p_module NOT IN ('stock-purchase-explorer', 'procurement-execution-console') THEN
    RAISE EXCEPTION 'C2 preview access denied' USING errcode = '42501';
  END IF;
  PERFORM public.require_permission('module:' || p_module, false);
  PERFORM public.require_permission('module:inventory-c2-preview', false);
  SELECT enabled INTO v_enabled FROM app_private.inv_c2_preview_control WHERE singleton;
  IF NOT coalesce(v_enabled, false) THEN
    RETURN jsonb_build_object('enabled', false, 'scope', 'COMPANY', 'rows', '[]'::jsonb);
  END IF;
  IF p_item_ids IS NOT NULL AND cardinality(p_item_ids) > 500 THEN
    RAISE EXCEPTION 'C2 preview accepts at most 500 items per call' USING errcode = '22023';
  END IF;
  IF p_item_ids IS NOT NULL THEN
    -- Stock columns come from the shadow view; the rate columns are read directly (filtered) because joining the
    -- scoped rate view through the shadow view defeats the planner. MOS repeats the shadow view's rule exactly.
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'stock_item_id', x.stock_item_id, 'stock_status', x.stock_status, 'stock_qty', x.stock_qty,
      'stock_as_of_date', x.stock_as_of_date, 'certified_cutoff', x.certified_cutoff,
      'unresolved_lines_after_cutoff', x.unresolved_lines_after_cutoff,
      'rate_status_6m', r.window_status_6m, 'avg_monthly_6m', r.replenishment_avg_6m,
      'mos_months', CASE WHEN x.stock_status IN ('VERIFIED_BOOK_STOCK', 'VERIFIED_ZERO_STOCK') AND r.window_status_6m = 'VALID'
                          AND r.rate_authoritative_6m AND r.data_fresh AND r.replenishment_avg_6m > 0
                         THEN x.stock_qty / r.replenishment_avg_6m END,
      'mos_status', CASE
        WHEN x.stock_status NOT IN ('VERIFIED_BOOK_STOCK', 'VERIFIED_ZERO_STOCK') THEN
          CASE WHEN x.stock_status = 'NEGATIVE_BOOK_STOCK' THEN 'UNAVAILABLE_NEGATIVE_STOCK' ELSE 'UNAVAILABLE_STOCK_UNCERTIFIED' END
        WHEN r.inv_stock_item_id IS NULL OR NOT coalesce(r.rate_authoritative_6m, false) OR NOT coalesce(r.data_fresh, false)
          THEN 'UNAVAILABLE_RATE_UNQUALIFIED'
        WHEN r.window_status_6m = 'VERIFIED_ZERO' THEN 'NO_DEMAND_VERIFIED_ZERO'
        WHEN r.window_status_6m = 'VALID' AND r.replenishment_avg_6m > 0 THEN 'AVAILABLE'
        ELSE 'UNAVAILABLE_RATE_UNQUALIFIED' END)), '[]'::jsonb)
    INTO v_rows
    FROM (SELECT v.stock_item_id, v.stock_status, v.stock_qty, v.stock_as_of_date, v.certified_cutoff, v.unresolved_lines_after_cutoff
            FROM public.v_inv_c2_stock_mos_shadow v WHERE v.stock_item_id IN (SELECT unnest(p_item_ids))) x
    LEFT JOIN app_private.inv_consumption_rate_preview r ON r.inv_stock_item_id = x.stock_item_id;
  ELSE
    v_rows := '[]'::jsonb;
    SELECT coalesce(jsonb_object_agg(category_code || '/' || stock_status, n), '{}'::jsonb) INTO v_summary
    FROM (SELECT category_code, stock_status, count(*) n FROM public.v_inv_c2_stock_mos_shadow GROUP BY 1, 2) s;
  END IF;
  RETURN jsonb_build_object('enabled', true, 'scope', 'COMPANY', 'rows', v_rows, 'summary', coalesce(v_summary, '{}'::jsonb));
END
$f$;
REVOKE ALL ON FUNCTION public.inv_c2_stock_mos_preview(text, bigint[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inv_c2_stock_mos_preview(text, bigint[]) TO authenticated, service_role;
