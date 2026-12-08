-- TEST ONLY. Throw-away stub objects so candidate_migration.sql can be executed on a scratch PostgreSQL (never production).
-- The stubs reproduce only the column names the candidate reads; every [VERIFY] column must be confirmed against the live views by preflight.sql.
DO $$ DECLARE r text; BEGIN FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('CREATE ROLE %I NOLOGIN', r); END IF; END LOOP; END $$;
CREATE SCHEMA app_private; GRANT USAGE ON SCHEMA app_private TO authenticated, service_role;
-- stand-in for the installed lens guard: denied when the session sets app.deny = 'on'
CREATE FUNCTION app_private.ei_read_lens(p_lens text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT coalesce(current_setting('app.deny', true), '') <> 'on' $$;

CREATE TABLE public._stub_inv(source_kind text, category_code text, inv_stock_item_id bigint, code text, name text, qty_value numeric, avg_rate_value numeric, uom text,
  category_label text, subcategory_id bigint, subcategory_label text, group_id bigint, group_label text, subgroup_id bigint, subgroup_label text);
CREATE VIEW public.v_stock_current_by_item AS SELECT * FROM public._stub_inv;

CREATE TABLE public._stub_fg(category_name text, sub_category_name text, product_group_name text, sub_group_name text, product_id integer, item text, sku_id bigint, pack_size numeric, uom text,
  stock_ik numeric, stock_kkd numeric, stock_ok numeric, forecast_ik numeric, forecast_kkd numeric, forecast_ok numeric, mos_ik numeric, mos_kkd numeric, mos_ok numeric, mos_overall numeric,
  stock_value_ik numeric, stock_value_kkd numeric, stock_value_ok numeric, stock_value_overall numeric, shade_flag boolean);
CREATE VIEW public.v_stock_checker AS SELECT * FROM public._stub_fg;

-- installed-world paged RPCs (the 4-argument signatures the candidate replaces), reduced to what the guard in the migration checks
CREATE FUNCTION public.get_mis_inventory_item_page(p_source_kind text DEFAULT 'all', p_search text DEFAULT '', p_limit integer DEFAULT 25, p_offset integer DEFAULT 0)
  RETURNS TABLE(source_kind text, total_rows bigint) LANGUAGE sql STABLE AS $$ SELECT NULL::text, 0::bigint WHERE false $$;
CREATE FUNCTION public.get_mis_finished_goods_sku_page(p_mos_filter text DEFAULT 'all', p_search text DEFAULT '', p_limit integer DEFAULT 25, p_offset integer DEFAULT 0)
  RETURNS TABLE(item text, total_rows bigint) LANGUAGE sql STABLE AS $$ SELECT NULL::text, 0::bigint WHERE false $$;
