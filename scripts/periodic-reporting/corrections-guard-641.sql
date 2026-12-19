SET LOCAL lock_timeout='5s';
DO $guard$ BEGIN
 IF md5(pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure))<>'e69d0d9d568c1ca803acfc600e50ea01' THEN RAISE EXCEPTION 'Preimage drift: section_v1'; END IF;
 IF md5(pg_get_functiondef('periodic_private.render(jsonb,jsonb)'::regprocedure))<>'223ffe3093f7d518918f97304146339e' THEN RAISE EXCEPTION 'Preimage drift: render'; END IF;
 IF to_regprocedure('app_private.material_readiness_serving_v1(boolean)') IS NULL THEN RAISE EXCEPTION 'Serving layer missing'; END IF;
 IF (SELECT count(*) FROM cron.job WHERE jobid IN (36,37,38,39,44,80,81,82) AND active)<>8 THEN RAISE EXCEPTION 'Existing schedules drifted'; END IF;
END $guard$;
-- keep exact preimages for rollback
INSERT INTO app_private.material_readiness_rollback_defs(name,definition,definition_md5)
SELECT n||'_pre641',pg_get_functiondef(o::regprocedure),md5(pg_get_functiondef(o::regprocedure)) FROM (VALUES
 ('section_v1','periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'),
 ('sales','periodic_private.sales(date,date)'),('plan','periodic_private.plan(date,date)'),
 ('fingerprint','app_private.material_readiness_source_fingerprint()')) v(n,o);

