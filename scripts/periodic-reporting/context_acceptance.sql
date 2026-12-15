\set ON_ERROR_STOP on
-- Run ONLY in an isolated disposable database after loading candidate_v1.sql.
-- The fixture harness must supply authenticated claims for an EI-authorized test actor.
BEGIN;
DO $$
DECLARE c jsonb; s jsonb;
BEGIN
 c:=public.ei_periodic_report_context_v1('daily',date '2026-12-14');
 ASSERT c->>'from'='2026-12-14' AND c->>'to'='2026-12-14';
 ASSERT (c->>'start_inclusive')::timestamptz=timestamptz '2026-12-13 18:30:00+00';
 ASSERT (c->>'end_exclusive')::timestamptz=timestamptz '2026-12-14 18:30:00+00';
 ASSERT c->>'publication_state'='DRAFT';
 c:=public.ei_periodic_report_context_v1('weekly',date '2026-12-13');
 ASSERT c->>'from'='2026-12-07' AND c->>'previous_from'='2026-11-30';
 c:=public.ei_periodic_report_context_v1('monthly',date '2026-11-30');
 ASSERT c->>'from'='2026-11-01' AND c->>'fy_from'='2026-04-01';
 c:=public.ei_periodic_report_context_v1('monthly',date '2026-03-31');
 ASSERT c->>'fy_from'='2025-04-01';
 BEGIN
 PERFORM public.ei_periodic_report_context_v1('weekly',date '2026-12-14');
 RAISE EXCEPTION 'Invalid weekly date accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN
 PERFORM public.ei_periodic_report_context_v1('monthly',date '2026-11-29');
 RAISE EXCEPTION 'Invalid monthly date accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN
 PERFORM public.ei_periodic_report_section_v1('daily',date '2026-12-14','sales',201,0);
 RAISE EXCEPTION 'Invalid page accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 s:=public.ei_periodic_report_section_v1('wip',date '2026-11-30','wip');
 ASSERT s->>'status' IN ('UNAVAILABLE','WITHHELD');
 ASSERT s->'data'='null'::jsonb;
 ASSERT NOT has_function_privilege('anon','public.ei_periodic_report_context_v1(text,date)','execute');
 ASSERT NOT has_function_privilege('anon','public.ei_periodic_report_section_v1(text,date,text,integer,integer)','execute');
END $$;
ROLLBACK;
