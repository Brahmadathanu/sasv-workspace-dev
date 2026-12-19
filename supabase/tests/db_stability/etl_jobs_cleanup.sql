-- Regression test for 20261219120000_etl_jobs_batched_cleanup (run AFTER it is applied).
-- Safe to run on production: every row it creates is inside a DO block that ends by raising an exception, which rolls the
-- whole block back; the exception text carries the results. A PASS reads: 'RESULT: PASS ...'. Real rows are never deleted
-- (the candidate predicate is tested directly; the batch function is executed once with p_batch=1 inside the same rollback).
DO $t$
DECLARE
  old_ts timestamptz := now() - interval '100 days';
  fy date := make_date(CASE WHEN extract(month FROM (now() AT TIME ZONE 'Asia/Kolkata'))>=4 THEN extract(year FROM (now() AT TIME ZONE 'Asia/Kolkata'))::int ELSE extract(year FROM (now() AT TIME ZONE 'Asia/Kolkata'))::int-1 END,4,1);
  ids uuid[]; got uuid[]; expect_ids uuid[]; r jsonb; fails text := '';
BEGIN
  INSERT INTO public.etl_jobs(job_type,params,status,created_at,started_at,finished_at,error_text,idempotency_key,vreg_date_extracted)
  VALUES
   ('ZZ_TEST','{}','done',old_ts,old_ts,old_ts,NULL,'zz1|run=T1',NULL),                                   -- 1 eligible
   ('ZZ_TEST','{}','queued',old_ts,NULL,NULL,NULL,'zz2|run=T2',NULL),                                    -- 2 keep: pending
   ('ZZ_TEST','{}','in_progress',old_ts,old_ts,NULL,NULL,'zz3|run=T3',NULL),                              -- 3 keep: active
   ('ZZ_TEST','{}','error',old_ts,old_ts,old_ts,'boom','zz4|run=T4',NULL),                                -- 4 keep: unresolved error
   ('ZZ_TEST','{}','done',old_ts,old_ts,old_ts,NULL,'zz5|run=T5',fy + 3),                                 -- 5 keep: current-FY VREG coverage
   ('ZZ_TEST','{}','done',now()-interval '1 day',now(),now(),NULL,'zz6|run=T6',NULL),                     -- 6 keep: recent
   ('ZZ_TEST','{}','done',old_ts,old_ts,old_ts,'earlier retry error','zz7|run=T7',NULL),                  -- 7 keep: carries error_text
   ('ZZ_TEST','{"validation_status":"REJECTED"}','done',old_ts,old_ts,old_ts,NULL,'zz8|run=T8',NULL),      -- 8 keep: not ACCEPTED
   ('ZZ_TEST','{}','done',old_ts,old_ts,old_ts,NULL,'zz9|run=T9',fy - 30);                                -- 9 eligible: prior-FY date
  SELECT array_agg(id ORDER BY idempotency_key) INTO ids FROM public.etl_jobs WHERE job_type='ZZ_TEST';
  SELECT array_agg(c.id ORDER BY j.idempotency_key) INTO got FROM app_private.etl_jobs_cleanup_candidates(60) c JOIN public.etl_jobs j USING (id) WHERE j.job_type='ZZ_TEST';
  SELECT array_agg(id ORDER BY idempotency_key) INTO expect_ids FROM public.etl_jobs WHERE job_type='ZZ_TEST' AND idempotency_key IN ('zz1|run=T1','zz9|run=T9');
  IF got IS DISTINCT FROM expect_ids THEN fails := fails || ' candidate_set_wrong'; END IF;
  IF array_length(ids,1) <> 9 THEN fails := fails || ' insert_count'; END IF;
  -- guard rails
  BEGIN PERFORM app_private.cleanup_etl_jobs_batch(10, 100); fails := fails || ' accepted_p_days_10'; EXCEPTION WHEN sqlstate '22023' THEN NULL; END;
  BEGIN PERFORM app_private.cleanup_etl_jobs_batch(60, 5001); fails := fails || ' accepted_batch_5001'; EXCEPTION WHEN sqlstate '22023' THEN NULL; END;
  -- end-to-end execution (deletes at most 1 row, rolled back below)
  r := app_private.cleanup_etl_jobs_batch(60, 1);
  IF r->>'outcome' NOT IN ('DELETED','DEFERRED_BUSY') THEN fails := fails || ' unexpected_outcome_'||(r->>'outcome'); END IF;
  -- ACL: client roles cannot call the maintenance functions
  IF has_function_privilege('authenticated','app_private.cleanup_etl_jobs_batch(integer,integer)','EXECUTE')
     OR has_function_privilege('anon','app_private.cleanup_etl_jobs_batch(integer,integer)','EXECUTE')
     OR has_function_privilege('authenticated','public.cleanup_old_jobs(integer)','EXECUTE')
     OR has_function_privilege('anon','public.cleanup_old_jobs(integer)','EXECUTE') THEN fails := fails || ' acl_too_wide'; END IF;
  IF (SELECT count(*) FROM cron.job WHERE jobname='etl_jobs_cleanup_batched_night' AND active)<>1 THEN fails := fails || ' job_missing'; END IF;
  RAISE EXCEPTION 'RESULT: % (batch outcome=%)', CASE WHEN fails='' THEN 'PASS' ELSE 'FAIL:'||fails END, r->>'outcome';
END $t$;
