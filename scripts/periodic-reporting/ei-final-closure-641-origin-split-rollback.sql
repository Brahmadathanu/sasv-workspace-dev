-- EI final closure #641 - rollback of 20261222153000_ei_final_closure_stock_origin_split_641.sql (restores the exact pre-image; run BEFORE the
-- rollback of migration 20261222110046). Fixture/harness only strips the PREIMAGE VERIFY block; production runs it unmodified.
-- Refuses (changing nothing) unless every object is in the post-migration shape; the final md5 verification aborts the transaction on any difference.
BEGIN;
DO $patch$
DECLARE r record; d text; opts text; i int; n int;
BEGIN
 FOR r IN SELECT * FROM (VALUES
  ('public.v_stock_checker'::regclass, ARRAY[$a$(p.id = f.sku_id) AND p.is_active AND (NOT (EXISTS ( SELECT 1 FROM products tp WHERE ((tp.id = p.product_id) AND (tp.is_traded_product IS TRUE)))))$a$, $a$UNION ALL SELECT (p.product_id)::integer AS product_id, s.sku_id, r.code, g.code, sum(s.qty_units) AS sum, sum(COALESCE(s.stock_value, (0)::numeric)) AS sum, NULL::numeric AS "numeric" FROM ((((v_sku_stock_current s JOIN product_skus p ON ((p.id = s.sku_id))) JOIN products tp ON (((tp.id = p.product_id) AND (tp.is_traded_product IS TRUE)))) JOIN godowns g ON ((g.id = s.godown_id))) JOIN regions r ON ((r.id = g.region_id))) WHERE ( SELECT (app_private.ei_origin_read(VARIADIC ARRAY['module:stock-checker'::text]) AND (app_private.ei_origin_read(VARIADIC ARRAY['module:fill-planner'::text]) OR app_private.ei_reporting_job()))) GROUP BY p.product_id, s.sku_id, r.code, g.code HAVING ((sum(s.qty_units) <> (0)::numeric) OR (sum(COALESCE(s.stock_value, (0)::numeric)) <> (0)::numeric)) UNION ALL SELECT (p.product_id)::integer AS product_id, (f.sku_id)::integer AS sku_id,$a$], ARRAY[$b$(p.id = f.sku_id) AND p.is_active$b$, $b$UNION ALL SELECT (p.product_id)::integer AS product_id, (f.sku_id)::integer AS sku_id,$b$]),
  ('public.v_fill_inputs'::regclass, ARRAY[$a$WHERE ((ps.is_active = true) AND (p.is_traded_product IS NOT TRUE))$a$], ARRAY[$b$WHERE (ps.is_active = true)$b$]),
  ('public.v_fill_inputs_monthly'::regclass, ARRAY[$a$WHERE ((ps.is_active = true) AND (p.is_traded_product IS NOT TRUE))$a$], ARRAY[$b$WHERE (ps.is_active = true)$b$])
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

DO $fn$
DECLARE d text := pg_get_functiondef('app_private.fill_result(bigint,numeric,jsonb,jsonb)'::regprocedure); a text[] := ARRAY[$a$FROM public.products WHERE id=p_product_id AND status='Active' AND is_traded_product IS NOT TRUE;$a$]; b text[] := ARRAY[$b$FROM public.products WHERE id=p_product_id AND status='Active';$b$]; i int; n int;
BEGIN
 FOR i IN 1 .. array_length(a, 1) LOOP
  n := (length(d) - length(replace(d, a[i], ''))) / length(a[i]);
  IF n <> 1 THEN RAISE EXCEPTION 'app_private.fill_result(bigint,numeric,jsonb,jsonb) anchor % occurs % times (expected 1)', i, n; END IF;
  d := replace(d, a[i], b[i]);
 END LOOP;
 EXECUTE d;
END $fn$;
DO $fn$
DECLARE d text := pg_get_functiondef('app_private.ei_fg_scope(text,text,text)'::regprocedure); a text[] := ARRAY[$a$FROM public.product_skus k JOIN public.products tp ON tp.id=k.product_id CROSS JOIN g CROSS JOIN evidence e$a$, $a$WHERE (k.is_active OR (tp.is_traded_product IS TRUE AND EXISTS (SELECT 1 FROM public.v_sku_stock_current h WHERE h.sku_id=k.id AND (h.qty_units<>0 OR COALESCE(h.stock_value,0)<>0)))) AND (SELECT app_private.ei_read_lens('finished-goods'))$a$]; b text[] := ARRAY[$b$FROM public.product_skus k CROSS JOIN g CROSS JOIN evidence e$b$, $b$WHERE k.is_active AND (SELECT app_private.ei_read_lens('finished-goods'))$b$]; i int; n int;
BEGIN
 FOR i IN 1 .. array_length(a, 1) LOOP
  n := (length(d) - length(replace(d, a[i], ''))) / length(a[i]);
  IF n <> 1 THEN RAISE EXCEPTION 'app_private.ei_fg_scope(text,text,text) anchor % occurs % times (expected 1)', i, n; END IF;
  d := replace(d, a[i], b[i]);
 END LOOP;
 EXECUTE d;
END $fn$;
DO $fn$
DECLARE d text := pg_get_functiondef('app_private.ei_fg_stock_evidence()'::regprocedure); a text[] := ARRAY[$a$'inactive_value',(SELECT sum(s.stock_value) FROM snap s JOIN public.product_skus k ON k.id=s.sku_id JOIN public.products tp ON tp.id=k.product_id WHERE NOT k.is_active AND tp.is_traded_product IS NOT TRUE),$a$, $a$'inactive_rows',(SELECT count(*) FROM snap s JOIN public.product_skus k ON k.id=s.sku_id JOIN public.products tp ON tp.id=k.product_id WHERE NOT k.is_active AND tp.is_traded_product IS NOT TRUE), 'traded_value',(SELECT sum(s.stock_value) FROM snap s JOIN public.product_skus k ON k.id=s.sku_id JOIN public.products tp ON tp.id=k.product_id WHERE tp.is_traded_product IS TRUE), 'traded_rows',(SELECT count(*) FROM snap s JOIN public.product_skus k ON k.id=s.sku_id JOIN public.products tp ON tp.id=k.product_id WHERE tp.is_traded_product IS TRUE)$a$]; b text[] := ARRAY[$b$'inactive_value',(SELECT sum(s.stock_value) FROM snap s JOIN public.product_skus k ON k.id=s.sku_id WHERE NOT k.is_active),$b$, $b$'inactive_rows',(SELECT count(*) FROM snap s JOIN public.product_skus k ON k.id=s.sku_id WHERE NOT k.is_active)$b$]; i int; n int;
BEGIN
 FOR i IN 1 .. array_length(a, 1) LOOP
  n := (length(d) - length(replace(d, a[i], ''))) / length(a[i]);
  IF n <> 1 THEN RAISE EXCEPTION 'app_private.ei_fg_stock_evidence() anchor % occurs % times (expected 1)', i, n; END IF;
  d := replace(d, a[i], b[i]);
 END LOOP;
 EXECUTE d;
END $fn$;
DO $fn$
DECLARE d text := pg_get_functiondef('public.get_mis_finished_goods_scope_analytics(text,text,text)'::regprocedure); a text[] := ARRAY[$a$WITH s AS MATERIALIZED (SELECT f.*, (tp.is_traded_product IS TRUE) AS is_traded FROM app_private.ei_fg_scope(p_mos_filter, p_search, p_location) f JOIN public.products tp ON tp.id=f.product_id)$a$, $a$'missing_forecast_cells', count(*) FILTER(WHERE forecast_ik IS NULL AND NOT is_traded)+count(*) FILTER(WHERE forecast_kkd IS NULL AND NOT is_traded)+count(*) FILTER(WHERE forecast_ok IS NULL AND NOT is_traded),$a$, $a$'skus_with_stock', count(*) FILTER (WHERE stock_overall > 0), 'skus_traded', count(*) FILTER (WHERE is_traded), 'stock_value_by_origin', jsonb_build_object('manufactured', CASE WHEN count(stock_value_overall) FILTER (WHERE NOT is_traded) = count(*) FILTER (WHERE NOT is_traded) THEN COALESCE(sum(stock_value_overall) FILTER (WHERE NOT is_traded), 0) END, 'traded', CASE WHEN count(stock_value_overall) FILTER (WHERE is_traded) = count(*) FILTER (WHERE is_traded) THEN COALESCE(sum(stock_value_overall) FILTER (WHERE is_traded), 0) END),$a$, $a$Held traded stock is included and reported separately; other-unit and inactive manufactured stock are outside active coverage.$a$]; b text[] := ARRAY[$b$WITH s AS MATERIALIZED (SELECT * FROM app_private.ei_fg_scope(p_mos_filter, p_search, p_location))$b$, $b$'missing_forecast_cells', count(*) FILTER(WHERE forecast_ik IS NULL)+count(*) FILTER(WHERE forecast_kkd IS NULL)+count(*) FILTER(WHERE forecast_ok IS NULL),$b$, $b$'skus_with_stock', count(*) FILTER (WHERE stock_overall > 0),$b$, $b$Other-unit and inactive stock are outside active coverage.$b$]; i int; n int;
BEGIN
 FOR i IN 1 .. array_length(a, 1) LOOP
  n := (length(d) - length(replace(d, a[i], ''))) / length(a[i]);
  IF n <> 1 THEN RAISE EXCEPTION 'public.get_mis_finished_goods_scope_analytics(text,text,text) anchor % occurs % times (expected 1)', i, n; END IF;
  d := replace(d, a[i], b[i]);
 END LOOP;
 EXECUTE d;
END $fn$;

CREATE OR REPLACE VIEW public.v_mis_fg_inventory_position AS
 SELECT fg_stock_units_ik,
    fg_stock_units_kkd,
    fg_stock_units_ok,
    fg_stock_units_overall,
    fg_inventory_value_ik,
    fg_inventory_value_kkd,
    fg_inventory_value_ok,
    fg_inventory_value_overall,
    fg_items_below_1_month_cover,
    fg_items_1_to_3_month_cover,
    fg_items_above_6_month_cover,
    fg_sku_count,
    fg_inventory_value_overall_note,
    fg_months_of_stock_cover_note,
    fg_stock_units_note
   FROM ( WITH base AS (
                 SELECT COALESCE(v_stock_checker.stock_ik, 0::numeric) AS stock_ik,
                    COALESCE(v_stock_checker.stock_kkd, 0::numeric) AS stock_kkd,
                    COALESCE(v_stock_checker.stock_ok, 0::numeric) AS stock_ok,
                    COALESCE(v_stock_checker.stock_value_ik, 0::numeric) AS stock_value_ik,
                    COALESCE(v_stock_checker.stock_value_kkd, 0::numeric) AS stock_value_kkd,
                    COALESCE(v_stock_checker.stock_value_ok, 0::numeric) AS stock_value_ok,
                    COALESCE(v_stock_checker.stock_value_overall, 0::numeric) AS stock_value_overall,
                    v_stock_checker.mos_overall
                   FROM v_stock_checker
                ), summary AS (
                 SELECT sum(base.stock_ik) AS fg_stock_units_ik,
                    sum(base.stock_kkd) AS fg_stock_units_kkd,
                    sum(base.stock_ok) AS fg_stock_units_ok,
                    sum(base.stock_ik + base.stock_kkd + base.stock_ok) AS fg_stock_units_overall,
                    sum(base.stock_value_ik) AS fg_inventory_value_ik,
                    sum(base.stock_value_kkd) AS fg_inventory_value_kkd,
                    sum(base.stock_value_ok) AS fg_inventory_value_ok,
                    sum(base.stock_value_overall) AS fg_inventory_value_overall,
                    count(*) FILTER (WHERE base.mos_overall IS NOT NULL AND base.mos_overall < 1::numeric) AS fg_items_below_1_month_cover,
                    count(*) FILTER (WHERE base.mos_overall IS NOT NULL AND base.mos_overall >= 1::numeric AND base.mos_overall <= 3::numeric) AS fg_items_1_to_3_month_cover,
                    count(*) FILTER (WHERE base.mos_overall IS NOT NULL AND base.mos_overall > 6::numeric) AS fg_items_above_6_month_cover,
                    count(*) AS fg_sku_count
                   FROM base
                )
         SELECT round(COALESCE(summary.fg_stock_units_ik, 0::numeric), 2) AS fg_stock_units_ik,
            round(COALESCE(summary.fg_stock_units_kkd, 0::numeric), 2) AS fg_stock_units_kkd,
            round(COALESCE(summary.fg_stock_units_ok, 0::numeric), 2) AS fg_stock_units_ok,
            round(COALESCE(summary.fg_stock_units_overall, 0::numeric), 2) AS fg_stock_units_overall,
            round(COALESCE(summary.fg_inventory_value_ik, 0::numeric), 2) AS fg_inventory_value_ik,
            round(COALESCE(summary.fg_inventory_value_kkd, 0::numeric), 2) AS fg_inventory_value_kkd,
            round(COALESCE(summary.fg_inventory_value_ok, 0::numeric), 2) AS fg_inventory_value_ok,
            round(COALESCE(summary.fg_inventory_value_overall, 0::numeric), 2) AS fg_inventory_value_overall,
            COALESCE(summary.fg_items_below_1_month_cover, 0::bigint) AS fg_items_below_1_month_cover,
            COALESCE(summary.fg_items_1_to_3_month_cover, 0::bigint) AS fg_items_1_to_3_month_cover,
            COALESCE(summary.fg_items_above_6_month_cover, 0::bigint) AS fg_items_above_6_month_cover,
            COALESCE(summary.fg_sku_count, 0::bigint) AS fg_sku_count,
            'Finished Goods Inventory Value = Sum of stock_value_overall from v_stock_checker.'::text AS fg_inventory_value_overall_note,
            'Finished Goods Months of Stock Cover = Current finished goods stock divided by monthly forecasted sales. Items below 1 month cover may require production attention.'::text AS fg_months_of_stock_cover_note,
            'Finished Goods units include available stock from Inside Kerala, Kozhikode Depot, and Outside Kerala godowns as available in v_stock_checker.'::text AS fg_stock_units_note
           FROM summary) ei_row
  WHERE ( SELECT app_private.ei_read_lens('finished-goods'::text) AS ei_can_read_executive)
;
CREATE OR REPLACE VIEW public.v_mis_finished_goods_tab_summary AS
 SELECT report_date,
    sku_count,
    stock_units_ik,
    stock_units_kkd,
    stock_units_ok,
    stock_units_overall,
    stock_value_ik,
    stock_value_kkd,
    stock_value_ok,
    stock_value_overall,
    zero_stock_sku_count,
    below_1_month_cover_count,
    one_to_three_month_cover_count,
    above_6_month_cover_count,
    same_ik_ok_mrp_sku_count,
    finished_goods_scope_note
   FROM ( SELECT CURRENT_DATE AS report_date,
            count(*) AS sku_count,
            sum(v_stock_checker.stock_ik) AS stock_units_ik,
            sum(v_stock_checker.stock_kkd) AS stock_units_kkd,
            sum(v_stock_checker.stock_ok) AS stock_units_ok,
            sum(COALESCE(v_stock_checker.stock_ik, 0::numeric) + COALESCE(v_stock_checker.stock_kkd, 0::numeric) + COALESCE(v_stock_checker.stock_ok, 0::numeric)) AS stock_units_overall,
            sum(v_stock_checker.stock_value_ik) AS stock_value_ik,
            sum(v_stock_checker.stock_value_kkd) AS stock_value_kkd,
            sum(v_stock_checker.stock_value_ok) AS stock_value_ok,
            sum(v_stock_checker.stock_value_overall) AS stock_value_overall,
            count(*) FILTER (WHERE (COALESCE(v_stock_checker.stock_ik, 0::numeric) + COALESCE(v_stock_checker.stock_kkd, 0::numeric) + COALESCE(v_stock_checker.stock_ok, 0::numeric)) = 0::numeric) AS zero_stock_sku_count,
            count(*) FILTER (WHERE (COALESCE(v_stock_checker.stock_ik, 0::numeric) + COALESCE(v_stock_checker.stock_kkd, 0::numeric) + COALESCE(v_stock_checker.stock_ok, 0::numeric)) > 0::numeric AND v_stock_checker.mos_overall < 1::numeric) AS below_1_month_cover_count,
            count(*) FILTER (WHERE (COALESCE(v_stock_checker.stock_ik, 0::numeric) + COALESCE(v_stock_checker.stock_kkd, 0::numeric)) > 0::numeric AND v_stock_checker.mos_overall >= 1::numeric AND v_stock_checker.mos_overall <= 3::numeric) AS one_to_three_month_cover_count,
            count(*) FILTER (WHERE (COALESCE(v_stock_checker.stock_ik, 0::numeric) + COALESCE(v_stock_checker.stock_kkd, 0::numeric) + COALESCE(v_stock_checker.stock_ok, 0::numeric)) > 0::numeric AND v_stock_checker.mos_overall > 6::numeric) AS above_6_month_cover_count,
            count(*) FILTER (WHERE v_stock_checker.shade_flag IS TRUE) AS same_ik_ok_mrp_sku_count,
            'Finished Goods tab covers SKU-level stock, value, forecast, and Months of Stock cover. Filter logic: Zero Stock = no stock in any FG location; Below 1 Month = non-zero stock with MOS below 1; 1 to 3 Months = MOS from 1 to 3; Above 6 Months = MOS above 6; Normal = non-zero stock outside these alert buckets; Same IK/OK MRP = SKUs where Inside Kerala and Outside Kerala MRP are equal. Manufacturing inventory is handled separately.'::text AS finished_goods_scope_note
           FROM v_stock_checker) ei_row
  WHERE ( SELECT app_private.ei_read_lens('finished-goods'::text) AS ei_can_read_executive)
;

-- BEGIN PREIMAGE VERIFY
DO $verify$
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
  IF r.have IS DISTINCT FROM r.want THEN RAISE EXCEPTION 'ROLLBACK_VERIFY: % is not the reviewed pre-image (have %, want %)', r.obj, r.have, r.want; END IF;
 END LOOP;
END $verify$;
-- END PREIMAGE VERIFY
COMMIT;
