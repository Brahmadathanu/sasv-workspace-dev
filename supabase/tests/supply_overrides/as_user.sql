-- as_user(n, sql): run sql as signed-in account n and permissions; returns 'ok', or 'SQLSTATE message'.
CREATE FUNCTION public.as_user(n int, q text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE res text := 'ok';
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000' || n, true), set_config('request.jwt.claim.role', 'authenticated', true);
  BEGIN
    SET LOCAL ROLE authenticated;
    EXECUTE q;
  EXCEPTION WHEN query_canceled OR OTHERS THEN res := SQLSTATE || ' ' || SQLERRM;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claim.role', '', true);
  RETURN res;
END $$;
CREATE FUNCTION public.expect(label text, got anyelement, want anyelement) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF got IS DISTINCT FROM want THEN RAISE EXCEPTION 'FAILED %: got %, want %', label, got, want; END IF; RAISE NOTICE 'ok  %', label; END $$;
CREATE FUNCTION public.fin(p bigint, m date) RETURNS numeric LANGUAGE sql AS $$ SELECT final_make_qty FROM public.v_product_bulk_consolidated_effective WHERE product_id = p AND month_start = m $$;
CREATE FUNCTION public.status(s bigint) RETURNS text LANGUAGE sql AS $$ SELECT status FROM public.manual_plan_sets WHERE id = s $$;
-- Everything an apply can change, without times and row ids.
CREATE FUNCTION public.state() RETURNS text LANGUAGE sql AS $$
 SELECT md5(coalesce((SELECT string_agg(concat_ws('|', product_id, month_start, trim_scale(delta_units), reason, is_active), ',' ORDER BY product_id, month_start, is_active) FROM public.production_qty_overrides), '')
  || coalesce((SELECT string_agg(concat_ws('|', product_id, month_start, trim_scale(delta_units), note), ',' ORDER BY product_id, month_start) FROM public.production_overrides_staging), '')
  || (SELECT string_agg(id || status, ',' ORDER BY id) FROM public.manual_plan_sets)) $$;
-- Quantity that signed-in account n sees.
CREATE FUNCTION public.fin_as(n int, p bigint, m date) RETURNS numeric LANGUAGE plpgsql AS $$
DECLARE v numeric;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000' || n, true), set_config('request.jwt.claim.role', 'authenticated', true);
  SET LOCAL ROLE authenticated;
  SELECT final_make_qty INTO v FROM public.v_product_bulk_consolidated_effective WHERE product_id = p AND month_start = m;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claim.role', '', true);
  RETURN v;
END $$;
