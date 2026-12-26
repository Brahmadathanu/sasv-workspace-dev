-- Rollback of P5 (20261228100000, material refresh sequence, #641).  Roll back P4 FIRST if it is applied: P4 reads the objects dropped here.
-- Restores the two replaced functions and the seven separate jobs from app_private.r3_rollback_defs (part 5) and removes the new jobs, functions and tables.
-- The snapshot data written by published generations stays: it is ordinary current-month data that the old jobs overwrite.  Ledger row removal is a separate step.
SET LOCAL lock_timeout='15s'; SET LOCAL statement_timeout='5min';

DO $restore$
DECLARE r record; j record; n int;
BEGIN
 IF to_regprocedure('periodic_private.material_shortage_population_v1()') IS NOT NULL THEN RAISE EXCEPTION 'P5 rollback refused: roll back P4 first'; END IF;
 SELECT count(*) INTO n FROM app_private.r3_rollback_defs WHERE part=5;
 IF n<>9 THEN RAISE EXCEPTION 'P5 rollback: expected 9 captured rows, found %',n; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('ei_material_refresh_sequence'));
 PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname IN ('ei_material_refresh_tick','ei_material_refresh_scheduled_0330_IST','ei_material_refresh_scheduled_1130_IST');
 FOR r IN SELECT signature, definition, def_md5, acl FROM app_private.r3_rollback_defs WHERE part=5 AND signature NOT LIKE 'cron:%' LOOP
  EXECUTE r.definition;
  IF md5(pg_get_functiondef(r.signature::regprocedure)) IS DISTINCT FROM r.def_md5 THEN RAISE EXCEPTION 'P5 rollback: % not restored exactly',r.signature; END IF;
  IF (SELECT proacl::text FROM pg_proc WHERE oid=r.signature::regprocedure) IS DISTINCT FROM r.acl THEN RAISE EXCEPTION 'P5 rollback: permissions of % differ',r.signature; END IF;
 END LOOP;
 FOR r IN SELECT substr(signature,6) name, definition::jsonb d FROM app_private.r3_rollback_defs WHERE part=5 AND signature LIKE 'cron:%' LOOP
  SELECT * INTO j FROM cron.job WHERE jobname=r.name;
  IF NOT FOUND OR j.schedule<>r.d->>'schedule' OR j.command<>r.d->>'command' THEN RAISE EXCEPTION 'P5 rollback: job % changed since P5; restore it by hand',r.name; END IF;
  PERFORM cron.alter_job(j.jobid, active:=(r.d->>'active')::boolean);
 END LOOP;
 DELETE FROM app_private.r3_rollback_defs WHERE part=5;
END $restore$;

DROP FUNCTION app_private.material_refresh_tick();
DROP FUNCTION app_private.material_refresh_request_run_v1(text);
DROP FUNCTION app_private.run_material_refresh_v1(text);
DROP FUNCTION app_private.material_set_stamps_v1(date);
DROP FUNCTION app_private.material_stock_loads_running_v1();
DROP FUNCTION app_private.material_stock_digest_v1();
DROP TABLE app_private.material_refresh_generation, app_private.material_refresh_event, app_private.material_refresh_request, app_private.material_refresh_state;
