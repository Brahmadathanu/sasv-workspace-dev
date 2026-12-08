-- Regression fixtures for candidate_migration.sql. Run on a SCRATCH database after test_stub_schema.sql + candidate_migration.sql
-- (or, for the data-independent checks only, inside a rolled-back transaction on a staging copy). Raises on the first failed assertion.
-- Never run the INSERTs against production: they target the _stub_* tables, which do not exist there.
INSERT INTO public._stub_inv VALUES
 ('rm','RM',1,'RM-1','Alpha root', 10, 100, 'kg','Raw Material',1,'Herbs',11,'Dry',111,'Roots'),
 ('rm','RM',2,'RM-2','Beta leaf',   0, NULL,'kg','Raw Material',1,'Herbs',11,'Dry',112,'Leaves'),   -- zero quantity, no rate: valid zero
 ('rm','RM',3,'RM-3','Gamma resin', 5, NULL,'kg','Raw Material',1,'Herbs',12,'Powders',121,'Fine'),  -- stock without rate: value unavailable
 ('rm','RM',4,'RM-4','Delta oil', -2, 50,  'l', 'Raw Material',2,'Oils',21,'Base',211,'Sesame'),      -- negative: signed value
 ('rm','RM',5,'RM-5','Epsilon',  NULL,20,  'kg','Raw Material',2,'Oils',21,'Base',212,'Coconut'),     -- missing quantity
 ('plm','PM',6,'PM-6','Bottle 100',100,2,   'nos','Packing Material',4,'Containers',41,'Bottles',411,'Glass'),
 ('plm','PM',7,'PM-7','Bottle 200',100,3,   'nos','Packing Material',4,'Containers',41,'Bottles',412,'PET'),
 ('plm','PM',7,'PM-7','Bottle 200 dup',1,3, 'nos','Packing Material',4,'Containers',41,'Bottles',412,'PET'), -- duplicate identity
 ('fuel',NULL,8,'X-8','Mystery',    4, 10,  'nos',NULL,NULL,NULL,NULL,NULL,NULL,NULL);             -- unclassified
INSERT INTO public._stub_fg(item,sku_id,product_id,pack_size,uom,stock_ik,stock_kkd,stock_ok,forecast_ik,forecast_kkd,forecast_ok,mos_overall,stock_value_ik,stock_value_kkd,stock_value_ok,stock_value_overall,category_name) VALUES
 ('Zero SKU',   1,1,100,'ml', 0,0,0,   10,0,0,  0,    0,0,0,0,'Oils'),
 ('Below 1',    2,1,100,'ml', 5,0,0,   10,0,0,  0.99, 50,0,0,50,'Oils'),
 ('Exactly 1',  3,1,100,'ml', 10,0,0,  10,0,0,  1,    100,0,0,100,'Oils'),
 ('Exactly 3',  4,1,100,'ml', 30,0,0,  10,0,0,  3,    300,0,0,300,'Oils'),
 ('Just over 3',5,1,100,'ml', 31,0,0,  10,0,0,  3.01, 310,0,0,310,'Oils'),
 ('Exactly 6',  6,1,100,'ml', 60,0,0,  10,0,0,  6,    600,0,0,600,'Oils'),
 ('Over 6',     7,1,100,'ml', 61,0,0,  10,0,0,  6.01, 610,0,0,610,'Oils'),
 ('No cover',   8,1,100,'ml', 7,0,0,   NULL,0,0,NULL, 70,0,0,70,'Oils'),
 ('Negative',   9,1,100,'ml', -4,0,0,  10,0,0,  NULL, -40,0,0,-40,'Oils'),
 ('KKD only',  10,1,100,'ml', 0,20,0,  0,10,0,   2,    0,200,0,200,'Oils');

DO $$
DECLARE r jsonb; n bigint; t bigint; v numeric; e text; s text;
BEGIN
  -- 1. installed call shape still works (4 positional arguments)
  SELECT count(*) INTO n FROM public.get_mis_inventory_item_page('all','',25,0); IF n <> 9 THEN RAISE EXCEPTION 'installed call shape: % rows', n; END IF;
  SELECT count(*) INTO n FROM public.get_mis_finished_goods_sku_page('all','',25,0); IF n <> 10 THEN RAISE EXCEPTION 'installed FG call shape: % rows', n; END IF;

  -- 2. page total equals analytics rows for the same scope, for every exception filter
  FOREACH e IN ARRAY ARRAY['all','negative_quantity','zero_quantity','missing_quantity','no_usable_rate','unclassified','duplicate_identity','missing_identity'] LOOP
    SELECT max(total_rows) INTO t FROM public.get_mis_inventory_item_page('all','',100,0,'value_desc',e);
    r := public.get_mis_inventory_scope_analytics('all','',e);
    IF coalesce(t,0) <> (r->'scope'->>'rows')::bigint THEN RAISE EXCEPTION 'scope mismatch for %: page % vs analytics %', e, t, r->'scope'->>'rows'; END IF;
  END LOOP;

  -- 3. valuation honesty
  r := public.get_mis_inventory_scope_analytics();
  IF (r->'scope'->>'zero_quantity')::int <> 1 OR (r->'scope'->>'negative_quantity')::int <> 1 OR (r->'scope'->>'missing_quantity')::int <> 1 THEN RAISE EXCEPTION 'flag counts %', r->'scope'; END IF;
  IF (r->'scope'->>'no_usable_rate')::int <> 1 THEN RAISE EXCEPTION 'no_usable_rate must count only stock held without a usable rate (zero quantity is not a gap): %', r->'scope'; END IF;
  IF (r->'scope'->>'unclassified')::int <> 1 OR (r->'scope'->>'duplicate_identity_rows')::int <> 2 THEN RAISE EXCEPTION 'classification/duplicate counts %', r->'scope'; END IF;
  SELECT stock_value INTO v FROM public.get_mis_inventory_item_page('all','Beta',25,0); IF v IS DISTINCT FROM 0 THEN RAISE EXCEPTION 'zero quantity must be a valid zero value, got %', v; END IF;
  SELECT stock_value INTO v FROM public.get_mis_inventory_item_page('all','Gamma',25,0); IF v IS NOT NULL THEN RAISE EXCEPTION 'no usable rate must be unavailable, got %', v; END IF;
  SELECT stock_value INTO v FROM public.get_mis_inventory_item_page('all','Delta',25,0); IF v <> -100 THEN RAISE EXCEPTION 'negative stock is signed, got %', v; END IF;
  IF (r->'scope'->>'known_value')::numeric <> 1443 THEN RAISE EXCEPTION 'known value % (expected 1000 - 100 + 200 + 300 + 3 + 40)', r->'scope'->>'known_value'; END IF;
  IF (r->'scope'->>'valued_rows')::int <> 7 THEN RAISE EXCEPTION 'valued rows %', r->'scope'->>'valued_rows'; END IF;

  -- 4. category rows come from the same scope and never silently drop an unclassified row
  IF (SELECT sum((c->>'rows')::int) FROM jsonb_array_elements(r->'by_category') c) <> 8 THEN RAISE EXCEPTION 'category rows (8 classified, 1 unclassified excluded) %', r->'by_category'; END IF;

  -- 5. sort is deterministic and total_rows is the whole filtered scope on every page
  SELECT count(DISTINCT total_rows) INTO n FROM public.get_mis_inventory_item_page('all','',3,3,'value_desc'); IF n <> 1 THEN RAISE EXCEPTION 'total_rows must be constant across a page'; END IF;
  IF (SELECT item_name FROM public.get_mis_inventory_item_page('all','',1,0,'value_desc')) <> 'Alpha root' THEN RAISE EXCEPTION 'value_desc first row'; END IF;

  -- 6. export is the complete filtered scope or a refusal, never a truncation
  SELECT count(*), max(export_scope) INTO n, s FROM public.get_mis_inventory_item_page('all','',25,0,'value_desc','all',NULL,NULL,NULL,true);
  IF n <> 9 OR s <> 'ALL_FILTERED' THEN RAISE EXCEPTION 'export rows % scope %', n, s; END IF;
  SELECT max(export_scope) INTO s FROM public.get_mis_inventory_item_page('all','',25,0); IF s <> 'CURRENT_PAGE' THEN RAISE EXCEPTION 'page scope label'; END IF;

  -- 7. invalid arguments are refused, not defaulted
  BEGIN PERFORM * FROM public.get_mis_inventory_item_page('all','',25,0,'bogus'); RAISE EXCEPTION 'bogus sort accepted';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
  BEGIN PERFORM * FROM public.get_mis_inventory_item_page('all','',25,0,'value_desc','bogus'); RAISE EXCEPTION 'bogus exception accepted';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
  BEGIN PERFORM * FROM public.get_mis_finished_goods_sku_page('all','',25,0,'priority','mars'); RAISE EXCEPTION 'bogus location accepted';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;

  -- 8. Finished goods: every SKU in exactly one status; boundaries 1, 3, 6 belong to the lower band; unknown cover is its own status
  r := public.get_mis_finished_goods_scope_analytics();
  IF (SELECT sum((x->>'skus')::int) FROM jsonb_array_elements(r->'statuses') x) <> (r->'scope'->>'skus')::int THEN RAISE EXCEPTION 'statuses must sum to the scope: %', r; END IF;
  FOR e, s IN SELECT * FROM (VALUES ('Zero SKU','ZERO_STOCK'),('Below 1','BELOW_1_MONTH'),('Exactly 1','ONE_TO_THREE_MONTHS'),('Exactly 3','ONE_TO_THREE_MONTHS'),('Just over 3','THREE_TO_SIX_MONTHS'),
      ('Exactly 6','THREE_TO_SIX_MONTHS'),('Over 6','ABOVE_6_MONTHS'),('No cover','COVER_UNAVAILABLE'),('Negative','NEGATIVE_STOCK'),('KKD only','ONE_TO_THREE_MONTHS')) AS q(a, b) LOOP
    IF (SELECT cover_status FROM public.get_mis_finished_goods_sku_page('all', e, 25, 0) WHERE item = e) IS DISTINCT FROM s THEN
      RAISE EXCEPTION 'cover_status of % expected % got %', e, s, (SELECT cover_status FROM public.get_mis_finished_goods_sku_page('all', e, 25, 0) WHERE item = e); END IF;
  END LOOP;
  -- the installed mos_status is kept as installed (NORMAL still holds stock with unknown cover), so installed clients are unchanged
  IF (SELECT mos_status FROM public.get_mis_finished_goods_sku_page('all','No cover',25,0) WHERE item='No cover') <> 'NORMAL' THEN RAISE EXCEPTION 'installed mos_status must be unchanged'; END IF;

  -- 9. FG filters: new status values, location filter, and page total equals analytics scope
  FOREACH e IN ARRAY ARRAY['all','zero_stock','below_1_month','one_to_three_months','three_to_six_months','above_6_months','cover_unavailable','negative_stock','normal'] LOOP
    SELECT coalesce(max(total_rows),0) INTO t FROM public.get_mis_finished_goods_sku_page(e,'',100,0);
    IF t <> (public.get_mis_finished_goods_scope_analytics(e)->'scope'->>'skus')::bigint THEN RAISE EXCEPTION 'FG scope mismatch for %', e; END IF;
  END LOOP;
  SELECT count(*) INTO n FROM public.get_mis_finished_goods_sku_page('all','',25,0,'priority','kkd'); IF n <> 1 THEN RAISE EXCEPTION 'location filter kkd: % rows', n; END IF;
  r := public.get_mis_finished_goods_scope_analytics('all','','all');
  IF (r->'scope'->'stock_value'->>'overall')::numeric <> 50+100+300+310+600+610+70-40+200 THEN RAISE EXCEPTION 'FG stock value %', r->'scope'->'stock_value'; END IF;

  -- 10. no historical or consumption-derived column is exposed
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname LIKE 'get_mis_%scope_analytics' AND pg_get_functiondef(p.oid) ~* '(consumption|turnover|ageing|ledger|movement)') THEN
    RAISE EXCEPTION 'analytics must not read movement or consumption'; END IF;
END $$;

-- 11. authorisation: anon has no execute; denial is an empty page and a 42501 on analytics (never a silent zero)
DO $$
BEGIN
  IF has_function_privilege('anon','public.get_mis_inventory_scope_analytics(text,text,text,bigint,bigint,bigint)','EXECUTE') THEN RAISE EXCEPTION 'anon may execute inventory analytics'; END IF;
  IF has_function_privilege('anon','public.get_mis_finished_goods_scope_analytics(text,text,text)','EXECUTE') THEN RAISE EXCEPTION 'anon may execute fg analytics'; END IF;
  IF has_function_privilege('anon','public.get_mis_inventory_item_page(text,text,integer,integer,text,text,bigint,bigint,bigint,boolean)','EXECUTE') THEN RAISE EXCEPTION 'anon may execute inventory page'; END IF;
  IF NOT has_function_privilege('authenticated','public.get_mis_finished_goods_sku_page(text,text,integer,integer,text,text,boolean)','EXECUTE') THEN RAISE EXCEPTION 'authenticated cannot execute fg page'; END IF;
  PERFORM set_config('app.deny','on',false);
  IF (SELECT count(*) FROM public.get_mis_inventory_item_page()) <> 0 OR (SELECT count(*) FROM public.get_mis_finished_goods_sku_page()) <> 0 THEN RAISE EXCEPTION 'denied lens returned rows'; END IF;
  BEGIN PERFORM public.get_mis_inventory_scope_analytics(); RAISE EXCEPTION 'denied analytics returned';
  EXCEPTION WHEN SQLSTATE '42501' THEN NULL; END;
  BEGIN PERFORM public.get_mis_finished_goods_scope_analytics(); RAISE EXCEPTION 'denied fg analytics returned';
  EXCEPTION WHEN SQLSTATE '42501' THEN NULL; END;
  PERFORM set_config('app.deny','off',false);
END $$;
SELECT 'ALL R8 CANDIDATE REGRESSION ASSERTIONS PASSED' AS result;
