-- Run through psql as the existing trusted postgres reporting operator.
-- Supply area, slot and valid_until from the domain's authorized evidence workflow.
-- Keep psql autocommit enabled so separate subjects publish independently.
\set ON_ERROR_STOP on
WITH requested AS (
  SELECT :'area'::text area, :'slot'::timestamptz slot, :'valid_until'::timestamptz valid_until
)
SELECT format('SELECT app_private.ei_alerts_refresh(%L::uuid,%L,%L::timestamptz,%L::timestamptz)',
  u.id,r.area,r.slot,r.valid_until)
FROM requested r CROSS JOIN auth.users u
WHERE r.area IN ('FINANCE','FINISHED_GOODS','MATERIALS','PRODUCTION','SALES')
AND NOT coalesce(u.is_anonymous,false)
AND coalesce(u.banned_until,'-infinity'::timestamptz)<=statement_timestamp()
AND EXISTS (
  SELECT FROM (VALUES ('module:executive-mis-dashboard'),('role:ei-lens-alerts'),
    ('role:ei-lens-'||replace(lower(r.area),'_','-'))) req(target)
  HAVING bool_and(public.app_has_permission_core(u.id,req.target,'view')
                  OR public.app_has_permission_core(u.id,req.target,'edit'))
)
ORDER BY u.id
\gexec
