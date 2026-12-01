\i 01_seed.sql
\i lib.sql
-- R7 stage-1 candidate against stand-in objects (live catalog is validated by the live dependency scan, not by this fixture).
CREATE SCHEMA IF NOT EXISTS costing_retention;
CREATE VIEW costing.v_sku_scheme_comparison_current AS SELECT 1 AS period_marker;
CREATE VIEW public.v_costing_pricing_sku_scheme_comparison AS SELECT * FROM costing.v_sku_scheme_comparison_current;
GRANT SELECT ON public.v_costing_pricing_sku_scheme_comparison TO authenticated;
-- blocked by a dependent view, rolled back completely
CREATE VIEW public.t_dep_view AS SELECT * FROM public.v_costing_pricing_sku_scheme_comparison;
\set ON_ERROR_STOP off
\i ../candidates/R7_retire_all_scheme_comparison_api.sql
\set ON_ERROR_STOP on
ROLLBACK;
DO $$ BEGIN ASSERT to_regclass('public.v_costing_pricing_sku_scheme_comparison') IS NOT NULL,'blocked by dependent view: nothing dropped'; END $$;
DROP VIEW public.t_dep_view;
-- blocked by a function naming it
CREATE FUNCTION public.t_uses_lens() RETURNS int LANGUAGE sql AS $$ SELECT count(*)::int FROM public.v_costing_pricing_sku_scheme_comparison $$;
\set ON_ERROR_STOP off
\i ../candidates/R7_retire_all_scheme_comparison_api.sql
\set ON_ERROR_STOP on
ROLLBACK;
DO $$ BEGIN ASSERT to_regclass('public.v_costing_pricing_sku_scheme_comparison') IS NOT NULL,'blocked by function dependency'; END $$;
DROP FUNCTION public.t_uses_lens();
-- The reviewed pricing diagnosis is the one existing consumer that must survive.
CREATE VIEW public.v_costing_pricing_sku_status_diagnosis AS
 SELECT sum(period_marker)::integer AS viability_score FROM public.v_costing_pricing_sku_scheme_comparison;
GRANT SELECT ON public.v_costing_pricing_sku_status_diagnosis TO authenticated;
CREATE TABLE t.scheme_api_oid AS SELECT 'public.v_costing_pricing_sku_scheme_comparison'::regclass::oid AS oid;
-- Retire the public path while preserving the underlying object, ACL, and dependency.
\i ../candidates/R7_retire_all_scheme_comparison_api.sql
DO $$ BEGIN
 ASSERT to_regclass('public.v_costing_pricing_sku_scheme_comparison') IS NULL,'API view retired';
 ASSERT to_regclass('costing.v_sku_scheme_comparison_current') IS NOT NULL,'shared costing view kept';
 ASSERT to_regclass('costing_retention.v_costing_pricing_sku_scheme_comparison')::oid=(SELECT oid FROM t.scheme_api_oid),
   'relocation preserves the dependency and original OID';
 ASSERT (SELECT count(*) FROM costing_retention.retired_object_receipt WHERE object_name='public.v_costing_pricing_sku_scheme_comparison' AND definition LIKE '%v_sku_scheme_comparison_current%' AND acl LIKE '%authenticated%')=1,'definition and grants saved for rollback';
END $$;
\i ../candidates/R7_retire_all_scheme_comparison_api.sql
DO $$ BEGIN ASSERT (SELECT count(*) FROM costing_retention.retired_object_receipt)=1,'idempotent, no second receipt'; END $$;
SET ROLE authenticated;
DO $$ BEGIN
 ASSERT (SELECT viability_score FROM public.v_costing_pricing_sku_status_diagnosis)=1,'viability diagnosis remains callable';
 PERFORM t.fails($q$SELECT * FROM costing_retention.v_costing_pricing_sku_scheme_comparison$q$,'permission denied');
 PERFORM t.fails($q$SELECT * FROM costing_retention.retired_object_receipt$q$,'permission denied');
END $$;
RESET ROLE;
ALTER VIEW costing_retention.v_costing_pricing_sku_scheme_comparison SET SCHEMA public;
DO $$ BEGIN
 ASSERT 'public.v_costing_pricing_sku_scheme_comparison'::regclass::oid=(SELECT oid FROM t.scheme_api_oid),
   'rollback restores the old API path on the same object';
END $$;
\echo PASS 15_r7_server_candidate
