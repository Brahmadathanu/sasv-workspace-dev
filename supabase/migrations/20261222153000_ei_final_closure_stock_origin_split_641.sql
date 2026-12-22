-- EI final closure #641 - Stock Checker / Fill Planner origin split correction (candidate; NOT applied).
-- Forward migration on top of 20261222110046_ei_final_closure_traded_products_641.sql (never edited).
-- Defect: v_stock_checker serves its stock rows by *origin*: users holding module:fill-planner (or reporting jobs) read v_fill_inputs (active SKUs
--   only), everyone else reads the direct snapshot branch. The traded-stock widening of migration 20261222110046 lives only in the direct branch,
--   so a user holding BOTH module:stock-checker and module:fill-planner (e.g. the owner) saw no held traded stock.
-- Contract after this migration (one canonical source, no new tables, no data writes, no refresh work):
--   * Stock Checker: every module:stock-checker holder sees held traded stock (inactive SKUs included), whatever other modules they hold.
--     New branch of v_stock_checker = traded SKUs only, read from the same v_sku_stock_current, gated on module:stock-checker AND (fill-planner OR job),
--     i.e. exactly the audience the direct branch does not serve -> branches stay disjoint, no duplicate rows, no valuation inflation.
--   * Fill Planner: traded products never enter fill/manufacturing inputs, even if a traded SKU is later activated:
--     v_fill_inputs and v_fill_inputs_monthly (source of v_demand_products/v_supply_candidates/coverage views) exclude traded products;
--     app_private.fill_result (calc_fill_plan) refuses a traded product exactly as it refuses an unknown product; the forecast branch of v_stock_checker
--     implies no demand for traded SKUs.
--   * Executive MIS finished-goods views read v_stock_checker; they stay manufactured-only (results identical for every viewer, unchanged values).
--   * Unchanged: stock_checker_query, all ACLs/owners (CREATE OR REPLACE keeps them; reloptions are carried forward explicitly), the guard triggers,
--     activation helper, manufactured/sample behaviour, signatures and column lists (PostgREST schema cache unaffected).
-- Objects changed (6): public.v_stock_checker, public.v_fill_inputs, public.v_fill_inputs_monthly, public.v_mis_fg_inventory_position,
--   public.v_mis_finished_goods_tab_summary, app_private.fill_result(bigint,numeric,jsonb,jsonb).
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
  ('app_private.fill_result', md5(pg_get_functiondef('app_private.fill_result(bigint,numeric,jsonb,jsonb)'::regprocedure)), 'd7be87a050c9c60dfba0689b152bb996'),
  ('public.stock_checker_query', md5(pg_get_functiondef('public.stock_checker_query(jsonb,integer,integer,text,text)'::regprocedure)), 'f69009a11ac4f1633bf03f6aba1222d2')
 ) t(obj, have, want) LOOP
  IF r.have IS DISTINCT FROM r.want THEN RAISE EXCEPTION 'PREIMAGE: % is not the reviewed pre-image (have %, want %)', r.obj, r.have, r.want; END IF;
 END LOOP;
END $guard$;
-- END PREIMAGE GUARD

SELECT set_config('ei.scq_md5_before', md5(pg_get_functiondef('public.stock_checker_query(jsonb,integer,integer,text,text)'::regprocedure)), true);

-- 1. views (single canonical text transformation per view; reloptions carried forward)
DO $patch$
DECLARE r record; d text; opts text; i int; n int;
BEGIN
 FOR r IN SELECT * FROM (VALUES
  ('public.v_stock_checker'::regclass, ARRAY[$a$UNION ALL SELECT (p.product_id)::integer AS product_id, (f.sku_id)::integer AS sku_id,$a$, $a$(p.id = f.sku_id) AND p.is_active$a$], ARRAY[$b$UNION ALL SELECT (p.product_id)::integer AS product_id, s.sku_id, r.code, g.code, sum(s.qty_units) AS sum, sum(COALESCE(s.stock_value, (0)::numeric)) AS sum, NULL::numeric AS "numeric" FROM (((v_sku_stock_current s JOIN product_skus p ON ((p.id = s.sku_id))) JOIN products tp ON (((tp.id = p.product_id) AND (tp.is_traded_product IS TRUE)))) JOIN godowns g ON ((g.id = s.godown_id))) JOIN regions r ON ((r.id = g.region_id)) WHERE ( SELECT (app_private.ei_origin_read(VARIADIC ARRAY['module:stock-checker'::text]) AND (app_private.ei_origin_read(VARIADIC ARRAY['module:fill-planner'::text]) OR app_private.ei_reporting_job()))) GROUP BY p.product_id, s.sku_id, r.code, g.code HAVING ((sum(s.qty_units) <> (0)::numeric) OR (sum(COALESCE(s.stock_value, (0)::numeric)) <> (0)::numeric)) UNION ALL SELECT (p.product_id)::integer AS product_id, (f.sku_id)::integer AS sku_id,$b$, $b$(p.id = f.sku_id) AND p.is_active AND (NOT EXISTS ( SELECT 1 FROM products tp WHERE ((tp.id = p.product_id) AND (tp.is_traded_product IS TRUE))))$b$]),
  ('public.v_fill_inputs'::regclass, ARRAY[$a$WHERE (ps.is_active = true)$a$], ARRAY[$b$WHERE ((ps.is_active = true) AND (p.is_traded_product IS NOT TRUE))$b$]),
  ('public.v_fill_inputs_monthly'::regclass, ARRAY[$a$WHERE (ps.is_active = true)$a$], ARRAY[$b$WHERE ((ps.is_active = true) AND (p.is_traded_product IS NOT TRUE))$b$]),
  ('public.v_mis_fg_inventory_position'::regclass, ARRAY[$a$FROM v_stock_checker ), summary AS ($a$], ARRAY[$b$FROM v_stock_checker WHERE (NOT EXISTS ( SELECT 1 FROM products tp WHERE ((tp.id = v_stock_checker.product_id) AND (tp.is_traded_product IS TRUE)))) ), summary AS ($b$]),
  ('public.v_mis_finished_goods_tab_summary'::regclass, ARRAY[$a$FROM v_stock_checker) ei_row$a$], ARRAY[$b$FROM v_stock_checker WHERE (NOT EXISTS ( SELECT 1 FROM products tp WHERE ((tp.id = v_stock_checker.product_id) AND (tp.is_traded_product IS TRUE))))) ei_row$b$])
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

-- 2. Fill Planner server refusal of traded products
DO $fr$
DECLARE d text := pg_get_functiondef('app_private.fill_result(bigint,numeric,jsonb,jsonb)'::regprocedure); a text := $a$FROM public.products WHERE id=p_product_id AND status='Active';$a$; b text := $b$FROM public.products WHERE id=p_product_id AND status='Active' AND is_traded_product IS NOT TRUE;$b$; n int;
BEGIN
 n := (length(d) - length(replace(d, a, ''))) / length(a);
 IF n <> 1 THEN RAISE EXCEPTION 'fill_result anchor occurs % times (expected 1)', n; END IF;
 EXECUTE replace(d, a, b);
END $fr$;

-- 3. post-conditions (fail closed: nothing is published unless the contract holds)
DO $post$
DECLARE vsc text := regexp_replace(pg_get_viewdef('public.v_stock_checker'::regclass), '\s+', ' ', 'g');
BEGIN
 IF position('JOIN products tp ON (((tp.id = p.product_id) AND (tp.is_traded_product IS TRUE)))' IN vsc) = 0 THEN RAISE EXCEPTION 'traded branch missing in v_stock_checker'; END IF;
 IF (SELECT reloptions::text FROM pg_class WHERE oid='public.v_fill_inputs'::regclass) IS DISTINCT FROM '{security_barrier=true,security_invoker=t}' THEN RAISE EXCEPTION 'v_fill_inputs reloptions changed'; END IF;
 IF (SELECT reloptions::text FROM pg_class WHERE oid='public.v_fill_inputs_monthly'::regclass) IS DISTINCT FROM '{security_invoker=true}' THEN RAISE EXCEPTION 'v_fill_inputs_monthly reloptions changed'; END IF;
 IF EXISTS (SELECT 1 FROM pg_class WHERE oid IN ('public.v_stock_checker'::regclass,'public.v_mis_fg_inventory_position'::regclass,'public.v_mis_finished_goods_tab_summary'::regclass) AND reloptions IS NOT NULL) THEN RAISE EXCEPTION 'unexpected reloptions'; END IF;
 IF md5(pg_get_functiondef('public.stock_checker_query(jsonb,integer,integer,text,text)'::regprocedure)) IS DISTINCT FROM current_setting('ei.scq_md5_before', true) THEN RAISE EXCEPTION 'stock_checker_query changed'; END IF;
END $post$;
