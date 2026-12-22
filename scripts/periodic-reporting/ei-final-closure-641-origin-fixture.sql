-- Disposable fixture ONLY (never a linked database): Stock Checker / Fill Planner origin-split objects for the #641 correction candidate.
-- Loaded AFTER ei-final-closure-641-fixture.sql, ei-final-closure-641-fixture-stockchecker.sql and migration 20261222110046 (guard stripped), so the
-- state under test is exactly "migration 1 applied". It reproduces, from the live 22 Dec 2026 definitions, the permission helpers
-- (verbatim), v_stock_checker (verbatim post-migration-1 text), v_fill_inputs / v_fill_inputs_monthly (same union structure, security options and
-- gate; the sales-history columns of v_fill_inputs are NULL here), the two MIS finished-goods views and app_private.fill_result (reduced body, verbatim
-- anchors) so the candidate's anchors, reloptions and dependent views are exercised on real text shapes.
\set ON_ERROR_STOP on
DO $$ BEGIN IF current_database() !~ 'fixture' THEN RAISE EXCEPTION 'refusing to run outside a disposable fixture database'; END IF; END $$;

CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) $$;
-- permission model: a row in fixture_permissions = module view right (edit flag unused here)
CREATE FUNCTION public.app_has_permission(p_target text, p_kind text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $$
 SELECT EXISTS (SELECT 1 FROM public.fixture_permissions f WHERE f.uid = auth.uid() AND f.module = p_target) $$;
CREATE FUNCTION public.app_is_external_reviewer() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
-- verbatim production definitions
CREATE OR REPLACE FUNCTION app_private.ei_origin_read(VARIADIC p_targets text[]) RETURNS boolean LANGUAGE sql STABLE SET search_path TO 'pg_catalog' AS $function$
  SELECT auth.uid() IS NOT NULL
     AND coalesce(auth.jwt()->>'is_anonymous','false') <> 'true'
     AND EXISTS (SELECT 1 FROM unnest(p_targets) AS t(target)
       WHERE public.app_has_permission(t.target,'view'));
$function$;
CREATE OR REPLACE FUNCTION app_private.ei_reporting_job() RETURNS boolean LANGUAGE sql STABLE SET search_path TO 'pg_catalog' AS $function$
  SELECT auth.uid() IS NULL AND coalesce(auth.jwt()->>'is_anonymous','false') <> 'true'
     AND (current_setting('role')='service_role'
          OR (current_setting('role')='none' AND session_user IN ('postgres','service_role')));
$function$;
CREATE FUNCTION app_private.ei_read_lens(p_lens text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $$
 SELECT app_private.ei_reporting_job() OR (auth.uid() IS NOT NULL AND EXISTS (SELECT 1 FROM public.fixture_permissions f WHERE f.uid = auth.uid() AND f.module = 'lens:' || p_lens)) $$;
CREATE OR REPLACE FUNCTION app_private.ei_read_fg_stock() RETURNS boolean LANGUAGE sql STABLE SET search_path TO 'pg_catalog' AS $function$
SELECT app_private.ei_read_lens('finished-goods') OR app_private.ei_origin_read('module:stock-checker','module:forecast-console','module:fill-planner','module:production-planning-workbench','module:supply-batch-plan','module:stockouts-risk','module:sop-dashboard');
$function$;

CREATE TABLE public.regions(id int PRIMARY KEY, code text UNIQUE);
INSERT INTO public.regions VALUES (1,'IK'),(2,'OK');
INSERT INTO public.godowns(id,code,region_id) VALUES (1,'HO_IK',1),(2,'KKD',1),(3,'HO_OK',2);
CREATE TABLE public.sku_forecast_monthly_base(month_start date, sku_id bigint, godown_id int, y_hat numeric);
CREATE VIEW public.v_sku_mrp_current AS SELECT NULL::bigint AS sku_id, NULL::numeric AS mrp_ik, NULL::numeric AS mrp_ok WHERE false;
INSERT INTO public.categories VALUES (1,'Cat') ON CONFLICT DO NOTHING;
INSERT INTO public.sub_categories VALUES (1,1,'Sub') ON CONFLICT DO NOTHING;
INSERT INTO public.product_groups VALUES (1,1,'Group') ON CONFLICT DO NOTHING;
INSERT INTO public.sub_groups(id,product_group_id,sub_group_name) VALUES (1,1,'SG') ON CONFLICT DO NOTHING;

-- v_fill_inputs: same union structure, options and gate as production (active SKUs only; sales-history columns NULL in the fixture)
CREATE VIEW public.v_fill_inputs WITH (security_barrier=true, security_invoker=t) AS
 SELECT sku_id, product_id, region_code, godown_code, stock_units, forecast_units_pm, net_per_unit_base, stock_value, stock_rate,
        avg_sales_6m, avg_sales_12m, nonzero_months_12m, last_sale_month
 FROM ( WITH active AS (
          SELECT ((date_trunc('month'::text, (CURRENT_DATE)::timestamp with time zone) + CASE WHEN (EXTRACT(day FROM CURRENT_DATE) >= (25)::numeric) THEN '1 mon'::interval ELSE '00:00:00'::interval END))::date AS month_start
        ), sku AS (
          SELECT (ps.id)::integer AS sku_id, (ps.product_id)::integer AS product_id, (ps.pack_size * COALESCE(p.conversion_to_base, (1)::numeric)) AS net_per_unit_base
          FROM (product_skus ps LEFT JOIN products p ON ((p.id = ps.product_id)))
          WHERE (ps.is_active = true)
        ), gmap AS (
          SELECT g.id AS godown_id, g.code AS godown_code, r.code AS region_code FROM (godowns g JOIN regions r ON ((r.id = g.region_id)))
        ), stock_g AS (
          SELECT s.sku_id, gm.region_code, gm.godown_code, sum(s.qty_units) AS stock_units, sum(COALESCE(s.stock_value, (0)::numeric)) AS stock_value
          FROM (v_sku_stock_current s JOIN gmap gm ON ((gm.godown_id = s.godown_id))) GROUP BY s.sku_id, gm.region_code, gm.godown_code
          HAVING ((sum(s.qty_units) <> (0)::numeric) OR (sum(COALESCE(s.stock_value, (0)::numeric)) <> (0)::numeric))
        ), forecast_g AS (
          SELECT (f.sku_id)::integer AS sku_id, gm.region_code, gm.godown_code, sum(f.y_hat) AS forecast_units_pm
          FROM ((sku_forecast_monthly_base f JOIN active a ON ((a.month_start = f.month_start))) JOIN gmap gm ON ((gm.godown_id = f.godown_id)))
          GROUP BY f.sku_id, gm.region_code, gm.godown_code HAVING (sum(f.y_hat) <> (0)::numeric)
        ), stock_r AS (
          SELECT sg.sku_id, sg.region_code, sum(sg.stock_units) AS stock_units, sum(COALESCE(sg.stock_value, (0)::numeric)) AS stock_value FROM stock_g sg GROUP BY sg.sku_id, sg.region_code
        ), forecast_r AS (
          SELECT fg.sku_id, fg.region_code, sum(fg.forecast_units_pm) AS forecast_units_pm FROM forecast_g fg GROUP BY fg.sku_id, fg.region_code
        )
        SELECT s.sku_id, s.product_id, fr.region_code, NULL::text AS godown_code, NULL::numeric AS stock_units, fr.forecast_units_pm, s.net_per_unit_base, NULL::numeric AS stock_value, NULL::numeric AS stock_rate,
               NULL::numeric AS avg_sales_6m, NULL::numeric AS avg_sales_12m, NULL::integer AS nonzero_months_12m, NULL::date AS last_sale_month
        FROM (sku s JOIN forecast_r fr ON ((fr.sku_id = s.sku_id)))
        UNION ALL
        SELECT s.sku_id, s.product_id, sr2.region_code, NULL::text, sr2.stock_units, NULL::numeric, s.net_per_unit_base, sr2.stock_value,
               CASE WHEN (sr2.stock_units <> (0)::numeric) THEN (sr2.stock_value / NULLIF(sr2.stock_units, (0)::numeric)) ELSE NULL::numeric END,
               NULL::numeric, NULL::numeric, NULL::integer, NULL::date
        FROM (sku s JOIN stock_r sr2 ON ((sr2.sku_id = s.sku_id)))
        UNION ALL
        SELECT s.sku_id, s.product_id, sg.region_code, sg.godown_code, sg.stock_units, NULL::numeric, s.net_per_unit_base, sg.stock_value,
               CASE WHEN (sg.stock_units <> (0)::numeric) THEN (sg.stock_value / NULLIF(sg.stock_units, (0)::numeric)) ELSE NULL::numeric END,
               NULL::numeric, NULL::numeric, NULL::integer, NULL::date
        FROM (sku s JOIN stock_g sg ON ((sg.sku_id = s.sku_id)))
        UNION ALL
        SELECT s.sku_id, s.product_id, fg.region_code, fg.godown_code, NULL::numeric, fg.forecast_units_pm, s.net_per_unit_base, NULL::numeric, NULL::numeric,
               NULL::numeric, NULL::numeric, NULL::integer, NULL::date
        FROM (sku s JOIN forecast_g fg ON ((fg.sku_id = s.sku_id)))
      ) source
 WHERE ( SELECT (app_private.ei_origin_read(VARIADIC ARRAY['module:fill-planner'::text]) OR app_private.ei_reporting_job()));

-- v_fill_inputs_monthly: production text
CREATE VIEW public.v_fill_inputs_monthly WITH (security_invoker=true) AS
 WITH sku AS (
         SELECT (ps.id)::integer AS sku_id, (ps.product_id)::integer AS product_id, (ps.pack_size * COALESCE(p.conversion_to_base, (1)::numeric)) AS net_per_unit_base
           FROM (product_skus ps LEFT JOIN products p ON ((p.id = ps.product_id)))
          WHERE (ps.is_active = true)
        ), gmap AS (
         SELECT g.id AS godown_id, g.code AS godown_code, r.code AS region_code FROM (godowns g JOIN regions r ON ((r.id = g.region_id)))
        ), stock_g AS (
         SELECT s.sku_id, gm.region_code, gm.godown_code, sum(s.qty_units) AS stock_units
           FROM (v_sku_stock_current s JOIN gmap gm ON ((gm.godown_id = s.godown_id))) GROUP BY s.sku_id, gm.region_code, gm.godown_code
         HAVING (sum(s.qty_units) <> (0)::numeric)
        ), stock_r AS (
         SELECT sg.sku_id, sg.region_code, sum(sg.stock_units) AS stock_units FROM stock_g sg GROUP BY sg.sku_id, sg.region_code
        ), forecast_g AS (
         SELECT f.month_start, (f.sku_id)::integer AS sku_id, gm.region_code, gm.godown_code, sum(f.y_hat) AS forecast_units_pm
           FROM (sku_forecast_monthly_base f JOIN gmap gm ON ((gm.godown_id = f.godown_id))) GROUP BY f.month_start, f.sku_id, gm.region_code, gm.godown_code
         HAVING (sum(f.y_hat) <> (0)::numeric)
        ), forecast_r AS (
         SELECT fg.month_start, fg.sku_id, fg.region_code, sum(fg.forecast_units_pm) AS forecast_units_pm FROM forecast_g fg GROUP BY fg.month_start, fg.sku_id, fg.region_code
        )
 SELECT fr.month_start, s.sku_id, s.product_id, fr.region_code, NULL::text AS godown_code, NULL::numeric AS stock_units, fr.forecast_units_pm, s.net_per_unit_base
   FROM (sku s JOIN forecast_r fr ON ((fr.sku_id = s.sku_id)))
UNION ALL
 SELECT fr.month_start, s.sku_id, s.product_id, sr.region_code, NULL::text AS godown_code, sr.stock_units, NULL::numeric AS forecast_units_pm, s.net_per_unit_base
   FROM ((sku s JOIN stock_r sr ON ((sr.sku_id = s.sku_id))) JOIN ( SELECT DISTINCT forecast_r.month_start FROM forecast_r) fr ON (true))
UNION ALL
 SELECT fg.month_start, s.sku_id, s.product_id, fg.region_code, fg.godown_code, NULL::numeric AS stock_units, fg.forecast_units_pm, s.net_per_unit_base
   FROM (sku s JOIN forecast_g fg ON ((fg.sku_id = s.sku_id)))
UNION ALL
 SELECT fr.month_start, s.sku_id, s.product_id, sg.region_code, sg.godown_code, sg.stock_units, NULL::numeric AS forecast_units_pm, s.net_per_unit_base
   FROM ((sku s JOIN stock_g sg ON ((sg.sku_id = s.sku_id))) JOIN ( SELECT DISTINCT forecast_r.month_start FROM forecast_r) fr ON (true));
-- a downstream consumer of the monthly view (production has 27): proves CREATE OR REPLACE keeps dependents valid
CREATE VIEW public.v_demand_products_current_month AS
 SELECT DISTINCT product_id FROM v_fill_inputs_monthly WHERE month_start = date_trunc('month', current_date)::date AND godown_code IS NULL;

-- v_stock_checker: production text after migration 20261222110046 (the state the correction starts from)
DROP VIEW public.v_stock_checker;
CREATE VIEW public.v_stock_checker AS
 SELECT category_id, category_name, sub_category_id, sub_category_name, product_group_id, product_group_name, sub_group_id, sub_group_name, product_id, item, sku_id, pack_size, uom,
    stock_ik, stock_kkd, stock_ok, forecast_ik, forecast_kkd, forecast_ok, mos_ik, mos_kkd, mos_ok, mos_overall, mrp_ik, mrp_ok, shade_flag,
    stock_value_ik, stock_value_kkd, stock_value_ok, stock_value_overall, rate_ik, rate_kkd, rate_ok, rate_overall
   FROM ( WITH src AS (
                 SELECT fi.product_id, fi.sku_id, fi.region_code, fi.godown_code, COALESCE(fi.stock_units, (0)::numeric) AS stock_units,
                    COALESCE(fi.stock_value, (0)::numeric) AS stock_value, COALESCE(fi.forecast_units_pm, (0)::numeric) AS forecast_units_pm
                   FROM ( SELECT v_fill_inputs.product_id, v_fill_inputs.sku_id, v_fill_inputs.region_code, v_fill_inputs.godown_code, v_fill_inputs.stock_units,
                            v_fill_inputs.stock_value, v_fill_inputs.forecast_units_pm
                           FROM v_fill_inputs
                        UNION ALL
                         SELECT (p.product_id)::integer AS product_id, s.sku_id, r.code, g.code, sum(s.qty_units) AS sum, sum(COALESCE(s.stock_value, (0)::numeric)) AS sum, NULL::numeric AS "numeric"
                           FROM (((v_sku_stock_current s
                             JOIN product_skus p ON (((p.id = s.sku_id) AND (p.is_active OR (EXISTS ( SELECT 1
                                   FROM products tp
                                  WHERE ((tp.id = p.product_id) AND (tp.is_traded_product IS TRUE))))))))
                             JOIN godowns g ON ((g.id = s.godown_id)))
                             JOIN regions r ON ((r.id = g.region_id)))
                          WHERE ( SELECT (app_private.ei_origin_read(VARIADIC ARRAY['module:stock-checker'::text]) AND (NOT (app_private.ei_origin_read(VARIADIC ARRAY['module:fill-planner'::text]) OR app_private.ei_reporting_job()))))
                          GROUP BY p.product_id, s.sku_id, r.code, g.code
                         HAVING ((sum(s.qty_units) <> (0)::numeric) OR (sum(COALESCE(s.stock_value, (0)::numeric)) <> (0)::numeric))
                        UNION ALL
                         SELECT (p.product_id)::integer AS product_id, (f.sku_id)::integer AS sku_id, r.code, g.code, NULL::numeric AS "numeric", NULL::numeric AS "numeric", sum(f.y_hat) AS sum
                           FROM (((sku_forecast_monthly_base f
                             JOIN product_skus p ON (((p.id = f.sku_id) AND p.is_active)))
                             JOIN godowns g ON ((g.id = f.godown_id)))
                             JOIN regions r ON ((r.id = g.region_id)))
                          WHERE ((f.month_start = ((date_trunc('month'::text, (CURRENT_DATE)::timestamp with time zone) +
                                CASE WHEN (EXTRACT(day FROM CURRENT_DATE) >= (25)::numeric) THEN '1 mon'::interval ELSE '00:00:00'::interval END))::date) AND ( SELECT (app_private.ei_origin_read(VARIADIC ARRAY['module:stock-checker'::text]) AND (NOT (app_private.ei_origin_read(VARIADIC ARRAY['module:fill-planner'::text]) OR app_private.ei_reporting_job())))))
                          GROUP BY p.product_id, f.sku_id, r.code, g.code
                         HAVING (sum(f.y_hat) <> (0)::numeric)) fi
                  WHERE ((COALESCE(fi.stock_units, (0)::numeric) <> (0)::numeric) OR (COALESCE(fi.stock_value, (0)::numeric) <> (0)::numeric) OR (COALESCE(fi.forecast_units_pm, (0)::numeric) <> (0)::numeric))
                ), agg AS (
                 SELECT s.product_id, s.sku_id,
                    sum(CASE WHEN (upper(s.godown_code) = 'HO_IK'::text) THEN s.stock_units ELSE (0)::numeric END) AS stock_ik,
                    sum(CASE WHEN (upper(s.godown_code) = 'KKD'::text) THEN s.stock_units ELSE (0)::numeric END) AS stock_kkd,
                    sum(CASE WHEN (upper(s.godown_code) = 'HO_OK'::text) THEN s.stock_units ELSE (0)::numeric END) AS stock_ok,
                    sum(CASE WHEN (upper(s.godown_code) = 'HO_IK'::text) THEN s.stock_value ELSE (0)::numeric END) AS stock_value_ik,
                    sum(CASE WHEN (upper(s.godown_code) = 'KKD'::text) THEN s.stock_value ELSE (0)::numeric END) AS stock_value_kkd,
                    sum(CASE WHEN (upper(s.godown_code) = 'HO_OK'::text) THEN s.stock_value ELSE (0)::numeric END) AS stock_value_ok,
                    sum(CASE WHEN (upper(s.godown_code) = 'HO_IK'::text) THEN s.forecast_units_pm ELSE (0)::numeric END) AS forecast_ik,
                    sum(CASE WHEN (upper(s.godown_code) = 'KKD'::text) THEN s.forecast_units_pm ELSE (0)::numeric END) AS forecast_kkd,
                    sum(CASE WHEN (upper(s.godown_code) = 'HO_OK'::text) THEN s.forecast_units_pm ELSE (0)::numeric END) AS forecast_ok
                   FROM src s GROUP BY s.product_id, s.sku_id
                ), sku AS (
                 SELECT ps.id AS sku_id, ps.product_id, ps.pack_size, ps.uom FROM product_skus ps
                ), cls AS (
                 SELECT p.id AS product_id, p.item, sg.id AS sub_group_id, sg.sub_group_name, pg.id AS product_group_id, pg.group_name AS product_group_name,
                    sc.id AS sub_category_id, sc.subcategory_name AS sub_category_name, c.id AS category_id, c.category_name
                   FROM ((((products p LEFT JOIN sub_groups sg ON ((sg.id = p.sub_group_id))) LEFT JOIN product_groups pg ON ((pg.id = sg.product_group_id)))
                     LEFT JOIN sub_categories sc ON ((sc.id = pg.sub_category_id))) LEFT JOIN categories c ON ((c.id = sc.category_id)))
                )
         SELECT cls.category_id, cls.category_name, cls.sub_category_id, cls.sub_category_name, cls.product_group_id, cls.product_group_name, cls.sub_group_id, cls.sub_group_name,
            cls.product_id, cls.item, sku.sku_id, sku.pack_size, sku.uom,
            COALESCE(a.stock_ik, (0)::numeric) AS stock_ik, COALESCE(a.stock_kkd, (0)::numeric) AS stock_kkd, COALESCE(a.stock_ok, (0)::numeric) AS stock_ok,
            COALESCE(a.forecast_ik, (0)::numeric) AS forecast_ik, COALESCE(a.forecast_kkd, (0)::numeric) AS forecast_kkd, COALESCE(a.forecast_ok, (0)::numeric) AS forecast_ok,
            CASE WHEN (COALESCE(a.forecast_ik, (0)::numeric) > (0)::numeric) THEN round((COALESCE(a.stock_ik, (0)::numeric) / a.forecast_ik), 3) ELSE NULL::numeric END AS mos_ik,
            CASE WHEN (COALESCE(a.forecast_kkd, (0)::numeric) > (0)::numeric) THEN round((COALESCE(a.stock_kkd, (0)::numeric) / a.forecast_kkd), 3) ELSE NULL::numeric END AS mos_kkd,
            CASE WHEN (COALESCE(a.forecast_ok, (0)::numeric) > (0)::numeric) THEN round((COALESCE(a.stock_ok, (0)::numeric) / a.forecast_ok), 3) ELSE NULL::numeric END AS mos_ok,
            CASE WHEN (((COALESCE(a.forecast_ik, (0)::numeric) + COALESCE(a.forecast_kkd, (0)::numeric)) + COALESCE(a.forecast_ok, (0)::numeric)) > (0)::numeric)
                 THEN round((((COALESCE(a.stock_ik, (0)::numeric) + COALESCE(a.stock_kkd, (0)::numeric)) + COALESCE(a.stock_ok, (0)::numeric)) / ((COALESCE(a.forecast_ik, (0)::numeric) + COALESCE(a.forecast_kkd, (0)::numeric)) + COALESCE(a.forecast_ok, (0)::numeric))), 3)
                 ELSE NULL::numeric END AS mos_overall,
            (sp.mrp_ik)::numeric(12,2) AS mrp_ik, (sp.mrp_ok)::numeric(12,2) AS mrp_ok,
            CASE WHEN (COALESCE(sp.mrp_ik, (- (1)::numeric)) = COALESCE(sp.mrp_ok, (- (2)::numeric))) THEN true ELSE false END AS shade_flag,
            COALESCE(a.stock_value_ik, (0)::numeric) AS stock_value_ik, COALESCE(a.stock_value_kkd, (0)::numeric) AS stock_value_kkd, COALESCE(a.stock_value_ok, (0)::numeric) AS stock_value_ok,
            ((COALESCE(a.stock_value_ik, (0)::numeric) + COALESCE(a.stock_value_kkd, (0)::numeric)) + COALESCE(a.stock_value_ok, (0)::numeric)) AS stock_value_overall,
            CASE WHEN (COALESCE(a.stock_ik, (0)::numeric) <> (0)::numeric) THEN round((COALESCE(a.stock_value_ik, (0)::numeric) / NULLIF(a.stock_ik, (0)::numeric)), 6) ELSE NULL::numeric END AS rate_ik,
            CASE WHEN (COALESCE(a.stock_kkd, (0)::numeric) <> (0)::numeric) THEN round((COALESCE(a.stock_value_kkd, (0)::numeric) / NULLIF(a.stock_kkd, (0)::numeric)), 6) ELSE NULL::numeric END AS rate_kkd,
            CASE WHEN (COALESCE(a.stock_ok, (0)::numeric) <> (0)::numeric) THEN round((COALESCE(a.stock_value_ok, (0)::numeric) / NULLIF(a.stock_ok, (0)::numeric)), 6) ELSE NULL::numeric END AS rate_ok,
            CASE WHEN (((COALESCE(a.stock_ik, (0)::numeric) + COALESCE(a.stock_kkd, (0)::numeric)) + COALESCE(a.stock_ok, (0)::numeric)) <> (0)::numeric)
                 THEN round((((COALESCE(a.stock_value_ik, (0)::numeric) + COALESCE(a.stock_value_kkd, (0)::numeric)) + COALESCE(a.stock_value_ok, (0)::numeric)) / NULLIF(((COALESCE(a.stock_ik, (0)::numeric) + COALESCE(a.stock_kkd, (0)::numeric)) + COALESCE(a.stock_ok, (0)::numeric)), (0)::numeric)), 6)
                 ELSE NULL::numeric END AS rate_overall
           FROM (((agg a JOIN sku ON ((sku.sku_id = a.sku_id))) JOIN cls ON ((cls.product_id = a.product_id))) LEFT JOIN v_sku_mrp_current sp ON ((sp.sku_id = a.sku_id)))) source
  WHERE ( SELECT app_private.ei_read_fg_stock() AS ei_read_fg_stock);

-- MIS finished-goods views (same CTE shape and gate; reduced select lists)
CREATE VIEW public.v_mis_fg_inventory_position AS
 SELECT fg_stock_units_overall, fg_inventory_value_overall, fg_items_below_1_month_cover, fg_sku_count
   FROM ( WITH base AS (
                 SELECT COALESCE(v_stock_checker.stock_ik, (0)::numeric) AS stock_ik, COALESCE(v_stock_checker.stock_kkd, (0)::numeric) AS stock_kkd,
                    COALESCE(v_stock_checker.stock_ok, (0)::numeric) AS stock_ok, COALESCE(v_stock_checker.stock_value_overall, (0)::numeric) AS stock_value_overall, v_stock_checker.mos_overall
                   FROM v_stock_checker
                ), summary AS (
                 SELECT sum(((base.stock_ik + base.stock_kkd) + base.stock_ok)) AS fg_stock_units_overall, sum(base.stock_value_overall) AS fg_inventory_value_overall,
                    count(*) FILTER (WHERE ((base.mos_overall IS NOT NULL) AND (base.mos_overall < (1)::numeric))) AS fg_items_below_1_month_cover, count(*) AS fg_sku_count
                   FROM base
                )
         SELECT round(COALESCE(summary.fg_stock_units_overall, (0)::numeric), 2) AS fg_stock_units_overall, round(COALESCE(summary.fg_inventory_value_overall, (0)::numeric), 2) AS fg_inventory_value_overall,
            COALESCE(summary.fg_items_below_1_month_cover, (0)::bigint) AS fg_items_below_1_month_cover, COALESCE(summary.fg_sku_count, (0)::bigint) AS fg_sku_count
           FROM summary) ei_row
  WHERE ( SELECT app_private.ei_read_lens('finished-goods'::text) AS ei_can_read_executive);
CREATE VIEW public.v_mis_finished_goods_tab_summary AS
 SELECT report_date, sku_count, stock_value_overall, zero_stock_sku_count
   FROM ( SELECT CURRENT_DATE AS report_date, count(*) AS sku_count, sum(v_stock_checker.stock_value_overall) AS stock_value_overall,
            count(*) FILTER (WHERE (((COALESCE(v_stock_checker.stock_ik, (0)::numeric) + COALESCE(v_stock_checker.stock_kkd, (0)::numeric)) + COALESCE(v_stock_checker.stock_ok, (0)::numeric)) = (0)::numeric)) AS zero_stock_sku_count
           FROM v_stock_checker) ei_row
  WHERE ( SELECT app_private.ei_read_lens('finished-goods'::text) AS ei_can_read_executive);

-- Fill Planner server entry: production gate/validation and the exact product-lookup anchor; the plan body is reduced to the candidate SKU set
CREATE FUNCTION app_private.fill_result(p_product_id bigint, p_bulk_base_qty numeric, p_urgent jsonb, p_excluded jsonb) RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'pg_temp' AS $function$
DECLARE
  product jsonb;
BEGIN
  IF (app_private.ei_reporting_job() OR
      (app_private.ei_origin_read('module:fill-planner') AND NOT public.app_is_external_reviewer())) IS NOT TRUE THEN
    RAISE EXCEPTION 'Fill Planner access required' USING ERRCODE='42501';
  END IF;
  IF p_bulk_base_qty IS NULL OR p_bulk_base_qty<=0 THEN
    RAISE EXCEPTION 'Expected positive bulk and two arrays' USING ERRCODE='22023';
  END IF;
  SELECT jsonb_build_object('product_id',id,'item',item,'uom_base',uom_base,'conversion_to_base',conversion_to_base)
    INTO product FROM public.products WHERE id=p_product_id AND status='Active';
  IF product IS NULL OR coalesce((product->>'conversion_to_base')::numeric,0)<=0
     OR (product->>'conversion_to_base')::numeric>1e12 THEN
    RAISE EXCEPTION 'Unknown/inactive product or invalid conversion' USING ERRCODE='22023';
  END IF;
  RETURN jsonb_build_object('rows', (SELECT coalesce(jsonb_agg(jsonb_build_object('sku_id', s.id) ORDER BY s.id), '[]'::jsonb)
                                      FROM public.product_skus s WHERE s.product_id=p_product_id AND s.is_active AND NOT s.is_sample));
END;
$function$;
CREATE FUNCTION public.calc_fill_plan(p_product_id bigint, p_bulk_base_qty numeric, p_urgent jsonb, p_excluded jsonb) RETURNS jsonb
 LANGUAGE sql STABLE AS $$ SELECT app_private.fill_result(p_product_id, p_bulk_base_qty, p_urgent, p_excluded) $$;

-- grants as live: authenticated/service_role read the views and execute the entry points; anon has nothing
GRANT USAGE ON SCHEMA app_private TO authenticated, service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA app_private TO authenticated, service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated, service_role;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM anon;
REVOKE EXECUTE ON FUNCTION public.stock_checker_query(jsonb,integer,integer,text,text), public.calc_fill_plan(bigint,numeric,jsonb,jsonb) FROM PUBLIC;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated, service_role;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
-- test helpers (fixture only)
CREATE FUNCTION public.t_ok(p_cond boolean, p_msg text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 IF p_cond IS NOT TRUE THEN RAISE EXCEPTION 'ORIGIN_SPLIT_FAIL: %', p_msg; END IF;
 RAISE NOTICE 'ok - %', p_msg;
END $$;
-- run a query as a given principal (authenticated user uid / service_role / anon) and return its rows as jsonb, or {"error":sqlstate}
CREATE FUNCTION public.t_as(p_uid text, p_role text, p_q text) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE r jsonb;
BEGIN
 PERFORM set_config('request.jwt.claim.sub', coalesce(p_uid, ''), true);
 EXECUTE format('SET LOCAL ROLE %I', p_role);
 BEGIN
  EXECUTE 'SELECT coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) FROM (' || p_q || ') x' INTO r;
 EXCEPTION WHEN OTHERS THEN
  RESET ROLE; PERFORM set_config('request.jwt.claim.sub', '', true);
  RETURN jsonb_build_object('error', SQLSTATE);
 END;
 RESET ROLE; PERFORM set_config('request.jwt.claim.sub', '', true);
 RETURN r;
END $$;
SELECT 'EI_FINAL_CLOSURE_ORIGIN_FIXTURE_READY' AS notice;
