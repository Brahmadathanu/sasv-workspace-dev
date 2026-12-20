\set ON_ERROR_STOP on
-- Run on a fresh disposable database only; explicit fixture, no production data.
DO $roles$ BEGIN
 IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
 IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
 IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
END $roles$;
CREATE SCHEMA periodic_private;
CREATE SCHEMA app_private;
CREATE SCHEMA cron;
CREATE TABLE cron.job(jobid bigint,jobname text,active boolean);
CREATE TABLE cron.job_run_details(runid bigint,jobid bigint,status text,start_time timestamptz,end_time timestamptz);
CREATE TABLE periodic_private.wip_close(period_end date,cutoff timestamptz,source_revision text,expected jsonb,bank_meta jsonb);
CREATE TABLE app_private.material_readiness_control(singleton boolean,contract text,run_id bigint,last_attempt_at timestamptz,last_attempt_outcome text,last_attempt_reason text,last_error text,consecutive_failures integer,last_success_at timestamptz,last_success_reason text,last_success_duration_ms integer,calculated_at timestamptz,assessment_date date,rm_book_as_of date,pm_book_as_of date,active_batches integer,evidence_rows integer,reconciled boolean,source_fingerprint jsonb,source_changed_at timestamptz,upstream jsonb,refresh_requested_at timestamptz);
CREATE FUNCTION periodic_private.bank_capture_window(p_end date,p_observed timestamptz) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
 SELECT coalesce(p_observed>=((p_end+1)::timestamp AT TIME ZONE 'Asia/Kolkata') AND p_observed<((p_end+1)::timestamp AT TIME ZONE 'Asia/Kolkata')+interval '15 minutes',false) $$;
\ir prepared/final-operational-641-candidate.sql
DO $test$
DECLARE raw jsonb; meta jsonb; manifest jsonb; rows_ jsonb; digest text; cutoff timestamptz:='2027-01-01 00:00+05:30'; d date:='2026-12-31'; j jsonb;
BEGIN
 rows_:='[{"stage":"WIP","product_id":1,"batch_number":"A","quantity_evidence":"FULL_BATCH_REFERENCE_ONLY"},{"stage":"WIP","product_id":2,"batch_number":"B","quantity_evidence":"RESIDUAL_STAGE_ALLOCATION_REQUIRED"}]';
 manifest:='[{"stage":"WIP","expected_rows":2,"coverage_reconciled":false},{"stage":"FG_BULK","expected_rows":0,"coverage_reconciled":false},{"stage":"BOTTLED","expected_rows":0,"coverage_reconciled":false}]';
 raw:=jsonb_build_object('rows',rows_,'rows_sha256',encode(sha256(convert_to(rows_::text,'UTF8')),'hex'),
 'observed_at',cutoff+interval '1 minute','capture_completed_at',cutoff+interval '2 minutes','observed_date',d+1,
 'summary','[{"stage":"WIP","component_rows":2,"residual_allocation_rows":1}]'::jsonb,
 'cutoff_review','{"basis":"OBSERVATION_NOT_HISTORICAL_REPLAY","affected_wip_keys":[{"product_id":1,"batch_number":"A"}]}'::jsonb);
 digest:=encode(sha256(convert_to(raw::text,'UTF8')),'hex');
 meta:=jsonb_build_object('raw_capture',raw,'raw_capture_sha256',digest);
 ASSERT periodic_private.departmental_capture_valid(d,cutoff,'CAPTURE:'||digest,manifest,meta);
 ASSERT NOT periodic_private.departmental_capture_valid(d,cutoff,'CAPTURE:'||digest,'[]',meta);
 ASSERT NOT periodic_private.departmental_capture_valid(d,cutoff,'CAPTURE:'||digest,jsonb_set(manifest,'{0,expected_rows}','3'),meta);
 ASSERT NOT periodic_private.departmental_capture_valid(d,cutoff,'CAPTURE:'||digest,manifest,jsonb_set(meta,'{raw_capture,observed_at}','"2027-01-01T00:20:00+05:30"'));
 ASSERT NOT periodic_private.departmental_capture_valid(d,cutoff,'CAPTURE:'||digest,manifest,jsonb_set(meta,'{raw_capture,rows_sha256}','"bad"'));
 ASSERT NOT periodic_private.departmental_capture_valid(d,cutoff,'CAPTURE:bad',manifest,meta);
 ASSERT NOT has_function_privilege('authenticated','periodic_private.departmental_capture_valid(date,timestamptz,text,jsonb,jsonb)','EXECUTE');
 j:=app_private.periodic_operational_health(cutoff+interval '20 minutes');
 ASSERT j->>'capture_state'='MISSED_CAPTURE' AND j->>'tick_ok'='false';
 INSERT INTO periodic_private.wip_close VALUES(d,cutoff,'CAPTURE:'||digest,manifest,meta);
 ASSERT app_private.periodic_operational_health(cutoff+interval '20 minutes')->>'capture_state'='CAPTURE_PRESENT';
 UPDATE periodic_private.wip_close SET expected='[]';
 ASSERT app_private.periodic_operational_health(cutoff+interval '20 minutes')->>'capture_state'='CAPTURE_INTEGRITY_FAILED';
 INSERT INTO cron.job VALUES(81,'ei_material_readiness_refresh',true),(82,'ei_material_readiness_tick',true);
 INSERT INTO cron.job_run_details VALUES(1,82,'succeeded',cutoff+interval '19 minutes',cutoff+interval '19 minutes');
 ASSERT app_private.periodic_operational_health(cutoff+interval '20 minutes')->>'tick_ok'='true';
 INSERT INTO cron.job_run_details VALUES(2,82,'failed',cutoff+interval '19 minutes 30 seconds',cutoff+interval '19 minutes 40 seconds');
 ASSERT app_private.periodic_operational_health(cutoff+interval '20 minutes')->>'tick_ok'='false';
 ASSERT NOT has_function_privilege('authenticated','app_private.periodic_operational_health(timestamptz)','EXECUTE');
END $test$;

-- Exercise actual capture, post-cutoff evidence, duplicate and failure paths with a disposable clock predicate.
ALTER TABLE periodic_private.wip_close ADD COLUMN inputs jsonb, ADD PRIMARY KEY(period_end);
CREATE TABLE public.daily_work_log(id bigint,batch_number text,log_date date);
CREATE TABLE public.fg_bulk_stock_ledger(product_id bigint,batch_number text,created_at timestamptz,movement_date timestamptz);
CREATE TABLE public.packaging_events(id bigint,work_log_id bigint,created_at timestamptz);
CREATE TABLE public.event_skus(packaging_event_id bigint,sku_id bigint);
CREATE TABLE public.product_skus(id bigint,product_id bigint);
CREATE FUNCTION periodic_private.current_bank_observation(p_rate_period date) RETURNS jsonb LANGUAGE sql STABLE AS $fixture$
 WITH x AS (SELECT '[{"stage":"WIP","product_id":1,"batch_number":"A","quantity_evidence":"FULL_BATCH_REFERENCE_ONLY"},{"stage":"WIP","product_id":2,"batch_number":"B","quantity_evidence":"RESIDUAL_STAGE_ALLOCATION_REQUIRED"}]'::jsonb rows)
 SELECT jsonb_build_object('rows',rows,'rows_sha256',encode(sha256(convert_to(rows::text,'UTF8')),'hex'),
 'observed_at','2026-11-01T00:01:00+05:30','observed_date','2026-11-01','summary','[{"stage":"WIP","component_rows":2,"residual_allocation_rows":1}]'::jsonb) FROM x
$fixture$;
DO $late$ BEGIN
 BEGIN PERFORM periodic_private.capture_bank_month_end('2026-10-31'); RAISE EXCEPTION 'late accepted'; EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL; END;
 ASSERT NOT EXISTS(SELECT 1 FROM periodic_private.wip_close WHERE period_end='2026-10-31');
END $late$;
-- Only the already separately verified timing predicate is overridden; no real capture clock is changed.
CREATE OR REPLACE FUNCTION periodic_private.bank_capture_window(p_end date,p_observed timestamptz) RETURNS boolean LANGUAGE sql IMMUTABLE AS $fixture$ SELECT true $fixture$;
INSERT INTO public.fg_bulk_stock_ledger VALUES(1,'A','2026-11-01 00:01+05:30','2026-11-01 00:01+05:30');
DO $cap$
DECLARE digest text; w periodic_private.wip_close;
BEGIN
 digest:=periodic_private.capture_bank_month_end('2026-10-31');
 SELECT * INTO w FROM periodic_private.wip_close WHERE period_end='2026-10-31';
 ASSERT w.source_revision='CAPTURE:'||digest;
 ASSERT w.bank_meta#>'{raw_capture,cutoff_review,affected_wip_keys}'='[{"product_id":1,"batch_number":"A"}]'::jsonb;
 ASSERT periodic_private.departmental_capture_valid(w.period_end,w.cutoff,w.source_revision,w.expected,w.bank_meta);
 BEGIN PERFORM periodic_private.capture_bank_month_end('2026-10-31'); RAISE EXCEPTION 'duplicate accepted'; EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL; END;
 ASSERT (SELECT count(*) FROM periodic_private.wip_close WHERE period_end='2026-10-31')=1;
 BEGIN PERFORM periodic_private.capture_bank_month_end('2026-11-30'); RAISE EXCEPTION 'mismatching observation accepted'; EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL; END;
 ASSERT NOT EXISTS(SELECT 1 FROM periodic_private.wip_close WHERE period_end='2026-11-30');
END $cap$;

-- Owner-approved retention: latest per identity/status, recent history, and nonterminal rows are protected.
ALTER TABLE cron.job_run_details ADD COLUMN username text, ADD COLUMN command text;
INSERT INTO cron.job_run_details(runid,jobid,status,start_time,end_time,username,command) VALUES
(101,100,'succeeded',now()-interval '40 days',now()-interval '40 days','postgres','fixture'),
(102,100,'succeeded',now()-interval '35 days',now()-interval '35 days','postgres','fixture'),
(103,100,'succeeded',now()-interval '29 days',now()-interval '29 days','postgres','fixture'),
(104,100,'failed',now()-interval '100 days',now()-interval '100 days','postgres','fixture'),
(105,100,'failed',now()-interval '95 days',now()-interval '95 days','postgres','fixture'),
(106,100,'running',now()-interval '100 days',NULL,'postgres','fixture'),
(107,101,'succeeded',now()-interval '40 days',now()-interval '40 days','postgres','fixture');
\ir prepared/cron-history-retention-641.sql
DO $retention$ BEGIN
 ASSERT NOT EXISTS(SELECT 1 FROM cron.job_run_details WHERE runid IN (101,102,104));
 ASSERT (SELECT count(*) FROM cron.job_run_details WHERE runid IN (103,105,106,107))=4;
END $retention$;
