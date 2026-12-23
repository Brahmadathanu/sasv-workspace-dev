-- Restricts the recurring closed-month IND acquisition (20261223183000) to the CURRENT financial year (#641, owner instruction).
-- The Tally source group was renamed to INDIRECT MATERIALS AND UTILITIES only days ago and the previous financial year's company is not
-- reachable through the XML API, so months of an earlier financial year are never requested.  Forward-only; definition replaced in place.
-- Known consequence: the last month of a financial year (March) closes on 1 April, when the new year is already current, so it is not
-- requested automatically; it needs a deliberate request while the old company is still reachable.
-- Rollback: scripts/ind-canonical-641/ind-monthly-recurring-641-rollback.sql (removes the job and the function).
CREATE OR REPLACE FUNCTION app_private.ind_enqueue_closed_months_v1() RETURNS jsonb
LANGUAGE plpgsql SET search_path TO 'pg_catalog','public','pg_temp' AS $f$
DECLARE
 v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
 v_fy_start date := app_private.ind_fy_start_v1((now() AT TIME ZONE 'Asia/Kolkata')::date);
 k integer; m date; e date; co text; n_enq integer; out jsonb := '[]'::jsonb;
BEGIN
 IF NOT pg_try_advisory_xact_lock(hashtextextended('ind-monthly-recurring',641)) THEN
  RETURN jsonb_build_object('status','SKIPPED_LOCKED');
 END IF;
 co := format('SASV %s-%s', extract(year FROM v_fy_start)::int, extract(year FROM v_fy_start)::int + 1);
 FOR k IN 1..3 LOOP
  m := (date_trunc('month',v_today) - make_interval(months => k))::date;
  CONTINUE WHEN m < v_fy_start;                       -- earlier financial year: never requested
  e := (m + interval '1 month - 1 day')::date;
  BEGIN
   SELECT count(*) FILTER (WHERE r.action = 'ENQUEUED') INTO n_enq
     FROM public.enqueue_ind_monthly_jobs(m, e, co, NULL, 10, false, false) r;
   out := out || jsonb_build_object('month', m, 'company', co, 'enqueued', n_enq);
  EXCEPTION WHEN OTHERS THEN
   out := out || jsonb_build_object('month', m, 'company', co, 'error', left(SQLERRM, 200));
  END;
 END LOOP;
 RETURN jsonb_build_object('status', 'OK', 'run_at', now(), 'financial_year_start', v_fy_start, 'months', out);
END $f$;
