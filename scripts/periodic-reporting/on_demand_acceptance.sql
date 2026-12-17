\set ON_ERROR_STOP on
-- Disposable cluster ONLY, after fixture.sql and candidate_v1.sql.
DO $$ BEGIN
 IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
END $$;
\ir ../../supabase/migrations/20261216105254_ei_periodic_report_on_demand_v1.sql
BEGIN;
CREATE TEMP TABLE original_count AS SELECT count(*) n FROM periodic_private.snapshots;
SET LOCAL ROLE authenticated;
SET LOCAL test.actor='00000000-0000-0000-0000-000000000001';
SET LOCAL test.entry='yes';
SET LOCAL "test.full"='yes';
SET LOCAL test.ops='yes';
SET LOCAL test.export='yes';
SET LOCAL test.finance_export='yes';
DO $$
DECLARE d jsonb; k text; e date; s text;
BEGIN
 ASSERT NOT has_function_privilege('anon','public.ei_periodic_report_document_v1(text,date)','execute');
 ASSERT NOT has_function_privilege('service_role','public.ei_periodic_report_document_v1(text,date)','execute');
 ASSERT (SELECT 'statement_timeout=30s'=ANY(proconfig) FROM pg_proc WHERE oid='public.ei_periodic_report_document_v1(text,date)'::regprocedure);
 FOR k,e IN VALUES ('daily',date '2026-12-14'),('weekly',date '2026-12-13'),('monthly',date '2026-11-30') LOOP
   d:=public.ei_periodic_report_document_v1(k,e);
   ASSERT d->>'kind'=k AND d->>'generation_state'='ON_DEMAND' AND d->>'audience'='REQUESTER_ONLY';
   ASSERT NOT (d ?| ARRAY['snapshot_id','published_at','publication_state','capabilities']);
   ASSERT d#>>'{sections,collections,status}'='COMING_SOON' AND d#>>'{sections,payments,status}'='COMING_SOON';
   IF k='monthly' THEN ASSERT d#>>'{sections,profitability,status}'='COMING_SOON'; END IF;
   IF k='weekly' THEN ASSERT jsonb_array_length(d#>'{sections,sales_daily,data,rows}')=7; END IF;
 END LOOP;
 BEGIN PERFORM public.ei_periodic_report_document_v1('wip','2026-11-30'); RAISE EXCEPTION 'missing close accepted'; EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL; END;
 BEGIN PERFORM public.ei_periodic_report_document_v1('weekly','2026-12-14'); RAISE EXCEPTION 'invalid period accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 FOREACH s IN ARRAY ARRAY['export','finance_export','entry'] LOOP
  PERFORM set_config('test.'||s,'no',true);
  BEGIN PERFORM public.ei_periodic_report_document_v1('daily','2026-12-14'); RAISE EXCEPTION 'denial expected: %',s; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('test.'||s,'yes',true);
 END LOOP;
 PERFORM set_config('test.external','yes',true);
 BEGIN PERFORM public.ei_periodic_report_document_v1('daily','2026-12-14'); RAISE EXCEPTION 'external accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('test.external','no',true);
END $$;
RESET ROLE;
DO $$ BEGIN ASSERT (SELECT count(*) FROM periodic_private.snapshots)=(SELECT n FROM original_count); END $$;
INSERT INTO periodic_private.wip_close VALUES ('2026-11-30','2026-12-01 00:00+05:30','fixture',
 '[{"item":"A","report_uom":"L","stage":"bulk","uom":"L","qty":2,"rate":3}]',
 '[[1,"A","L",2,3,6,0,0,0,0,0,0,6]]','isolated fixture');
SET LOCAL ROLE authenticated;
DO $$ DECLARE d jsonb; saved jsonb; i uuid; BEGIN
 d:=public.ei_periodic_report_document_v1('wip','2026-11-30');
 ASSERT d#>>'{sections,wip,status}'='CERTIFIED' AND (d#>>'{sections,wip,data,totals,3}')::numeric=6;
 d:=public.ei_periodic_report_document_v1('monthly','2026-11-30');
 i:=public.ei_periodic_generate_v1('monthly','2026-11-30'); saved:=public.ei_periodic_retrieve_v1(i);
 ASSERT d->'sections'=saved->'sections';
END $$;
RESET ROLE;
DO $$ BEGIN ASSERT (SELECT count(*) FROM periodic_private.snapshots)=(SELECT n+1 FROM original_count); END $$;
ROLLBACK;

\ir pipeline_materials_acceptance.sql
