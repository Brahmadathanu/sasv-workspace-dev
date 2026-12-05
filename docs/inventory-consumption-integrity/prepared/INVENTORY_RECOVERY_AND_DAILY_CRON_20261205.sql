-- Inventory ETL operational cron registration, 2026-12-05 IST.
-- Already installed on production. Do not rerun casually. UTC schedules.
-- Rollback: cron.unschedule by exact job name; do not remove unrelated jobs.
-- production job 70
SELECT cron.schedule('inv_movement_recovery_refill_20261205', '*/10 * * * *', $cmd$
DO $body$
DECLARE r record; pending integer; k text;
BEGIN
 IF NOT pg_try_advisory_xact_lock(60120261205) THEN RETURN; END IF;
 IF EXISTS (SELECT 1 FROM public.v_inv_movement_job_diagnostics WHERE run_key IN ('recovery-fy27-v1','recovery-fy26-v1','recovery-fy25-v1') AND (job_status NOT IN ('queued','in_progress','done') OR (job_status='done' AND receipt_outcome IS DISTINCT FROM 'SUCCESS'))) THEN RAISE WARNING 'Inventory recovery refill paused: unsuccessful recovery job'; RETURN; END IF;
 SELECT count(*) INTO pending FROM public.etl_jobs WHERE job_type='FETCH_XML' AND params->>'request_path'='inv_movement_upsert.xml' AND status IN ('queued','in_progress');
 IF pending>=200 THEN RETURN; END IF;
 FOR r IN SELECT * FROM (VALUES ('SASV 2026-2027',date '2026-04-01',date '2026-12-04','recovery-fy27-v1'),('SASV 2025-2026',date '2025-04-01',date '2026-03-31','recovery-fy26-v1'),('SASV 2024-2025',date '2024-04-01',date '2025-03-31','recovery-fy25-v1')) AS v(company,df,dt,run_key) LOOP
  EXIT WHEN pending>=480;
  IF NOT EXISTS (SELECT 1 FROM generate_series(r.df,r.dt,interval '1 day') d WHERE NOT EXISTS (SELECT 1 FROM public.inv_movement_extract_batch b WHERE b.company=r.company AND b.extract_date=d::date AND b.status='COMPLETE') AND NOT EXISTS (SELECT 1 FROM public.etl_jobs j WHERE j.idempotency_key='inv_mov:'||regexp_replace(r.company,'[^A-Za-z0-9]+','_','g')||':'||d::date::text||'|run='||r.run_key)) THEN CONTINUE; END IF;
  IF NOT public.inv_company_probe_ok(r.company) THEN
   k:='recovery-probe-'||to_char(now() at time zone 'UTC','YYYYMMDDHH24');
   IF NOT EXISTS (SELECT 1 FROM public.v_inv_movement_job_diagnostics WHERE template='inv_company_probe' AND company=r.company AND (run_key=k OR job_status IN ('queued','in_progress'))) THEN PERFORM public.enqueue_inv_company_probe(r.company,k); END IF;
   CONTINUE;
  END IF;
  PERFORM * FROM public.enqueue_inv_movement_range(r.company,r.df,r.dt,r.run_key,9,0,480,false,false);
  SELECT count(*) INTO pending FROM public.etl_jobs WHERE job_type='FETCH_XML' AND params->>'request_path'='inv_movement_upsert.xml' AND status IN ('queued','in_progress');
 END LOOP;
END $body$;
$cmd$);

-- production job 71
SELECT cron.schedule('inv_movement_daily_probe_0445_IST', '15 23 * * *', $cmd$
DO $body$
DECLARE r record; cutoff date := (now() at time zone 'Asia/Kolkata')::date-1; k text := 'daily-probe-'||to_char(now() at time zone 'Asia/Kolkata','YYYYMMDD');
BEGIN
 FOR r IN SELECT company FROM public.inv_movement_company WHERE active AND fy_from<=cutoff AND fy_to>=cutoff-7 LOOP
  IF NOT EXISTS (SELECT 1 FROM public.v_inv_movement_job_diagnostics WHERE template='inv_company_probe' AND company=r.company AND run_key=k) THEN PERFORM public.enqueue_inv_company_probe(r.company,k); END IF;
 END LOOP;
END $body$;
$cmd$);

-- production job 72
SELECT cron.schedule('inv_movement_daily_refresh_0545_IST', '15 0 * * *', $cmd$
DO $body$
DECLARE r record; d date; cutoff date := (now() at time zone 'Asia/Kolkata')::date-1; k text := 'redo-daily-'||to_char(now() at time zone 'Asia/Kolkata','YYYYMMDD');
BEGIN
 IF NOT pg_try_advisory_xact_lock(60120261205) THEN RAISE EXCEPTION 'Inventory queue refill lock busy'; END IF;
 FOR r IN SELECT company,fy_from,fy_to FROM public.inv_movement_company WHERE active AND fy_from<=cutoff AND fy_to>=cutoff-7 LOOP
  IF NOT public.inv_company_probe_ok(r.company) THEN RAISE EXCEPTION 'No recent successful inventory probe for %',r.company; END IF;
  FOR d IN SELECT g::date FROM generate_series(greatest(r.fy_from,cutoff-7),least(r.fy_to,cutoff),interval '1 day') g LOOP
   IF EXISTS (SELECT 1 FROM public.v_inv_movement_job_diagnostics WHERE template='inv_movement_upsert' AND company=r.company AND vreg_date=d::text AND job_status IN ('queued','in_progress')) THEN CONTINUE; END IF;
   PERFORM * FROM public.enqueue_inv_movement_range(r.company,d,d,k,8,0,500,false,false);
  END LOOP;
 END LOOP;
END $body$;
$cmd$);
