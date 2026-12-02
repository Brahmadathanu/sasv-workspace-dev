-- Restore the exact legacy readers (names, bodies, ACLs) and stop dispatching to the month state.
BEGIN;
SET LOCAL lock_timeout='5s';
DROP FUNCTION app_private.ei_sales_territory(date,date,text,text,jsonb,text,integer,integer,boolean,boolean,text);
ALTER FUNCTION app_private.ei_sales_territory_legacy(date,date,text,text,jsonb,text,integer,integer,boolean,boolean,text) RENAME TO ei_sales_territory;
GRANT EXECUTE ON FUNCTION app_private.ei_sales_territory(date,date,text,text,jsonb,text,integer,integer,boolean,boolean,text) TO authenticated;
DROP FUNCTION public.ei_sales_verified_months(date,date,integer,integer,bigint,integer);
ALTER FUNCTION public.ei_sales_verified_months_legacy(date,date,integer,integer,bigint,integer) RENAME TO ei_sales_verified_months;
GRANT EXECUTE ON FUNCTION public.ei_sales_verified_months(date,date,integer,integer,bigint,integer) TO authenticated,service_role;
COMMIT;
