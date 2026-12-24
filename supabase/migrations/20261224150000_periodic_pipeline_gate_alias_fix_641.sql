-- Periodic report pipeline section (#641): forward-only correction of a name collision introduced by 20261222190036_ei_final_closure_evidence_correction_641.
--
-- DEFECT.  That migration patched periodic_private.section_v1 so the queue-gate lookup reads the whole snapshot row:
--     periodic_private.peq_gate_state_v1((array_agg(to_jsonb(s)))[1]) g  ...  FROM public.priority_queue_snapshot_current_month s
-- but section_v1 already declares a PL/pgSQL variable  s text:='PROVISIONAL'.  The statement therefore fails at run time with
-- SQLSTATE 42702 "column reference "s" is ambiguous".  The statement is reached only for the 'pipeline' section when the caller holds BOTH
-- production-execution-queue AND mrp-material-board and the materials lens (the owner and executives), so every ei_periodic_report_document_v1
-- call of such a caller returns HTTP 400, for daily, weekly and monthly reports alike.  Every other section, and the manufacturing statement, work.
--
-- CORRECTION.  Rename the table alias to qs in that one statement (alias only; no behaviour, grant, owner or setting changes).  Anchored,
-- each anchor must occur exactly once; the ACL is checked unchanged.  Idempotent: an already-corrected function is left alone.
-- Rollback: apply the inverse replacement (qs -> s) is NOT useful (it restores the defect); roll back by restoring the pre-image captured
-- by pg_get_functiondef before the apply, as for the previous migration.
SET LOCAL lock_timeout='15s'; SET LOCAL statement_timeout='5min';
DO $fix$
DECLARE
 fn constant regprocedure:='periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)';
 d text; acl text; r record; n int;
BEGIN
 SELECT proacl::text INTO acl FROM pg_proc WHERE oid=fn;
 d:=pg_get_functiondef(fn);
 IF position('to_jsonb(qs)' in d)>0 AND position('to_jsonb(s)' in d)=0 THEN RAISE NOTICE 'section_v1 pipeline alias already corrected'; RETURN; END IF;
 FOR r IN SELECT * FROM (VALUES
   (1,$o$periodic_private.peq_gate_state_v1((array_agg(to_jsonb(s)))[1]) g,$o$,
      $n$periodic_private.peq_gate_state_v1((array_agg(to_jsonb(qs)))[1]) g,$n$),
   (2,$o$FROM public.priority_queue_snapshot_current_month s$o$,
      $n$FROM public.priority_queue_snapshot_current_month qs$n$)
 ) t(i,o,n) ORDER BY i LOOP
  n:=(length(d)-length(replace(d,r.o,'')))/length(r.o);
  IF n<>1 THEN RAISE EXCEPTION 'section_v1 pipeline alias anchor % found % times, expected once', r.i, n; END IF;
  d:=replace(d,r.o,r.n);
 END LOOP;
 EXECUTE d;
 IF (SELECT proacl::text FROM pg_proc WHERE oid=fn) IS DISTINCT FROM acl THEN RAISE EXCEPTION 'section_v1 ACL changed'; END IF;
 IF position('to_jsonb(s)' in pg_get_functiondef(fn))>0 THEN RAISE EXCEPTION 'section_v1 still references the ambiguous alias'; END IF;
END $fix$;
