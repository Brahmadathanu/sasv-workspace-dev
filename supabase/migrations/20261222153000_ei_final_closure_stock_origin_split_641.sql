-- EI final closure #641 - Stock Checker / Fill Planner origin split + commercial finished-goods contract (candidate; NOT applied).
-- Forward migration on top of 20261222110046_ei_final_closure_traded_products_641.sql (never edited).
-- Defect 1: v_stock_checker serves its stock rows by *origin*: users holding module:fill-planner (or reporting jobs) read v_fill_inputs (active SKUs
--   only), everyone else reads the direct snapshot branch. The traded-stock widening of migration 20261222110046 lives only in the direct branch,
--   so a user holding BOTH module:stock-checker and module:fill-planner (e.g. the owner) saw no held traded stock.
-- Defect 2 (found while resolving the executive MIS contract): v_mis_fg_inventory_position / v_mis_finished_goods_tab_summary are gated on the
--   Finished Goods lens but read the module-gated v_stock_checker, so their value depends on the viewer's module permissions (lens-only holders
--   see 0 / NULL today) and the executive Finished Goods position (ei_fg_scope, the SKU register, exports and the Daily/Weekly/Monthly report section)
--   reports legitimate held traded stock only as "inactive residual stock".
-- Contract after this migration (one canonical source, no new tables, no data writes, no refresh work):
--   * Stock Checker: every module:stock-checker holder sees held traded stock (inactive SKUs included), whatever other modules they hold.
--     New branch of v_stock_checker = traded SKUs only, read from the same v_sku_stock_current, gated on module:stock-checker AND (fill-planner OR job),
--     i.e. exactly the audience the direct branch does not serve -> branches stay disjoint, no duplicate rows, no valuation inflation.
--   * Fill Planner: traded products never enter fill/manufacturing inputs, even if a traded SKU is later activated:
--     v_fill_inputs and v_fill_inputs_monthly (source of v_demand_products/v_supply_candidates/coverage views) exclude traded products;
--     app_private.fill_result (calc_fill_plan) refuses a traded product exactly as it refuses an unknown product; the forecast branch of v_stock_checker
--     implies no demand for traded SKUs.
--   * Commercial finished-goods inventory (Executive Intelligence / MIS / reports / exports): the Finished Goods lens position app_private.ei_fg_scope
--     includes HELD traded stock (non-zero stock, commercially inactive SKUs included, no forecast implied); ei_fg_stock_evidence stops reporting traded
--     stock as inactive residual (so the reconciliation raw = active + inactive + other + unclassified stays exact without double counting) and reports
--     traded_value / traded_rows additively; get_mis_finished_goods_scope_analytics adds skus_traded and stock_value_by_origin (manufactured / traded)
--     and keeps traded SKUs out of the missing-forecast count; the two MIS views take valuation and units from that same lens position (identical for
--     every lens holder, independent of module permissions) (their column lists are unchanged; the manufactured / traded split is reported by the scope analytics). SKU / zero-stock / cover /
--     same-MRP counts keep their existing manufactured-only source and are NULL (unavailable, never a misleading 0) when that register is not readable.
--   * Manufacturing / production-specific metrics (fill inputs, demand, supply, PEQ, cover) never include traded products.
--   * Unchanged: stock_checker_query and get_mis_finished_goods_sku_page (asserted), all ACLs/owners (CREATE OR REPLACE keeps them; reloptions are carried
--     forward explicitly), guard triggers, activation helper, manufactured/sample behaviour, signatures and every view column list.
-- Objects changed (9): public.v_stock_checker, public.v_fill_inputs, public.v_fill_inputs_monthly, public.v_mis_fg_inventory_position,
--   public.v_mis_finished_goods_tab_summary, app_private.fill_result(bigint,numeric,jsonb,jsonb), app_private.ei_fg_scope(text,text,text),
--   app_private.ei_fg_stock_evidence(), public.get_mis_finished_goods_scope_analytics(text,text,text).
-- Rollback: scripts/periodic-reporting/ei-final-closure-641-origin-split-rollback.sql (restores the exact pre-image, md5-verified).

-- BEGIN PREIMAGE GUARD (the harness strips ONLY this block; production runs it unmodified)
DO $pre$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='products' AND column_name='is_traded_product') THEN
  RAISE EXCEPTION 'migration 20261222110046 must be applied first';
 END IF;
END $pre$;
DO $guard$
DECLARE r record;
BEGIN
 FOR r IN SELECT * FROM (VALUES
  ('public.v_stock_checker', md5(pg_get_viewdef('public.v_stock_checker'::regclass)), 'ea8025be24d2d990cfc17dc331777e64'),
  ('public.v_fill_inputs', md5(pg_get_viewdef('public.v_fill_inputs'::regclass)), '6d24222ed2d14be3817e73991186c12d'),
  ('public.v_fill_inputs_monthly', md5(pg_get_viewdef('public.v_fill_inputs_monthly'::regclass)), '89b829bfcaa589d785cdfe87dc1eff99'),
  ('public.v_mis_fg_inventory_position', md5(pg_get_viewdef('public.v_mis_fg_inventory_position'::regclass)), 'd1ee545f9f9e8fd104f9109da9bcde37'),
  ('public.v_mis_finished_goods_tab_summary', md5(pg_get_viewdef('public.v_mis_finished_goods_tab_summary'::regclass)), '830c3f486970ebd670473f01da8d1488'),
  ('app_private.fill_result(bigint,numeric,jsonb,jsonb)', md5(pg_get_functiondef('app_private.fill_result(bigint,numeric,jsonb,jsonb)'::regprocedure)), 'd7be87a050c9c60dfba0689b152bb996'),
  ('app_private.ei_fg_scope(text,text,text)', md5(pg_get_functiondef('app_private.ei_fg_scope(text,text,text)'::regprocedure)), '13c0988f13f5842609f6ba15d5cab657'),
  ('app_private.ei_fg_stock_evidence()', md5(pg_get_functiondef('app_private.ei_fg_stock_evidence()'::regprocedure)), 'a22a33168899b03ef45d653ee60e57e7'),
  ('public.get_mis_finished_goods_scope_analytics(text,text,text)', md5(pg_get_functiondef('public.get_mis_finished_goods_scope_analytics(text,text,text)'::regprocedure)), '2a716aa260dc53c404476d55b6b83ae6'),
  ('public.stock_checker_query(jsonb,integer,integer,text,text)', md5(pg_get_functiondef('public.stock_checker_query(jsonb,integer,integer,text,text)'::regprocedure)), 'f69009a11ac4f1633bf03f6aba1222d2'),
  ('public.get_mis_finished_goods_sku_page(text,text,integer,integer,text,text,boolean)', md5(pg_get_functiondef('public.get_mis_finished_goods_sku_page(text,text,integer,integer,text,text,boolean)'::regprocedure)), '29ffe4fc076b8a56c6449282e85fcbb0')
 ) t(obj, have, want) LOOP
  IF r.have IS DISTINCT FROM r.want THEN RAISE EXCEPTION 'PREIMAGE: % is not the reviewed pre-image (have %, want %)', r.obj, r.have, r.want; END IF;
 END LOOP;
END $guard$;
-- END PREIMAGE GUARD

SELECT set_config('ei.scq_md5_before', md5(pg_get_functiondef('public.stock_checker_query(jsonb,integer,integer,text,text)'::regprocedure)), true);
SELECT set_config('ei.skup_md5_before', coalesce((SELECT md5(pg_get_functiondef(p)) FROM (SELECT to_regprocedure('public.get_mis_finished_goods_sku_page(text,text,integer,integer,text,text,boolean)') AS p) x WHERE p IS NOT NULL), 'absent'), true);

-- 1. views (single canonical text transformation per view; reloptions carried forward)
DO $patch$
DECLARE r record; d text; opts text; i int; n int;
BEGIN
 FOR r IN SELECT * FROM (VALUES
  ('public.v_stock_checker'::regclass, ARRAY[$a$UNION ALL SELECT (p.product_id)::integer AS product_id, (f.sku_id)::integer AS sku_id,$a$, $a$(p.id = f.sku_id) AND p.is_active$a$], ARRAY[$b$UNION ALL SELECT (p.product_id)::integer AS product_id, s.sku_id, r.code, g.code, sum(s.qty_units) AS sum, sum(COALESCE(s.stock_value, (0)::numeric)) AS sum, NULL::numeric AS "numeric" FROM (((v_sku_stock_current s JOIN product_skus p ON ((p.id = s.sku_id))) JOIN products tp ON (((tp.id = p.product_id) AND (tp.is_traded_product IS TRUE)))) JOIN godowns g ON ((g.id = s.godown_id))) JOIN regions r ON ((r.id = g.region_id)) WHERE ( SELECT (app_private.ei_origin_read(VARIADIC ARRAY['module:stock-checker'::text]) AND (app_private.ei_origin_read(VARIADIC ARRAY['module:fill-planner'::text]) OR app_private.ei_reporting_job()))) GROUP BY p.product_id, s.sku_id, r.code, g.code HAVING ((sum(s.qty_units) <> (0)::numeric) OR (sum(COALESCE(s.stock_value, (0)::numeric)) <> (0)::numeric)) UNION ALL SELECT (p.product_id)::integer AS product_id, (f.sku_id)::integer AS sku_id,$b$, $b$(p.id = f.sku_id) AND p.is_active AND (NOT EXISTS ( SELECT 1 FROM products tp WHERE ((tp.id = p.product_id) AND (tp.is_traded_product IS TRUE))))$b$]),
  ('public.v_fill_inputs'::regclass, ARRAY[$a$WHERE (ps.is_active = true)$a$], ARRAY[$b$WHERE ((ps.is_active = true) AND (p.is_traded_product IS NOT TRUE))$b$]),
  ('public.v_fill_inputs_monthly'::regclass, ARRAY[$a$WHERE (ps.is_active = true)$a$], ARRAY[$b$WHERE ((ps.is_active = true) AND (p.is_traded_product IS NOT TRUE))$b$])
 ) t(v, anchors, repls) LOOP
  -- one canonical text: whitespace-normalised pg_get_viewdef; every anchor must occur exactly once
  d := regexp_replace(pg_get_viewdef(r.v), '\s+', ' ', 'g');
  FOR i IN 1 .. array_length(r.anchors, 1) LOOP
   n := (length(d) - length(replace(d, r.anchors[i], ''))) / length(r.anchors[i]);
   IF n <> 1 THEN RAISE EXCEPTION 'anchor % of % occurs % times (expected 1)', i, r.v, n; END IF;
   d := replace(d, r.anchors[i], r.repls[i]);
  END LOOP;
  -- CREATE OR REPLACE VIEW replaces reloptions: carry the existing ones forward explicitly
  SELECT string_agg(o, ', ') INTO opts FROM pg_class c, unnest(coalesce(c.reloptions, '{}'::text[])) o WHERE c.oid = r.v;
  EXECUTE format('CREATE OR REPLACE VIEW %s %s AS %s', r.v, CASE WHEN opts IS NULL THEN '' ELSE 'WITH (' || opts || ')' END, rtrim(d, '; '));
 END LOOP;
END $patch$;

-- 2. functions: Fill Planner refusal of traded products; Finished Goods lens position / evidence / analytics include held traded stock
DO $fn$
DECLARE d text := pg_get_functiondef('app_private.fill_result(bigint,numeric,jsonb,jsonb)'::regprocedure); a text[] := ARRAY[$a$FROM public.products WHERE id=p_product_id AND status='Active';$a$]; b text[] := ARRAY[$b$FROM public.products WHERE id=p_product_id AND status='Active' AND is_traded_product IS NOT TRUE;$b$]; i int; n int;
BEGIN
 FOR i IN 1 .. array_length(a, 1) LOOP
  n := (length(d) - length(replace(d, a[i], ''))) / length(a[i]);
  IF n <> 1 THEN RAISE EXCEPTION 'app_private.fill_result(bigint,numeric,jsonb,jsonb) anchor % occurs % times (expected 1)', i, n; END IF;
  d := replace(d, a[i], b[i]);
 END LOOP;
 EXECUTE d;
END $fn$;
DO $fn$
DECLARE d text := pg_get_functiondef('app_private.ei_fg_scope(text,text,text)'::regprocedure); a text[] := ARRAY[$a$FROM public.product_skus k CROSS JOIN g CROSS JOIN evidence e$a$, $a$WHERE k.is_active AND (SELECT app_private.ei_read_lens('finished-goods'))$a$]; b text[] := ARRAY[$b$FROM public.product_skus k JOIN public.products tp ON tp.id=k.product_id CROSS JOIN g CROSS JOIN evidence e$b$, $b$WHERE (k.is_active OR (tp.is_traded_product IS TRUE AND EXISTS (SELECT 1 FROM public.v_sku_stock_current h WHERE h.sku_id=k.id AND (h.qty_units<>0 OR COALESCE(h.stock_value,0)<>0)))) AND (SELECT app_private.ei_read_lens('finished-goods'))$b$]; i int; n int;
BEGIN
 FOR i IN 1 .. array_length(a, 1) LOOP
  n := (length(d) - length(replace(d, a[i], ''))) / length(a[i]);
  IF n <> 1 THEN RAISE EXCEPTION 'app_private.ei_fg_scope(text,text,text) anchor % occurs % times (expected 1)', i, n; END IF;
  d := replace(d, a[i], b[i]);
 END LOOP;
 EXECUTE d;
END $fn$;
DO $fn$
DECLARE d text := pg_get_functiondef('app_private.ei_fg_stock_evidence()'::regprocedure); a text[] := ARRAY[$a$'inactive_value',(SELECT sum(s.stock_value) FROM snap s JOIN public.product_skus k ON k.id=s.sku_id WHERE NOT k.is_active),$a$, $a$'inactive_rows',(SELECT count(*) FROM snap s JOIN public.product_skus k ON k.id=s.sku_id WHERE NOT k.is_active)$a$]; b text[] := ARRAY[$b$'inactive_value',(SELECT sum(s.stock_value) FROM snap s JOIN public.product_skus k ON k.id=s.sku_id JOIN public.products tp ON tp.id=k.product_id WHERE NOT k.is_active AND tp.is_traded_product IS NOT TRUE),$b$, $b$'inactive_rows',(SELECT count(*) FROM snap s JOIN public.product_skus k ON k.id=s.sku_id JOIN public.products tp ON tp.id=k.product_id WHERE NOT k.is_active AND tp.is_traded_product IS NOT TRUE), 'traded_value',(SELECT sum(s.stock_value) FROM snap s JOIN public.product_skus k ON k.id=s.sku_id JOIN public.products tp ON tp.id=k.product_id WHERE tp.is_traded_product IS TRUE), 'traded_rows',(SELECT count(*) FROM snap s JOIN public.product_skus k ON k.id=s.sku_id JOIN public.products tp ON tp.id=k.product_id WHERE tp.is_traded_product IS TRUE)$b$]; i int; n int;
BEGIN
 FOR i IN 1 .. array_length(a, 1) LOOP
  n := (length(d) - length(replace(d, a[i], ''))) / length(a[i]);
  IF n <> 1 THEN RAISE EXCEPTION 'app_private.ei_fg_stock_evidence() anchor % occurs % times (expected 1)', i, n; END IF;
  d := replace(d, a[i], b[i]);
 END LOOP;
 EXECUTE d;
END $fn$;
DO $fn$
DECLARE d text := pg_get_functiondef('public.get_mis_finished_goods_scope_analytics(text,text,text)'::regprocedure); a text[] := ARRAY[$a$WITH s AS MATERIALIZED (SELECT * FROM app_private.ei_fg_scope(p_mos_filter, p_search, p_location))$a$, $a$'missing_forecast_cells', count(*) FILTER(WHERE forecast_ik IS NULL)+count(*) FILTER(WHERE forecast_kkd IS NULL)+count(*) FILTER(WHERE forecast_ok IS NULL),$a$, $a$'skus_with_stock', count(*) FILTER (WHERE stock_overall > 0),$a$, $a$Other-unit and inactive stock are outside active coverage.$a$]; b text[] := ARRAY[$b$WITH s AS MATERIALIZED (SELECT f.*, (tp.is_traded_product IS TRUE) AS is_traded FROM app_private.ei_fg_scope(p_mos_filter, p_search, p_location) f JOIN public.products tp ON tp.id=f.product_id)$b$, $b$'missing_forecast_cells', count(*) FILTER(WHERE forecast_ik IS NULL AND NOT is_traded)+count(*) FILTER(WHERE forecast_kkd IS NULL AND NOT is_traded)+count(*) FILTER(WHERE forecast_ok IS NULL AND NOT is_traded),$b$, $b$'skus_with_stock', count(*) FILTER (WHERE stock_overall > 0), 'skus_traded', count(*) FILTER (WHERE is_traded), 'stock_value_by_origin', jsonb_build_object('manufactured', CASE WHEN count(stock_value_overall) FILTER (WHERE NOT is_traded) = count(*) FILTER (WHERE NOT is_traded) THEN COALESCE(sum(stock_value_overall) FILTER (WHERE NOT is_traded), 0) END, 'traded', CASE WHEN count(stock_value_overall) FILTER (WHERE is_traded) = count(*) FILTER (WHERE is_traded) THEN COALESCE(sum(stock_value_overall) FILTER (WHERE is_traded), 0) END),$b$, $b$Held traded stock is included and reported separately; other-unit and inactive manufactured stock are outside active coverage.$b$]; i int; n int;
BEGIN
 FOR i IN 1 .. array_length(a, 1) LOOP
  n := (length(d) - length(replace(d, a[i], ''))) / length(a[i]);
  IF n <> 1 THEN RAISE EXCEPTION 'public.get_mis_finished_goods_scope_analytics(text,text,text) anchor % occurs % times (expected 1)', i, n; END IF;
  d := replace(d, a[i], b[i]);
 END LOOP;
 EXECUTE d;
END $fn$;

-- 3. executive MIS finished-goods views (no reloptions in the pre-image; ACLs are kept by CREATE OR REPLACE)
CREATE OR REPLACE VIEW public.v_mis_fg_inventory_position AS
 SELECT fg_stock_units_ik, fg_stock_units_kkd, fg_stock_units_ok, fg_stock_units_overall,
    fg_inventory_value_ik, fg_inventory_value_kkd, fg_inventory_value_ok, fg_inventory_value_overall,
    fg_items_below_1_month_cover, fg_items_1_to_3_month_cover, fg_items_above_6_month_cover, fg_sku_count,
    fg_inventory_value_overall_note, fg_months_of_stock_cover_note, fg_stock_units_note
   FROM ( WITH fg AS MATERIALIZED (
                 SELECT f.stock_ik, f.stock_kkd, f.stock_ok, f.stock_value_ik, f.stock_value_kkd, f.stock_value_ok, f.stock_value_overall
                   FROM app_private.ei_fg_scope('all'::text, ''::text, 'all'::text) f
                ), fgs AS (
                 SELECT count(*) AS n_all,
                    CASE WHEN count(fg.stock_ik) = count(*) THEN sum(fg.stock_ik) END AS u_ik,
                    CASE WHEN count(fg.stock_kkd) = count(*) THEN sum(fg.stock_kkd) END AS u_kkd,
                    CASE WHEN count(fg.stock_ok) = count(*) THEN sum(fg.stock_ok) END AS u_ok,
                    CASE WHEN count(fg.stock_ik) = count(*) AND count(fg.stock_kkd) = count(*) AND count(fg.stock_ok) = count(*) THEN sum(fg.stock_ik + fg.stock_kkd + fg.stock_ok) END AS u_all,
                    CASE WHEN count(fg.stock_value_ik) = count(*) THEN sum(fg.stock_value_ik) END AS v_ik,
                    CASE WHEN count(fg.stock_value_kkd) = count(*) THEN sum(fg.stock_value_kkd) END AS v_kkd,
                    CASE WHEN count(fg.stock_value_ok) = count(*) THEN sum(fg.stock_value_ok) END AS v_ok,
                    CASE WHEN count(fg.stock_value_overall) = count(*) THEN sum(fg.stock_value_overall) END AS v_all
                   FROM fg
                ), base AS (
                 SELECT COALESCE(v_stock_checker.stock_ik, 0::numeric) AS stock_ik,
                    v_stock_checker.mos_overall
                   FROM v_stock_checker
                  WHERE NOT (EXISTS ( SELECT 1 FROM products tp WHERE tp.id = v_stock_checker.product_id AND tp.is_traded_product IS TRUE))
                ), summary AS (
                 SELECT count(*) FILTER (WHERE base.mos_overall IS NOT NULL AND base.mos_overall < 1::numeric) AS fg_items_below_1_month_cover,
                    count(*) FILTER (WHERE base.mos_overall IS NOT NULL AND base.mos_overall >= 1::numeric AND base.mos_overall <= 3::numeric) AS fg_items_1_to_3_month_cover,
                    count(*) FILTER (WHERE base.mos_overall IS NOT NULL AND base.mos_overall > 6::numeric) AS fg_items_above_6_month_cover,
                    count(*) AS fg_sku_count
                   FROM base
                )
         SELECT round(fgs.u_ik, 2) AS fg_stock_units_ik,
            round(fgs.u_kkd, 2) AS fg_stock_units_kkd,
            round(fgs.u_ok, 2) AS fg_stock_units_ok,
            round(fgs.u_all, 2) AS fg_stock_units_overall,
            round(fgs.v_ik, 2) AS fg_inventory_value_ik,
            round(fgs.v_kkd, 2) AS fg_inventory_value_kkd,
            round(fgs.v_ok, 2) AS fg_inventory_value_ok,
            round(fgs.v_all, 2) AS fg_inventory_value_overall,
            CASE WHEN summary.fg_sku_count = 0 AND fgs.n_all > 0 THEN NULL::bigint ELSE COALESCE(summary.fg_items_below_1_month_cover, 0::bigint) END AS fg_items_below_1_month_cover,
            CASE WHEN summary.fg_sku_count = 0 AND fgs.n_all > 0 THEN NULL::bigint ELSE COALESCE(summary.fg_items_1_to_3_month_cover, 0::bigint) END AS fg_items_1_to_3_month_cover,
            CASE WHEN summary.fg_sku_count = 0 AND fgs.n_all > 0 THEN NULL::bigint ELSE COALESCE(summary.fg_items_above_6_month_cover, 0::bigint) END AS fg_items_above_6_month_cover,
            CASE WHEN summary.fg_sku_count = 0 AND fgs.n_all > 0 THEN NULL::bigint ELSE COALESCE(summary.fg_sku_count, 0::bigint) END AS fg_sku_count,
            'Finished Goods Inventory Value = Sum of stock_value_overall of the Finished Goods lens position (app_private.ei_fg_scope): active manufactured SKUs plus held traded stock; the manufactured / traded split is reported by get_mis_finished_goods_scope_analytics (stock_value_by_origin).'::text AS fg_inventory_value_overall_note,
            'Finished Goods Months of Stock Cover = Current finished goods stock divided by monthly forecasted sales. Items below 1 month cover may require production attention. Cover counts and the SKU count cover manufactured SKUs only; they are unavailable (not zero) when the manufactured stock register is not readable for the viewer.'::text AS fg_months_of_stock_cover_note,
            'Finished Goods units include available stock from Inside Kerala, Kozhikode Depot, and Outside Kerala godowns of the Finished Goods lens position, held traded stock included.'::text AS fg_stock_units_note
           FROM summary, fgs) ei_row
  WHERE ( SELECT app_private.ei_read_lens('finished-goods'::text) AS ei_can_read_executive)
;
CREATE OR REPLACE VIEW public.v_mis_finished_goods_tab_summary AS
 SELECT report_date, sku_count, stock_units_ik, stock_units_kkd, stock_units_ok, stock_units_overall,
    stock_value_ik, stock_value_kkd, stock_value_ok, stock_value_overall,
    zero_stock_sku_count, below_1_month_cover_count, one_to_three_month_cover_count, above_6_month_cover_count, same_ik_ok_mrp_sku_count,
    finished_goods_scope_note
   FROM ( WITH fg AS MATERIALIZED (
                 SELECT f.stock_ik, f.stock_kkd, f.stock_ok, f.stock_value_ik, f.stock_value_kkd, f.stock_value_ok, f.stock_value_overall
                   FROM app_private.ei_fg_scope('all'::text, ''::text, 'all'::text) f
                ), fgs AS (
                 SELECT count(*) AS n_all,
                    CASE WHEN count(fg.stock_ik) = count(*) THEN sum(fg.stock_ik) END AS u_ik,
                    CASE WHEN count(fg.stock_kkd) = count(*) THEN sum(fg.stock_kkd) END AS u_kkd,
                    CASE WHEN count(fg.stock_ok) = count(*) THEN sum(fg.stock_ok) END AS u_ok,
                    CASE WHEN count(fg.stock_ik) = count(*) AND count(fg.stock_kkd) = count(*) AND count(fg.stock_ok) = count(*) THEN sum(fg.stock_ik + fg.stock_kkd + fg.stock_ok) END AS u_all,
                    CASE WHEN count(fg.stock_value_ik) = count(*) THEN sum(fg.stock_value_ik) END AS v_ik,
                    CASE WHEN count(fg.stock_value_kkd) = count(*) THEN sum(fg.stock_value_kkd) END AS v_kkd,
                    CASE WHEN count(fg.stock_value_ok) = count(*) THEN sum(fg.stock_value_ok) END AS v_ok,
                    CASE WHEN count(fg.stock_value_overall) = count(*) THEN sum(fg.stock_value_overall) END AS v_all
                   FROM fg
                ), sc AS (
                 SELECT count(*) AS n,
            count(*) FILTER (WHERE (COALESCE(v_stock_checker.stock_ik, 0::numeric) + COALESCE(v_stock_checker.stock_kkd, 0::numeric) + COALESCE(v_stock_checker.stock_ok, 0::numeric)) = 0::numeric) AS zero_n,
            count(*) FILTER (WHERE (COALESCE(v_stock_checker.stock_ik, 0::numeric) + COALESCE(v_stock_checker.stock_kkd, 0::numeric) + COALESCE(v_stock_checker.stock_ok, 0::numeric)) > 0::numeric AND v_stock_checker.mos_overall < 1::numeric) AS below_n,
            count(*) FILTER (WHERE (COALESCE(v_stock_checker.stock_ik, 0::numeric) + COALESCE(v_stock_checker.stock_kkd, 0::numeric)) > 0::numeric AND v_stock_checker.mos_overall >= 1::numeric AND v_stock_checker.mos_overall <= 3::numeric) AS one_three_n,
            count(*) FILTER (WHERE (COALESCE(v_stock_checker.stock_ik, 0::numeric) + COALESCE(v_stock_checker.stock_kkd, 0::numeric) + COALESCE(v_stock_checker.stock_ok, 0::numeric)) > 0::numeric AND v_stock_checker.mos_overall > 6::numeric) AS above_n,
            count(*) FILTER (WHERE v_stock_checker.shade_flag IS TRUE) AS shade_n
                   FROM v_stock_checker
                  WHERE NOT (EXISTS ( SELECT 1 FROM products tp WHERE tp.id = v_stock_checker.product_id AND tp.is_traded_product IS TRUE))
                )
         SELECT CURRENT_DATE AS report_date,
            CASE WHEN sc.n = 0 AND fgs.n_all > 0 THEN NULL::bigint ELSE sc.n END AS sku_count,
            fgs.u_ik AS stock_units_ik,
            fgs.u_kkd AS stock_units_kkd,
            fgs.u_ok AS stock_units_ok,
            fgs.u_all AS stock_units_overall,
            fgs.v_ik AS stock_value_ik,
            fgs.v_kkd AS stock_value_kkd,
            fgs.v_ok AS stock_value_ok,
            fgs.v_all AS stock_value_overall,
            CASE WHEN sc.n = 0 AND fgs.n_all > 0 THEN NULL::bigint ELSE sc.zero_n END AS zero_stock_sku_count,
            CASE WHEN sc.n = 0 AND fgs.n_all > 0 THEN NULL::bigint ELSE sc.below_n END AS below_1_month_cover_count,
            CASE WHEN sc.n = 0 AND fgs.n_all > 0 THEN NULL::bigint ELSE sc.one_three_n END AS one_to_three_month_cover_count,
            CASE WHEN sc.n = 0 AND fgs.n_all > 0 THEN NULL::bigint ELSE sc.above_n END AS above_6_month_cover_count,
            CASE WHEN sc.n = 0 AND fgs.n_all > 0 THEN NULL::bigint ELSE sc.shade_n END AS same_ik_ok_mrp_sku_count,
            'Finished Goods tab covers SKU-level stock, value, forecast, and Months of Stock cover. Stock value and units are the Finished Goods lens position: active manufactured SKUs plus held traded stock (the manufactured / traded split is reported by get_mis_finished_goods_scope_analytics, stock_value_by_origin). SKU, zero-stock, cover and Same IK/OK MRP counts cover manufactured SKUs only and are unavailable (not zero) when the manufactured stock register is not readable for the viewer. Filter logic: Zero Stock = no stock in any FG location; Below 1 Month = non-zero stock with MOS below 1; 1 to 3 Months = MOS from 1 to 3; Above 6 Months = MOS above 6; Normal = non-zero stock outside these alert buckets; Same IK/OK MRP = SKUs where Inside Kerala and Outside Kerala MRP are equal. Manufacturing inventory is handled separately.'::text AS finished_goods_scope_note
           FROM sc, fgs) ei_row
  WHERE ( SELECT app_private.ei_read_lens('finished-goods'::text) AS ei_can_read_executive)
;

-- 4. post-conditions (fail closed: nothing is published unless the contract holds)
DO $post$
DECLARE vsc text := regexp_replace(pg_get_viewdef('public.v_stock_checker'::regclass), '\s+', ' ', 'g');
BEGIN
 IF position('JOIN products tp ON (((tp.id = p.product_id) AND (tp.is_traded_product IS TRUE)))' IN vsc) = 0 THEN RAISE EXCEPTION 'traded branch missing in v_stock_checker'; END IF;
 IF (SELECT reloptions::text FROM pg_class WHERE oid='public.v_fill_inputs'::regclass) IS DISTINCT FROM '{security_barrier=true,security_invoker=t}' THEN RAISE EXCEPTION 'v_fill_inputs reloptions changed'; END IF;
 IF (SELECT reloptions::text FROM pg_class WHERE oid='public.v_fill_inputs_monthly'::regclass) IS DISTINCT FROM '{security_invoker=true}' THEN RAISE EXCEPTION 'v_fill_inputs_monthly reloptions changed'; END IF;
 IF EXISTS (SELECT 1 FROM pg_class WHERE oid IN ('public.v_stock_checker'::regclass,'public.v_mis_fg_inventory_position'::regclass,'public.v_mis_finished_goods_tab_summary'::regclass) AND reloptions IS NOT NULL) THEN RAISE EXCEPTION 'unexpected reloptions'; END IF;
 IF md5(pg_get_functiondef('public.stock_checker_query(jsonb,integer,integer,text,text)'::regprocedure)) IS DISTINCT FROM current_setting('ei.scq_md5_before', true) THEN RAISE EXCEPTION 'stock_checker_query changed'; END IF;
 IF coalesce((SELECT md5(pg_get_functiondef(p)) FROM (SELECT to_regprocedure('public.get_mis_finished_goods_sku_page(text,text,integer,integer,text,text,boolean)') AS p) x WHERE p IS NOT NULL), 'absent') IS DISTINCT FROM current_setting('ei.skup_md5_before', true) THEN RAISE EXCEPTION 'get_mis_finished_goods_sku_page changed'; END IF;
 IF position('tp.is_traded_product IS TRUE' IN pg_get_functiondef('app_private.ei_fg_scope(text,text,text)'::regprocedure)) = 0 THEN RAISE EXCEPTION 'ei_fg_scope not patched'; END IF;
 IF position('traded_value' IN pg_get_functiondef('app_private.ei_fg_stock_evidence()'::regprocedure)) = 0 THEN RAISE EXCEPTION 'ei_fg_stock_evidence not patched'; END IF;
 IF position('stock_value_by_origin' IN pg_get_functiondef('public.get_mis_finished_goods_scope_analytics(text,text,text)'::regprocedure)) = 0 THEN RAISE EXCEPTION 'scope analytics not patched'; END IF;
 IF position('ei_fg_scope' IN pg_get_viewdef('public.v_mis_fg_inventory_position'::regclass)) = 0 OR position('ei_fg_scope' IN pg_get_viewdef('public.v_mis_finished_goods_tab_summary'::regclass)) = 0 THEN RAISE EXCEPTION 'MIS views not replaced'; END IF;
END $post$;
