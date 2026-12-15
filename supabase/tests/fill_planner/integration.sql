BEGIN;
DO $test$
DECLARE a jsonb; b numeric; u jsonb; e jsonb; t record;
BEGIN
  FOREACH b IN ARRAY ARRAY[240,480] LOOP
    a:=public.calc_fill_plan(247,b,'[]'::jsonb,'[]'::jsonb);
    IF jsonb_array_length(a->'rows')<>8
       OR (SELECT count(*) FROM jsonb_array_elements(a->'rows') x WHERE (x->>'sku_id')::int IN (297,299) AND (x->>'auto')::numeric>0)<>4
       OR (SELECT sum(used_base_qty) FROM public.calc_fill_plan(247,b))<>(a->>'used_bulk')::numeric
       OR (SELECT count(*) FROM public.calc_fill_plan(247,b,true,true))<>8
       OR (SELECT qty_required_total FROM public.plm_requirement_for_fill_plan(247,b) WHERE stock_item_name LIKE '450 ML PET%')
          IS DISTINCT FROM (CASE WHEN b=240 THEN 308 ELSE 634 END)
       OR (a->>'used_bulk')::numeric IS DISTINCT FROM (CASE WHEN b=240 THEN 239.967 ELSE 479.934 END)
       THEN RAISE EXCEPTION 'caller mismatch %',b; END IF;
  END LOOP;
  FOREACH e IN ARRAY ARRAY['[295]','[297]','[299]']::jsonb[] LOOP
    a:=public.calc_fill_plan(247,240,'[]'::jsonb,e);
    IF (SELECT count(*) FROM jsonb_array_elements(a->'rows') x WHERE x->'sku_id'=e->0
       AND (x->>'excluded')::boolean AND (x->>'total_units')::numeric=0)<>2
       OR (a->>'auto_bulk')::numeric<=0 THEN RAISE EXCEPTION 'redistribution %',e; END IF;
  END LOOP;
  a:=public.calc_fill_plan(247,240,'[]'::jsonb,'[295,296,297,299]'::jsonb);
  IF a->>'residual_reason'<>'all_excluded' OR (a->>'residual_bulk')::numeric<>240 THEN RAISE EXCEPTION 'all excluded'; END IF;
  u:='[{"sku_id":299,"region_code":"OK","units":1}]';
  a:=public.calc_fill_plan(247,4.55,u,'[]'::jsonb);
  IF a->>'status'<>'urgent_only' OR (a#>>'{rows,7,post_mos}')::numeric<>0 OR (a->>'residual_bulk')::numeric<>0 THEN RAISE EXCEPTION 'urgent only'; END IF;
  a:=public.calc_fill_plan(247,244.55,u,'[]'::jsonb);
  IF a->>'status'<>'mixed' OR (a#>>'{rows,7,total_units}')::numeric<>10 OR (a#>>'{rows,7,post_mos}')::numeric<>1.8
    OR (a->>'auto_bulk')::numeric<>239.967 THEN RAISE EXCEPTION 'mixed'; END IF;
  FOR t IN SELECT * FROM (VALUES
    (0::numeric,u,'[]'::jsonb),(-1,u,'[]'),('NaN',u,'[]'),('Infinity',u,'[]'),(1,u,'[]'),(240,u||u,'[]'),
    (240,u,'[299]'),(240,u,'[295,295]'),(240,u,'[999999]'),(240,u,'[null]'),
    (240,jsonb_set(u,'{0,units}','0'),'[]'),(240,jsonb_set(u,'{0,units}','-1'),'[]'),
    (240,jsonb_set(u,'{0,units}','1.5'),'[]'),(240,jsonb_set(u,'{0,units}','"1"'),'[]'),
    (240,jsonb_set(u,'{0,region_code}','"ALL"'),'[]'),(240,jsonb_set(u,'{0,sku_id}','999999'),'[]'),
    (240,'[{}]','[]'),(240,'{}','[]'),(240,null,'[]'),(240,'[]','{}')
  ) v(bulk,orders,excluded) LOOP
    BEGIN
      PERFORM public.calc_fill_plan(247,t.bulk,t.orders,t.excluded);
      RAISE EXCEPTION 'accepted %',t;
    EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
  END LOOP;
  UPDATE products SET conversion_to_base=null WHERE id=247;
  BEGIN
    PERFORM public.calc_fill_plan(247,240,'[]'::jsonb,'[]'::jsonb);
    RAISE EXCEPTION 'missing conversion accepted';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
  UPDATE products SET conversion_to_base=.00091 WHERE id=247;
  UPDATE product_skus SET pack_size=0 WHERE id=297;
  BEGIN
    PERFORM public.calc_fill_plan(247,240,'[]'::jsonb,'[]'::jsonb);
    RAISE EXCEPTION 'bad pack accepted';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
  UPDATE product_skus SET is_sample=true WHERE id=297;
  UPDATE product_skus SET is_active=false WHERE id IN (295,296,299);
  IF public.calc_fill_plan(247,240,'[]'::jsonb,'[]'::jsonb)->>'residual_reason'<>'no_skus' THEN RAISE EXCEPTION 'inactive'; END IF;
  UPDATE product_skus SET is_active=true WHERE id=299;
  INSERT INTO v_sales_monthly_clean VALUES (299,2,test_month()-interval '1 month',10),(299,2,test_month()-interval '1 month',2),
    (299,2,test_month()-interval '2 months',2),(299,2,test_month()-interval '2 months',-2);
  INSERT INTO v_sku_stock_current VALUES(299,3,7,current_date);
  UPDATE sku_forecast_monthly_base SET y_hat=100 WHERE sku_id=299 AND region_id=2;
  UPDATE forecast_marketing_monthly_target SET target_units=125 WHERE sku_id=299 AND region_id=2;
  a:=public.calc_fill_plan(247,240,'[]'::jsonb,'[]'::jsonb);
  IF (a#>>'{rows,1,nz12}')::int<>1 OR (a#>>'{rows,0,stock}')::numeric<>7 OR (a#>>'{rows,1,demand}')::numeric<>31 THEN RAISE EXCEPTION 'history or uplift %',a; END IF;
  DELETE FROM forecast_marketing_monthly_target WHERE sku_id=299 AND region_id=2;
  INSERT INTO forecast_demand_overrides(sku_id,region_id,godown_id,month_start,delta_units,is_active) VALUES(299,2,2,test_month(),-100,true);
  IF (public.calc_fill_plan(247,240,'[]'::jsonb,'[]'::jsonb)#>>'{rows,1,demand}')::numeric<>0 THEN RAISE EXCEPTION 'negative override'; END IF;
END;
$test$;
ROLLBACK;

-- Regression for the 4/12 average on SKU 1255 OK. Reuse the fixture's
-- rare OK row with no history. Four sales, raw 3 and governed 7 imply
-- protected raw 2, demand 6 and precisely 18 packs at the rare cap.
BEGIN;
UPDATE product_skus SET is_active=false WHERE product_id=247 AND id<>299;
INSERT INTO v_sales_monthly_clean VALUES(299,2,test_month()-interval '1 month',4);
UPDATE sku_forecast_monthly_base SET y_hat=3 WHERE sku_id=299 AND region_id=2;
UPDATE forecast_marketing_monthly_target SET target_units=7 WHERE sku_id=299 AND region_id=2;
DO $$
DECLARE x jsonb:=public.calc_fill_plan(247,10000,'[]'::jsonb,'[]'::jsonb)#>'{rows,1}';
BEGIN
  IF (x->>'demand')::numeric IS DISTINCT FROM 6 OR (x->>'auto')::numeric IS DISTINCT FROM 18
     OR (x->>'post_mos')::numeric IS DISTINCT FROM 3 THEN RAISE EXCEPTION 'rounded cap %',x; END IF;
END $$;
ROLLBACK;
