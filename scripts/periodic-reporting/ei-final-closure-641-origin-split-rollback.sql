-- EI final closure #641 - rollback of 20261222153000_ei_final_closure_stock_origin_split_641.sql (restores the exact pre-image; run BEFORE the
-- rollback of migration 20261222110046). Fixture/harness only strips the PREIMAGE VERIFY block; production runs it unmodified.
-- Idempotent on the reversed patches: refuses (changing nothing) unless every object is in the post-migration shape.
BEGIN;
DO $patch$
DECLARE r record; d text; opts text; i int; n int;
BEGIN
 FOR r IN SELECT * FROM (VALUES
  ('public.v_stock_checker'::regclass, ARRAY[$a$(p.id = f.sku_id) AND p.is_active AND (NOT (EXISTS ( SELECT 1 FROM products tp WHERE ((tp.id = p.product_id) AND (tp.is_traded_product IS TRUE)))))$a$, $a$UNION ALL SELECT (p.product_id)::integer AS product_id, s.sku_id, r.code, g.code, sum(s.qty_units) AS sum, sum(COALESCE(s.stock_value, (0)::numeric)) AS sum, NULL::numeric AS "numeric" FROM ((((v_sku_stock_current s JOIN product_skus p ON ((p.id = s.sku_id))) JOIN products tp ON (((tp.id = p.product_id) AND (tp.is_traded_product IS TRUE)))) JOIN godowns g ON ((g.id = s.godown_id))) JOIN regions r ON ((r.id = g.region_id))) WHERE ( SELECT (app_private.ei_origin_read(VARIADIC ARRAY['module:stock-checker'::text]) AND (app_private.ei_origin_read(VARIADIC ARRAY['module:fill-planner'::text]) OR app_private.ei_reporting_job()))) GROUP BY p.product_id, s.sku_id, r.code, g.code HAVING ((sum(s.qty_units) <> (0)::numeric) OR (sum(COALESCE(s.stock_value, (0)::numeric)) <> (0)::numeric)) UNION ALL SELECT (p.product_id)::integer AS product_id, (f.sku_id)::integer AS sku_id,$a$], ARRAY[$b$(p.id = f.sku_id) AND p.is_active$b$, $b$UNION ALL SELECT (p.product_id)::integer AS product_id, (f.sku_id)::integer AS sku_id,$b$]),
  ('public.v_fill_inputs'::regclass, ARRAY[$a$WHERE ((ps.is_active = true) AND (p.is_traded_product IS NOT TRUE))$a$], ARRAY[$b$WHERE (ps.is_active = true)$b$]),
  ('public.v_fill_inputs_monthly'::regclass, ARRAY[$a$WHERE ((ps.is_active = true) AND (p.is_traded_product IS NOT TRUE))$a$], ARRAY[$b$WHERE (ps.is_active = true)$b$]),
  ('public.v_mis_fg_inventory_position'::regclass, ARRAY[$a$FROM v_stock_checker WHERE (NOT (EXISTS ( SELECT 1 FROM products tp WHERE ((tp.id = v_stock_checker.product_id) AND (tp.is_traded_product IS TRUE))))) ), summary AS ($a$], ARRAY[$b$FROM v_stock_checker ), summary AS ($b$]),
  ('public.v_mis_finished_goods_tab_summary'::regclass, ARRAY[$a$FROM v_stock_checker WHERE (NOT (EXISTS ( SELECT 1 FROM products tp WHERE ((tp.id = v_stock_checker.product_id) AND (tp.is_traded_product IS TRUE)))))) ei_row$a$], ARRAY[$b$FROM v_stock_checker) ei_row$b$])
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

DO $fr$
DECLARE d text := pg_get_functiondef('app_private.fill_result(bigint,numeric,jsonb,jsonb)'::regprocedure); a text := $a$FROM public.products WHERE id=p_product_id AND status='Active' AND is_traded_product IS NOT TRUE;$a$; b text := $b$FROM public.products WHERE id=p_product_id AND status='Active';$b$; n int;
BEGIN
 n := (length(d) - length(replace(d, a, ''))) / length(a);
 IF n <> 1 THEN RAISE EXCEPTION 'fill_result anchor occurs % times (expected 1)', n; END IF;
 EXECUTE replace(d, a, b);
END $fr$;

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
  ('app_private.fill_result', md5(pg_get_functiondef('app_private.fill_result(bigint,numeric,jsonb,jsonb)'::regprocedure)), 'd7be87a050c9c60dfba0689b152bb996'),
  ('public.stock_checker_query', md5(pg_get_functiondef('public.stock_checker_query(jsonb,integer,integer,text,text)'::regprocedure)), 'f69009a11ac4f1633bf03f6aba1222d2')
 ) t(obj, have, want) LOOP
  IF r.have IS DISTINCT FROM r.want THEN RAISE EXCEPTION 'ROLLBACK_VERIFY: % is not the reviewed pre-image (have %, want %)', r.obj, r.have, r.want; END IF;
 END LOOP;
END $verify$;
-- END PREIMAGE VERIFY
COMMIT;
