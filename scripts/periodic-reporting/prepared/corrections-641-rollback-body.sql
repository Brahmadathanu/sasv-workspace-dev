-- Restores the exact pre-#641 definitions captured by the corrections migration and drops every helper added by it.
DO $rb$ DECLARE d record; BEGIN
 FOR d IN SELECT * FROM app_private.material_readiness_rollback_defs WHERE name LIKE '%\_pre641' ORDER BY CASE name WHEN 'section_v1_pre641' THEN 9 ELSE 1 END LOOP
  IF md5(d.definition)<>d.definition_md5 THEN RAISE EXCEPTION 'Rollback definition corrupt: %',d.name; END IF;
  EXECUTE d.definition;
 END LOOP;
 DELETE FROM app_private.material_readiness_rollback_defs WHERE name LIKE '%\_pre641';
END $rb$;
DROP FUNCTION IF EXISTS app_private.material_readiness_dependency_audit();
DROP FUNCTION IF EXISTS app_private.material_readiness_dependency_revision();
DROP FUNCTION IF EXISTS app_private.material_readiness_dependency_catalog();
DROP FUNCTION IF EXISTS periodic_private.sales_availability(date,date);
