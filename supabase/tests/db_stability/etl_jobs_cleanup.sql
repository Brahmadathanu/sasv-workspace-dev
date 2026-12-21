-- Regression test for 20261220021133_etl_jobs_batched_cleanup. Safe on production: the DO block always ends with RAISE EXCEPTION,
-- which rolls back every row it inserted (and the one row the end-to-end batch call deletes). Expected: 'RESULT: PASS ...'.
-- Note: etl_jobs has an insert trigger that rewrites params.validation_status, vreg_date_extracted and error_text on done rows, so those
-- protections are asserted against REAL rows (section 2) rather than synthetic ones; the trigger is not disabled (it needs a table lock).
DO $t$
DECLARE
  old_ts timestamptz := now() - interval '100 days';
  fy date := make_date(CASE WHEN extract(month FROM (now() AT TIME ZONE 'Asia/Kolkata'))>=4 THEN extract(year FROM (now() AT TIME ZONE 'Asia/Kolkata'))::int ELSE extract(year FROM (now() AT TIME ZONE 'Asia/Kolkata'))::int-1 END,4,1);
  got text; r jsonb; fails text := ''; n bigint;
BEGIN
  -- 1. synthetic rows: only zz1 may be a candidate
  INSERT INTO public.etl_jobs(job_type,params,status,created_at,started_at,finished_at,error_text,idempotency_key)
  VALUES
   ('ZZ_TEST','{}','done',old_ts,old_ts,old_ts,NULL,'zz1|run=T1'),
   ('ZZ_TEST','{}','queued',old_ts,NULL,NULL,NULL,'zz2|run=T2'),
   ('ZZ_TEST','{}','in_progress',old_ts,old_ts,NULL,NULL,'zz3|run=T3'),
   ('ZZ_TEST','{}','error',old_ts,old_ts,old_ts,'boom','zz4|run=T4'),
   ('ZZ_TEST','{}','done',now()-interval '1 day',now(),now(),NULL,'zz6|run=T6');
  SELECT string_agg(j.idempotency_key,',' ORDER BY j.idempotency_key) INTO got FROM app_private.etl_jobs_cleanup_candidates(60) c JOIN public.etl_jobs j USING (id) WHERE j.job_type='ZZ_TEST';
  IF got IS DISTINCT FROM 'zz1|run=T1' THEN fails := fails || ' synthetic_candidates=['||coalesce(got,'')||']'; END IF;
  -- 2. real rows: no candidate is protected
  SELECT count(*) INTO n FROM app_private.etl_jobs_cleanup_candidates(60) c JOIN public.etl_jobs j USING (id) WHERE j.status<>'done'; IF n>0 THEN fails:=fails||' non_done_candidates'; END IF;
  SELECT count(*) INTO n FROM app_private.etl_jobs_cleanup_candidates(60) c JOIN public.etl_jobs j USING (id) WHERE j.error_text IS NOT NULL; IF n>0 THEN fails:=fails||' error_text_candidates'; END IF;
  SELECT count(*) INTO n FROM app_private.etl_jobs_cleanup_candidates(60) c JOIN public.etl_jobs j USING (id) WHERE coalesce(j.params->>'validation_status','ACCEPTED')<>'ACCEPTED'; IF n>0 THEN fails:=fails||' unvalidated_candidates'; END IF;
  SELECT count(*) INTO n FROM app_private.etl_jobs_cleanup_candidates(60) c JOIN public.etl_jobs j USING (id) WHERE j.vreg_date_extracted >= fy; IF n>0 THEN fails:=fails||' current_fy_vreg_candidates'; END IF;
  SELECT count(*) INTO n FROM app_private.etl_jobs_cleanup_candidates(60) c WHERE c.created_at >= now()-interval '60 days'; IF n>0 THEN fails:=fails||' recent_candidates'; END IF;
  -- independent re-derivation of the rule must equal the function
  SELECT count(*) INTO n FROM (
     (SELECT id FROM public.etl_jobs WHERE status='done' AND finished_at IS NOT NULL AND created_at<now()-interval '60 days' AND error_text IS NULL
        AND coalesce(params->>'validation_status','ACCEPTED')='ACCEPTED' AND (vreg_date_extracted IS NULL OR vreg_date_extracted<fy)
      EXCEPT SELECT id FROM app_private.etl_jobs_cleanup_candidates(60))
     UNION ALL
     (SELECT id FROM app_private.etl_jobs_cleanup_candidates(60)
      EXCEPT SELECT id FROM public.etl_jobs WHERE status='done' AND finished_at IS NOT NULL AND created_at<now()-interval '60 days' AND error_text IS NULL
        AND coalesce(params->>'validation_status','ACCEPTED')='ACCEPTED' AND (vreg_date_extracted IS NULL OR vreg_date_extracted<fy))) d;
  IF n>0 THEN fails:=fails||' rule_mismatch_'||n; END IF;
  -- 3. guard rails
  BEGIN PERFORM app_private.cleanup_etl_jobs_batch(10, 100); fails := fails || ' accepted_p_days_10'; EXCEPTION WHEN sqlstate '22023' THEN NULL; END;
  BEGIN PERFORM app_private.cleanup_etl_jobs_batch(60, 5001); fails := fails || ' accepted_batch_5001'; EXCEPTION WHEN sqlstate '22023' THEN NULL; END;
  -- 4. end-to-end (deletes at most 1 row; rolled back below)
  r := app_private.cleanup_etl_jobs_batch(60, 1);
  IF r->>'outcome' NOT IN ('DELETED','DEFERRED_BUSY') OR coalesce((r->>'deleted')::int,0) > 1 THEN fails := fails || ' unexpected_result_'||r::text; END IF;
  -- 5. ACLs and schedule
  IF has_function_privilege('authenticated','app_private.cleanup_etl_jobs_batch(integer,integer)','EXECUTE')
     OR has_function_privilege('anon','app_private.cleanup_etl_jobs_batch(integer,integer)','EXECUTE')
     OR has_function_privilege('authenticated','public.cleanup_old_jobs(integer)','EXECUTE')
     OR has_function_privilege('anon','public.cleanup_old_jobs(integer)','EXECUTE') THEN fails := fails || ' acl_too_wide'; END IF;
  IF (SELECT count(*) FROM cron.job WHERE jobname='etl_jobs_cleanup_batched_night' AND active)<>1 THEN fails := fails || ' job_missing'; END IF;
  RAISE EXCEPTION 'RESULT: % (batch=%)', CASE WHEN fails='' THEN 'PASS' ELSE 'FAIL:'||fails END, r;
END $t$;
