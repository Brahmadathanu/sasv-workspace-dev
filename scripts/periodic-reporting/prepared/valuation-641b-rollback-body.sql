-- Restores the exact pre-valuation definitions captured by the 641b migration and drops every helper added by it. Statement/section behaviour returns to the
-- state before this change; no data is touched.
DO $rb$ DECLARE d record; BEGIN
 FOR d IN SELECT * FROM app_private.material_readiness_rollback_defs WHERE name LIKE '%\_pre641b' ORDER BY CASE name WHEN 'section_v1_pre641b' THEN 9 ELSE 1 END LOOP
  IF md5(d.definition)<>d.definition_md5 THEN RAISE EXCEPTION 'Rollback definition corrupt: %',d.name; END IF;
  EXECUTE d.definition;
 END LOOP;
 DELETE FROM app_private.material_readiness_rollback_defs WHERE name LIKE '%\_pre641b';
END $rb$;
DROP FUNCTION IF EXISTS periodic_private.dept_valuation_overlay(date,timestamptz,bigint,jsonb);
DROP FUNCTION IF EXISTS periodic_private.dept_valuation_candidates(bigint);
DROP FUNCTION IF EXISTS periodic_private.dept_balance_evidence(text,bigint,text,bigint,date,timestamptz);
DROP FUNCTION IF EXISTS periodic_private.dept_negative_bottled_diagnosis(bigint,text,bigint,date,timestamptz);
DROP FUNCTION IF EXISTS periodic_private.rm_material_priority(boolean);
DROP FUNCTION IF EXISTS periodic_private.rm_priority_lines();
DROP FUNCTION IF EXISTS periodic_private.sales_raw_unmapped(date,date);
