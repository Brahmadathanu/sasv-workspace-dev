-- Rollback of 20261224150000_periodic_pipeline_gate_alias_fix_641 (#641): restores the pre-correction section_v1 (the 42702 defect) and removes ONLY this ledger row, atomically.
-- Use only after a post-commit regression.  Production pre-image: md5(pg_get_functiondef) = 98f6f434cff91604ca942e19ddfb9c59, length 25912, owner postgres,
-- ACL {postgres=X/postgres}, SECURITY INVOKER, SET search_path=pg_catalog, STABLE, PARALLEL UNSAFE.
SET LOCAL lock_timeout='15s'; SET LOCAL statement_timeout='5min';
DO $rb$
DECLARE fn constant regprocedure:='periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'; d text; acl text; r record; n int;
BEGIN
 SELECT proacl::text INTO acl FROM pg_proc WHERE oid=fn;
 d:=pg_get_functiondef(fn);
 IF position('to_jsonb(s)' in d)>0 THEN RAISE NOTICE 'already at the pre-image'; RETURN; END IF;
 FOR r IN SELECT * FROM (VALUES
   (1,$o$periodic_private.peq_gate_state_v1((array_agg(to_jsonb(qs)))[1]) g,$o$,$n$periodic_private.peq_gate_state_v1((array_agg(to_jsonb(s)))[1]) g,$n$),
   (2,$o$FROM public.priority_queue_snapshot_current_month qs$o$,$n$FROM public.priority_queue_snapshot_current_month s$n$)) t(i,o,n) ORDER BY i LOOP
  n:=(length(d)-length(replace(d,r.o,'')))/length(r.o);
  IF n<>1 THEN RAISE EXCEPTION 'rollback anchor % found % times', r.i, n; END IF;
  d:=replace(d,r.o,r.n);
 END LOOP;
 EXECUTE d;
 IF (SELECT proacl::text FROM pg_proc WHERE oid=fn) IS DISTINCT FROM acl THEN RAISE EXCEPTION 'ACL changed'; END IF;
 IF md5(pg_get_functiondef(fn))<>'98f6f434cff91604ca942e19ddfb9c59' THEN RAISE EXCEPTION 'restored definition is not the captured pre-image'; END IF;
END $rb$;
DELETE FROM supabase_migrations.schema_migrations WHERE version='20261224150000' AND name='periodic_pipeline_gate_alias_fix_641';
