-- R3C candidate. Keep exact-run public view signatures, ACLs and permission gates.
-- Run before any retention deletion. Canonical view definitions were read 2 December.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL search_path=pg_catalog;

CREATE FUNCTION costing_retention.fn_hidden_detail_runs() RETURNS bigint[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT coalesce(array_agg(l.refresh_run_id),ARRAY[]::bigint[])
 FROM costing.costing_run_retention_ledger l
 WHERE l.detail_state IN ('PURGE_IN_PROGRESS','DETAILS_PURGED')
$$;
REVOKE ALL ON FUNCTION costing_retention.fn_hidden_detail_runs() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION costing_retention.fn_hidden_detail_runs() TO authenticated,service_role;

DO $install$
DECLARE pin record; orig record; body text;
BEGIN
 IF EXISTS (SELECT FROM unnest(ARRAY['anon','authenticated','service_role']) r(role_name)
            WHERE has_schema_privilege(r.role_name,'costing_retention','USAGE')) THEN
  RAISE EXCEPTION 'Exact-run view guard requires private retention schema';
 END IF;
 FOR pin IN SELECT * FROM (VALUES
   ('v_costing_pricing_cost_sheet_line_traceability','927e5daaf57e817400a551fa7f8b2c2a'),
   ('v_costing_pricing_cost_sheet_rm_line_traceability','27c6034c12a0d945c5cd705b6677d375'),
   ('v_costing_pricing_printable_cost_sheet_lines','14f699ca332674966f23eda1d1d9a936'),
   ('v_costing_pricing_sku_control_status_by_run','1f309dd08980c5e9d70c9bbf708bfd21')
 ) p(view_name,definition_md5) LOOP
  SELECT c.oid,c.relowner,c.relacl,c.reloptions INTO STRICT orig
  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND c.relname=pin.view_name AND c.relkind='v';
  body:=pg_get_viewdef(orig.oid);
  IF md5(body) IS DISTINCT FROM pin.definition_md5 THEN
   RAISE EXCEPTION 'Exact-run view definition drift: %',pin.view_name;
  END IF;
  IF orig.reloptions IS NOT NULL AND orig.reloptions <> ARRAY['security_invoker=true'] THEN
   RAISE EXCEPTION 'Unexpected view options: %',pin.view_name;
  END IF;
  EXECUTE format('CREATE OR REPLACE VIEW public.%I %s AS
    SELECT detail.* FROM (%s) detail
    WHERE detail.refresh_run_id IS NULL
       OR detail.refresh_run_id <> ALL ((SELECT costing_retention.fn_hidden_detail_runs())::bigint[])',
    pin.view_name,CASE WHEN orig.reloptions IS NOT NULL THEN 'WITH (security_invoker=true)' ELSE '' END,
    regexp_replace(body,';[[:space:]]*$',''));
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid=orig.oid AND c.relowner=orig.relowner
    AND c.relacl IS NOT DISTINCT FROM orig.relacl AND c.reloptions IS NOT DISTINCT FROM orig.reloptions)
  THEN RAISE EXCEPTION 'Exact-run view security drift: %',pin.view_name; END IF;
 END LOOP;
END $install$;
COMMIT;
