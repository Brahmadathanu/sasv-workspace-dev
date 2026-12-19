-- Rollback for the shared material readiness serving layer and the independent report adapter.
-- Restores the exact pre-deployment constraints_v1 / section_v1 captured by the serving-layer migration,
-- unschedules the two serving jobs, and removes every serving object. Departmental statement, render,
-- job 80, jobs 36-39/44, the evidence view and the legacy queue columns are untouched.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $rb$ DECLARE d record; BEGIN
 FOR d IN SELECT * FROM app_private.material_readiness_rollback_defs ORDER BY CASE name WHEN 'constraints_v1' THEN 1 ELSE 2 END LOOP
  IF md5(d.definition)<>d.definition_md5 THEN RAISE EXCEPTION 'Rollback definition corrupt: %',d.name; END IF;
  EXECUTE d.definition;
 END LOOP;
 IF to_regnamespace('cron') IS NOT NULL THEN
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname IN ('ei_material_readiness_refresh','ei_material_readiness_tick');
 END IF;
END $rb$;
DROP FUNCTION IF EXISTS public.ei_material_readiness_request_refresh_v1(text);
DROP FUNCTION IF EXISTS public.ei_material_readiness_status_v1();
DROP FUNCTION IF EXISTS app_private.material_readiness_tick(boolean);
DROP FUNCTION IF EXISTS app_private.material_readiness_serving_v1(boolean);
DROP FUNCTION IF EXISTS app_private.material_readiness_status_v1();
DROP FUNCTION IF EXISTS app_private.refresh_material_readiness_current(text);
DROP FUNCTION IF EXISTS app_private.material_readiness_source_fingerprint();
DROP TABLE IF EXISTS app_private.material_readiness_current;
DROP TABLE IF EXISTS app_private.material_readiness_control;
DROP TABLE IF EXISTS app_private.material_readiness_rollback_defs;
NOTIFY pgrst,'reload schema';
COMMIT;
