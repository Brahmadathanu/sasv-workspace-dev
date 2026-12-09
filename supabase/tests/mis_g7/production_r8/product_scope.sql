
GRANT SELECT ON baseline TO authenticated;
SET ROLE authenticated;
DO $$
DECLARE mode text; prev jsonb; actual jsonb; filtered jsonb; a jsonb; b jsonb; lookup jsonb; k text;
BEGIN
 FOR mode,prev IN SELECT x.mode,x.result FROM baseline x LOOP
  actual:=CASE WHEN mode='pipeline' THEN public.ei_production_performance(mode,p_export=>true) ELSE public.ei_production_performance(mode,'2026-11-01','2026-11-10',p_export=>true) END;
  PERFORM pg_temp.check_test((actual-'search'-'filters'-'rows'-'tally_transfer')=(prev-'rows'-'tally_transfer'),'unchanged envelope '||mode);
  PERFORM pg_temp.check_test((SELECT coalesce(jsonb_agg(x - ARRAY['product_name','category_id','category_name','sub_category_id','sub_category_name','group_id','group_name','sub_group_id','sub_group_name','sku_pack_size','sku_pack_uom','sku_name'] ORDER BY ord),'[]') FROM jsonb_array_elements(actual->'rows') WITH ORDINALITY t(x,ord))=(SELECT coalesce(jsonb_agg(x-'product_name' ORDER BY ord),'[]') FROM jsonb_array_elements(prev->'rows') WITH ORDINALITY t(x,ord)),'measurement parity '||mode);
  filtered:=CASE WHEN mode='pipeline' THEN public.ei_production_performance(mode,p_export=>true,p_search=>'fIr',p_filters=>'{"category_id":1,"sub_group_id":1}') ELSE public.ei_production_performance(mode,'2026-11-01','2026-11-10',p_export=>true,p_search=>'fIr',p_filters=>'{"category_id":1,"sub_group_id":1}') END;
  PERFORM pg_temp.check_test(NOT EXISTS(SELECT FROM jsonb_array_elements(filtered->'rows') x WHERE x->>'product_id' IS DISTINCT FROM '1' OR x->>'product_name' IS DISTINCT FROM 'First'),'combined filter identity '||mode);
  IF mode='summary' THEN
   PERFORM pg_temp.check_test((filtered#>>'{receipt_quantities,0,recorded_qty}')::numeric=40 AND jsonb_array_length(filtered->'receipt_quantities')=1,'scope before summary');
   PERFORM pg_temp.check_test(filtered#>>'{tally_transfer,book_amount}' IS NULL AND filtered#>>'{tally_transfer,scope_reason}'='ALL_PRODUCT_BOOK_SNAPSHOT_NOT_ATTRIBUTABLE','scoped book withheld');
   PERFORM pg_temp.check_test((actual->'tally_transfer')-'scope_reason'=(prev->'tally_transfer'),'unfiltered book parity');
  ELSE
   a:=CASE WHEN mode='pipeline' THEN public.ei_production_performance(mode,p_limit=>1,p_search=>'fir',p_filters=>'{"category_id":1}') ELSE public.ei_production_performance(mode,'2026-11-01','2026-11-10',p_limit=>1,p_search=>'fir',p_filters=>'{"category_id":1}') END;
   b:=CASE WHEN mode='pipeline' THEN public.ei_production_performance(mode,p_limit=>200,p_offset=>1,p_search=>'fir',p_filters=>'{"category_id":1}') ELSE public.ei_production_performance(mode,'2026-11-01','2026-11-10',p_limit=>200,p_offset=>1,p_search=>'fir',p_filters=>'{"category_id":1}') END;
   PERFORM pg_temp.check_test(filtered->'rows'=(a->'rows')||(b->'rows'),'page/export parity '||mode);
  END IF;
 END LOOP;
 lookup:=public.ei_production_product_lookup('second');
 PERFORM pg_temp.check_test(lookup#>>'{rows,0,product_status}'='Inactive','historical inactive lookup');
 lookup:=public.ei_production_product_lookup(p_filters=>'{"category_id":0}');
 PERFORM pg_temp.check_test(lookup#>>'{rows,0,product_name}'='Unclassified','explicit unclassified');
 actual:=public.ei_production_performance('filling-packing','2026-11-01','2026-11-10',p_search=>'first');
 PERFORM pg_temp.check_test(EXISTS(SELECT FROM jsonb_array_elements(actual->'rows') x WHERE x->>'sku_name'='First 100 g'),'canonical SKU label');
 BEGIN PERFORM public.ei_production_performance('summary',p_filters=>'{"invalid":1}'); RAISE EXCEPTION 'expected scope rejection'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.ei_production_product_lookup(p_filters=>'{"category_id":"1"}'); RAISE EXCEPTION 'expected scope rejection'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
END $$;
SET test.capabilities='role:ei-lens-alerts';
DO $$ BEGIN
 BEGIN PERFORM public.ei_production_product_lookup(); RAISE EXCEPTION 'expected denial'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.ei_production_performance('summary',p_search=>'first'); RAISE EXCEPTION 'expected denial'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM * FROM app_private.ei_production_product_catalogue; RAISE EXCEPTION 'expected private denial'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET test.capabilities='role:ei-lens-alerts,role:ei-lens-production';
SELECT pg_temp.check_test(EXISTS(SELECT FROM jsonb_array_elements(public.ei_management_alerts()->'rows') x WHERE x->>'key'='production.evidence_gaps'),'alerts compatible with extended signature');
RESET ROLE;
SET ROLE anon;
DO $$ BEGIN
 BEGIN PERFORM public.ei_production_product_lookup(); RAISE EXCEPTION 'expected anon denial'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
