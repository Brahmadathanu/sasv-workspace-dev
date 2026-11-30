-- This prerequisite exists in the production baseline without a registered migration.
-- Supply the observed definition only when replay starts from a baseline without it.
DO $baseline$
BEGIN
 IF to_regprocedure('public.vreg_company_for_date(date)') IS NULL THEN
CREATE FUNCTION public.vreg_company_for_date(p_date date)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'public', 'public', 'pg_temp'
AS $function$
  with fy as (
    select case
             when extract(month from p_date) >= 4
               then extract(year from p_date)::int
             else extract(year from p_date)::int - 1
           end as fy_start_year
  )
  select format('SASV %s-%s', fy_start_year, fy_start_year + 1)
  from fy;
$function$;
 END IF;
END;
$baseline$;
