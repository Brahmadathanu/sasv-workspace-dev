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
\ir sales-import-evidence-preimage.sql
REVOKE ALL ON FUNCTION periodic_private.sales(date,date) FROM PUBLIC;
CREATE TABLE before_rows AS SELECT a,b,periodic_private.sales(a,b) j FROM (VALUES
 ('2026-12-06'::date,'2026-12-06'::date),('2026-12-07','2026-12-07'),('2026-12-12','2026-12-12'),('2026-12-13','2026-12-13'),('2025-12-07','2025-12-07'),('2026-12-07','2026-12-13'),('2026-12-01','2026-12-13'),('2026-04-01','2026-12-13')) v(a,b);
