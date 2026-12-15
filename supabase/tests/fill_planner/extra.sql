BEGIN;
DO $$
DECLARE a jsonb; r jsonb;
BEGIN
  a:='[{"sku_id":1,"region_code":"IK","stock":-100,"demand":1,"pack":1},
       {"sku_id":1,"region_code":"OK","stock":20,"demand":100,"pack":1}]';
  r:=app_private.fill_allocate(a,3);
  IF r#>>'{rows,0,auto}'<>'3' OR (r#>>'{rows,0,post_mos}')::numeric<>-97 THEN RAISE EXCEPTION 'deficit'; END IF;
  a:='[{"sku_id":1,"region_code":"IK","stock":0,"demand":0,"pack":2}]';
  IF app_private.fill_allocate(a,100)->>'residual_reason'<>'no_demand' THEN RAISE EXCEPTION 'zero demand'; END IF;
  a:='[{"sku_id":1,"region_code":"IK","stock":0,"demand":1,"pack":2,"cap_mos":2.5}]';
  IF (app_private.fill_allocate(a,100)->>'residual_bulk')::numeric<>96 THEN RAISE EXCEPTION 'large pack'; END IF;
  a:='[{"sku_id":1,"region_code":"IK","stock":0,"demand":100,"pack":10000},
       {"sku_id":1,"region_code":"OK","stock":0,"demand":1,"pack":0.000000001}]';
  r:=app_private.fill_allocate(a,1.9999999999);
  IF (r#>>'{rows,1,auto}')::numeric<>1999999999 OR (r->>'residual_bulk')::numeric<>.0000000009 THEN RAISE EXCEPTION 'tiny packs'; END IF;
  r:=app_private.fill_allocate(a,1e18);
  IF (r#>>'{rows,0,auto}')::numeric<>2147483647 OR r->>'residual_reason'<>'limits_reached' THEN RAISE EXCEPTION 'integer limit'; END IF;
  IF (app_private.fill_allocate(a,1e-20)->>'used_bulk')::numeric<>0 THEN RAISE EXCEPTION 'tiny bulk'; END IF;
  IF app_private.fill_allocate('[]',100)->>'residual_reason'<>'no_skus' THEN RAISE EXCEPTION 'empty'; END IF;
  a:='[{"sku_id":1,"region_code":"IK","stock":0,"demand":1,"pack":1},
       {"sku_id":1,"region_code":"OK","stock":0,"demand":3,"pack":1}]';
  r:=app_private.fill_allocate(a,400);
  IF (r#>>'{rows,0,auto}')::numeric<>100 OR (r#>>'{rows,1,auto}')::numeric<>300
    OR r<>app_private.fill_allocate(jsonb_build_array(a->1,a->0),400) THEN RAISE EXCEPTION 'balance/order'; END IF;
END $$;
ROLLBACK;
