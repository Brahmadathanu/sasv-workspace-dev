-- R7 server retirement CANDIDATE (stage 1 only). NOT APPLIED. PostgreSQL 17.
-- Moves the public API view into the private retention schema of the redundant all-scheme x all-SKU lens: public.v_costing_pricing_sku_scheme_comparison.
-- It deliberately does NOT drop costing.v_sku_scheme_comparison(_current), costing.sku_scheme_viability_snapshot, the refresh RPC
-- costing.rpc_refresh_sku_scheme_viability_snapshot, or any selected-scheme IK/OK viability path (see R6_R7_PLAN.md: stage-03 refresh,
-- scheme-master register lateral, KPI view, governed pricing/profit views all read the shared snapshot).
-- Preconditions (human): the client that removes the lens (R7 client change) is released and the old deep link has been observed to land
-- on SKU Cost Details; no installed Electron/PWA client older than that release still queries the view (stale clients get a clear
-- API error). Rollback: ALTER VIEW costing_retention.v_costing_pricing_sku_scheme_comparison SET SCHEMA public.
BEGIN;
SET LOCAL lock_timeout='5s';
CREATE TABLE IF NOT EXISTS costing_retention.retired_object_receipt (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, object_name text NOT NULL, object_kind text NOT NULL, definition text NOT NULL,
 definition_md5 text NOT NULL, acl text, retired_at timestamptz NOT NULL DEFAULT clock_timestamp(), retired_by text NOT NULL DEFAULT session_user, reason text NOT NULL);
REVOKE ALL ON costing_retention.retired_object_receipt FROM PUBLIC,anon,authenticated,service_role;
DO $$ DECLARE v oid:=to_regclass('public.v_costing_pricing_sku_scheme_comparison'); n int; deps text;
BEGIN
 IF v IS NULL THEN RAISE NOTICE 'R7: view already retired'; RETURN; END IF;
 -- Keep the one reviewed diagnosis view by preserving the inner view's OID.
 -- That outer view resolves its underlying permissions as its owner.
 IF EXISTS (
   SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) AS r(role_name)
   WHERE has_schema_privilege(r.role_name,'costing_retention','USAGE')
 ) THEN RAISE EXCEPTION 'R7 blocked: retention schema is accessible to API roles'; END IF;
 IF EXISTS (
   SELECT 1 FROM pg_class c
   WHERE c.oid=to_regclass('public.v_costing_pricing_sku_status_diagnosis')
     AND (c.relkind<>'v' OR 'security_invoker=true'=ANY(c.reloptions))
 ) THEN RAISE EXCEPTION 'R7 blocked: diagnosis view security mode drift'; END IF;
 -- Any other view or rule requires review.
 SELECT string_agg(DISTINCT r.ev_class::regclass::text,', ') INTO deps FROM pg_depend d JOIN pg_rewrite r ON r.oid=d.objid WHERE d.classid='pg_rewrite'::regclass AND d.refclassid='pg_class'::regclass AND d.refobjid=v AND r.ev_class<>v
   AND r.ev_class IS DISTINCT FROM to_regclass('public.v_costing_pricing_sku_status_diagnosis');
 IF deps IS NOT NULL THEN RAISE EXCEPTION 'R7 blocked: dependent view(s): %',deps; END IF;
 -- 2. no application routine names it (comment/lineage text counts: review before retiring)
 SELECT string_agg(n.nspname||'.'||p.proname,', ') INTO deps FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND p.prokind IN ('f','p') AND p.prosrc ~* '\mv_costing_pricing_sku_scheme_comparison\M';
 IF deps IS NOT NULL THEN RAISE EXCEPTION 'R7 blocked: function(s) reference the view: %',deps; END IF;
 -- 3. no policy/trigger/publication dependency of any other kind
 SELECT count(*) INTO n FROM pg_depend d WHERE d.refclassid='pg_class'::regclass AND d.refobjid=v AND d.deptype='n' AND d.classid NOT IN ('pg_rewrite'::regclass);
 IF n>0 THEN RAISE EXCEPTION 'R7 blocked: % non-view dependency/dependencies on the view',n; END IF;
 INSERT INTO costing_retention.retired_object_receipt(object_name,object_kind,definition,definition_md5,acl,reason)
  SELECT 'public.v_costing_pricing_sku_scheme_comparison','view',pg_get_viewdef(v),md5(pg_get_viewdef(v)),(SELECT relacl::text FROM pg_class WHERE oid=v),
         'R7 stage 1: all-scheme comparison lens retired from the client; selected-scheme viability untouched';
 EXECUTE 'ALTER VIEW public.v_costing_pricing_sku_scheme_comparison SET SCHEMA costing_retention';
END $$;
COMMIT;
-- STAGE 2 (separate approval, NOT in this file): retain the underlying shared views while pricing diagnosis depends on them; cost-sheet traceability functions carry the text 'costing.v_sku_scheme_comparison' as a
-- SOURCE LABEL for IK/OK pricing lines, so those labels must be re-pointed first. WRITER NARROWING (stop generating all-scheme rows) needs, on live data:
-- row-for-row parity of every selected-scheme IK/OK column consumed by v_costing_scheme_master_register, the KPI view (20261013183522), the governed
-- pricing/profit views (20261019134900 lines ~1274, 2468) and stage-03 callers (20260801180046, 20260802092737), plus FK impact (none declared on this table).
