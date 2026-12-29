-- Isolated acceptance for 20261229150000 on synthetic rows. Run by sales-import-evidence-run.sh on a disposable local cluster only.
\set ON_ERROR_STOP 1
CREATE FUNCTION pg_temp.ck(ok boolean,label text) RETURNS void LANGUAGE plpgsql AS $$BEGIN IF ok IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: %',label; END IF; END$$;
-- existing keys are byte-identical to the preimage for every range, and only one key is added
SELECT pg_temp.ck(NOT EXISTS(SELECT FROM before_rows r WHERE periodic_private.sales(r.a,r.b)-'import_evidence' IS DISTINCT FROM r.j),'existing keys unchanged');
SELECT pg_temp.ck(NOT EXISTS(SELECT FROM before_rows r WHERE NOT periodic_private.sales(r.a,r.b) ? 'import_evidence'),'key present');
-- 6 Dec: completed import after the day closed, no rows: verified empty
SELECT pg_temp.ck(periodic_private.sales('2026-12-06','2026-12-06')#>'{import_evidence,confirmed_empty_dates}'='["2026-12-06"]','verified empty day');
-- no job on record: not verified
SELECT pg_temp.ck(periodic_private.sales('2025-12-07','2025-12-07')->'import_evidence'='{"contract":"SALES_IMPORT_EVIDENCE_V2","days":1,"confirmed_days":0,"in_progress_days":0,"failed_days":0,"no_record_days":1,"confirmed_empty_dates":[]}','unverified empty day');
-- an import finished before the day closed (23:59 IST) proves nothing; one finished at 00:00 IST the next day does
SELECT pg_temp.ck(periodic_private.sales('2026-12-08','2026-12-08')#>>'{import_evidence,confirmed_days}'='0','same-day import is not confirmation');
SELECT pg_temp.ck(periodic_private.sales('2026-12-09','2026-12-09')#>>'{import_evidence,confirmed_days}'='1','boundary at midnight IST');
-- rejected and failed imports are not confirmation; a queued re-import is reported in progress
SELECT pg_temp.ck(periodic_private.sales('2026-12-10','2026-12-10')#>>'{import_evidence,confirmed_days}'='0','rejected import');
SELECT pg_temp.ck(periodic_private.sales('2026-12-11','2026-12-11')#>>'{import_evidence,confirmed_days}'='0','failed import');
SELECT pg_temp.ck(periodic_private.sales('2026-12-12','2026-12-12')->'import_evidence' @> '{"confirmed_days":0,"in_progress_days":1}','import in progress');
-- company, source fetch, acceptance mark and the latest attempt all matter: of 1 to 12 November only the control is confirmed
SELECT pg_temp.ck(periodic_private.sales('2026-11-01','2026-11-12')->'import_evidence'='{"contract":"SALES_IMPORT_EVIDENCE_V2","days":12,"confirmed_days":1,"in_progress_days":1,"failed_days":3,"no_record_days":0,"confirmed_empty_dates":["2026-11-01"]}','only the fully evidenced empty day is confirmed');
SELECT pg_temp.ck(periodic_private.sales(d::date,d::date)#>'{import_evidence,confirmed_empty_dates}'='[]','not confirmed: '||d::date) FROM generate_series(timestamp '2026-11-02',timestamp '2026-11-12',interval '1 day') d;
-- file identity: of 1 to 9 October only the days whose import must have read the validated file are confirmed
SELECT pg_temp.ck(periodic_private.sales('2026-10-01','2026-10-09')->'import_evidence'='{"contract":"SALES_IMPORT_EVIDENCE_V2","days":9,"confirmed_days":2,"in_progress_days":0,"failed_days":0,"no_record_days":0,"confirmed_empty_dates":["2026-10-01","2026-10-08"]}','file identity');
SELECT pg_temp.ck(periodic_private.sales(d::date,d::date)#>>'{import_evidence,confirmed_days}'='0','a writer with lost or reset times: '||d::date) FROM generate_series(timestamp '2026-09-01',timestamp '2026-09-03',interval '1 day') d;
-- the latest sales date does not matter to the evidence: 13 Dec is after the last row and is still a verified empty day
SELECT pg_temp.ck(periodic_private.sales('2026-12-13','2026-12-13')->>'unavailable_reason'='SALES_NOT_YET_AVAILABLE' AND periodic_private.sales('2026-12-13','2026-12-13')#>'{import_evidence,confirmed_empty_dates}'='["2026-12-13"]','trailing Sunday verified');
SELECT pg_temp.ck(periodic_private.sales('2026-12-07','2026-12-13')->'import_evidence' @> '{"days":7}','weekly range');
-- a range says the same as its days, one by one, across a company change (31 March / 1 April) and with gaps
SELECT pg_temp.ck((SELECT (periodic_private.sales(r.a,r.b)->'import_evidence'->>k)::int=(SELECT sum((periodic_private.sales(d::date,d::date)->'import_evidence'->>k)::int) FROM generate_series(r.a::timestamp,r.b,interval '1 day') d)),'range equals its days: '||k||' from '||r.a)
 FROM (VALUES('2026-11-01'::date,'2026-12-02'::date),('2026-12-01','2026-12-15'),('2026-03-20','2026-04-10'),('2026-10-01','2026-10-09')) r(a,b) CROSS JOIN unnest(ARRAY['days','confirmed_days','in_progress_days','failed_days','no_record_days']) k;
SELECT pg_temp.ck(periodic_private.sales('2026-04-01','2026-12-13')->'import_evidence'='null','long ranges carry none');
SELECT pg_temp.ck((SELECT proacl::text='{postgres=X/postgres}' AND provolatile='s' AND NOT prosecdef FROM pg_proc WHERE oid='periodic_private.sales(date,date)'::regprocedure),'grants, volatility and security unchanged');
SELECT pg_temp.ck(NOT has_function_privilege('authenticated','periodic_private.sales(date,date)','EXECUTE'),'authenticated cannot call it');
SELECT 'SALES_IMPORT_EVIDENCE_ACCEPTANCE_PASS';
