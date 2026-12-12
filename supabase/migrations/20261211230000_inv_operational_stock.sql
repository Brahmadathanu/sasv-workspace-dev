-- Additive publication fence. The existing refresh job keeps its schedule.
BEGIN;
SET LOCAL lock_timeout = '3s';

CREATE TABLE app_private.inv_stock_dependency_revision (
  relation_id oid PRIMARY KEY,
  revision bigint NOT NULL DEFAULT 0
);
ALTER TABLE app_private.inv_stock_dependency_revision ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_private.inv_stock_dependency_revision FROM PUBLIC, anon, authenticated;

CREATE FUNCTION app_private.advance_inv_stock_dependency_revision() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'app_private' AS $f$
BEGIN
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    IF NOT EXISTS (SELECT 1 FROM changed_rows) THEN RETURN NULL; END IF;
  ELSIF TG_OP = 'DELETE' THEN
    IF NOT EXISTS (SELECT 1 FROM removed_rows) THEN RETURN NULL; END IF;
  END IF;
  UPDATE app_private.inv_stock_dependency_revision
     SET revision = revision + 1 WHERE relation_id = TG_RELID;
  RETURN NULL;
END
$f$;
REVOKE ALL ON FUNCTION app_private.advance_inv_stock_dependency_revision() FROM PUBLIC, anon, authenticated;

-- Follow PostgreSQL view rewrite dependencies to the storage relations.
-- Alias/UOM and classification tables also affect resolution on subsequent
-- canonical writes. Reuse the existing canonical revision for those changes.
CREATE TEMP TABLE _inv_stock_dependency_graph ON COMMIT DROP AS
WITH RECURSIVE dependencies(id) AS (
  SELECT 'public.v_inv_c2_stock_mos_shadow'::regclass::oid
  UNION
  SELECT d.refobjid
    FROM dependencies x
    JOIN pg_rewrite rw ON rw.ev_class = x.id
    JOIN pg_depend d ON d.classid = 'pg_rewrite'::regclass AND d.objid = rw.oid
   WHERE d.refclassid = 'pg_class'::regclass AND d.refobjid <> x.id
)
SELECT id FROM dependencies;

-- View and routine changes can replace the dependency graph without writing
-- a source row. Record the catalog tuple versions; a follow-on migration
-- can only repin after reauditing the new definitions and their triggers.
CREATE TABLE app_private.inv_stock_dependency_definition (
  is_routine boolean NOT NULL,
  object_id oid NOT NULL,
  catalog_revision xid NOT NULL,
  PRIMARY KEY (is_routine, object_id)
);
ALTER TABLE app_private.inv_stock_dependency_definition ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_private.inv_stock_dependency_definition FROM PUBLIC, anon, authenticated;
INSERT INTO app_private.inv_stock_dependency_definition
SELECT false, rw.oid, rw.xmin
  FROM pg_temp._inv_stock_dependency_graph x
  JOIN pg_rewrite rw ON rw.ev_class = x.id
 WHERE rw.rulename = '_RETURN';
INSERT INTO app_private.inv_stock_dependency_definition
SELECT DISTINCT true, p.oid, p.xmin
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname IN ('public','app_private')
   AND (p.oid = to_regprocedure('public.inv_scope_name_tokens(text)')
        OR p.oid IN (
          SELECT d.refobjid FROM pg_temp._inv_stock_dependency_graph x
          JOIN pg_rewrite rw ON rw.ev_class = x.id
          JOIN pg_depend d ON d.classid = 'pg_rewrite'::regclass AND d.objid = rw.oid
         WHERE d.refclassid = 'pg_proc'::regclass
        ));

DO $ddl$
DECLARE dep record; event text; transition_clause text;
BEGIN
  FOR dep IN
    SELECT c.oid, c.relkind, format('%I.%I', n.nspname, c.relname) AS qualified
    FROM pg_temp._inv_stock_dependency_graph x JOIN pg_class c ON c.oid = x.id
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind <> 'v'
      AND NOT (
        SELECT count(*) = 4 FROM pg_trigger t
        WHERE t.tgrelid = c.oid AND t.tgenabled = 'O'
          AND t.tgfoid = 'app_private.capture_inv_month_dependencies()'::regprocedure
      )
    ORDER BY n.nspname, c.relname
  LOOP
    IF dep.relkind <> 'r' THEN
      RAISE EXCEPTION 'Unsupported inventory publication dependency % (%)', dep.qualified, dep.relkind;
    END IF;
    INSERT INTO app_private.inv_stock_dependency_revision(relation_id) VALUES (dep.oid);
    FOREACH event IN ARRAY ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'] LOOP
      transition_clause := CASE event
        WHEN 'INSERT' THEN 'REFERENCING NEW TABLE AS changed_rows'
        WHEN 'UPDATE' THEN 'REFERENCING NEW TABLE AS changed_rows'
        WHEN 'DELETE' THEN 'REFERENCING OLD TABLE AS removed_rows'
        ELSE ''
      END;
      EXECUTE format('CREATE TRIGGER %I AFTER %s ON %s %s FOR EACH STATEMENT EXECUTE FUNCTION app_private.advance_inv_stock_dependency_revision()',
        'inv_stock_dependency_' || lower(event), event, dep.qualified, transition_clause);
    END LOOP;
  END LOOP;
END
$ddl$;

CREATE OR REPLACE FUNCTION app_private.inv_c2_serving_fingerprint() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'app_private' AS $f$
  SELECT concat_ws('|', 'dependency-v2',
    (SELECT revision FROM app_private.inv_month_projection_control WHERE singleton),
    (SELECT string_agg(relation_id::text || ':' || revision::text, ',' ORDER BY relation_id)
       FROM app_private.inv_stock_dependency_revision),
    (now() AT TIME ZONE 'Asia/Kolkata')::date)
  WHERE NOT EXISTS (
    SELECT FROM app_private.inv_stock_dependency_definition d
    LEFT JOIN pg_rewrite rw ON NOT d.is_routine AND rw.oid = d.object_id
    LEFT JOIN pg_proc p ON d.is_routine AND p.oid = d.object_id
    WHERE d.catalog_revision IS DISTINCT FROM CASE WHEN d.is_routine THEN p.xmin ELSE rw.xmin END
  );
$f$;

CREATE OR REPLACE FUNCTION app_private.inv_c2_serving_refresh(p_force boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'app_private' SET statement_timeout TO '240s' AS $f$
DECLARE s app_private.inv_c2_serving_state; fp text; t0 timestamptz := clock_timestamp(); n integer; g bigint;
BEGIN
  IF NOT pg_try_advisory_xact_lock(60120261211::bigint) THEN RETURN jsonb_build_object('result', 'SKIPPED_LOCKED'); END IF;
  SELECT * INTO s FROM app_private.inv_c2_serving_state WHERE singleton;
  fp := app_private.inv_c2_serving_fingerprint();
  IF fp IS NULL THEN
    RETURN jsonb_build_object('result', 'DEPENDENCY_DEFINITION_CHANGED');
  END IF;
  IF NOT p_force AND s.status = 'FRESH' AND s.fingerprint = fp AND now() - s.materialised_at < s.max_age / 2 THEN
    RETURN jsonb_build_object('result', 'SKIPPED_CURRENT', 'generation', s.generation, 'materialised_at', s.materialised_at);
  END IF;
  g := s.generation + 1;
  BEGIN
    CREATE TEMP TABLE _c2_stage ON COMMIT DROP AS SELECT * FROM public.v_inv_c2_stock_mos_shadow;
    SELECT count(*) INTO n FROM _c2_stage;
    IF n = 0 THEN RAISE EXCEPTION 'refusing to publish an empty C2 snapshot'; END IF;
    -- A writer can commit while the view is being evaluated. Keep the old
    -- generation in that case. Later commits are fenced by the read-side check.
    IF fp IS DISTINCT FROM app_private.inv_c2_serving_fingerprint() THEN
      DROP TABLE pg_temp._c2_stage;
      RETURN jsonb_build_object('result', 'RETRY_SOURCE_CHANGED');
    END IF;
    DELETE FROM app_private.inv_c2_serving;
    INSERT INTO app_private.inv_c2_serving
      SELECT stock_item_id, company, item_name, category_code, stock_status, stock_qty, certified_cutoff, stock_as_of_date,
             unresolved_lines_after_cutoff, unmapped_held_lines, rate_status_6m, rate_authoritative_6m, avg_monthly_6m,
             operational_avg_monthly_6m, mos_months, mos_status, g, now()
        FROM _c2_stage;
    DROP TABLE pg_temp._c2_stage;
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
  ELSIF st.materialised_at IS NULL OR now() - st.materialised_at >= st.max_age THEN v_reason := 'SNAPSHOT_EXPIRED';
  ELSIF st.fingerprint IS NULL OR st.fingerprint IS DISTINCT FROM app_private.inv_c2_serving_fingerprint() THEN v_reason := 'SNAPSHOT_SOURCE_CHANGED';
  ELSIF NOT coalesce(st.row_count > 0, false) THEN v_reason := 'SNAPSHOT_EMPTY';
  ELSE v_serve := true; END IF;

  IF v_serve THEN
    IF p_item_ids IS NOT NULL THEN
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'stock_item_id', x.stock_item_id, 'stock_status', x.stock_status, 'stock_qty', x.stock_qty,
        'stock_as_of_date', x.stock_as_of_date, 'certified_cutoff', x.certified_cutoff,
        'unresolved_lines_after_cutoff', x.unresolved_lines_after_cutoff,
        'rate_status_6m', x.rate_status_6m, 'avg_monthly_6m', x.avg_monthly_6m,
        'mos_months', x.mos_months, 'mos_status', x.mos_status)), '[]'::jsonb)
      INTO v_rows FROM app_private.inv_c2_serving x WHERE x.stock_item_id = ANY (p_item_ids) AND x.generation = st.generation;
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
      'rate_status_6m', x.rate_status_6m, 'avg_monthly_6m', x.avg_monthly_6m,
      'mos_months', x.mos_months, 'mos_status', x.mos_status)), '[]'::jsonb)
    INTO v_rows
    FROM public.v_inv_c2_stock_mos_shadow x WHERE x.stock_item_id = ANY (p_item_ids);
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

CREATE TABLE app_private.inv_stock_publication_control (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  enabled boolean NOT NULL DEFAULT false
);
INSERT INTO app_private.inv_stock_publication_control DEFAULT VALUES;
ALTER TABLE app_private.inv_stock_publication_control ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_private.inv_stock_publication_control FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.inv_operational_stock(p_module text, p_item_ids bigint[]) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'app_private' AS $f$
DECLARE st app_private.inv_c2_serving_state; rows jsonb;
BEGIN
  IF auth.uid() IS NULL OR p_module IS NULL OR p_module NOT IN
      ('stock-purchase-explorer', 'procurement-execution-console', 'mrp-material-board', 'executive-mis-dashboard') THEN
    RAISE EXCEPTION 'Stock access denied' USING errcode = '42501';
  END IF;
  PERFORM public.require_permission('module:' || p_module, false);
  IF p_module = 'executive-mis-dashboard' AND NOT coalesce(app_private.ei_read_lens('materials'), false) THEN
    RAISE EXCEPTION 'Materials access denied' USING errcode = '42501';
  END IF;
  IF p_item_ids IS NULL OR cardinality(p_item_ids) > 500 THEN
    RAISE EXCEPTION 'Stock requests must specify at most 500 items' USING errcode = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app_private.inv_stock_publication_control WHERE singleton AND enabled) THEN
    RETURN jsonb_build_object('enabled', false, 'scope', 'COMPANY', 'rows', '[]'::jsonb);
  END IF;
  SELECT * INTO st FROM app_private.inv_c2_serving_state WHERE singleton;
  IF st.serving_enabled AND st.status = 'FRESH' AND st.row_count > 0
     AND statement_timestamp() - st.materialised_at < st.max_age
     AND st.fingerprint = app_private.inv_c2_serving_fingerprint() THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'stock_item_id', x.stock_item_id, 'stock_status', x.stock_status, 'stock_qty', x.stock_qty,
      'stock_as_of_date', x.stock_as_of_date, 'mos_months', x.mos_months, 'mos_status', x.mos_status
    )), '[]'::jsonb) INTO rows
    FROM app_private.inv_c2_serving x
    WHERE x.stock_item_id = ANY (p_item_ids) AND x.generation = st.generation;
  END IF;
  RETURN jsonb_build_object('enabled', true, 'scope', 'COMPANY', 'rows', coalesce(rows, '[]'::jsonb));
END
$f$;
REVOKE ALL ON FUNCTION public.inv_operational_stock(text, bigint[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inv_operational_stock(text, bigint[]) TO authenticated;

UPDATE app_private.inv_c2_serving_state
   SET status = 'INVALIDATED', invalidated_at = now(), invalidated_reason = 'dependency tracking installed'
 WHERE singleton;
COMMIT;
