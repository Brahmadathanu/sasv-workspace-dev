-- READ-ONLY preflight. Run again at the actual coordinated cutover; do not assume historical hashes.
-- No DDL, no refreshing or scheduling mutations here.
DO $guard$
DECLARE x record; p regprocedure;
BEGIN
 FOR x IN SELECT * FROM (VALUES
 ('periodic_private.active_queue_coverage()','8b567669b76829d9be54e86fec20cd22','{postgres=X/postgres}'),
 ('periodic_private.constraints_v1(date)','762a79bcf9c47525f91f1f3b18f2262e','{postgres=X/postgres}'),
 ('periodic_private.render(jsonb,jsonb)','f9a6882675335b366c69702ba00bb335','{postgres=X/postgres}'),
 ('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)','c5592622645ebf58e671d912241c1016','{postgres=X/postgres}'),
 ('public.refresh_material_status_snapshots_current_month()','c20b11aeff00282303f76677b082b348','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),
 ('public.refresh_mv_production_priority_queue_current_month()','3e3e8538842df275df934df3fd626542','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),
 ('public.refresh_pm_reservation_snapshot_current_month()','f89f8911db9bd29a0ed89c7047cef9a5','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),
 ('public.refresh_priority_queue_snapshot()','ab50aadc3b0cd94a8d102dd2e82f1e41','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),
 ('public.refresh_rm_reservation_snapshot_current_month()','15a48bb42486a97f3184ff5fd05fd848','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}')
 ) AS v(signature,definition_hash,acl)
 LOOP
  p:=to_regprocedure(x.signature);
  IF p IS NULL OR NOT EXISTS(SELECT 1 FROM pg_proc f WHERE f.oid=p AND md5(pg_get_functiondef(f.oid))=x.definition_hash AND f.proacl::text=x.acl AND pg_get_userbyid(f.proowner)='postgres')
  THEN RAISE EXCEPTION 'Preimage differs: %',x.signature; END IF;
 END LOOP;
 IF NOT EXISTS(SELECT 1 FROM pg_class c WHERE c.oid=to_regclass('periodic_private.v_independent_stage_material_evidence')
   AND md5(pg_get_viewdef(c.oid,true))='f0a6a21fed9987570fc9217d79bea95d'
   AND c.relacl::text='{postgres=arwdDxtm/postgres}' AND c.reloptions @> ARRAY['security_invoker=true']
   AND pg_get_userbyid(c.relowner)='postgres') THEN
   RAISE EXCEPTION 'Independent evidence view preimage differs';
 END IF;
 IF to_regprocedure('periodic_private.departmental_statement(date,jsonb)') IS NOT NULL OR to_regprocedure('periodic_private.scheduled_month_end_capture(timestamptz)') IS NOT NULL
   OR to_regprocedure('public.refresh_priority_queue_snapshot_legacy()') IS NOT NULL THEN RAISE EXCEPTION 'Cutover objects already exist'; END IF;
 IF EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='priority_queue_snapshot_current_month' AND column_name IN ('rm_evidence_state','pm_evidence_state','evidence_lane','evidence_contract')) THEN RAISE EXCEPTION 'Evidence columns already exist'; END IF;
 IF EXISTS(SELECT 1 FROM cron.job WHERE jobname='ei_periodic_month_end_capture') THEN RAISE EXCEPTION 'Capture job already installed'; END IF;
 IF to_regprocedure('periodic_private.independent_material_evidence(boolean)') IS NOT NULL THEN RAISE EXCEPTION 'Private helper name already in use'; END IF;
 IF (SELECT count(*) FROM cron.job WHERE jobid IN (36,37,38,39,44) AND active)<>5 THEN RAISE EXCEPTION 'Refresh scheduling changed'; END IF;
 IF EXISTS(SELECT 1 FROM cron.job_run_details WHERE jobid IN (36,37,38,39,44) AND status='running') THEN RAISE EXCEPTION 'A scheduled refresh is running'; END IF;
END $guard$;
SELECT jobid,schedule,command,active FROM cron.job WHERE jobid IN (36,37,38,39,44) ORDER BY jobid;
