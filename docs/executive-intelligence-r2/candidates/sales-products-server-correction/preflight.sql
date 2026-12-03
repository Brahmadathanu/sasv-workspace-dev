-- Read-only production readback before independent approval or activation.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '2s';

SELECT n.nspname AS schema_name, p.proname, md5(pg_get_functiondef(p.oid)) AS definition_md5,
       p.proconfig AS settings, pg_get_userbyid(p.proowner) AS owner, p.proacl AS acl
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE p.proname IN ('ei_sales_territory', 'ei_sales_territory_fast',
                    'ei_sales_territory_legacy', 'ei_sales_territory_products', 'ei_sales_territory_products_corrected')
  AND n.nspname IN ('app_private', 'public')
ORDER BY n.nspname, p.proname;

SELECT state.ready,
       to_regclass('app_private.ei_sales_fact') IS NOT NULL AS has_fact,
       to_regclass('app_private.ei_sales_month_cell') IS NOT NULL AS has_month_cells,
       to_regclass('app_private.ei_sales_month_party') IS NOT NULL AS has_month_parties
FROM app_private.ei_sales_month_state state;

SELECT t.tgname, t.tgenabled
FROM pg_trigger t
WHERE t.tgrelid IN ('public.tally_sales_vreg_snapshot'::regclass, 'app_private.ei_sales_fact'::regclass)
  AND NOT t.tgisinternal AND t.tgname LIKE '%ei_sales%'
ORDER BY t.tgname;

ROLLBACK;
