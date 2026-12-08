SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
SET LOCAL search_path=public,pg_catalog;
LOCK TABLE public.industries_installed_capacity_product_group_map, public.industries_installed_capacity, public.industries_sku_rate_fallback, public.industries_monthly_sku_basis IN ACCESS EXCLUSIVE MODE;
DO $guard$ DECLARE r record; BEGIN
IF to_regnamespace('retirement_recovery_20261207') IS NOT NULL THEN RAISE EXCEPTION 'Recovery schema already exists'; END IF;
FOR r IN SELECT * FROM (VALUES ('v_industries_monthly_submission','b8198e0d43cc693af3aeefa309a08787'),('v_industries_monthly_product_group','eebe7e78476a57304525ceed161e90c5'),('v_industries_monthly_product','8ba2e9982fd85523a3a90aef49b08695'),('v_industries_monthly_sku_valued','3ea772c86b5eca34ac1ba1572acf8985'),('v_industries_sku_canonical_rate','f63f42270b281cdd8ab8f9e6665b0927')) x(name,hash) LOOP
IF md5(pg_get_viewdef(to_regclass('public.'||r.name),true)) IS DISTINCT FROM r.hash THEN RAISE EXCEPTION 'Unexpected definition %',r.name; END IF;
END LOOP;
END $guard$;
CREATE SCHEMA retirement_recovery_20261207 AUTHORIZATION postgres;
REVOKE ALL ON SCHEMA retirement_recovery_20261207 FROM PUBLIC, anon, authenticated, service_role;
CREATE TABLE retirement_recovery_20261207.object_recovery AS
SELECT c.relname, c.relkind, c.relowner::regrole::text AS owner_name, c.relacl::text AS original_acl, c.reloptions, CASE WHEN c.relkind='v' THEN pg_get_viewdef(c.oid,true) END AS definition, obj_description(c.oid,'pg_class') AS comment_text
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname IN ('v_industries_monthly_submission','v_industries_monthly_product_group','v_industries_monthly_product','v_industries_monthly_sku_valued','v_industries_sku_canonical_rate','industries_installed_capacity_product_group_map','industries_installed_capacity','industries_sku_rate_fallback','industries_monthly_sku_basis');
ALTER TABLE retirement_recovery_20261207.object_recovery ENABLE ROW LEVEL SECURITY;
DROP VIEW public.v_industries_monthly_submission RESTRICT;
DROP VIEW public.v_industries_monthly_product_group RESTRICT;
DROP VIEW public.v_industries_monthly_product RESTRICT;
DROP VIEW public.v_industries_monthly_sku_valued RESTRICT;
DROP VIEW public.v_industries_sku_canonical_rate RESTRICT;
ALTER TABLE public.industries_installed_capacity_product_group_map SET SCHEMA retirement_recovery_20261207;
ALTER TABLE public.industries_installed_capacity SET SCHEMA retirement_recovery_20261207;
ALTER TABLE public.industries_sku_rate_fallback SET SCHEMA retirement_recovery_20261207;
ALTER TABLE public.industries_monthly_sku_basis SET SCHEMA retirement_recovery_20261207;
REVOKE ALL ON ALL TABLES IN SCHEMA retirement_recovery_20261207 FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA retirement_recovery_20261207 FROM PUBLIC, anon, authenticated, service_role;
DO $post$ BEGIN
IF (SELECT count(*) FROM retirement_recovery_20261207.object_recovery) <> 9 THEN RAISE EXCEPTION 'Recovery metadata incomplete'; END IF;
IF EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN ('v_industries_monthly_submission','v_industries_monthly_product_group','v_industries_monthly_product','v_industries_monthly_sku_valued','v_industries_sku_canonical_rate','industries_installed_capacity_product_group_map','industries_installed_capacity','industries_sku_rate_fallback','industries_monthly_sku_basis')) THEN RAISE EXCEPTION 'Public retirement incomplete'; END IF;
END $post$;
