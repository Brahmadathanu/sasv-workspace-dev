-- Self-terminating recovery driver for the current-financial-year IND consumption backfill (#641, owner-approved recovery).
-- Every 10 minutes it calls the reviewed bounded enqueuer (10 items per call, backlog guard, closed months, current company only) for
-- April of the current financial year up to the last closed month, and unschedules itself as soon as no item is left to enqueue.
-- Already observed or queued items are skipped, so it is idempotent and safe next to the daily recurring job.
-- Rollback: SELECT cron.unschedule('ind_fy_recovery_driver_641'); DROP FUNCTION app_private.ind_fy_recovery_tick_v1();
CREATE FUNCTION app_private.ind_fy_recovery_tick_v1() RETURNS jsonb
LANGUAGE plpgsql SET search_path TO 'pg_catalog','public','pg_temp' AS $f$
DECLARE
 v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
 v_fy date := app_private.ind_fy_start_v1((now() AT TIME ZONE 'Asia/Kolkata')::date);
 v_to date := (date_trunc('month', (now() AT TIME ZONE 'Asia/Kolkata')::date) - interval '1 day')::date;
 co text := format('SASV %s-%s', extract(year FROM app_private.ind_fy_start_v1((now() AT TIME ZONE 'Asia/Kolkata')::date))::int,
                                 extract(year FROM app_private.ind_fy_start_v1((now() AT TIME ZONE 'Asia/Kolkata')::date))::int + 1);
 n_enq int; n_def int;
BEGIN
 IF NOT pg_try_advisory_xact_lock(hashtextextended('ind-fy-recovery',641)) THEN RETURN jsonb_build_object('status','SKIPPED_LOCKED'); END IF;
 IF v_to < v_fy THEN
  PERFORM cron.unschedule('ind_fy_recovery_driver_641');
  RETURN jsonb_build_object('status','DONE_NO_CLOSED_MONTH');
 END IF;
 BEGIN
  SELECT count(*) FILTER (WHERE r.action='ENQUEUED'), count(*) FILTER (WHERE r.action='DEFERRED_BY_BOUND') INTO n_enq, n_def
    FROM public.enqueue_ind_monthly_jobs(v_fy, v_to, co, NULL, 10, false, false) r;
 EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('status','RETRY_LATER','error',left(SQLERRM,200));
 END;
 IF n_enq = 0 AND n_def = 0 THEN
  PERFORM cron.unschedule('ind_fy_recovery_driver_641');
  RETURN jsonb_build_object('status','DONE','company',co,'from',v_fy,'to',v_to);
 END IF;
 RETURN jsonb_build_object('status','PROGRESS','enqueued',n_enq,'remaining_after_this',n_def);
END $f$;
REVOKE ALL ON FUNCTION app_private.ind_fy_recovery_tick_v1() FROM PUBLIC, anon, authenticated, service_role;
SELECT cron.schedule('ind_fy_recovery_driver_641', '*/10 * * * *', 'select app_private.ind_fy_recovery_tick_v1();');
