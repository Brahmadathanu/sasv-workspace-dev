-- IND final correction (#641): READ-ONLY production timing probe.  Run (as one execute_sql / psql call) immediately BEFORE the deployment (baseline) and again
-- immediately AFTER it (before any operational acceptance).  It creates nothing outside the session (a pg_temp function that disappears with it) and writes nothing.  The 8 s limit
-- of the 'authenticated' API role is applied to the verdict (a call over 4,000 ms, half of it, is a failure), the session's own statement timeout (120 s on the live project) bounds a runaway call.
-- Rollback thresholds (documented in IND_FINAL_SERVER_CORRECTION_RECEIPT_20261224.md): after the apply, ANY call with verdict ROLLBACK_NOW (an error, a timeout, or more than 4,000 ms
-- = half of the 8 s API limit) means the rollback script is executed at once; the preflight must show every call OK before the apply is started.
CREATE FUNCTION pg_temp.ind641_probe() RETURNS TABLE(call_label text, ms numeric, result_rows bigint, verdict text) LANGUAGE plpgsql AS $$
DECLARE r record; t0 timestamptz; n bigint; m date:=date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
 FOR r IN SELECT * FROM (VALUES
   ('ind_history_months_v1', 'SELECT * FROM app_private.ind_history_months_v1(%L::date,%L::date)', ARRAY[(m-interval '12 months')::date::text, m::text]),
   ('v_item_consumption_ind_monthly', 'SELECT * FROM public.v_item_consumption_ind_monthly', ARRAY[]::text[]),
   ('v_item_consumption_monthly_by_item', 'SELECT * FROM public.v_item_consumption_monthly_by_item', ARRAY[]::text[]),
   ('v_stock_current_by_item', 'SELECT * FROM public.v_stock_current_by_item', ARRAY[]::text[]),
   ('ind_requirement_core_v1', 'SELECT * FROM app_private.ind_requirement_core_v1(%L::date,%L::date,''hybrid'',true)', ARRAY[m::text,m::text]),
   ('ind_priority_v1', 'SELECT 1 WHERE periodic_private.ind_priority_v1(true) IS NOT NULL', ARRAY[]::text[]),
   ('exception_diagnostics_v1', 'SELECT 1 WHERE periodic_private.exception_diagnostics_v1(false) IS NOT NULL', ARRAY[]::text[]),
   ('proc_pec_s5_review_plan', 'SELECT * FROM public.proc_pec_s5_review_plan(%L::date,%L::date,5,''normal'',''hybrid'',true)', ARRAY[m::text,m::text]),
   ('ind_fy_close_readiness_v1', 'SELECT 1 WHERE app_private.ind_fy_close_readiness_v1(%L::date) IS NOT NULL', ARRAY[(app_private.ind_fy_start_v1(m))::text])
  ) v(l,q,a) LOOP
  call_label:=r.l; result_rows:=NULL;
  IF r.l='ind_fy_close_readiness_v1' AND to_regprocedure('app_private.ind_fy_close_readiness_v1(date)') IS NULL THEN ms:=NULL; verdict:='ABSENT (expected before the deployment)'; RETURN NEXT; CONTINUE; END IF;
  BEGIN
   t0:=clock_timestamp();
   EXECUTE 'SELECT count(*) FROM ('||CASE WHEN cardinality(r.a)=0 THEN r.q WHEN cardinality(r.a)=1 THEN format(r.q,r.a[1]) ELSE format(r.q,r.a[1],r.a[2]) END||') q' INTO n;
   ms:=round((extract(epoch FROM clock_timestamp()-t0)*1000)::numeric,1); result_rows:=n;
   verdict:=CASE WHEN ms>4000 THEN 'ROLLBACK_NOW (over 4,000 ms)' ELSE 'OK' END;
  EXCEPTION WHEN OTHERS THEN
   ms:=round((extract(epoch FROM clock_timestamp()-t0)*1000)::numeric,1);
   verdict:=CASE WHEN SQLSTATE='42501' THEN 'SKIPPED (needs an authenticated caller; the planner runs the same ind_requirement_core_v1 measured above)' ELSE 'ROLLBACK_NOW ('||SQLSTATE||' '||left(SQLERRM,80)||')' END;
  END;
  RETURN NEXT;
 END LOOP;
END $$;
SELECT * FROM pg_temp.ind641_probe();
