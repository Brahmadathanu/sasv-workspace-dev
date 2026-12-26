-- Recurring closed-month IND consumption acquisition (#641). Forward-only; applied migrations are not edited.
-- Adds one bounded wrapper over the reviewed enqueue_ind_monthly_jobs() and one daily pg_cron entry.  It enqueues nothing outside the
-- reviewed procedure: closed months only, one Tally company per financial year, at most 10 items per month per run, backlog guard,
-- already-observed and already-queued items skipped.  The three most recent closed months are covered every day, so a missed run,
-- a stopped agent or a newly added item is caught up automatically; once every item has an observed row the run is a no-op.
-- Months before 2025-12 are out of scope of the recurring job (the recovery floor of #641).
-- Rollback: scripts/ind-canonical-641/ind-monthly-recurring-641-rollback.sql
DO $guard$
BEGIN
 IF to_regprocedure('public.enqueue_ind_monthly_jobs(date,date,text,text[],integer,boolean,boolean)') IS NULL THEN
  RAISE EXCEPTION 'the IND canonical cutover (20261223120000) must be applied first' USING ERRCODE='object_not_in_prerequisite_state';
 END IF;
 IF to_regprocedure('app_private.ind_enqueue_closed_months_v1()') IS NOT NULL THEN
  RAISE EXCEPTION 'already installed' USING ERRCODE='object_not_in_prerequisite_state';
 END IF;
END $guard$;

CREATE FUNCTION app_private.ind_enqueue_closed_months_v1() RETURNS jsonb
LANGUAGE plpgsql SET search_path TO 'pg_catalog','public','pg_temp' AS $f$
DECLARE
 v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
 v_floor constant date := date '2025-12-01';
 k integer; m date; e date; fy integer; co text; n_enq integer; out jsonb := '[]'::jsonb;
BEGIN
 IF NOT pg_try_advisory_xact_lock(hashtextextended('ind-monthly-recurring',641)) THEN
  RETURN jsonb_build_object('status','SKIPPED_LOCKED');
 END IF;
 FOR k IN 1..3 LOOP
  m := (date_trunc('month',v_today) - make_interval(months => k))::date;
  CONTINUE WHEN m < v_floor;
  e := (m + interval '1 month - 1 day')::date;
  fy := CASE WHEN extract(month FROM m) >= 4 THEN extract(year FROM m)::int ELSE extract(year FROM m)::int - 1 END;
  co := format('SASV %s-%s', fy, fy + 1);
  BEGIN
   SELECT count(*) FILTER (WHERE r.action = 'ENQUEUED') INTO n_enq
     FROM public.enqueue_ind_monthly_jobs(m, e, co, NULL, 10, false, false) r;
   out := out || jsonb_build_object('month', m, 'company', co, 'enqueued', n_enq);
  EXCEPTION WHEN OTHERS THEN
   out := out || jsonb_build_object('month', m, 'company', co, 'error', left(SQLERRM, 200));
  END;
 END LOOP;
 RETURN jsonb_build_object('status', 'OK', 'run_at', now(), 'months', out);
END $f$;
REVOKE ALL ON FUNCTION app_private.ind_enqueue_closed_months_v1() FROM PUBLIC, anon, authenticated, service_role;

DO $cron$
BEGIN
 IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'ind_monthly_consumption_closed_months_daily') THEN
  PERFORM cron.unschedule('ind_monthly_consumption_closed_months_daily');
 END IF;
 PERFORM cron.schedule('ind_monthly_consumption_closed_months_daily', '50 21 * * *', 'select app_private.ind_enqueue_closed_months_v1();');
END $cron$;
