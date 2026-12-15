-- Run only in isolated PostgreSQL test environment with the canonical migration installed.
BEGIN;
DO $test$
DECLARE
  a jsonb;
  r jsonb;
  result jsonb;
  failed boolean;
  fixture jsonb := '[
    {"sku_id":295,"region_code":"IK","stock":1021,"demand":224,"pack":0.091},
    {"sku_id":295,"region_code":"OK","stock":175,"demand":54,"pack":0.091},
    {"sku_id":296,"region_code":"IK","stock":2268,"demand":349,"pack":0.182},
    {"sku_id":296,"region_code":"OK","stock":816,"demand":143,"pack":0.182},
    {"sku_id":297,"region_code":"IK","stock":0,"demand":124,"pack":0.4095},
    {"sku_id":297,"region_code":"OK","stock":0,"demand":54,"pack":0.4095},
    {"sku_id":299,"region_code":"IK","stock":0,"demand":9,"pack":4.55},
    {"sku_id":299,"region_code":"OK","stock":0,"demand":5,"pack":4.55,"cap_mos":3}
  ]';
  b numeric;
BEGIN
  FOREACH b IN ARRAY ARRAY[0,0.01,4.55,12.5,240,480,1000,10000]::numeric[] LOOP
    result:=app_private.fill_allocate(fixture,b);
    IF (result->>'used_bulk')::numeric+(result->>'residual_bulk')::numeric<>b
       OR (result->>'residual_bulk')::numeric<0 THEN RAISE EXCEPTION 'Mass balance failed: %',b; END IF;
    IF result<>app_private.fill_allocate(fixture,b) THEN RAISE EXCEPTION 'Nondeterministic result'; END IF;
    IF (SELECT coalesce(sum((x->>'used_base_qty')::numeric),0) FROM jsonb_array_elements(result->'rows') x)<>(result->>'used_bulk')::numeric THEN RAISE EXCEPTION 'Row reconciliation failed'; END IF;
    FOR r IN SELECT x FROM jsonb_array_elements(result->'rows') x LOOP
      IF (r->>'auto')::numeric<0 OR trunc((r->>'auto')::numeric)<>(r->>'auto')::numeric THEN RAISE EXCEPTION 'Invalid whole pack'; END IF;
      IF (r->>'auto')::numeric>0 AND (r->>'cap_mos') IS NOT NULL AND (r->>'post_mos')::numeric>(r->>'cap_mos')::numeric THEN RAISE EXCEPTION 'Cap breach'; END IF;
      IF b IN (240,480) AND (r->>'stock')::numeric=0 AND (r->>'auto')::numeric=0 THEN RAISE EXCEPTION 'Stockout starvation'; END IF;
    END LOOP;
  END LOOP;
  a:=jsonb_set(fixture,'{7,urgent}','1');
  result:=app_private.fill_allocate(a,4.55);
  IF (result->>'residual_bulk')::numeric<>0 OR (result->'rows'->7->>'urgent')::numeric<>1 OR (SELECT sum((x->>'auto')::numeric) FROM jsonb_array_elements(result->'rows') x)<>0 THEN RAISE EXCEPTION 'Urgent-only failure'; END IF;
  a:=jsonb_set(jsonb_set(fixture,'{4,excluded}','true'),'{5,excluded}','true');
  result:=app_private.fill_allocate(a,240);
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(result->'rows') x WHERE (x->>'sku_id')::bigint=297 AND (x->>'total_units')::numeric<>0) THEN RAISE EXCEPTION 'Exclusion failure'; END IF;
  failed:=false;
  BEGIN PERFORM app_private.fill_allocate(jsonb_set(a,'{4,urgent}','1'),240); EXCEPTION WHEN SQLSTATE '22023' THEN failed:=true; END;
  IF NOT failed THEN RAISE EXCEPTION 'Urgent/exclusion conflict accepted'; END IF;
  failed:=false;
  BEGIN PERFORM app_private.fill_allocate(fixture||jsonb_build_array(fixture->0),240); EXCEPTION WHEN SQLSTATE '22023' THEN failed:=true; END;
  IF NOT failed THEN RAISE EXCEPTION 'Duplicate accepted'; END IF;
  failed:=false;
  BEGIN PERFORM app_private.fill_allocate(jsonb_set(fixture,'{7,urgent}','2'),4.55); EXCEPTION WHEN SQLSTATE '22023' THEN failed:=true; END;
  IF NOT failed THEN RAISE EXCEPTION 'Excess urgent accepted'; END IF;
  IF has_function_privilege('anon','app_private.fill_allocate(jsonb,numeric)','EXECUTE') THEN RAISE EXCEPTION 'Anonymous core access'; END IF;
  RAISE NOTICE 'Canonical core regression passed';
END;
$test$;
ROLLBACK;
