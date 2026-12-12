-- C2 serving layer (preview only). Materialises v_inv_c2_stock_mos_shadow (about 43 s full scan) into an indexed table so the preview RPC
-- answers in milliseconds, with explicit freshness and invalidation controls. The shadow view stays the source of truth; the RPC falls
-- back to the live path whenever the serving snapshot is not provably current. No default reader or planner input changes.
CREATE SCHEMA IF NOT EXISTS app_private;

CREATE TABLE IF NOT EXISTS app_private.inv_c2_serving (
  stock_item_id bigint PRIMARY KEY,
  company text, item_name text, category_code text, stock_status text, stock_qty numeric,
  certified_cutoff date, stock_as_of_date date, unresolved_lines_after_cutoff bigint, unmapped_held_lines bigint,
  rate_status_6m text, rate_authoritative_6m boolean, avg_monthly_6m numeric, operational_avg_monthly_6m numeric,
  mos_months numeric, mos_status text,
  generation bigint NOT NULL, materialised_at timestamptz NOT NULL);
CREATE INDEX IF NOT EXISTS inv_c2_serving_cat_status_idx ON app_private.inv_c2_serving (category_code, stock_status);
CREATE INDEX IF NOT EXISTS inv_c2_serving_mos_status_idx ON app_private.inv_c2_serving (mos_status);

CREATE TABLE IF NOT EXISTS app_private.inv_c2_serving_state (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  serving_enabled boolean NOT NULL DEFAULT true,            -- rollback switch: false forces the live path
  status text NOT NULL DEFAULT 'EMPTY' CHECK (status IN ('EMPTY', 'FRESH', 'INVALIDATED')),
  generation bigint NOT NULL DEFAULT 0,
  fingerprint text,
  materialised_at timestamptz,
  row_count integer,
  refresh_seconds numeric,
  max_age interval NOT NULL DEFAULT interval '6 hours',
  invalidated_at timestamptz,
  invalidated_reason text,
  last_error text);
INSERT INTO app_private.inv_c2_serving_state(singleton) VALUES (true) ON CONFLICT DO NOTHING;
REVOKE ALL ON app_private.inv_c2_serving, app_private.inv_c2_serving_state FROM PUBLIC, anon, authenticated;

-- Everything the shadow view's answer depends on that changes through ETL: certifications, completed extract batches, rate preview.
CREATE OR REPLACE FUNCTION app_private.inv_c2_serving_fingerprint() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'app_private' AS $f$
  SELECT md5(concat_ws('|',
    (SELECT concat_ws(',', count(*), max(certified_at), sum(closing_qty), sum(certified_inward), sum(certified_outward), max(cutoff)) FROM public.inv_c2_certified_closing),
    (SELECT concat_ws(',', count(*), max(extract_date), max(last_success_at), sum(lines_stored)) FROM public.inv_movement_extract_batch WHERE status = 'COMPLETE'),
    (SELECT concat_ws(',', count(*), max(anchor_month), max(last_success_at), bool_and(data_fresh)::text, sum(replenishment_avg_6m)) FROM app_private.inv_consumption_rate_preview),
    (SELECT concat_ws(',', count(*), max(id)) FROM public.inv_stock_item WHERE active),
    ((now() AT TIME ZONE 'Asia/Kolkata')::date)::text));
$f$;
REVOKE ALL ON FUNCTION app_private.inv_c2_serving_fingerprint() FROM PUBLIC, anon, authenticated;

-- Certification invalidation: any change to certifications immediately marks the snapshot INVALIDATED (RPC then reads live).
CREATE OR REPLACE FUNCTION app_private.inv_c2_serving_invalidate() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'app_private' AS $f$
BEGIN
  UPDATE app_private.inv_c2_serving_state
     SET status = 'INVALIDATED', invalidated_at = now(), invalidated_reason = 'certification ' || TG_OP
   WHERE singleton AND status = 'FRESH';
  RETURN NULL;
END $f$;
REVOKE ALL ON FUNCTION app_private.inv_c2_serving_invalidate() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS inv_c2_serving_invalidate_ins ON public.inv_c2_certified_closing;
DROP TRIGGER IF EXISTS inv_c2_serving_invalidate_upd ON public.inv_c2_certified_closing;
DROP TRIGGER IF EXISTS inv_c2_serving_invalidate_del ON public.inv_c2_certified_closing;
CREATE TRIGGER inv_c2_serving_invalidate_ins AFTER INSERT ON public.inv_c2_certified_closing REFERENCING NEW TABLE AS n FOR EACH STATEMENT EXECUTE FUNCTION app_private.inv_c2_serving_invalidate();
CREATE TRIGGER inv_c2_serving_invalidate_upd AFTER UPDATE ON public.inv_c2_certified_closing REFERENCING NEW TABLE AS n OLD TABLE AS o FOR EACH STATEMENT EXECUTE FUNCTION app_private.inv_c2_serving_invalidate();
CREATE TRIGGER inv_c2_serving_invalidate_del AFTER DELETE ON public.inv_c2_certified_closing REFERENCING OLD TABLE AS o FOR EACH STATEMENT EXECUTE FUNCTION app_private.inv_c2_serving_invalidate();

-- Refresh: atomic swap in one transaction, single-flight advisory lock, no-op when the snapshot is provably current.
CREATE OR REPLACE FUNCTION app_private.inv_c2_serving_refresh(p_force boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'app_private' SET statement_timeout TO '240s' AS $f$
DECLARE s app_private.inv_c2_serving_state; fp text; t0 timestamptz := clock_timestamp(); n integer; g bigint;
BEGIN
  IF NOT pg_try_advisory_xact_lock(60120261211::bigint) THEN RETURN jsonb_build_object('result', 'SKIPPED_LOCKED'); END IF;
  SELECT * INTO s FROM app_private.inv_c2_serving_state WHERE singleton FOR UPDATE;
  fp := app_private.inv_c2_serving_fingerprint();
  IF NOT p_force AND s.status = 'FRESH' AND s.fingerprint = fp AND now() - s.materialised_at < s.max_age / 2 THEN
    RETURN jsonb_build_object('result', 'SKIPPED_CURRENT', 'generation', s.generation, 'materialised_at', s.materialised_at);
  END IF;
  g := s.generation + 1;
  BEGIN
    CREATE TEMP TABLE _c2_stage ON COMMIT DROP AS SELECT * FROM public.v_inv_c2_stock_mos_shadow;
    SELECT count(*) INTO n FROM _c2_stage;
    IF n = 0 THEN RAISE EXCEPTION 'refusing to publish an empty C2 snapshot'; END IF;
    DELETE FROM app_private.inv_c2_serving;
    INSERT INTO app_private.inv_c2_serving
      SELECT stock_item_id, company, item_name, category_code, stock_status, stock_qty, certified_cutoff, stock_as_of_date,
             unresolved_lines_after_cutoff, unmapped_held_lines, rate_status_6m, rate_authoritative_6m, avg_monthly_6m,
             operational_avg_monthly_6m, mos_months, mos_status, g, now()
        FROM _c2_stage;
    UPDATE app_private.inv_c2_serving_state
       SET status = 'FRESH', generation = g, fingerprint = fp, materialised_at = now(), row_count = n,
           refresh_seconds = extract(epoch FROM clock_timestamp() - t0), invalidated_at = NULL, invalidated_reason = NULL, last_error = NULL
     WHERE singleton;
  EXCEPTION WHEN OTHERS THEN
    UPDATE app_private.inv_c2_serving_state SET last_error = left(SQLERRM, 500), status = 'INVALIDATED',
           invalidated_at = coalesce(invalidated_at, now()), invalidated_reason = coalesce(invalidated_reason, 'refresh failed') WHERE singleton;
    RETURN jsonb_build_object('result', 'FAILED', 'error', left(SQLERRM, 300));
  END;
  RETURN jsonb_build_object('result', 'REFRESHED', 'generation', g, 'rows', n, 'seconds', extract(epoch FROM clock_timestamp() - t0));
END $f$;
REVOKE ALL ON FUNCTION app_private.inv_c2_serving_refresh(boolean) FROM PUBLIC, anon, authenticated;

-- Preview RPC v2: same contract and permissions; reads the snapshot only when provably current, else the live path.
CREATE OR REPLACE FUNCTION public.inv_c2_stock_mos_preview(p_module text, p_item_ids bigint[] DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
SET statement_timeout TO '30s'
AS $f$
DECLARE v_enabled boolean; v_rows jsonb; v_summary jsonb; st app_private.inv_c2_serving_state; v_serve boolean := false; v_reason text;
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
  SELECT * INTO st FROM app_private.inv_c2_serving_state WHERE singleton;
  IF NOT coalesce(st.serving_enabled, false) THEN v_reason := 'SERVING_DISABLED';
  ELSIF st.status <> 'FRESH' THEN v_reason := 'SNAPSHOT_' || st.status;
  ELSIF now() - st.materialised_at >= st.max_age THEN v_reason := 'SNAPSHOT_EXPIRED';
  ELSIF st.fingerprint IS DISTINCT FROM app_private.inv_c2_serving_fingerprint() THEN v_reason := 'SNAPSHOT_SOURCE_CHANGED';
  ELSE v_serve := true; END IF;

  IF v_serve THEN
    IF p_item_ids IS NOT NULL THEN
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'stock_item_id', x.stock_item_id, 'stock_status', x.stock_status, 'stock_qty', x.stock_qty,
        'stock_as_of_date', x.stock_as_of_date, 'certified_cutoff', x.certified_cutoff,
        'unresolved_lines_after_cutoff', x.unresolved_lines_after_cutoff,
        'rate_status_6m', x.rate_status_6m, 'avg_monthly_6m', x.avg_monthly_6m,
        'mos_months', x.mos_months, 'mos_status', x.mos_status)), '[]'::jsonb)
      INTO v_rows FROM app_private.inv_c2_serving x WHERE x.stock_item_id = ANY (p_item_ids);
    ELSE
      v_rows := '[]'::jsonb;
      SELECT coalesce(jsonb_object_agg(category_code || '/' || stock_status, n), '{}'::jsonb) INTO v_summary
        FROM (SELECT category_code, stock_status, count(*) n FROM app_private.inv_c2_serving GROUP BY 1, 2) s;
    END IF;
    RETURN jsonb_build_object('enabled', true, 'scope', 'COMPANY', 'rows', v_rows, 'summary', coalesce(v_summary, '{}'::jsonb),
      'source', 'SERVING', 'generation', st.generation, 'materialised_at', st.materialised_at);
  END IF;

  IF p_item_ids IS NOT NULL THEN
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
  RETURN jsonb_build_object('enabled', true, 'scope', 'COMPANY', 'rows', v_rows, 'summary', coalesce(v_summary, '{}'::jsonb),
    'source', 'LIVE', 'fallback_reason', v_reason);
END
$f$;
REVOKE ALL ON FUNCTION public.inv_c2_stock_mos_preview(text, bigint[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inv_c2_stock_mos_preview(text, bigint[]) TO authenticated, service_role;
