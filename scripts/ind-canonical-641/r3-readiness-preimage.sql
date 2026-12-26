-- R3 part 1 (#641) test fixture: the PRODUCTION definitions (captured read-only 25 Dec 2026 with pg_get_functiondef) of the readiness serving functions.
-- Loaded only into a disposable local database, to prove the migration's md5 guard accepts exactly the production pre-image and that its rollback restores it.
CREATE OR REPLACE FUNCTION app_private.material_readiness_dependency_catalog()
 RETURNS TABLE(kind text, oid oid, name text)
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
WITH RECURSIVE vw(o,d) AS (
  SELECT to_regclass('periodic_private.v_independent_stage_material_evidence')::oid,0
   WHERE to_regclass('periodic_private.v_independent_stage_material_evidence') IS NOT NULL
  UNION
  SELECT dep.refobjid,vw.d+1 FROM vw JOIN pg_rewrite rw ON rw.ev_class=vw.o
   JOIN pg_depend dep ON dep.objid=rw.oid AND dep.classid='pg_rewrite'::regclass AND dep.refclassid='pg_class'::regclass AND dep.refobjid<>vw.o
   WHERE vw.d<12),
 rel AS (SELECT DISTINCT c.oid,c.relkind,n.nspname||'.'||c.relname nm FROM vw JOIN pg_class c ON c.oid=vw.o JOIN pg_namespace n ON n.oid=c.relnamespace),
 fn0 AS (SELECT DISTINCT p.oid FROM rel JOIN pg_rewrite rw ON rw.ev_class=rel.oid
   JOIN pg_depend d ON d.objid=rw.oid AND d.classid='pg_rewrite'::regclass AND d.refclassid='pg_proc'::regclass
   JOIN pg_proc p ON p.oid=d.refobjid JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname NOT IN ('pg_catalog','information_schema')),
 fnr(o,d) AS (
  SELECT oid,0 FROM fn0
  UNION
  SELECT p2.oid,fnr.d+1 FROM fnr JOIN pg_proc p1 ON p1.oid=fnr.o
   JOIN pg_proc p2 ON p2.oid<>p1.oid AND p2.prokind='f' AND p2.pronamespace IN (SELECT oid FROM pg_namespace WHERE nspname IN ('public','costing','app_private','periodic_private'))
    AND p1.prosrc ~* ('(^|[^a-z0-9_])'||p2.proname||'[[:space:]]*\(')
   WHERE fnr.d<3),
 fnb AS (SELECT p.oid,p.prosrc,n.nspname||'.'||p.proname nm FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE p.oid IN (SELECT o FROM fnr)),
 ft AS (SELECT DISTINCT c.oid,n.nspname||'.'||c.relname nm FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE c.relkind IN ('r','p','m') AND n.nspname IN ('public','costing','app_private','periodic_private') AND length(c.relname)>5
     AND EXISTS(SELECT 1 FROM fnb WHERE fnb.prosrc ~* ('(^|[^a-z0-9_])('||n.nspname||'\.)?'||c.relname||'([^a-z0-9_]|$)')))
SELECT 'view'::text,rel.oid,rel.nm FROM rel WHERE relkind='v'
UNION SELECT 'table',rel.oid,rel.nm FROM rel WHERE relkind IN ('r','p','m','f')
UNION SELECT 'table',ft.oid,ft.nm FROM ft
UNION SELECT 'function',fnb.oid,fnb.nm FROM fnb
$function$;

CREATE OR REPLACE FUNCTION app_private.material_readiness_dependency_revision()
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
 SELECT md5(jsonb_build_object(
  'tables',(SELECT md5(coalesce(string_agg(k.name||':'||c.relfilenode||':'||coalesce(s.n_tup_ins,0)||'/'||coalesce(s.n_tup_upd,0)||'/'||coalesce(s.n_tup_del,0),';' ORDER BY k.name),''))
     FROM app_private.material_readiness_dependency_catalog() k JOIN pg_class c ON c.oid=k.oid LEFT JOIN pg_stat_user_tables s ON s.relid=k.oid
     WHERE k.kind='table' AND k.name NOT IN ('public.external_reviewer_access_subject','public.user_permissions_canonical')),
  'definitions',(SELECT md5(coalesce(string_agg(k.name||':'||CASE k.kind
        WHEN 'view' THEN (SELECT md5(string_agg(rw.ev_action::text,'|' ORDER BY rw.rulename)) FROM pg_rewrite rw WHERE rw.ev_class=k.oid)
        ELSE (SELECT md5(p.prosrc||coalesce(p.proconfig::text,'')) FROM pg_proc p WHERE p.oid=k.oid) END,';' ORDER BY k.kind,k.name),''))
     FROM app_private.material_readiness_dependency_catalog() k WHERE k.kind IN ('view','function')))::text)
$function$;

CREATE OR REPLACE FUNCTION app_private.material_readiness_source_fingerprint()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog'
 SET "TimeZone" TO 'Asia/Kolkata'
AS $function$
 SELECT jsonb_build_object(
  'assessment_date',(now() AT TIME ZONE 'Asia/Kolkata')::date,
  'pipeline',(SELECT md5(coalesce(string_agg(product_id||'|'||batch_number||'|'||primary_state,';' ORDER BY product_id,batch_number),''))
              FROM public.v_batch_canonical_in_process_keyed WHERE primary_state<>'TRANSFERRED_ONLY'),
  'stock',(SELECT md5(format('%s|%s|%s',count(*),coalesce(sum(qty_value),0),coalesce(sum(avg_rate_value),0))) FROM public.v_stock_current_by_item),
  'stock_items',(SELECT md5(coalesce(string_agg(coalesce(source_kind,'')||'|'||coalesce(inv_stock_item_id::text,'')||'|'||coalesce(code,'')||'|'||coalesce(qty_value::text,'')||'|'||coalesce(avg_rate_value::text,''),';' ORDER BY source_kind,inv_stock_item_id,code),'')) FROM public.v_stock_current_by_item),
  'dependencies',app_private.material_readiness_dependency_revision())
$function$;

CREATE OR REPLACE FUNCTION app_private.refresh_material_readiness_current(p_reason text DEFAULT 'MANUAL'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
 SET "TimeZone" TO 'Asia/Kolkata'
AS $function$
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
END $function$;

CREATE OR REPLACE FUNCTION app_private.material_readiness_tick(p_check_sources boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
 SET "TimeZone" TO 'Asia/Kolkata'
AS $function$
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
END $function$;

CREATE OR REPLACE FUNCTION app_private.material_readiness_status_v1()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog'
 SET "TimeZone" TO 'Asia/Kolkata'
AS $function$
 SELECT jsonb_build_object('contract',c.contract,
  'freshness_state',s.state,'evidence_current',s.state='CURRENT','run_id',c.run_id,
  'calculated_at',c.calculated_at,'age_seconds',CASE WHEN c.calculated_at IS NOT NULL THEN extract(epoch FROM now()-c.calculated_at)::int END,
  'assessment_date',c.assessment_date,'rm_book_as_of',c.rm_book_as_of,'pm_book_as_of',c.pm_book_as_of,
  'active_batches',c.active_batches,'evidence_rows',c.evidence_rows,'reconciled',c.reconciled,
  'last_attempt_at',c.last_attempt_at,'last_attempt_outcome',c.last_attempt_outcome,'last_attempt_reason',c.last_attempt_reason,
  'last_error',c.last_error,'consecutive_failures',c.consecutive_failures,'last_success_at',c.last_success_at,
  'last_success_duration_ms',c.last_success_duration_ms,'source_fingerprint',c.source_fingerprint,'source_changed_at',c.source_changed_at,
  'upstream',c.upstream,'refresh_requested_at',c.refresh_requested_at,'stale_after_hours',26,'operational_health',h.j)
 FROM app_private.material_readiness_control c
 CROSS JOIN LATERAL (SELECT app_private.periodic_operational_health() j OFFSET 0) h
 CROSS JOIN LATERAL (SELECT CASE
  WHEN c.last_success_at IS NULL THEN 'NOT_ESTABLISHED'
  WHEN c.last_attempt_outcome='FAILED' THEN 'STALE_REFRESH_FAILED'
  WHEN c.assessment_date IS DISTINCT FROM (now() AT TIME ZONE 'Asia/Kolkata')::date THEN 'STALE_DATE'
  WHEN now()-c.last_success_at>interval '26 hours' THEN 'STALE_AGE'
  WHEN c.source_changed_at IS NOT NULL THEN 'STALE_SOURCE_CHANGED'
  WHEN h.j->>'tick_ok' IS DISTINCT FROM 'true' OR h.j->>'refresh_result_ok' IS DISTINCT FROM 'true' THEN 'STALE_AGE'
  ELSE 'CURRENT' END state) s
$function$;

CREATE OR REPLACE FUNCTION public.ei_material_readiness_request_refresh_v1(p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
 IF auth.uid() IS NULL OR NOT (public.app_has_permission('module:production-execution-queue','edit')
    OR public.app_has_permission('module:mrp-material-board','edit')) THEN RAISE insufficient_privilege; END IF;
 UPDATE app_private.material_readiness_control SET refresh_requested_at=now(),refresh_requested_by=auth.uid(),refresh_request_reason=left(p_reason,200)
 WHERE singleton AND (refresh_requested_at IS NULL OR last_attempt_at IS NULL OR refresh_requested_at<=last_attempt_at)
   AND (last_attempt_at IS NULL OR now()-last_attempt_at>interval '60 seconds');
 RETURN app_private.material_readiness_status_v1()||jsonb_build_object('request_state','QUEUED_FOR_NEXT_MINUTE_TICK');
END $function$;
