-- Restore the exact legacy History function (name, body, ACL) and drop the state-backed period groups.
BEGIN;
SET LOCAL lock_timeout='5s';
DROP FUNCTION public.ei_sales_history(date,integer,text,integer,integer,bigint,integer,boolean,text,text,integer,integer,integer,integer,integer,integer,boolean);
ALTER FUNCTION public.ei_sales_history_legacy(date,integer,text,integer,integer,bigint,integer,boolean,text,text,integer,integer,integer,integer,integer,integer,boolean) RENAME TO ei_sales_history;
GRANT EXECUTE ON FUNCTION public.ei_sales_history(date,integer,text,integer,integer,bigint,integer,boolean,text,text,integer,integer,integer,integer,integer,integer,boolean) TO authenticated,service_role;
DROP FUNCTION public.ei_sales_period_groups(date,date,integer,integer,bigint,integer);
COMMIT;
