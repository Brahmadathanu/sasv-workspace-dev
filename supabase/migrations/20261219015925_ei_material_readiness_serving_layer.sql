-- Shared material readiness serving layer (MATERIAL_READINESS_SERVING_V1). Additive: no existing object is replaced.
SET LOCAL lock_timeout='5s';
DO $guard$ BEGIN
 IF md5(pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure))<>'c5592622645ebf58e671d912241c1016' THEN RAISE EXCEPTION 'Preimage drift: section_v1'; END IF;
 IF md5(pg_get_functiondef('periodic_private.constraints_v1(date)'::regprocedure))<>'762a79bcf9c47525f91f1f3b18f2262e' THEN RAISE EXCEPTION 'Preimage drift: constraints_v1'; END IF;
 IF md5(pg_get_functiondef('periodic_private.render(jsonb,jsonb)'::regprocedure))<>'223ffe3093f7d518918f97304146339e' THEN RAISE EXCEPTION 'Preimage drift: render'; END IF;
 IF md5(pg_get_viewdef('periodic_private.v_independent_stage_material_evidence'::regclass,true))<>'f0a6a21fed9987570fc9217d79bea95d' THEN RAISE EXCEPTION 'Preimage drift: independent evidence view'; END IF;
 IF to_regclass('app_private.material_readiness_current') IS NOT NULL OR to_regclass('app_private.material_readiness_control') IS NOT NULL
    OR to_regprocedure('app_private.material_readiness_serving_v1(boolean)') IS NOT NULL THEN RAISE EXCEPTION 'Serving layer already present'; END IF;
 IF (SELECT count(*) FROM cron.job WHERE jobid IN (36,37,38,39,44,80) AND active)<>6 THEN RAISE EXCEPTION 'Existing schedules drifted'; END IF;
END $guard$;
-- Exact preimages for rollback of the later report adapter
CREATE TABLE app_private.material_readiness_rollback_defs(name text PRIMARY KEY,definition text NOT NULL,definition_md5 text NOT NULL,captured_at timestamptz NOT NULL DEFAULT now());
INSERT INTO app_private.material_readiness_rollback_defs(name,definition,definition_md5)
SELECT n,pg_get_functiondef(o::regprocedure),md5(pg_get_functiondef(o::regprocedure)) FROM (VALUES
 ('constraints_v1','periodic_private.constraints_v1(date)'),
 ('section_v1','periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)')) v(n,o);
ALTER TABLE app_private.material_readiness_rollback_defs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_private.material_readiness_rollback_defs FROM PUBLIC,anon,authenticated;
-- SHARED MATERIAL READINESS SERVING LAYER (contract MATERIAL_READINESS_SERVING_V1)
-- Sole calculation authority: periodic_private.v_independent_stage_material_evidence (unchanged).
-- This layer only serves the LATEST SUCCESSFUL assessment of that view; no history, no second calculation.
-- The view reads live base tables and app_private.mv_tally_fg_transfer_snapshot_latest. It does NOT read the
-- RM/PM reservation, material-status or priority-queue snapshots (jobs 36-39, 44), so those refreshes are not
-- prerequisites; refresh timing follows stock/issue ingestion (jobs 8,9,23,24,25) and MV job 27 instead.
SET LOCAL lock_timeout='5s';

CREATE TABLE IF NOT EXISTS app_private.material_readiness_control(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 contract text NOT NULL DEFAULT 'MATERIAL_READINESS_SERVING_V1',
 run_id bigint NOT NULL DEFAULT 0,
 last_attempt_at timestamptz, last_attempt_outcome text, last_attempt_reason text, last_error text,
 last_duration_ms integer, consecutive_failures integer NOT NULL DEFAULT 0,
 last_success_at timestamptz, last_success_reason text, last_success_duration_ms integer,
 calculated_at timestamptz, assessment_date date, rm_book_as_of date, pm_book_as_of date,
 active_batches integer, evidence_rows integer, reconciled boolean,
 source_fingerprint jsonb, source_changed_at timestamptz, source_changed_fingerprint jsonb, upstream jsonb,
 refresh_requested_at timestamptz, refresh_requested_by uuid, refresh_request_reason text);
INSERT INTO app_private.material_readiness_control(singleton) VALUES(true) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS app_private.material_readiness_current(
 product_id bigint NOT NULL, batch_number text NOT NULL, primary_state text,
 rm_planning_status text, pm_planning_status text, rm_evidence_status text, pm_evidence_status text,
 mandatory_bom_lines bigint, recorded_bom_outstanding_lines bigint, rm_issue_review_lines bigint,
 outstanding_book_deficit_lines bigint, unresolved_outstanding_lines bigint, pm_mandatory_lines bigint,
 pm_book_evidence_gaps bigint, pm_gross_book_deficit_lines bigint, pm_gross_population_contention_lines bigint,
 pm_approx_groups bigint, pm_issue_unit_gaps bigint, intermediate_storage boolean, packing_observed boolean,
 rm_book_as_of date, pm_book_as_of date, confirmed_physical_shortage boolean, confirmed_work_stoppage boolean,
 run_id bigint NOT NULL, PRIMARY KEY(product_id,batch_number))
 WITH (autovacuum_vacuum_scale_factor=0, autovacuum_vacuum_threshold=200, autovacuum_analyze_scale_factor=0, autovacuum_analyze_threshold=200);
ALTER TABLE app_private.material_readiness_control ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_private.material_readiness_current ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_private.material_readiness_control,app_private.material_readiness_current FROM PUBLIC,anon,authenticated;

-- Cheap, deterministic signature of the sources the canonical view consumes.
CREATE OR REPLACE FUNCTION app_private.material_readiness_source_fingerprint() RETURNS jsonb
LANGUAGE sql STABLE SET search_path TO 'pg_catalog' SET "TimeZone" TO 'Asia/Kolkata' AS $f$
 SELECT jsonb_build_object(
  'assessment_date',(now() AT TIME ZONE 'Asia/Kolkata')::date,
  'pipeline',(SELECT md5(coalesce(string_agg(product_id||'|'||batch_number||'|'||primary_state,';' ORDER BY product_id,batch_number),''))
              FROM public.v_batch_canonical_in_process_keyed WHERE primary_state<>'TRANSFERRED_ONLY'),
  'stock',(SELECT md5(format('%s|%s|%s',count(*),coalesce(sum(qty_value),0),coalesce(sum(avg_rate_value),0))) FROM public.v_stock_current_by_item))
$f$;
REVOKE ALL ON FUNCTION app_private.material_readiness_source_fingerprint() FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION app_private.refresh_material_readiness_current(p_reason text DEFAULT 'MANUAL') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp' SET "TimeZone" TO 'Asia/Kolkata' AS $f$
DECLARE t0 timestamptz:=clock_timestamp(); fp jsonb; rid bigint; pipe bigint; ev bigint; bad bigint; mism bigint; claims bigint;
 up jsonb:='{}'::jsonb; ms integer; rmd date; pmd date; dist_rm int; dist_pm int;
BEGIN
 IF NOT pg_try_advisory_xact_lock(hashtext('ei_material_readiness_refresh')) THEN
  RETURN jsonb_build_object('outcome','SKIPPED_REFRESH_IN_PROGRESS');
 END IF;
 BEGIN
  fp:=app_private.material_readiness_source_fingerprint();
  SELECT run_id+1 INTO rid FROM app_private.material_readiness_control WHERE singleton;
  DELETE FROM app_private.material_readiness_current;
  INSERT INTO app_private.material_readiness_current(product_id,batch_number,primary_state,rm_planning_status,pm_planning_status,
   rm_evidence_status,pm_evidence_status,mandatory_bom_lines,recorded_bom_outstanding_lines,rm_issue_review_lines,
   outstanding_book_deficit_lines,unresolved_outstanding_lines,pm_mandatory_lines,pm_book_evidence_gaps,pm_gross_book_deficit_lines,
   pm_gross_population_contention_lines,pm_approx_groups,pm_issue_unit_gaps,intermediate_storage,packing_observed,
   rm_book_as_of,pm_book_as_of,confirmed_physical_shortage,confirmed_work_stoppage,run_id)
  SELECT product_id,batch_number,primary_state,rm_planning_status,pm_planning_status,rm_evidence_status,pm_evidence_status,
   mandatory_bom_lines,recorded_bom_outstanding_lines,rm_issue_review_lines,outstanding_book_deficit_lines,unresolved_outstanding_lines,
   pm_mandatory_lines,pm_book_evidence_gaps,pm_gross_book_deficit_lines,pm_gross_population_contention_lines,pm_approx_groups,
   pm_issue_unit_gaps,intermediate_storage,packing_observed,rm_book_as_of,pm_book_as_of,confirmed_physical_shortage,confirmed_work_stoppage,rid
  FROM periodic_private.v_independent_stage_material_evidence;
  -- complete active-batch reconciliation against the canonical pipeline; any failure rolls this block back
  SELECT count(*) INTO pipe FROM public.v_batch_canonical_in_process_keyed WHERE primary_state<>'TRANSFERRED_ONLY';
  SELECT count(*) INTO ev FROM app_private.material_readiness_current;
  SELECT count(*) INTO bad FROM app_private.material_readiness_current
   WHERE nullif(btrim(batch_number),'') IS NULL OR primary_state IS NULL OR rm_planning_status IS NULL OR pm_planning_status IS NULL;
  SELECT count(*) INTO mism FROM ((SELECT product_id,batch_number,primary_state FROM public.v_batch_canonical_in_process_keyed WHERE primary_state<>'TRANSFERRED_ONLY'
    EXCEPT ALL SELECT product_id,batch_number,primary_state FROM app_private.material_readiness_current)
   UNION ALL (SELECT product_id,batch_number,primary_state FROM app_private.material_readiness_current
    EXCEPT ALL SELECT product_id,batch_number,primary_state FROM public.v_batch_canonical_in_process_keyed WHERE primary_state<>'TRANSFERRED_ONLY')) m;
  SELECT count(*) INTO claims FROM app_private.material_readiness_current WHERE confirmed_physical_shortage IS NOT NULL OR confirmed_work_stoppage IS NOT NULL;
  IF pipe=0 OR pipe<>ev OR bad<>0 OR mism<>0 OR claims<>0 THEN
   RAISE EXCEPTION 'MATERIAL_READINESS_RECONCILIATION_FAILED pipeline=% evidence=% invalid=% mismatched=% unsupported_claims=%',pipe,ev,bad,mism,claims;
  END IF;
  SELECT count(DISTINCT rm_book_as_of),count(DISTINCT pm_book_as_of),min(rm_book_as_of),min(pm_book_as_of) INTO dist_rm,dist_pm,rmd,pmd FROM app_private.material_readiness_current;
  IF to_regclass('cron.job_run_details') IS NOT NULL THEN
   EXECUTE $q$SELECT coalesce(jsonb_object_agg(jobid::text,jsonb_build_object('status',status,'ended_at',end_time)),'{}')
    FROM (SELECT DISTINCT ON (jobid) jobid,status,end_time FROM cron.job_run_details WHERE jobid IN (8,9,23,24,25,27,36,37,38,39,44) ORDER BY jobid,start_time DESC) x$q$ INTO up;
  END IF;
  ms:=(extract(epoch FROM clock_timestamp()-t0)*1000)::int;
  UPDATE app_private.material_readiness_control SET run_id=rid,last_attempt_at=now(),last_attempt_outcome='SUCCESS',last_attempt_reason=p_reason,
   last_error=NULL,last_duration_ms=ms,consecutive_failures=0,last_success_at=now(),last_success_reason=p_reason,last_success_duration_ms=ms,
   calculated_at=now(),assessment_date=(now() AT TIME ZONE 'Asia/Kolkata')::date,
   rm_book_as_of=CASE WHEN dist_rm=1 THEN rmd END,pm_book_as_of=CASE WHEN dist_pm=1 THEN pmd END,
   active_batches=pipe,evidence_rows=ev,reconciled=true,source_fingerprint=fp,source_changed_at=NULL,source_changed_fingerprint=NULL,upstream=up
  WHERE singleton;
  RETURN jsonb_build_object('outcome','SUCCESS','run_id',rid,'rows',ev,'duration_ms',ms);
 EXCEPTION WHEN OTHERS THEN
  ms:=(extract(epoch FROM clock_timestamp()-t0)*1000)::int;
  UPDATE app_private.material_readiness_control SET last_attempt_at=now(),last_attempt_outcome='FAILED',last_attempt_reason=p_reason,
   last_error=left(SQLERRM,500),last_duration_ms=ms,consecutive_failures=consecutive_failures+1 WHERE singleton;
  RAISE WARNING 'material readiness refresh failed (previous assessment preserved): %',SQLERRM;
  RETURN jsonb_build_object('outcome','FAILED','error',left(SQLERRM,500),'duration_ms',ms);
 END;
END $f$;
REVOKE ALL ON FUNCTION app_private.refresh_material_readiness_current(text) FROM PUBLIC,anon,authenticated;

-- Freshness classification; evidence is "current" only when CURRENT.
CREATE OR REPLACE FUNCTION app_private.material_readiness_status_v1() RETURNS jsonb
LANGUAGE sql STABLE SET search_path TO 'pg_catalog' SET "TimeZone" TO 'Asia/Kolkata' AS $f$
 SELECT jsonb_build_object('contract',c.contract,
  'freshness_state',s.state,'evidence_current',s.state='CURRENT','run_id',c.run_id,
  'calculated_at',c.calculated_at,'age_seconds',CASE WHEN c.calculated_at IS NOT NULL THEN extract(epoch FROM now()-c.calculated_at)::int END,
  'assessment_date',c.assessment_date,'rm_book_as_of',c.rm_book_as_of,'pm_book_as_of',c.pm_book_as_of,
  'active_batches',c.active_batches,'evidence_rows',c.evidence_rows,'reconciled',c.reconciled,
  'last_attempt_at',c.last_attempt_at,'last_attempt_outcome',c.last_attempt_outcome,'last_attempt_reason',c.last_attempt_reason,
  'last_error',c.last_error,'consecutive_failures',c.consecutive_failures,'last_success_at',c.last_success_at,
  'last_success_duration_ms',c.last_success_duration_ms,'source_fingerprint',c.source_fingerprint,'source_changed_at',c.source_changed_at,
  'upstream',c.upstream,'refresh_requested_at',c.refresh_requested_at,'stale_after_hours',26)
 FROM app_private.material_readiness_control c
 CROSS JOIN LATERAL (SELECT CASE
  WHEN c.last_success_at IS NULL THEN 'NOT_ESTABLISHED'
  WHEN c.last_attempt_outcome='FAILED' THEN 'STALE_REFRESH_FAILED'
  WHEN c.assessment_date IS DISTINCT FROM (now() AT TIME ZONE 'Asia/Kolkata')::date THEN 'STALE_DATE'
  WHEN now()-c.last_success_at>interval '26 hours' THEN 'STALE_AGE'
  WHEN c.source_changed_at IS NOT NULL THEN 'STALE_SOURCE_CHANGED'
  ELSE 'CURRENT' END state) s
$f$;
REVOKE ALL ON FUNCTION app_private.material_readiness_status_v1() FROM PUBLIC,anon,authenticated;

-- Reader for all consumers. Same contract shape as the reporting section, plus freshness.
CREATE OR REPLACE FUNCTION app_private.material_readiness_serving_v1(include_rows boolean) RETURNS jsonb
LANGUAGE sql STABLE SET search_path TO 'pg_catalog' SET "TimeZone" TO 'Asia/Kolkata' AS $f$
WITH st AS (SELECT app_private.material_readiness_status_v1() j),
e AS MATERIALIZED (SELECT * FROM app_private.material_readiness_current),
f AS (SELECT j->>'freshness_state' state,(j->>'evidence_current')::boolean cur,(j->>'reconciled')::boolean rec,j FROM st),
stages AS (SELECT primary_state,count(*) batches,
 count(*) FILTER(WHERE coalesce(mandatory_bom_lines,0)=0) missing_rm_basis,
 count(*) FILTER(WHERE coalesce(pm_mandatory_lines,0)=0) missing_pm_basis,
 count(*) FILTER(WHERE coalesce(mandatory_bom_lines,0)=0 AND coalesce(pm_mandatory_lines,0)=0) missing_both_basis,
 count(*) FILTER(WHERE coalesce(mandatory_bom_lines,0)=0 OR coalesce(pm_mandatory_lines,0)=0) missing_either_basis FROM e GROUP BY 1),
rm AS (SELECT primary_state,rm_planning_status status,count(*) batches FROM e GROUP BY 1,2),
pm AS (SELECT primary_state,pm_planning_status status,count(*) batches FROM e GROUP BY 1,2),
detail AS (SELECT product_id,batch_number,primary_state,rm_planning_status,pm_planning_status,rm_evidence_status,pm_evidence_status,
 mandatory_bom_lines,recorded_bom_outstanding_lines,rm_issue_review_lines,outstanding_book_deficit_lines,unresolved_outstanding_lines,
 pm_mandatory_lines,pm_book_evidence_gaps,pm_gross_book_deficit_lines,pm_gross_population_contention_lines,pm_approx_groups,pm_issue_unit_gaps,
 intermediate_storage,packing_observed,rm_book_as_of,pm_book_as_of,
 coalesce(mandatory_bom_lines,0)=0 missing_rm_basis,coalesce(pm_mandatory_lines,0)=0 missing_pm_basis FROM e)
SELECT CASE WHEN f.state='NOT_ESTABLISHED' THEN
 jsonb_build_object('contract','INDEPENDENT_STAGE_MATERIAL_EVIDENCE_V1','serving_contract','MATERIAL_READINESS_SERVING_V1','scope','CURRENT_ACTIVE_BATCHES',
  'state','NOT_ESTABLISHED','evidence_current',false,'identity_reconciled',false,'rows_included',false,'freshness',f.j,
  'physical_shortage_count',NULL,'work_stoppage_count',NULL,'ready_batch_count',NULL)
 ELSE jsonb_build_object('contract','INDEPENDENT_STAGE_MATERIAL_EVIDENCE_V1','serving_contract','MATERIAL_READINESS_SERVING_V1','scope','CURRENT_ACTIVE_BATCHES',
 'basis','DATED_BOOK_AND_CANONICAL_REQUIREMENT_PLANNING_EVIDENCE_NOT_PHYSICAL_STOPPAGE',
 'observed_at',(f.j->>'calculated_at')::timestamptz,
 'state',CASE WHEN f.cur AND f.rec THEN 'PLANNING_EVIDENCE_ONLY' WHEN f.cur THEN 'SOURCE_IDENTITY_OR_EVIDENCE_CONFLICT' ELSE f.state END,
 'evidence_current',f.cur,'freshness',f.j,
 'active_batches',(f.j->>'active_batches')::int,'evidence_rows',(SELECT count(*) FROM e),'evidence_keys',(SELECT count(*) FROM e),
 'identity_reconciled',f.rec,'mismatched_rows',0,'invalid_rows',0,'unsupported_claim_rows',0,
 'rm_book_as_of',f.j->'rm_book_as_of','pm_book_as_of',f.j->'pm_book_as_of',
 'physical_shortage_count',NULL,'work_stoppage_count',NULL,'ready_batch_count',NULL,
 'stages',(SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY primary_state),'[]') FROM stages s),
 'rm_status_counts',(SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY primary_state,status),'[]') FROM rm r),
 'pm_status_counts',(SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY primary_state,status),'[]') FROM pm p),
 'missing_basis',(SELECT coalesce(jsonb_agg(to_jsonb(d) ORDER BY primary_state,product_id,batch_number),'[]') FROM detail d WHERE missing_rm_basis OR missing_pm_basis),
 'rows_included',include_rows,
 'rows',CASE WHEN include_rows THEN (SELECT coalesce(jsonb_agg(to_jsonb(d) ORDER BY primary_state,product_id,batch_number),'[]') FROM detail d) END) END
FROM f
$f$;
REVOKE ALL ON FUNCTION app_private.material_readiness_serving_v1(boolean) FROM PUBLIC,anon,authenticated;

-- Scheduler entry: pending manual request, first assessment, source change, failure retry. Cheap when idle.
CREATE OR REPLACE FUNCTION app_private.material_readiness_tick(p_check_sources boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp' SET "TimeZone" TO 'Asia/Kolkata' AS $f$
DECLARE c app_private.material_readiness_control; fp jsonb;
BEGIN
 SELECT * INTO c FROM app_private.material_readiness_control WHERE singleton;
 IF c.refresh_requested_at IS NOT NULL AND (c.last_attempt_at IS NULL OR c.refresh_requested_at>c.last_attempt_at) THEN
  RETURN app_private.refresh_material_readiness_current('MANUAL_REQUEST');
 END IF;
 IF c.last_success_at IS NULL THEN RETURN app_private.refresh_material_readiness_current('INITIAL'); END IF;
 IF c.last_attempt_outcome='FAILED' AND now()-c.last_attempt_at>interval '15 minutes' THEN
  RETURN app_private.refresh_material_readiness_current('RETRY_AFTER_FAILURE');
 END IF;
 IF NOT p_check_sources THEN RETURN jsonb_build_object('outcome','IDLE'); END IF;
 fp:=app_private.material_readiness_source_fingerprint();
 IF fp IS DISTINCT FROM c.source_fingerprint THEN
  UPDATE app_private.material_readiness_control SET source_changed_fingerprint=fp,source_changed_at=coalesce(source_changed_at,now()) WHERE singleton;
  IF now()-c.last_attempt_at>interval '30 minutes' THEN RETURN app_private.refresh_material_readiness_current('SOURCE_CHANGED'); END IF;
  RETURN jsonb_build_object('outcome','SOURCE_CHANGED_THROTTLED');
 END IF;
 UPDATE app_private.material_readiness_control SET source_changed_fingerprint=NULL,source_changed_at=NULL WHERE singleton AND source_changed_at IS NOT NULL;
 RETURN jsonb_build_object('outcome','NO_CHANGE');
END $f$;
REVOKE ALL ON FUNCTION app_private.material_readiness_tick(boolean) FROM PUBLIC,anon,authenticated;

-- Authorised manual refresh (queued; executed by the scheduler tick within a minute, outside the 8 s API role timeout).
CREATE OR REPLACE FUNCTION public.ei_material_readiness_request_refresh_v1(p_reason text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp' AS $f$
BEGIN
 IF auth.uid() IS NULL OR NOT (public.app_has_permission('module:production-execution-queue','edit')
    OR public.app_has_permission('module:mrp-material-board','edit')) THEN RAISE insufficient_privilege; END IF;
 UPDATE app_private.material_readiness_control SET refresh_requested_at=now(),refresh_requested_by=auth.uid(),refresh_request_reason=left(p_reason,200)
 WHERE singleton AND (refresh_requested_at IS NULL OR last_attempt_at IS NULL OR refresh_requested_at<=last_attempt_at)
   AND (last_attempt_at IS NULL OR now()-last_attempt_at>interval '60 seconds');
 RETURN app_private.material_readiness_status_v1()||jsonb_build_object('request_state','QUEUED_FOR_NEXT_MINUTE_TICK');
END $f$;
REVOKE ALL ON FUNCTION public.ei_material_readiness_request_refresh_v1(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.ei_material_readiness_request_refresh_v1(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.ei_material_readiness_status_v1() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp' AS $f$
BEGIN
 IF auth.uid() IS NULL OR NOT (public.app_has_permission('module:production-execution-queue','view') OR public.app_has_permission('module:production-execution-queue','edit')
    OR public.app_has_permission('module:mrp-material-board','view') OR public.app_has_permission('module:mrp-material-board','edit')) THEN RAISE insufficient_privilege; END IF;
 RETURN app_private.material_readiness_status_v1();
END $f$;
REVOKE ALL ON FUNCTION public.ei_material_readiness_status_v1() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.ei_material_readiness_status_v1() TO authenticated;
