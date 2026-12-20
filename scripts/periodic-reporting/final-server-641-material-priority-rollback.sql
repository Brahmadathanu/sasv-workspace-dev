-- Reverses 20261220150000_ei_periodic_final_server_641_material_priority.sql (section_v1 hooks, then its two private functions).
DO $rb$
DECLARE d text; n text; acl text;
 h1 constant text:='v:=public.ei_production_performance(mode,f,d,p_limit=>lim,p_offset=>offn,p_export=>complete);';
 h2 constant text:='src:=''independent_stage_material_evidence+queue_allocation_diagnostics'';';
BEGIN
 SELECT proacl::text INTO acl FROM pg_proc WHERE oid='periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure;
 d:=pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure);
 n:=replace(d,h1||' v:=periodic_private.production_activity_state(v,mode,f,d);',h1);
 n:=replace(n,h2||' v:=v||jsonb_build_object(''material_priority_v1'',periodic_private.material_priority_v1(v->''rows'',v->''rm_material_priority'',complete)||jsonb_build_object(''requirement_exceptions'',periodic_private.requirement_exceptions_v1(v->''independent_material_evidence'')));',h2);
 IF n<>d THEN EXECUTE n; END IF;
 IF (SELECT proacl::text FROM pg_proc WHERE oid='periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure) IS DISTINCT FROM acl THEN RAISE EXCEPTION 'section_v1 ACL changed'; END IF;
END $rb$;
DROP FUNCTION IF EXISTS periodic_private.material_priority_v1(jsonb,jsonb,boolean);
DROP FUNCTION IF EXISTS periodic_private.requirement_exceptions_v1(jsonb);
DROP FUNCTION IF EXISTS periodic_private.production_activity_state(jsonb,text,date,date);
