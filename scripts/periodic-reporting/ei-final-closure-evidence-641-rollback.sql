-- Rollback for supabase/migrations/20261222190036_ei_final_closure_evidence_correction_641.sql.
-- Restores the three prior definitions recorded by the migration and removes its new private functions.
-- Disposable fixtures and an owner-authorised production rollback only. Run in one transaction (psql -1).
\set ON_ERROR_STOP on
DO $rollback$
DECLARE r record; n int:=0;
BEGIN
 IF to_regprocedure('app_private.ind_requirement_core_v1(date,date,text,boolean)') IS NULL THEN RAISE EXCEPTION 'candidate not installed'; END IF;
 FOR r IN SELECT d.definition,d.definition_md5,v.fn FROM app_private.material_readiness_rollback_defs d JOIN (VALUES
   ('section_v1_pre641e','periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'),
   ('active_queue_coverage_pre641e','periodic_private.active_queue_coverage()'),
   ('pec_s5_unified_plan_pre641e','public.proc_pec_s5_unified_plan(date,date,integer,text,text,boolean)')) v(n,fn) ON v.n=d.name LOOP
  EXECUTE r.definition;
  IF md5(pg_get_functiondef(r.fn::regprocedure))<>r.definition_md5 THEN RAISE EXCEPTION 'definition not restored: %',r.fn; END IF;
  n:=n+1;
 END LOOP;
 IF n<>3 THEN RAISE EXCEPTION 'expected 3 stored definitions, found %',n; END IF;
END $rollback$;
DROP FUNCTION periodic_private.exception_diagnostics_v1(boolean);
DROP FUNCTION periodic_private.requirement_assessment_v1(jsonb);
DROP FUNCTION periodic_private.ind_priority_v1(boolean);
DROP FUNCTION periodic_private.peq_gate_summary_v1();
DROP FUNCTION periodic_private.peq_batches_v1();
DROP FUNCTION periodic_private.peq_gate_state_v1(jsonb);
DROP FUNCTION app_private.ind_requirement_core_v1(date,date,text,boolean);
DROP FUNCTION app_private.ind_history_months_v1(date,date);
DELETE FROM app_private.material_readiness_rollback_defs WHERE name LIKE '%\_pre641e';
