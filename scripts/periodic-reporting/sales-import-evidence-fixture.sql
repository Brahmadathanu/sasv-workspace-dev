-- SYNTHETIC fixture: the objects periodic_private.sales reads, with invented rows. Local disposable cluster only.
\set ON_ERROR_STOP 1
DO $$BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF; END$$;
CREATE SCHEMA periodic_private;
CREATE TYPE public.job_status AS ENUM('queued','in_progress','done','error');
CREATE TABLE public.etl_jobs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),job_type text,params jsonb DEFAULT '{}',status public.job_status,created_at timestamptz,started_at timestamptz,finished_at timestamptz,vreg_date_extracted date);
CREATE TABLE public.tally_sales_vreg_snapshot(voucher_date date,billed_amount_value numeric,inserted_at timestamptz);
CREATE FUNCTION public.vreg_company_for_date(p_date date) RETURNS text LANGUAGE sql IMMUTABLE AS $$SELECT format('SYN %s',extract(year FROM p_date-interval '3 months')::int)$$;
CREATE VIEW public.v_sales_daily_normalized AS SELECT voucher_date sales_date FROM public.tally_sales_vreg_snapshot;
CREATE FUNCTION public.ei_sales_period_groups(a date,b date) RETURNS TABLE(source_max_inserted_at timestamptz,n_amb int,billed_amount numeric) LANGUAGE sql STABLE AS
 $$SELECT inserted_at,0,billed_amount_value FROM public.tally_sales_vreg_snapshot WHERE voucher_date BETWEEN a AND b$$;
CREATE FUNCTION periodic_private.sales_availability(f date,t date) RETURNS jsonb LANGUAGE sql STABLE AS
 $$SELECT jsonb_build_object('latest_mapped_date',l.d,'state',CASE WHEN l.d IS NULL THEN 'NO_SALES_DATA' WHEN f>l.d THEN 'NOT_AVAILABLE_FOR_PERIOD' WHEN t>l.d THEN 'SOURCE_LAGS_REQUEST' ELSE 'AVAILABLE_THROUGH_REQUEST' END)
   FROM (SELECT max(sales_date) d FROM public.v_sales_daily_normalized) l$$;
INSERT INTO public.tally_sales_vreg_snapshot VALUES('2025-12-05',10,'2026-02-01'),('2026-12-05',100,'2026-12-06 03:30+00'),('2026-12-07',200,'2026-12-08 03:30+00'),('2026-12-08',50,'2026-12-08 05:00+00'),('2026-12-12',70,'2026-12-13 03:30+00');
INSERT INTO public.etl_jobs(job_type,params,status,created_at,finished_at,vreg_date_extracted) VALUES
 ('UPSERT_VREG_SALES','{"validation_status":"ACCEPTED"}','done','2026-12-07 02:30+00','2026-12-07 03:43+00','2026-12-06'),
 ('UPSERT_VREG_SALES','{"validation_status":"ACCEPTED"}','done','2026-12-08 02:30+00','2026-12-08 03:43+00','2026-12-07'),
 ('UPSERT_VREG_SALES','{"validation_status":"ACCEPTED"}','done','2026-12-08 05:00+00','2026-12-08 18:29:59+00','2026-12-08'),
 ('UPSERT_VREG_SALES','{"validation_status":"ACCEPTED"}','done','2026-12-09 05:00+00','2026-12-09 18:30:00+00','2026-12-09'),
 ('UPSERT_VREG_SALES','{"validation_status":"REJECTED"}','done','2026-12-11 02:30+00','2026-12-11 03:43+00','2026-12-10'),
 ('UPSERT_VREG_SALES','{"validation_status":"ACCEPTED"}','error','2026-12-12 02:30+00','2026-12-12 03:43+00','2026-12-11'),
 ('OTHER_JOB','{}','done','2026-12-12 02:30+00','2026-12-12 03:43+00','2026-12-11'),
 ('UPSERT_VREG_SALES','{}','queued','2026-12-13 02:30+00',NULL,'2026-12-12'),
 ('UPSERT_VREG_SALES','{"validation_status":"ACCEPTED"}','done','2026-12-14 02:30+00','2026-12-14 03:43+00','2026-12-13');
UPDATE public.etl_jobs SET params=params||jsonb_build_object('company',public.vreg_company_for_date(vreg_date_extracted));
-- every import above has an accepted fetch that finished when the import started
UPDATE public.etl_jobs SET started_at=coalesce(finished_at,created_at);
INSERT INTO public.etl_jobs(job_type,params,status,created_at,started_at,finished_at,vreg_date_extracted)
 SELECT 'FETCH_VREG_LOCAL',jsonb_build_object('validation_status','ACCEPTED','fetch_status','SUCCESS','source_hash','synthetic','company',public.vreg_company_for_date(vreg_date_extracted)),'done',created_at,created_at,coalesce(finished_at,created_at+interval '1 minute'),vreg_date_extracted FROM public.etl_jobs WHERE job_type='UPSERT_VREG_SALES';
-- November cases, each an empty day that must NOT be confirmed, except 1 Nov (the control). Every job starts five minutes before it finishes.
INSERT INTO public.etl_jobs(job_type,params,status,created_at,started_at,finished_at,vreg_date_extracted)
 SELECT x.t,jsonb_strip_nulls(jsonb_build_object('validation_status',x.v,'fetch_status',CASE WHEN x.t LIKE 'FETCH%' AND x.v='ACCEPTED' THEN 'SUCCESS' END,'source_hash',CASE WHEN x.t LIKE 'FETCH%' AND x.d<>'2026-11-10' THEN 'synthetic' END,'company',CASE WHEN x.own THEN public.vreg_company_for_date(x.d) ELSE 'SYN 2025' END)),x.st::public.job_status,(x.d+x.n)::timestamp+time '02:00',(x.d+x.n)::timestamp+time '01:55'+x.m*interval '1 minute',CASE WHEN x.st IN ('done','error') THEN (x.d+x.n)::timestamp+time '02:00'+x.m*interval '1 minute' END,x.d FROM (VALUES
 ('FETCH_VREG_LOCAL','ACCEPTED',true,'done',1,10,'2026-11-01'::date),('UPSERT_VREG_SALES','ACCEPTED',true,'done',1,20,'2026-11-01'),
 ('FETCH_VREG_LOCAL','ACCEPTED',true,'done',1,10,'2026-11-02'),('UPSERT_VREG_SALES','ACCEPTED',false,'done',1,20,'2026-11-02'), -- another company's import
 ('UPSERT_VREG_SALES','ACCEPTED',true,'done',1,20,'2026-11-03'), -- no source fetch on record
 ('FETCH_VREG_LOCAL','SOURCE_ERROR_RESPONSE',true,'error',1,10,'2026-11-04'),('UPSERT_VREG_SALES','ACCEPTED',true,'done',1,20,'2026-11-04'), -- outage reply
 ('FETCH_VREG_LOCAL','ACCEPTED',true,'done',1,10,'2026-11-05'),('UPSERT_VREG_SALES','ACCEPTED',true,'done',1,20,'2026-11-05'),('UPSERT_VREG_SALES',NULL,true,'error',2,20,'2026-11-05'), -- later import failed
 ('FETCH_VREG_LOCAL','ACCEPTED',true,'done',1,10,'2026-11-06'),('UPSERT_VREG_SALES','ACCEPTED',true,'done',1,20,'2026-11-06'),('UPSERT_VREG_SALES',NULL,true,'in_progress',2,20,'2026-11-06'), -- later import running
 ('FETCH_VREG_LOCAL','ACCEPTED',true,'done',1,10,'2026-11-07'),('UPSERT_VREG_SALES',NULL,true,'done',1,20,'2026-11-07'), -- done without an acceptance mark
 ('FETCH_VREG_LOCAL','ACCEPTED',true,'done',0,10,'2026-11-08'),('UPSERT_VREG_SALES','ACCEPTED',true,'done',1,20,'2026-11-08'), -- source fetched before the day closed
 ('FETCH_VREG_LOCAL','ACCEPTED',true,'done',1,30,'2026-11-09'),('UPSERT_VREG_SALES','ACCEPTED',true,'done',1,20,'2026-11-09'), -- fetched after the import
 ('FETCH_VREG_LOCAL','ACCEPTED',true,'done',1,10,'2026-11-10'),('UPSERT_VREG_SALES','ACCEPTED',true,'done',1,20,'2026-11-10'), -- no source hash on the fetch
 ('FETCH_VREG_LOCAL','ACCEPTED',true,'done',1,18,'2026-11-11'),('UPSERT_VREG_SALES','ACCEPTED',true,'done',1,20,'2026-11-11'), -- the import had already started when the fetch finished
 ('FETCH_VREG_LOCAL','ACCEPTED',true,'done',1,10,'2026-11-12'),('UPSERT_VREG_SALES','ACCEPTED',true,'done',1,20,'2026-11-12'),('FETCH_VREG_LOCAL',NULL,true,'error',2,20,'2026-11-12'), -- a later fetch failed
 ('UPSERT_VREG_SALES','ACCEPTED',false,'error',2,20,'2026-11-01') -- another company's later failure does not matter
 ) x(t,v,own,st,n,m,d);
-- the worker's job modes: scheduled fetches are forced fresh, scheduled imports may only read the local file
UPDATE public.etl_jobs SET params=params||CASE WHEN job_type='FETCH_VREG_LOCAL' THEN '{"force_refetch":true}'::jsonb ELSE '{"allow_fetch":false}'::jsonb END WHERE job_type IN ('FETCH_VREG_LOCAL','UPSERT_VREG_SALES');
-- October: file identity. Each day copies the 1 November control; only 1 and 8 October keep the link between the validated file and the import.
INSERT INTO public.etl_jobs(job_type,params,status,created_at,started_at,finished_at,vreg_date_extracted)
 SELECT j.job_type,j.params,j.status,j.created_at-x.s,j.started_at-x.s,j.finished_at-x.s,x.d FROM public.etl_jobs j,(SELECT date '2026-10-01'+n d,(date '2026-11-01'-(date '2026-10-01'+n))*interval '1 day' s FROM generate_series(0,8) n) x
 WHERE j.vreg_date_extracted='2026-11-01' AND j.status='done';
UPDATE public.etl_jobs SET params=params||'{"allow_fetch":true,"force_refetch":true}' WHERE job_type='UPSERT_VREG_SALES' AND vreg_date_extracted='2026-10-02'; -- the import fetched its own copy
UPDATE public.etl_jobs SET params=params||'{"force_refetch":false}' WHERE job_type='FETCH_VREG_LOCAL' AND vreg_date_extracted='2026-10-03'; -- the fetch reused an older file
UPDATE public.etl_jobs SET params=params||'{"source_key":"synthetic"}' WHERE job_type='UPSERT_VREG_SALES' AND vreg_date_extracted='2026-10-04'; -- the import read a stored file
UPDATE public.etl_jobs SET params=params-'allow_fetch' WHERE job_type='UPSERT_VREG_SALES' AND vreg_date_extracted='2026-10-05'; -- mode not stated: the worker may fetch
INSERT INTO public.etl_jobs(job_type,params,status,created_at,started_at,finished_at,vreg_date_extracted)
 SELECT x.t,x.p::jsonb,x.st::public.job_status,f.created_at-interval '1 hour',f.finished_at+x.a*interval '1 minute',CASE WHEN x.st='done' THEN f.finished_at+(x.a+1)*interval '1 minute' END,x.d FROM (VALUES
  ('FETCH_VREG_LOCAL','{"company":"SYN 2025","force_refetch":true}','done',2,'2026-10-06'::date), -- another company's fetch overwrote the file
  ('UPSERT_VREG_PURCHASES','{"allow_fetch":true,"force_refetch":true}','done',2,'2026-10-07'), -- another job refetched the file
  ('UPSERT_VREG_PURCHASES','{"allow_fetch":false}','done',2,'2026-10-08'), -- a job that only reads the file does not matter
  ('UPSERT_RM_PM_ISSUES','{}','in_progress',2,'2026-10-09')) x(t,p,st,a,d) -- a job that may write the file is still running
 JOIN public.etl_jobs f ON f.vreg_date_extracted=x.d AND f.job_type='FETCH_VREG_LOCAL';
-- September: a writer whose own times were lost or reset. Another company's fetch overwrote the file before the import; none of these days may be confirmed.
INSERT INTO public.etl_jobs(job_type,params,status,created_at,started_at,finished_at,vreg_date_extracted)
 SELECT j.job_type,j.params,j.status,j.created_at-x.s,j.started_at-x.s,j.finished_at-x.s,x.d FROM public.etl_jobs j,(SELECT date '2026-09-01'+n d,(date '2026-11-01'-(date '2026-09-01'+n))*interval '1 day' s FROM generate_series(0,2) n) x
 WHERE j.vreg_date_extracted='2026-11-01' AND j.status='done';
INSERT INTO public.etl_jobs(job_type,params,status,created_at,started_at,finished_at,vreg_date_extracted)
 SELECT 'FETCH_VREG_LOCAL','{"company":"SYN 2025","force_refetch":true}',x.st::public.job_status,f.created_at-interval '1 hour',f.finished_at+x.a,f.finished_at+x.b,x.d FROM (VALUES
  ('done',interval '3 hours',interval '4 hours','2026-09-01'::date), -- wrote, failed, and succeeded on a retry after the import
  ('queued',NULL,NULL,'2026-09-02'), -- wrote, failed, and is waiting for its retry
  ('done',NULL,interval '2 minutes','2026-09-03')) x(st,a,b,d) -- finished without a recorded start
 JOIN public.etl_jobs f ON f.vreg_date_extracted=x.d AND f.job_type='FETCH_VREG_LOCAL';
\ir sales-import-evidence-preimage.sql
REVOKE ALL ON FUNCTION periodic_private.sales(date,date) FROM PUBLIC;
CREATE TABLE before_rows AS SELECT a,b,periodic_private.sales(a,b) j FROM (VALUES
 ('2026-12-06'::date,'2026-12-06'::date),('2026-12-07','2026-12-07'),('2026-12-12','2026-12-12'),('2026-12-13','2026-12-13'),('2025-12-07','2025-12-07'),('2026-12-07','2026-12-13'),('2026-12-01','2026-12-13'),('2026-04-01','2026-12-13')) v(a,b);
