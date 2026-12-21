-- Rollback of 20261220022120_monitor_ro_least_privilege_role (disable the external checker first).
DROP SCHEMA IF EXISTS monitor CASCADE;
DO $r$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='monitor_ro') THEN
  EXECUTE 'DROP OWNED BY monitor_ro'; EXECUTE 'DROP ROLE monitor_ro'; END IF; END $r$;
-- (NOLOGIN step 20261220023308 needs no separate rollback; dropping the role removes it.)
