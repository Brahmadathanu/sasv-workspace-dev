-- Draft implementation, not a migration. Requires isolated PostgreSQL tests before promotion.
-- Pure arithmetic core; input construction and permission-gated public adapter are separate.
CREATE OR REPLACE FUNCTION app_private.fill_allocate(p_rows jsonb, p_bulk numeric)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path = pg_catalog
AS $$
DECLARE
  a jsonb := '[]'::jsonb;
  r record;
  n integer;
  i integer;
  k integer;
  idx integer;
  left_bulk numeric := p_bulk;
  lo numeric := 0;
  hi numeric := 0;
  mid numeric;
  needed numeric;
  added numeric;
  take_units numeric;
  demand numeric;
  stock numeric;
  cost numeric;
  cap numeric;
  lim numeric;
  units numeric;
  result_rows jsonb;
BEGIN
  IF p_bulk IS NULL OR p_bulk::text IN ('NaN','Infinity','-Infinity') OR p_bulk < 0
     OR jsonb_typeof(p_rows) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Invalid fill calculation inputs' USING ERRCODE='22023';
  END IF;
  IF jsonb_array_length(p_rows)>10000 THEN RAISE EXCEPTION 'Too many SKU-region rows'; END IF;
  FOR r IN SELECT * FROM jsonb_to_recordset(p_rows) AS x(sku_id bigint,region_code text,stock numeric,demand numeric,pack numeric,cap_mos numeric,urgent numeric,excluded boolean)
      ORDER BY sku_id,region_code
  LOOP
    IF r.sku_id IS NULL OR r.region_code IS NULL OR r.region_code NOT IN ('IK','OK')
       OR r.stock IS NULL OR r.demand IS NULL OR r.pack IS NULL
       OR r.stock::text IN ('NaN','Infinity','-Infinity') OR r.demand::text IN ('NaN','Infinity','-Infinity')
       OR r.pack::text IN ('NaN','Infinity','-Infinity') OR r.demand<0 OR r.pack<=0
       OR (r.cap_mos IS NOT NULL AND (r.cap_mos<0 OR r.cap_mos::text IN ('NaN','Infinity','-Infinity')))
       OR coalesce(r.urgent,0)::text IN ('NaN','Infinity','-Infinity')
       OR coalesce(r.urgent,0)<0 OR coalesce(r.urgent,0)<>trunc(coalesce(r.urgent,0))
       OR coalesce(r.urgent,0)>2147483647
       OR (coalesce(r.excluded,false) AND coalesce(r.urgent,0)>0)
    THEN RAISE EXCEPTION 'Invalid SKU-region input' USING ERRCODE='22023'; END IF;
    IF EXISTS(SELECT 1 FROM jsonb_array_elements(a) x WHERE (x->>'sku_id')::bigint=r.sku_id AND x->>'region_code'=r.region_code)
    THEN RAISE EXCEPTION 'Duplicate SKU-region input' USING ERRCODE='22023'; END IF;
    left_bulk := left_bulk - coalesce(r.urgent,0)*r.pack;
    lim := CASE WHEN coalesce(r.excluded,false) OR r.demand=0 THEN 0
      ELSE greatest(0,least(2147483647-coalesce(r.urgent,0),
        CASE WHEN r.cap_mos IS NULL THEN 2147483647 ELSE floor(r.cap_mos*r.demand-r.stock) END)) END;
    a := a || jsonb_build_array(jsonb_build_object('sku_id',r.sku_id,'region_code',r.region_code,'stock',r.stock,'demand',r.demand,'pack',r.pack,'cap_mos',r.cap_mos,'urgent',coalesce(r.urgent,0),'excluded',coalesce(r.excluded,false),'limit',lim,'auto',0));
  END LOOP;
  IF left_bulk<0 THEN RAISE EXCEPTION 'Urgent orders exceed available bulk' USING ERRCODE='22023'; END IF;
  n := jsonb_array_length(a);
  -- First supply feasible stockouts, committed urgent orders do not increase free stock.
  FOR r IN SELECT ord::integer-1 AS j, x FROM jsonb_array_elements(a) WITH ORDINALITY t(x,ord)
    WHERE (x->>'stock')::numeric<=0 AND (x->>'limit')::numeric>=1
    ORDER BY (x->>'demand')::numeric DESC,(x->>'pack')::numeric,(x->>'sku_id')::bigint,x->>'region_code'
  LOOP
    cost := (r.x->>'pack')::numeric;
    IF cost<=left_bulk THEN
      a := jsonb_set(a,ARRAY[r.j::text,'auto'],'1'::jsonb);
      left_bulk := left_bulk-cost;
    END IF;
  END LOOP;
  -- A bounded water-level search across independent SKU-region coverage.
  SELECT coalesce(max(greatest(0,((x->>'stock')::numeric+(x->>'auto')::numeric+left_bulk/(x->>'pack')::numeric)/nullif((x->>'demand')::numeric,0))),0)+1
    INTO hi FROM jsonb_array_elements(a) x WHERE (x->>'limit')::numeric>(x->>'auto')::numeric;
  FOR k IN 1..96 LOOP
    mid := (lo+hi)/2;
    SELECT coalesce(sum(greatest(0,least((x->>'limit')::numeric,floor(mid*(x->>'demand')::numeric-(x->>'stock')::numeric))-(x->>'auto')::numeric)*(x->>'pack')::numeric),0)
      INTO needed FROM jsonb_array_elements(a) x;
    IF needed<=left_bulk THEN lo:=mid; ELSE hi:=mid; END IF;
  END LOOP;
  FOR i IN 0..n-1 LOOP
    demand := (a->i->>'demand')::numeric; stock := (a->i->>'stock')::numeric;
    cost := (a->i->>'pack')::numeric; lim := (a->i->>'limit')::numeric;
    units := (a->i->>'auto')::numeric;
    added := greatest(0,least(lim,floor(lo*demand-stock))-units);
    IF added*cost>left_bulk THEN RAISE EXCEPTION 'Allocation arithmetic error'; END IF;
    a := jsonb_set(a,ARRAY[i::text,'auto'],to_jsonb(units+added));
    left_bulk:=left_bulk-added*cost;
  END LOOP;
  -- Bounded remainder: never bypass a cap or spend more than available.
  FOR k IN 1..10000 LOOP
    SELECT ord::integer-1 AS j,x INTO r FROM jsonb_array_elements(a) WITH ORDINALITY t(x,ord)
    WHERE (x->>'limit')::numeric>(x->>'auto')::numeric AND (x->>'pack')::numeric<=left_bulk
    ORDER BY ((x->>'stock')::numeric+(x->>'auto')::numeric)/nullif((x->>'demand')::numeric,0),
      (x->>'demand')::numeric DESC,(x->>'sku_id')::bigint,x->>'region_code' LIMIT 1;
    EXIT WHEN NOT FOUND;
    idx:=r.j;
    cost:=(r.x->>'pack')::numeric;
    a:=jsonb_set(a,ARRAY[idx::text,'auto'],to_jsonb((r.x->>'auto')::numeric+1));
    left_bulk:=left_bulk-cost;
  END LOOP;
  SELECT coalesce(jsonb_agg(x || jsonb_build_object('total_units',(x->>'auto')::numeric+(x->>'urgent')::numeric,
    'used_base_qty',((x->>'auto')::numeric+(x->>'urgent')::numeric)*(x->>'pack')::numeric,
    'pre_mos',(x->>'stock')::numeric/nullif((x->>'demand')::numeric,0),
    'post_mos',((x->>'stock')::numeric+(x->>'auto')::numeric)/nullif((x->>'demand')::numeric,0)) ORDER BY (x->>'sku_id')::bigint,x->>'region_code'),'[]'::jsonb)
    INTO result_rows FROM jsonb_array_elements(a) x;
  RETURN jsonb_build_object('available_bulk',p_bulk,'used_bulk',p_bulk-left_bulk,'residual_bulk',left_bulk,'target_mos',lo,'rows',result_rows);
END;
$$;
REVOKE ALL ON FUNCTION app_private.fill_allocate(jsonb,numeric) FROM PUBLIC, anon;
-- No authenticated grant until gated adapter and role tests are complete.
