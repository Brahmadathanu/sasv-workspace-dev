-- Apply as postgres in a transaction. No operational writes.
CREATE OR REPLACE FUNCTION app_private.fill_allocate(p_rows jsonb, p_bulk numeric)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path = pg_catalog
AS $$
DECLARE
  a jsonb := '[]'::jsonb;
  r record;
  n integer;
  k integer;
  pass integer;
  tick constant numeric := 10000000000000000;
  target numeric;
  active_count integer;
  urgent_bulk numeric;
  reason text;
  left_bulk numeric := p_bulk;
  lo numeric := 0;
  hi numeric := 0;
  mid numeric;
  needed numeric;
  added numeric;
  cost numeric;
  lim numeric;
  units numeric;
  result_rows jsonb;
BEGIN
  IF p_bulk IS NULL OR p_bulk::text IN ('NaN','Infinity','-Infinity') OR p_bulk < 0 OR p_bulk > 1e18 OR scale(p_bulk)>32
     OR jsonb_typeof(p_rows) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Invalid fill calculation inputs' USING ERRCODE='22023';
  END IF;
  IF jsonb_array_length(p_rows)>128 THEN RAISE EXCEPTION 'Too many SKU-region rows'; END IF;
  FOR r IN SELECT * FROM jsonb_to_recordset(p_rows) AS x(sku_id bigint,region_code text,stock numeric,demand numeric,pack numeric,cap_mos numeric,urgent numeric,excluded boolean)
      ORDER BY sku_id,region_code
  LOOP
    IF r.sku_id IS NULL OR r.region_code IS NULL OR r.region_code NOT IN ('IK','OK')
       OR abs(r.stock)>1e12 OR r.demand>1e12
       OR (r.demand>0 AND r.demand<1e-12)
       OR r.pack>1e12 OR scale(r.pack)>32 OR scale(r.stock)>48 OR scale(r.demand)>48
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
  urgent_bulk:=p_bulk-left_bulk;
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
  -- Search signed coverage in 1e-16 month ticks. A tick costs at most
  -- 0.0001 units per row. Ceil reaches the level from below. When the
  -- next tick is unaffordable, settle its tied rows in priority order.
  -- At least one row then caps out or becomes unaffordable permanently.
  FOR pass IN 1..n+1 LOOP
    SELECT count(*),min(floor((stock+"auto")*tick/demand))-1,
      max(ceil((stock+"limit")*tick/demand))+1
    INTO active_count,lo,hi
    FROM jsonb_to_recordset(a) t(stock numeric,demand numeric,"auto" numeric,"limit" numeric,pack numeric)
    WHERE "limit">"auto" AND pack<=left_bulk;
    EXIT WHEN active_count=0;
    IF pass>n THEN RAISE EXCEPTION 'Fill allocation did not converge'; END IF;
    FOR k IN 1..144 LOOP
      EXIT WHEN hi-lo<=1;
      mid:=lo+div(hi-lo,2);
      SELECT sum(greatest(0,least("limit",ceil(mid*1e-16*demand-stock))-"auto")*pack)
        INTO needed FROM jsonb_to_recordset(a)
        t(stock numeric,demand numeric,"auto" numeric,"limit" numeric,pack numeric)
        WHERE "limit">"auto" AND pack<=left_bulk;
      IF needed<=left_bulk THEN lo:=mid; ELSE hi:=mid; END IF;
    END LOOP;
    IF pass=1 THEN target:=lo*1e-16; END IF;
    FOR r IN SELECT ord::integer-1 j,x FROM jsonb_array_elements(a) WITH ORDINALITY t(x,ord)
      WHERE (x->>'limit')::numeric>(x->>'auto')::numeric AND (x->>'pack')::numeric<=left_bulk
    LOOP
      units:=(r.x->>'auto')::numeric;
      added:=greatest(0,least((r.x->>'limit')::numeric,
        ceil(lo*1e-16*(r.x->>'demand')::numeric-(r.x->>'stock')::numeric))-units);
      left_bulk:=left_bulk-added*(r.x->>'pack')::numeric;
      a:=jsonb_set(a,ARRAY[r.j::text,'auto'],to_jsonb(units+added));
    END LOOP;
    FOR r IN SELECT ord::integer-1 j,x FROM jsonb_array_elements(a) WITH ORDINALITY t(x,ord)
      WHERE (x->>'limit')::numeric>(x->>'auto')::numeric
        AND (x->>'stock')::numeric+(x->>'auto')::numeric<(lo+1)*1e-16*(x->>'demand')::numeric
      ORDER BY (x->>'demand')::numeric DESC,(x->>'pack')::numeric,(x->>'sku_id')::bigint,x->>'region_code'
    LOOP
      cost:=(r.x->>'pack')::numeric;
      IF cost<=left_bulk THEN
        a:=jsonb_set(a,ARRAY[r.j::text,'auto'],to_jsonb((r.x->>'auto')::numeric+1));
        left_bulk:=left_bulk-cost;
      END IF;
    END LOOP;
  END LOOP;
  IF left_bulk<0 THEN RAISE EXCEPTION 'Allocation arithmetic error'; END IF;
  SELECT coalesce(jsonb_agg(x || jsonb_build_object('total_units',(x->>'auto')::numeric+(x->>'urgent')::numeric,
    'used_base_qty',((x->>'auto')::numeric+(x->>'urgent')::numeric)*(x->>'pack')::numeric,
    'urgent_base_qty',(x->>'urgent')::numeric*(x->>'pack')::numeric,
    'auto_base_qty',(x->>'auto')::numeric*(x->>'pack')::numeric,
    'reason',case when (x->>'excluded')::boolean then 'excluded'
      when (x->>'demand')::numeric=0 then 'no_demand'
      when (x->>'auto')::numeric=(x->>'limit')::numeric then
        case when (x->>'auto')::numeric+(x->>'urgent')::numeric=2147483647 then 'unit_limit' else 'coverage_cap' end
      when (x->>'auto')::numeric>0 then 'balanced'
      when left_bulk=0 then 'bulk_exhausted' else 'pack_does_not_fit' end,
    'pre_mos',(x->>'stock')::numeric/nullif((x->>'demand')::numeric,0),
    'post_mos',((x->>'stock')::numeric+(x->>'auto')::numeric)/nullif((x->>'demand')::numeric,0)) ORDER BY (x->>'sku_id')::bigint,x->>'region_code'),'[]'::jsonb)
    INTO result_rows FROM jsonb_array_elements(a) x;
  reason:=case when left_bulk=0 then 'none' when n=0 then 'no_skus'
    when not exists(select from jsonb_array_elements(a) x where not (x->>'excluded')::boolean) then 'all_excluded'
    when exists(select from jsonb_array_elements(a) x where (x->>'limit')::numeric>(x->>'auto')::numeric) then 'pack_does_not_fit'
    when exists(select from jsonb_array_elements(a) x where not (x->>'excluded')::boolean and (x->>'demand')::numeric>0) then 'limits_reached'
    else 'no_demand' end;
  RETURN jsonb_build_object('urgent_bulk',urgent_bulk,'auto_bulk',p_bulk-left_bulk-urgent_bulk,
    'status',case when p_bulk=left_bulk then 'unallocated' when p_bulk-left_bulk=urgent_bulk then 'urgent_only'
      when urgent_bulk>0 then 'mixed' else 'automatic' end,'residual_reason',reason,'available_bulk',p_bulk,'used_bulk',p_bulk-left_bulk,'residual_bulk',left_bulk,'target_mos',target,'rows',result_rows);
END;
$$;
REVOKE ALL ON FUNCTION app_private.fill_allocate(jsonb,numeric) FROM PUBLIC, anon, authenticated, service_role;

-- Only this fixed query needs owner visibility through invoker views.
-- Keep the definer out of the exposed schema. Never accept caller-supplied inputs
-- for stock, forecast, pack conversions, security principals or the time window.
CREATE FUNCTION app_private.fill_result(p_product_id bigint,p_bulk_base_qty numeric,
  p_urgent jsonb,p_excluded jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  m date := (date_trunc('month',current_date)+case when extract(day from current_date)>25
    then interval '1 month' else interval '0' end)::date;
  inputs jsonb;
  plan jsonb;
  product jsonb;
  lines jsonb;
  entry jsonb;
BEGIN
  IF (app_private.ei_reporting_job() OR
      (app_private.ei_origin_read('module:fill-planner') AND NOT public.app_is_external_reviewer())) IS NOT TRUE THEN
    RAISE EXCEPTION 'Fill Planner access required' USING ERRCODE='42501';
  END IF;
  IF p_bulk_base_qty IS NULL OR p_bulk_base_qty<=0 OR p_bulk_base_qty>1e18 OR scale(p_bulk_base_qty)>32
    OR jsonb_typeof(p_urgent) IS DISTINCT FROM 'array' OR jsonb_typeof(p_excluded) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Expected positive bulk and two arrays' USING ERRCODE='22023';
  END IF;
  IF jsonb_array_length(p_urgent)>128 OR jsonb_array_length(p_excluded)>64
     OR octet_length(p_urgent::text)+octet_length(p_excluded::text)>32768 THEN
    RAISE EXCEPTION 'Too many orders or exclusions' USING ERRCODE='22023';
  END IF;
  FOR entry IN SELECT value FROM jsonb_array_elements(p_urgent) LOOP
    IF jsonb_typeof(entry) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'Expected urgent order object' USING ERRCODE='22023';
    END IF;
    IF (entry-ARRAY['sku_id','region_code','units'])<>'{}'::jsonb
      OR jsonb_typeof(entry->'sku_id') IS DISTINCT FROM 'number'
      OR (entry->>'sku_id') !~ '^[1-9][0-9]{0,17}$'
      OR coalesce(entry->>'region_code','') NOT IN ('IK','OK')
      OR jsonb_typeof(entry->'units') IS DISTINCT FROM 'number'
      OR (entry->>'units') !~ '^[1-9][0-9]{0,9}$' THEN
      RAISE EXCEPTION 'Expected SKU, IK or OK, and positive whole units' USING ERRCODE='22023';
    END IF;
  END LOOP;
  IF EXISTS (SELECT FROM jsonb_array_elements(p_excluded) x WHERE jsonb_typeof(x)<>'number'
    OR x::text !~ '^[1-9][0-9]{0,17}$')
    OR EXISTS (SELECT FROM jsonb_array_elements(p_urgent) x GROUP BY x->'sku_id',x->'region_code' HAVING count(*)>1)
    OR EXISTS (SELECT FROM jsonb_array_elements(p_excluded) x GROUP BY x HAVING count(*)>1) THEN
    RAISE EXCEPTION 'Invalid exclusion or duplicate entry' USING ERRCODE='22023';
  END IF;
  SELECT jsonb_build_object('product_id',id,'item',item,'uom_base',uom_base,'conversion_to_base',conversion_to_base)
    INTO product FROM public.products WHERE id=p_product_id AND status='Active';
  IF product IS NULL OR coalesce((product->>'conversion_to_base')::numeric,0)<=0
     OR (product->>'conversion_to_base')::numeric>1e12 THEN
    RAISE EXCEPTION 'Unknown/inactive product or invalid conversion' USING ERRCODE='22023';
  END IF;

  WITH sku AS MATERIALIZED (
    SELECT id sku_id,pack_size,uom,pack_size*(product->>'conversion_to_base')::numeric pack
    FROM public.product_skus WHERE product_id=p_product_id AND is_active AND NOT is_sample
  ), stock AS (
    SELECT s.sku_id,g.region_id,sum(s.qty_units) stock,min(s.as_of_date) stock_date
    FROM public.v_sku_stock_current s JOIN sku USING(sku_id)
    JOIN public.godowns g ON g.id=s.godown_id GROUP BY 1,2
  ), forecast AS (
    SELECT f.sku_id,f.region_id,sum(f.demand_baseline) raw,sum(f.demand_effective) effective
    FROM public.v_forecast_baseline_effective f JOIN sku USING(sku_id)
    WHERE f.month_start=m GROUP BY 1,2
  ), monthly AS (
    SELECT s.sku_id,s.region_id,s.month_start,sum(s.qty_clean) sold
    FROM public.v_sales_monthly_clean s JOIN sku USING(sku_id)
    WHERE s.month_start>=m-interval '12 months' AND s.month_start<m GROUP BY 1,2,3
  ), history AS (
    SELECT sku_id,region_id,count(*) FILTER(WHERE sold>0) nz12,sum(sold)/12::numeric avg12, sum(sold) sold12
    FROM monthly GROUP BY 1,2
  ), pairs AS (
    SELECT sku.*,r.id region_id,r.code region_code FROM sku CROSS JOIN public.regions r WHERE r.code IN ('IK','OK')
  ), facts AS (
    SELECT p.*,coalesce(stock.stock,0) stock,stock_date,coalesce(raw,0) raw,coalesce(effective,0) effective,
      f.sku_id IS NULL forecast_missing,coalesce(nz12,0) nz12,greatest(avg12,0) avg12,greatest(sold12,0) sold12,
      coalesce(u.units,0) urgent,p_excluded @> jsonb_build_array(p.sku_id) excluded
    FROM pairs p LEFT JOIN stock USING(sku_id,region_id) LEFT JOIN forecast f USING(sku_id,region_id)
    LEFT JOIN history USING(sku_id,region_id)
    LEFT JOIN jsonb_to_recordset(p_urgent) u(sku_id bigint,region_code text,units numeric) USING(sku_id,region_code)
  ), guarded AS (
    SELECT facts.*,effective-raw delta,
      -- Reduce 6 * (sold12 / 12) before division. Rounding a repeating
      -- average first can lose a whole pack when the MOS cap is floored.
      greatest(0.8*avg12,case when avg12>=0.2 then least(raw,0.5*sold12) else raw end) guarded_raw,
      case when nz12<=2 then 3 when avg12<=1 and pack>=2 then 2.5 end cap_mos
    FROM facts
  ), prepared AS (
    SELECT guarded.*,case when delta<0 then least(effective,greatest(0,guarded_raw+delta))
      else greatest(0,guarded_raw+delta) end demand FROM guarded
  )
  SELECT coalesce(jsonb_agg(to_jsonb(t)-'sold12' ORDER BY sku_id,region_code),'[]') INTO inputs FROM prepared t;
  IF EXISTS (SELECT FROM (SELECT value->'sku_id' id FROM jsonb_array_elements(p_urgent)
    UNION ALL SELECT value FROM jsonb_array_elements(p_excluded)) t
    WHERE NOT inputs @> jsonb_build_array(jsonb_build_object('sku_id',id))) THEN
    RAISE EXCEPTION 'SKU is not active commercial stock of this product' USING ERRCODE='22023';
  END IF;
  plan:=app_private.fill_allocate(inputs,p_bulk_base_qty);
  SELECT coalesce(jsonb_agg(i.value || o.value ORDER BY i.ordinality),'[]') INTO lines
    FROM jsonb_array_elements(inputs) WITH ORDINALITY i
    JOIN jsonb_array_elements(plan->'rows') WITH ORDINALITY o USING(ordinality);
  RETURN product || plan || jsonb_build_object('rows',lines,'forecast_month',m,'calculated_at',statement_timestamp(),
    'policy','coverage-20261215','warnings',to_jsonb(array_remove(ARRAY[
      'No general coverage ceiling. Review post-fill months before use.',
      case when exists(select from jsonb_array_elements(lines) x where (x->>'forecast_missing')::boolean)
        then 'Missing forecast rows use historical fallback.' end,
      case when exists(select from jsonb_array_elements(lines) x where x->>'stock_date' is null)
        then 'Absent regional stock treated as zero.' end],null)));
END;
$$;
REVOKE ALL ON FUNCTION app_private.fill_result(bigint,numeric,jsonb,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION app_private.fill_result(bigint,numeric,jsonb,jsonb) TO authenticated,service_role;

CREATE FUNCTION public.calc_fill_plan(p_product_id bigint,p_bulk_base_qty numeric,p_urgent jsonb,p_excluded jsonb)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog
AS $$ SELECT app_private.fill_result($1,$2,$3,$4) $$;

CREATE OR REPLACE FUNCTION public.calc_fill_plan(p_product_id bigint,p_bulk_base_qty numeric,
  p_allow_overshoot boolean DEFAULT false,p_debug boolean DEFAULT false)
RETURNS TABLE(sku_id bigint,region_code text,units_to_fill integer,used_base_qty numeric,mos numeric,
  curr_mos numeric,gap_mos numeric,fu_units_pm numeric,su_units numeric,um_base numeric,benefit_per_base numeric)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE plan jsonb;
BEGIN
  IF coalesce(p_bulk_base_qty,0)<=0 THEN RETURN; END IF;
  plan:=public.calc_fill_plan(p_product_id,p_bulk_base_qty,'[]'::jsonb,'[]'::jsonb);
  RETURN QUERY SELECT x.sku_id,x.region_code,x.total_units,x.used_base_qty,(plan->>'target_mos')::numeric,
    x.post_mos,greatest(0,(plan->>'target_mos')::numeric-x.post_mos),x.demand,x.stock,x.pack,null::numeric
  FROM jsonb_to_recordset(plan->'rows') x(sku_id bigint,region_code text,total_units integer,
    used_base_qty numeric,post_mos numeric,demand numeric,stock numeric,pack numeric)
  WHERE p_debug OR x.total_units>0 ORDER BY x.region_code,x.sku_id;
END;
$$;
REVOKE ALL ON FUNCTION public.calc_fill_plan(bigint,numeric,jsonb,jsonb),
  public.calc_fill_plan(bigint,numeric,boolean,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.calc_fill_plan(bigint,numeric,jsonb,jsonb),
  public.calc_fill_plan(bigint,numeric,boolean,boolean) TO authenticated,service_role;
-- The two snapshot writers are jobs. Keep existing invoker reads for
-- downstream reports, with their restrictive reviewer policies intact.
REVOKE INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER ON
  public.mrp_plm_fill_plan_monthly,public.sku_forecast_monthly_base FROM PUBLIC,anon,authenticated;
REVOKE EXECUTE ON FUNCTION
  public.mrp_plm_fill_plan_rebuild_range_fast(date,date,bigint[],boolean,boolean),
  public.forecast_upsert_monthly_base(jsonb,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION
  public.mrp_plm_fill_plan_rebuild_range_fast(date,date,bigint[],boolean,boolean),
  public.forecast_upsert_monthly_base(jsonb,bigint) TO service_role;
DROP POLICY mrp_plm_fill_plan_monthly_authenticated_crud ON public.mrp_plm_fill_plan_monthly;
DROP POLICY sku_forecast_monthly_base_authenticated_crud ON public.sku_forecast_monthly_base;
CREATE POLICY mrp_plm_fill_plan_monthly_authenticated_read ON public.mrp_plm_fill_plan_monthly
  FOR SELECT TO authenticated USING ((select auth.uid()) IS NOT NULL
    AND coalesce((select auth.jwt()->>'is_anonymous'),'false') <> 'true');
CREATE POLICY sku_forecast_monthly_base_authenticated_read ON public.sku_forecast_monthly_base
  FOR SELECT TO authenticated USING ((select auth.uid()) IS NOT NULL
    AND coalesce((select auth.jwt()->>'is_anonymous'),'false') <> 'true');
