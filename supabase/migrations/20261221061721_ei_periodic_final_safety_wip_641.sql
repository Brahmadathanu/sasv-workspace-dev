-- SASV periodic reporting final safety and inline WIP issued-material package (#641, server only, forward-only).
-- S1: database admission control. At most one expensive interactive periodic report computation runs at a time; a second request
--     receives PostgREST status 409 (SQLSTATE PT409, message REPORT_GENERATION_BUSY) without reaching any expensive computation.
--     The gate is taken after authentication, authorisation and cheap argument validation and before expensive work.
-- S3: every WIP row (historical reconstruction and valid month-end capture) carries, inside the existing incurred_material evidence
--     object, the BMR nominal batch size, the mapped product unit, the issued-RM-cost rate per batch unit and explicit reasons.
--     Existing row.quantity, rate, value_exact, estimated_value and valuation_class are not repurposed; no total changes.
-- No table, queue, cron, setting, grant or wildcard is added. Existing signatures, ACLs and SECURITY DEFINER/INVOKER are preserved.
-- Rollback: scripts/periodic-reporting/final-safety-wip-641-rollback.sql restores the exact prior definitions.

DO $guard$
DECLARE bad text; acl text;
BEGIN
 IF to_regprocedure('periodic_private.report_admission_v1()') IS NOT NULL THEN RAISE EXCEPTION 'admission helper already exists'; END IF;
 SELECT string_agg(v.sig,', ') INTO bad FROM (VALUES
  ('public.ei_periodic_generate_v1(text,date)','6736364af738f4739a108848347b2c47'),
  ('public.ei_periodic_manufacturing_trial_v1(jsonb)','4a674322b84cb4bebe9ed109a91e7129'),
  ('public.ei_periodic_report_document_v1(text,date,jsonb)','d0d8e5a6b04060be4db1bad56adcdbf0'),
  ('public.ei_periodic_report_document_v1(text,date)','b3f2d5759b848a9fd1c33d5cb99b67c6'),
  ('public.ei_periodic_report_section_v1(text,date,text,integer,integer)','972b84a6758522495fff0806f8bd9488'),
  ('periodic_private.departmental_statement(date,jsonb)','7af3d042db3ac63c839a7264391470c5'),
  ('periodic_private.dept_wip_partial_rows(date,timestamptz,bigint,text)','14dea1306870c78cdd6fccc768c0588f')
 ) v(sig,m) WHERE md5(pg_get_functiondef(v.sig::regprocedure)) IS DISTINCT FROM v.m;
 IF bad IS NOT NULL THEN RAISE EXCEPTION 'source guard: pre-image changed for %',bad; END IF;
END $guard$;

CREATE FUNCTION periodic_private.report_admission_v1()
 RETURNS void
 LANGUAGE plpgsql
 VOLATILE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
 -- One expensive interactive periodic report computation at a time, across every user, report kind, period and stage.
 -- Transaction-scoped and non-blocking: the lock is released automatically when the transaction ends (commit, rollback,
 -- timeout, cancel or disconnect). Class 641221 / object 1 is distinct from every other advisory key in the repository
 -- (the month-end capture uses class 620636; all other users take a single 64-bit key). Same-transaction re-entry succeeds.
 IF NOT pg_try_advisory_xact_lock(641221, 1) THEN
  RAISE EXCEPTION 'REPORT_GENERATION_BUSY' USING ERRCODE = 'PT409';
 END IF;
END
$function$;
REVOKE ALL ON FUNCTION periodic_private.report_admission_v1() FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.ei_periodic_generate_v1(p_kind text, p_end date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
 SET statement_timeout TO '30s'
 SET "TimeZone" TO 'Asia/Kolkata'
 SET "DateStyle" TO 'ISO, YMD'
AS $function$
DECLARE c jsonb; ops jsonb; result uuid;
BEGIN
 SELECT public.ei_periodic_report_context_v1(p_kind,p_end),periodic_private.access_v1() INTO c,ops;
 PERFORM periodic_private.require_issuer(c);
 IF p_kind='wip' THEN RAISE EXCEPTION 'Bank statements are on-demand only' USING ERRCODE='0A000'; END IF;
 PERFORM periodic_private.report_admission_v1();
 INSERT INTO periodic_private.snapshots(actor,kind,period_end,rights,body)
 VALUES(auth.uid(),p_kind,p_end,jsonb_build_array(c->'capabilities',ops),periodic_private.render(c,ops))
 RETURNING id INTO result;
 RETURN result;
END $function$;

CREATE OR REPLACE FUNCTION public.ei_periodic_report_document_v1(p_kind text, p_end date, p_stages jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
 SET statement_timeout TO '30s'
 SET "TimeZone" TO 'Asia/Kolkata'
 SET "DateStyle" TO 'ISO, YMD'
AS $function$
DECLARE c jsonb; ops jsonb; doc jsonb;
BEGIN
 SELECT public.ei_periodic_report_context_v1(p_kind,p_end),periodic_private.access_v1() INTO c,ops;
 PERFORM periodic_private.require_issuer(c);
 IF p_stages IS NOT NULL THEN
  IF p_kind<>'wip' OR jsonb_typeof(p_stages) IS DISTINCT FROM 'array' THEN RAISE invalid_parameter_value; END IF;
  IF jsonb_array_length(p_stages)=0 OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_stages) x
     WHERE x NOT IN ('"WIP"'::jsonb,'"FG_BULK"'::jsonb,'"BOTTLED"'::jsonb)) THEN RAISE invalid_parameter_value; END IF;
  c:=c||jsonb_build_object('bank_stages',p_stages);
 END IF;
 PERFORM periodic_private.report_admission_v1();
 doc:=periodic_private.render(c,ops);
 RETURN (doc-'publication_state'-'audience'-'generation_state'-'bank_stages')
   ||jsonb_build_object('generation_state','ON_DEMAND','audience','REQUESTER_ONLY');
END $function$;

CREATE OR REPLACE FUNCTION public.ei_periodic_report_section_v1(p_kind text, p_end date, p_section text, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
 SET statement_timeout TO '30s'
 SET "TimeZone" TO 'Asia/Kolkata'
 SET "DateStyle" TO 'ISO, YMD'
AS $function$
DECLARE c jsonb:=public.ei_periodic_report_context_v1(p_kind,p_end);
BEGIN
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 200 OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 20000 THEN
   RAISE invalid_parameter_value;
 END IF;
 RETURN periodic_private.section_v1(c,periodic_private.access_v1(),p_section,p_limit,p_offset,false);
END $function$;

-- S1 (authorisation before admission): section-level rights (lens, KYC, plan attainment, materials, procurement, costing, WIP) are decided inside
-- section_v1, which returns the existing WITHHELD / NOT_APPLICABLE envelopes. The gate is therefore added inside section_v1, after those decisions and
-- before the first expensive branch, and only for the public section RPC (complete=false). Document rendering (complete=true) is admitted by its own gate.
DO $sectiongate$
DECLARE d text; n text; acl text; hook constant text:=E'\n CASE k\n'; gate constant text:=E'\n IF NOT complete THEN PERFORM periodic_private.report_admission_v1(); END IF;\n CASE k\n';
BEGIN
 SELECT proacl::text INTO acl FROM pg_proc WHERE oid='periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure;
 d:=pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure);
 IF position('report_admission_v1' in d)>0 THEN RAISE EXCEPTION 'section_v1 already gated'; END IF;
 IF (length(d)-length(replace(d,hook,'')))/length(hook)<>1 THEN RAISE EXCEPTION 'section_v1 dispatch anchor not found exactly once'; END IF;
 IF position('WITHHELD' in d)=0 OR position('WITHHELD' in d)>position(hook in d) THEN RAISE EXCEPTION 'section_v1 authorisation does not precede the dispatch anchor'; END IF;
 n:=replace(d,hook,gate);
 EXECUTE n;
 IF (SELECT proacl::text FROM pg_proc WHERE oid='periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure) IS DISTINCT FROM acl THEN RAISE EXCEPTION 'section_v1 ACL changed'; END IF;
END $sectiongate$;

CREATE OR REPLACE FUNCTION public.ei_periodic_manufacturing_trial_v1(p_stages jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
 SET statement_timeout TO '30s'
 SET "TimeZone" TO 'Asia/Kolkata'
 SET "DateStyle" TO 'ISO, YMD'
AS $function$
DECLARE c jsonb; ops jsonb; caps jsonb; chosen jsonb; result jsonb; selected jsonb; counts jsonb;
BEGIN
 c:=public.ei_periodic_report_context_v1('wip',date_trunc('month',current_date)::date-1);
 PERFORM periodic_private.require_issuer(c);
 caps:=c->'capabilities'; ops:=periodic_private.access_v1();
 IF NOT coalesce(caps @> '{"lenses":{"finance":{"view":true},"production":{"view":true},"materials":{"view":true}}}',false)
 OR NOT coalesce(ops @> '{"costing-control-center":true,"wip-stock":true}',false) THEN RAISE insufficient_privilege; END IF;
 chosen:=coalesce(p_stages,'["WIP","FG_BULK","BOTTLED"]'::jsonb);
 IF jsonb_typeof(chosen) IS DISTINCT FROM 'array' THEN RAISE invalid_parameter_value; END IF;
 IF jsonb_array_length(chosen)=0 OR EXISTS(SELECT 1 FROM jsonb_array_elements(chosen) x
 WHERE x NOT IN ('"WIP"'::jsonb,'"FG_BULK"'::jsonb,'"BOTTLED"'::jsonb)) THEN RAISE invalid_parameter_value; END IF;
 SELECT jsonb_agg(a.stage ORDER BY a.ord) INTO chosen FROM (VALUES ('WIP',1),('FG_BULK',2),('BOTTLED',3)) a(stage,ord)
 WHERE chosen @> jsonb_build_array(a.stage);
 PERFORM periodic_private.report_admission_v1();
 result:=periodic_private.current_bank_observation(date_trunc('month',current_date)::date);
 SELECT coalesce(jsonb_agg(x ORDER BY ord),'[]') INTO selected FROM jsonb_array_elements(result->'rows') WITH ORDINALITY t(x,ord)
 WHERE chosen @> jsonb_build_array(x->>'stage');
 SELECT coalesce(jsonb_agg(x ORDER BY ord),'[]') INTO counts FROM jsonb_array_elements(result->'summary') WITH ORDINALITY t(x,ord)
 WHERE chosen @> jsonb_build_array(x->>'stage');
 RETURN (result-'rows'-'summary'-'rows_sha256')||jsonb_build_object('rows',selected,'summary',counts,
 'selected_stages',chosen,'all_source_rows_sha256',result->>'rows_sha256','bank_issue_allowed',false,'bank_total',NULL);
END $function$;

CREATE OR REPLACE FUNCTION periodic_private.dept_wip_partial_rows(p_end date, p_cutoff timestamp with time zone, p_run bigint DEFAULT NULL::bigint, p_run_basis text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
 SET "TimeZone" TO 'Asia/Kolkata'
AS $function$
 -- Lower-bound historical WIP membership from dated, recorded-before-cutoff work-log rows.
 -- daily_work_log.created_at is a UTC wall-clock timestamp (default CURRENT_TIMESTAMP, no zone).
 -- Status and completed_on are edited in place with no edit-time history, so a row that is open now,
 -- or was completed after the cutoff, is provably open at the cutoff; rows completed on or before it
 -- cannot be proven closed at the cutoff. Completeness is therefore never claimed and no residual quantity or
 -- stage value is produced (nominal batch size is not remaining WIP quantity).
 -- Incurred raw-material cost (additive evidence, never a WIP value and never in a total): recorded RM issues to the batch,
 -- dated and entered on or before the cutoff, valued at the costing run's single resolved rate per item in the issue unit.
 -- It excludes packing material, conversion and overhead, cannot net returns or reversals (none are recorded), and is not
 -- separable from cost already attributed to bulk or packed output, so it is withheld where output is already recorded.
 WITH src AS (
  SELECT w.id, lower(btrim(w.item)) ik, w.batch_number, w.activity, w.status,
         coalesce(w.started_on,w.log_date) commenced_on, w.batch_size, w.batch_uom
  FROM public.daily_work_log w
  WHERE (w.created_at AT TIME ZONE 'UTC') < p_cutoff
    AND w.log_date <= p_end AND coalesce(w.started_on,w.log_date) <= p_end
    AND nullif(btrim(w.batch_number),'') IS NOT NULL
    AND (w.status='Doing'
      OR (w.status='In Storage' AND w.activity='Intermediate storage')
      OR (w.status='Done' AND w.completed_on > p_end AND w.activity IS DISTINCT FROM 'FG bulk storage'))
 ), grp AS (
  SELECT s.ik, s.batch_number,
         (SELECT count(*) FROM public.products p WHERE lower(btrim(p.item))=s.ik) n_match,
         (SELECT min(p.id) FROM public.products p WHERE lower(btrim(p.item))=s.ik) pid,
         count(*) n_rows, count(*) FILTER (WHERE s.status<>'Done') n_open_now, count(*) FILTER (WHERE s.status='Done') n_done_after,
         array_agg(DISTINCT s.activity ORDER BY s.activity) acts, min(s.commenced_on) commenced,
         count(DISTINCT (s.batch_size,s.batch_uom)) n_sizes
  FROM src s GROUP BY s.ik, s.batch_number
 ), rate AS (
  SELECT l.consume_stock_item_id sid, min(l.selected_rate) rate, min(l.selected_uom_id) uom_id
  FROM costing.product_rm_material_cost_line_snapshot l
  WHERE p_run IS NOT NULL AND l.refresh_run_id=p_run AND l.period_start=date_trunc('month',p_end)::date
    AND l.rate_resolution_status='RESOLVED' AND l.selected_rate IS NOT NULL
  GROUP BY l.consume_stock_item_id HAVING count(DISTINCT (l.selected_rate,l.selected_uom_id))=1
 ), rows_ AS (
  SELECT g.*, p.item pname, i.bmr_id, coalesce(i.matches,0) idm,
         coalesce((SELECT sum(l.qty_base) FROM public.fg_bulk_stock_ledger l
                   WHERE l.product_id=g.pid AND l.batch_number=g.batch_number
                     AND l.created_at<p_cutoff AND l.movement_date::date<=p_end),0)>0 bulk_at_cutoff,
         (EXISTS (SELECT 1 FROM public.daily_work_log w2 JOIN public.packaging_events e ON e.work_log_id=w2.id
                  WHERE lower(btrim(w2.item))=g.ik AND w2.batch_number=g.batch_number AND e.created_at<p_cutoff)
          OR EXISTS (SELECT 1 FROM public.daily_work_log w3
                  WHERE lower(btrim(w3.item))=g.ik AND w3.batch_number=g.batch_number AND w3.activity='FG bulk storage'
                    AND (w3.created_at AT TIME ZONE 'UTC')<p_cutoff)) output_at_cutoff
  FROM grp g JOIN public.products p ON p.id=g.pid
  LEFT JOIN app_private.ei_production_bmr_identity i ON i.product_id=g.pid AND i.bn=g.batch_number
  WHERE g.n_match=1
 )
 SELECT jsonb_build_object(
   'basis','DAILY_WORK_LOG_RECORDED_BEFORE_CUTOFF','position','LOWER_BOUND_ONLY',
   'candidate_batches',(SELECT count(*) FROM grp),
   'unresolved_identity_keys',(SELECT count(*) FROM grp WHERE n_match<>1),
   'incurred_material_summary',(SELECT jsonb_build_object(
       'basis','RM_ISSUES_RECORDED_BEFORE_CUTOFF_AT_COSTING_RUN_RATE','in_statement_totals',false,
       'rate_basis',CASE WHEN p_run IS NOT NULL THEN coalesce(p_run_basis,'RUN')||':'||p_run END,
       'batches',count(*),
       'no_issue_evidence',count(*) FILTER (WHERE im.j->>'state'='NO_ISSUE_EVIDENCE'),
       'output_already_recorded',count(*) FILTER (WHERE im.j->>'state'='OUTPUT_ALREADY_RECORDED_NOT_SEPARABLE'),
       'partly_valued',count(*) FILTER (WHERE im.j->>'state'='PARTLY_VALUED_LOWER_BOUND'),
       'fully_valued',count(*) FILTER (WHERE im.j->>'state'='VALUED_LOWER_BOUND'),
       'lower_bound_amount_fully_valued',sum((im.j->>'value')::numeric) FILTER (WHERE im.j->>'state'='VALUED_LOWER_BOUND'),
       'lower_bound_amount_partly_valued',sum((im.j->>'value')::numeric) FILTER (WHERE im.j->>'state'='PARTLY_VALUED_LOWER_BOUND'),
       'issue_lines_after_cutoff_excluded',sum((im.j->>'issue_lines_after_cutoff_excluded')::bigint),
       'issue_lines_entered_after_cutoff_excluded',sum((im.j->>'issue_lines_entered_after_cutoff_excluded')::bigint),
       'batch_quantity_established',count(*) FILTER (WHERE im.j->>'quantity_basis'='BMR_BATCH_SIZE'),
       'batch_quantity_not_established',count(*) FILTER (WHERE im.j->>'quantity_basis'='NOT_ESTABLISHED'))
     FROM rows_ r CROSS JOIN LATERAL (SELECT (SELECT jsonb_build_object(
   'basis','RM_ISSUES_RECORDED_BEFORE_CUTOFF_AT_COSTING_RUN_RATE','in_statement_totals',false,
   'state',CASE WHEN a.n_lines=0 THEN 'NO_ISSUE_EVIDENCE' WHEN r.output_at_cutoff THEN 'OUTPUT_ALREADY_RECORDED_NOT_SEPARABLE'
                WHEN a.n_valued<a.n_lines THEN 'PARTLY_VALUED_LOWER_BOUND' ELSE 'VALUED_LOWER_BOUND' END,
   'issue_lines',a.n_lines,'valued_lines',a.n_valued,'unvalued_lines',a.n_lines-a.n_valued,
   'value',CASE WHEN a.n_lines>0 AND NOT r.output_at_cutoff THEN a.val END,
   'value_class',CASE WHEN a.n_lines>0 AND NOT r.output_at_cutoff AND a.val IS NOT NULL THEN 'PROVISIONAL' END,
   'rate_basis',CASE WHEN p_run IS NOT NULL THEN coalesce(p_run_basis,'RUN')||':'||p_run END,
   'excludes','Packing material, conversion, overhead, returns and reversals are not evidenced; cost already attributed to bulk or packed output is not separable.',
   'issue_lines_after_cutoff_excluded',a.n_after,'issue_lines_entered_after_cutoff_excluded',a.n_late,
   'batch_quantity',CASE WHEN q.reason IS NULL THEN q.size END,
   'batch_uom',CASE WHEN q.reason IS NULL THEN q.puom END,
   'quantity_basis',CASE WHEN q.reason IS NULL THEN 'BMR_BATCH_SIZE' ELSE 'NOT_ESTABLISHED' END,
   'quantity_reason',q.reason,
   'rate_per_batch_unit',CASE WHEN q.reason IS NULL AND a.n_lines>0 AND NOT r.output_at_cutoff AND a.val IS NOT NULL THEN a.val/q.size END,
   'rate_unit_basis','ISSUED_RM_COST_PER_BMR_UNIT',
   'unvalued_reason',CASE WHEN a.n_lines=0 THEN 'NO_ISSUE_RECORDED_BEFORE_CUTOFF' WHEN r.output_at_cutoff THEN 'OUTPUT_ALREADY_RECORDED_NOT_SEPARABLE'
        WHEN a.n_valued=0 THEN 'NO_ISSUE_LINE_HAS_AN_ELIGIBLE_RATE' WHEN a.n_valued<a.n_lines THEN 'SOME_ISSUE_LINES_HAVE_NO_ELIGIBLE_RATE' END,
   'unvalued_lines_by_reason',jsonb_build_object('quantity_not_positive',a.c_nonpos,'edited_after_cutoff_unverifiable',a.c_edit,
        'no_resolved_rate',a.c_norate,'issue_unit_differs_from_rate_unit',a.c_uom))
  FROM (SELECT count(*) n_lines,count(*) FILTER (WHERE s.ok) n_valued,sum(s.qty_issued*s.rate) FILTER (WHERE s.ok) val,
          count(*) FILTER (WHERE s.qty_issued IS NULL OR s.qty_issued<=0) c_nonpos,
          count(*) FILTER (WHERE s.qty_issued>0 AND s.updated_at>=p_cutoff) c_edit,
          count(*) FILTER (WHERE s.qty_issued>0 AND coalesce(s.updated_at<p_cutoff,true) AND s.sid IS NULL) c_norate,
          count(*) FILTER (WHERE s.qty_issued>0 AND coalesce(s.updated_at<p_cutoff,true) AND s.sid IS NOT NULL AND s.uom_id IS DISTINCT FROM s.rm_uom_id) c_uom,
          (SELECT count(*) FROM public.mrp_rm_issue_lines ix WHERE ix.product_id=r.pid AND ix.batch_number=r.batch_number AND ix.issue_date>p_end) n_after,
          (SELECT count(*) FROM public.mrp_rm_issue_lines ix WHERE ix.product_id=r.pid AND ix.batch_number=r.batch_number AND ix.issue_date<=p_end AND ix.created_at>=p_cutoff) n_late
        FROM (SELECT m.qty_issued,m.rm_uom_id,m.updated_at,rt.sid,rt.rate,rt.uom_id,
                (rt.sid IS NOT NULL AND rt.uom_id=m.rm_uom_id AND m.qty_issued>0 AND coalesce(m.updated_at<p_cutoff,true)) ok
              FROM public.mrp_rm_issue_lines m LEFT JOIN rate rt ON rt.sid=m.rm_stock_item_id
              WHERE m.product_id=r.pid AND m.batch_number=r.batch_number AND m.issue_date<=p_end AND m.created_at<p_cutoff) s) a
  CROSS JOIN LATERAL (
    SELECT btrim(pm.uom_base) puom,b.size,
      CASE WHEN r.bmr_id IS NULL OR r.idm IS DISTINCT FROM 1 THEN 'BMR_IDENTITY_NOT_ESTABLISHED'
           WHEN b.bd_id IS NULL THEN 'BMR_NOT_FOUND'
           WHEN (b.created_at AT TIME ZONE 'UTC')>=p_cutoff THEN 'BMR_CREATED_AFTER_CUTOFF'
           WHEN EXISTS (SELECT 1 FROM public.bmr_administrative_corrections c2 WHERE c2.status='COMPLETED'
                  AND c2.operation_type IN ('REMAP_BMR','UNLINK_BMR') AND c2.executed_at>=p_cutoff
                  AND (c2.old_bmr_id=r.bmr_id OR c2.new_bmr_id=r.bmr_id)) THEN 'BMR_RELINKED_AFTER_CUTOFF_UNRESOLVED'
           WHEN b.size IS NULL OR b.size<=0 THEN 'BMR_SIZE_NOT_POSITIVE'
           WHEN nullif(btrim(pm.uom_base),'') IS NULL THEN 'PRODUCT_UOM_MISSING'
           WHEN lower(btrim(b.uom)) IS DISTINCT FROM lower(btrim(pm.uom_base)) THEN 'BMR_PRODUCT_UOM_MISMATCH' END reason
    FROM (SELECT 1) one
    LEFT JOIN public.products pm ON pm.id=r.pid
    LEFT JOIN LATERAL (SELECT d.id bd_id,d.uom,d.created_at,
        coalesce((SELECT c.old_bmr_batch_size FROM public.bmr_administrative_corrections c WHERE c.operation_type='CORRECT_BMR_SIZE'
                    AND c.status='COMPLETED' AND c.old_bmr_id=r.bmr_id AND c.executed_at>=p_cutoff ORDER BY c.executed_at,c.id LIMIT 1),d.batch_size) size
      FROM public.bmr_details d WHERE d.id=r.bmr_id) b ON true) q)  j) im),
   'rows',coalesce((SELECT jsonb_agg(jsonb_build_object(
     'row_key','WIP:'||r.pid||':'||r.batch_number,'stage','WIP','value_basis','HISTORICAL_OPEN_BATCH_LOWER_BOUND','substage','OPEN_AT_CUTOFF',
     'product_id',r.pid,'product_name',r.pname,'sku_id',NULL::bigint,'sku_name',NULL::text,'bmr_id',r.bmr_id,'batch_number',r.batch_number,
     'uom',NULL::text,'quantity',NULL::numeric,'rate',NULL::numeric,'rate_basis',NULL::text,'value_exact',NULL::numeric,'estimated_value',NULL::numeric,
     'identity_matches',r.idm,'position_basis','RECONSTRUCTED',
     'unvalued_reason','HISTORICAL_WIP_QUANTITY_NOT_EVIDENCED',
     'reconstruction',jsonb_build_object('commenced_on',r.commenced,'open_activities',to_jsonb(r.acts),'work_log_rows',r.n_rows,
        'open_at_read_rows',r.n_open_now,'completed_after_cutoff_rows',r.n_done_after,'conflicting_batch_sizes',r.n_sizes>1,
        'bulk_recorded_at_cutoff',r.bulk_at_cutoff,'output_recorded_at_cutoff',r.output_at_cutoff),
     'incurred_material',im.j,
     'remarks','Open at cutoff per dated work-log records; remaining quantity and value not evidenced.'
       ||CASE WHEN r.bulk_at_cutoff THEN ' Bulk was also recorded for this batch at the cutoff (mixed stage); residual not allocated.' ELSE '' END)
     ORDER BY r.pid,r.batch_number) FROM rows_ r CROSS JOIN LATERAL (SELECT (SELECT jsonb_build_object(
   'basis','RM_ISSUES_RECORDED_BEFORE_CUTOFF_AT_COSTING_RUN_RATE','in_statement_totals',false,
   'state',CASE WHEN a.n_lines=0 THEN 'NO_ISSUE_EVIDENCE' WHEN r.output_at_cutoff THEN 'OUTPUT_ALREADY_RECORDED_NOT_SEPARABLE'
                WHEN a.n_valued<a.n_lines THEN 'PARTLY_VALUED_LOWER_BOUND' ELSE 'VALUED_LOWER_BOUND' END,
   'issue_lines',a.n_lines,'valued_lines',a.n_valued,'unvalued_lines',a.n_lines-a.n_valued,
   'value',CASE WHEN a.n_lines>0 AND NOT r.output_at_cutoff THEN a.val END,
   'value_class',CASE WHEN a.n_lines>0 AND NOT r.output_at_cutoff AND a.val IS NOT NULL THEN 'PROVISIONAL' END,
   'rate_basis',CASE WHEN p_run IS NOT NULL THEN coalesce(p_run_basis,'RUN')||':'||p_run END,
   'excludes','Packing material, conversion, overhead, returns and reversals are not evidenced; cost already attributed to bulk or packed output is not separable.',
   'issue_lines_after_cutoff_excluded',a.n_after,'issue_lines_entered_after_cutoff_excluded',a.n_late,
   'batch_quantity',CASE WHEN q.reason IS NULL THEN q.size END,
   'batch_uom',CASE WHEN q.reason IS NULL THEN q.puom END,
   'quantity_basis',CASE WHEN q.reason IS NULL THEN 'BMR_BATCH_SIZE' ELSE 'NOT_ESTABLISHED' END,
   'quantity_reason',q.reason,
   'rate_per_batch_unit',CASE WHEN q.reason IS NULL AND a.n_lines>0 AND NOT r.output_at_cutoff AND a.val IS NOT NULL THEN a.val/q.size END,
   'rate_unit_basis','ISSUED_RM_COST_PER_BMR_UNIT',
   'unvalued_reason',CASE WHEN a.n_lines=0 THEN 'NO_ISSUE_RECORDED_BEFORE_CUTOFF' WHEN r.output_at_cutoff THEN 'OUTPUT_ALREADY_RECORDED_NOT_SEPARABLE'
        WHEN a.n_valued=0 THEN 'NO_ISSUE_LINE_HAS_AN_ELIGIBLE_RATE' WHEN a.n_valued<a.n_lines THEN 'SOME_ISSUE_LINES_HAVE_NO_ELIGIBLE_RATE' END,
   'unvalued_lines_by_reason',jsonb_build_object('quantity_not_positive',a.c_nonpos,'edited_after_cutoff_unverifiable',a.c_edit,
        'no_resolved_rate',a.c_norate,'issue_unit_differs_from_rate_unit',a.c_uom))
  FROM (SELECT count(*) n_lines,count(*) FILTER (WHERE s.ok) n_valued,sum(s.qty_issued*s.rate) FILTER (WHERE s.ok) val,
          count(*) FILTER (WHERE s.qty_issued IS NULL OR s.qty_issued<=0) c_nonpos,
          count(*) FILTER (WHERE s.qty_issued>0 AND s.updated_at>=p_cutoff) c_edit,
          count(*) FILTER (WHERE s.qty_issued>0 AND coalesce(s.updated_at<p_cutoff,true) AND s.sid IS NULL) c_norate,
          count(*) FILTER (WHERE s.qty_issued>0 AND coalesce(s.updated_at<p_cutoff,true) AND s.sid IS NOT NULL AND s.uom_id IS DISTINCT FROM s.rm_uom_id) c_uom,
          (SELECT count(*) FROM public.mrp_rm_issue_lines ix WHERE ix.product_id=r.pid AND ix.batch_number=r.batch_number AND ix.issue_date>p_end) n_after,
          (SELECT count(*) FROM public.mrp_rm_issue_lines ix WHERE ix.product_id=r.pid AND ix.batch_number=r.batch_number AND ix.issue_date<=p_end AND ix.created_at>=p_cutoff) n_late
        FROM (SELECT m.qty_issued,m.rm_uom_id,m.updated_at,rt.sid,rt.rate,rt.uom_id,
                (rt.sid IS NOT NULL AND rt.uom_id=m.rm_uom_id AND m.qty_issued>0 AND coalesce(m.updated_at<p_cutoff,true)) ok
              FROM public.mrp_rm_issue_lines m LEFT JOIN rate rt ON rt.sid=m.rm_stock_item_id
              WHERE m.product_id=r.pid AND m.batch_number=r.batch_number AND m.issue_date<=p_end AND m.created_at<p_cutoff) s) a
  CROSS JOIN LATERAL (
    SELECT btrim(pm.uom_base) puom,b.size,
      CASE WHEN r.bmr_id IS NULL OR r.idm IS DISTINCT FROM 1 THEN 'BMR_IDENTITY_NOT_ESTABLISHED'
           WHEN b.bd_id IS NULL THEN 'BMR_NOT_FOUND'
           WHEN (b.created_at AT TIME ZONE 'UTC')>=p_cutoff THEN 'BMR_CREATED_AFTER_CUTOFF'
           WHEN EXISTS (SELECT 1 FROM public.bmr_administrative_corrections c2 WHERE c2.status='COMPLETED'
                  AND c2.operation_type IN ('REMAP_BMR','UNLINK_BMR') AND c2.executed_at>=p_cutoff
                  AND (c2.old_bmr_id=r.bmr_id OR c2.new_bmr_id=r.bmr_id)) THEN 'BMR_RELINKED_AFTER_CUTOFF_UNRESOLVED'
           WHEN b.size IS NULL OR b.size<=0 THEN 'BMR_SIZE_NOT_POSITIVE'
           WHEN nullif(btrim(pm.uom_base),'') IS NULL THEN 'PRODUCT_UOM_MISSING'
           WHEN lower(btrim(b.uom)) IS DISTINCT FROM lower(btrim(pm.uom_base)) THEN 'BMR_PRODUCT_UOM_MISMATCH' END reason
    FROM (SELECT 1) one
    LEFT JOIN public.products pm ON pm.id=r.pid
    LEFT JOIN LATERAL (SELECT d.id bd_id,d.uom,d.created_at,
        coalesce((SELECT c.old_bmr_batch_size FROM public.bmr_administrative_corrections c WHERE c.operation_type='CORRECT_BMR_SIZE'
                    AND c.status='COMPLETED' AND c.old_bmr_id=r.bmr_id AND c.executed_at>=p_cutoff ORDER BY c.executed_at,c.id LIMIT 1),d.batch_size) size
      FROM public.bmr_details d WHERE d.id=r.bmr_id) b ON true) q)  j) im),'[]'::jsonb))
$function$;

CREATE OR REPLACE FUNCTION periodic_private.departmental_statement(p_end date, p_stages jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
 SET "TimeZone" TO 'Asia/Kolkata'
AS $function$
DECLARE cutoff_at timestamptz; run_id bigint; run_basis text;
 sel text[]; wip_partial boolean:=false; partial jsonb; pos text; st text; status jsonb:='{}'; rows_out jsonb:='[]'; stage_rows jsonb; reason text; w periodic_private.wip_close;
 complete boolean; totals jsonb:='{}'; total numeric:=0; all_complete boolean:=true; any_avail boolean:=false; n_unvalued int;
 notes jsonb:='[]'; excl integer:=0; nkeys jsonb; est jsonb:='{}'; est_total numeric; part_stages jsonb:='[]'; part_total numeric:=0; basis text;
BEGIN
 IF p_end IS NULL OR p_end<>(date_trunc('month',p_end)+interval '1 month - 1 day')::date THEN RAISE invalid_parameter_value; END IF;
 SELECT coalesce(array_agg(x ORDER BY o),'{}') INTO sel FROM (VALUES('WIP',1),('FG_BULK',2),('BOTTLED',3)) v(x,o)
  WHERE p_stages IS NULL OR p_stages @> to_jsonb(x);
 cutoff_at:=(p_end+1)::timestamp AT TIME ZONE 'Asia/Kolkata';
 -- Rate run: approved run for the same cutoff, else the latest successful (possibly draft) run for that cutoff.
 SELECT s.approved_run_id INTO run_id FROM costing.v_costing_period_run_status s
  WHERE s.period_start=date_trunc('month',p_end)::date AND periodic_private.bank_close_rate_approved(p_end,s.approved_run_id);
 IF run_id IS NOT NULL THEN run_basis:='APPROVED_RUN';
 ELSE
  SELECT r.id INTO run_id FROM costing.costing_refresh_run r
   WHERE r.period_start=date_trunc('month',p_end)::date AND r.valuation_date=p_end
     AND r.overall_status='SUCCESS' AND r.final_snapshot_status='SUCCESS'
   ORDER BY r.id DESC LIMIT 1;
  IF run_id IS NOT NULL THEN run_basis:='DRAFT_RUN'; END IF;
 END IF;
 FOREACH st IN ARRAY sel LOOP
  stage_rows:='[]'; reason:=NULL; excl:=0; est_total:=NULL; wip_partial:=false;
  IF statement_timestamp()<cutoff_at THEN reason:='PERIOD_NOT_CLOSED';
  ELSIF st='FG_BULK' THEN
   IF NOT EXISTS(SELECT 1 FROM public.fg_bulk_stock_ledger WHERE created_at<cutoff_at) THEN reason:='NO_LEDGER_HISTORY_AT_CUTOFF'; END IF;
   IF reason IS NULL THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('row_key','FG_BULK:'||l.product_id||':'||l.batch_number,'stage','FG_BULK','value_basis','EVIDENCED_INVENTORY','substage','BULK',
     'product_id',l.product_id,'product_name',p.item,'sku_id',NULL::bigint,'sku_name',NULL::text,'bmr_id',i.bmr_id,'batch_number',l.batch_number,
     'uom',nullif(btrim(p.uom_base),''),'uom_source','PRODUCT_BASE_UOM','quantity',q.qty,'rate',CASE WHEN q.qty IS NOT NULL THEN r.rate END,
     'rate_basis',CASE WHEN r.rate IS NOT NULL THEN run_basis||':'||run_id END,
     'value_exact',CASE WHEN q.qty IS NOT NULL AND r.rate IS NOT NULL AND i.matches=1 THEN q.qty*r.rate END,
     'unvalued_reason',CASE WHEN q.qty IS NULL THEN 'RECORDED_AND_BUSINESS_DATE_BALANCE_DIFFER'
        WHEN i.matches IS DISTINCT FROM 1 THEN 'BATCH_IDENTITY_NOT_ESTABLISHED'
        WHEN r.rate IS NULL THEN 'NO_RATE_FOR_PRODUCT_AT_CUTOFF' END) ORDER BY l.product_id,l.batch_number),'[]')
    INTO stage_rows
    FROM (SELECT product_id,batch_number,
       sum(qty_base) FILTER(WHERE created_at<cutoff_at AND movement_date::date<=p_end) rec,
       sum(qty_base) FILTER(WHERE movement_date::date<=p_end) biz,
       count(*) FILTER(WHERE qty_base IS NULL OR created_at IS NULL OR movement_date IS NULL) bad
      FROM public.fg_bulk_stock_ledger GROUP BY 1,2) l
    CROSS JOIN LATERAL (SELECT CASE WHEN l.bad=0 AND l.rec=l.biz THEN l.rec END qty) q
    LEFT JOIN public.products p ON p.id=l.product_id
    LEFT JOIN app_private.ei_production_bmr_identity i ON i.product_id=l.product_id AND i.bn=l.batch_number
    LEFT JOIN periodic_private.bank_rate_candidates(run_id) r ON r.stage='FG_BULK' AND r.product_id=l.product_id AND lower(btrim(r.uom))=lower(nullif(btrim(p.uom_base),''))
    WHERE l.rec>0 OR l.bad>0 OR l.rec IS DISTINCT FROM l.biz;
    -- keys with a non-positive recorded balance and no inconsistency carry no stock and are excluded, never shown as zero
    SELECT count(*),coalesce(jsonb_agg(jsonb_build_object('product_id',product_id,'batch_number',batch_number,'recorded_balance',q) ORDER BY product_id,batch_number),'[]')
     INTO excl,nkeys FROM (SELECT product_id,batch_number,sum(qty_base) q FROM public.fg_bulk_stock_ledger WHERE created_at<cutoff_at AND movement_date::date<=p_end
       GROUP BY product_id,batch_number HAVING sum(qty_base)<0) z;
    notes:=notes||jsonb_build_object('stage','FG_BULK','negative_recorded_keys',excl,'negative_keys',nkeys);
   END IF;
  ELSIF st='BOTTLED' THEN
   IF NOT EXISTS(SELECT 1 FROM public.packaging_events WHERE created_at<cutoff_at) THEN reason:='NO_LEDGER_HISTORY_AT_CUTOFF'; END IF;
   IF reason IS NULL THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('row_key','BOTTLED:'||l.product_id||':'||l.batch_number||':'||l.sku_id,'stage','BOTTLED','value_basis','EVIDENCED_INVENTORY','substage','PACKED',
     'product_id',l.product_id,'product_name',p.item,'sku_id',l.sku_id,'sku_name',trim_scale(l.pack_size)::text||' '||l.puom,
     'bmr_id',i.bmr_id,'batch_number',l.batch_number,'uom','PACK','quantity',q.qty,
     'rate',CASE WHEN q.qty IS NOT NULL THEN rr.rate END,
     'rate_basis',CASE WHEN rr.rate IS NOT NULL THEN run_basis||':'||run_id END,
     'value_exact',CASE WHEN q.qty IS NOT NULL AND rr.rate IS NOT NULL AND i.matches=1 THEN q.qty*rr.rate END,
     'unvalued_reason',CASE WHEN q.qty IS NULL THEN 'RECORDED_AND_BUSINESS_DATE_BALANCE_DIFFER'
        WHEN i.matches IS DISTINCT FROM 1 THEN 'BATCH_IDENTITY_NOT_ESTABLISHED'
        WHEN rr.rate IS NULL THEN 'NO_RATE_FOR_SKU_AT_CUTOFF' END) ORDER BY l.product_id,l.batch_number,l.sku_id),'[]')
    INTO stage_rows
    FROM (SELECT ps.product_id,dl.batch_number,e.sku_id,ps.pack_size,ps.uom puom,
       sum(e.count::numeric*lkp.affects_bottled_stock) FILTER(WHERE pe.created_at<cutoff_at AND dl.log_date<=p_end) rec,
       sum(e.count::numeric*lkp.affects_bottled_stock) FILTER(WHERE dl.log_date<=p_end) biz,
       count(*) FILTER(WHERE e.count IS NULL OR lkp.affects_bottled_stock IS NULL OR pe.created_at IS NULL OR dl.log_date IS NULL) bad
      FROM public.packaging_events pe JOIN public.event_skus e ON e.packaging_event_id=pe.id
      JOIN public.daily_work_log dl ON dl.id=pe.work_log_id JOIN public.product_skus ps ON ps.id=e.sku_id
      JOIN public.event_type_lkp lkp ON lkp.code=pe.event_type::text AND lkp.is_packaging
      GROUP BY 1,2,3,4,5) l
    CROSS JOIN LATERAL (SELECT CASE WHEN l.bad=0 AND l.rec=l.biz THEN l.rec END qty) q
    LEFT JOIN public.products p ON p.id=l.product_id
    LEFT JOIN app_private.ei_production_bmr_identity i ON i.product_id=l.product_id AND i.bn=l.batch_number
    LEFT JOIN LATERAL (SELECT d.rate FROM periodic_private.bank_rate_candidates(run_id) d
      JOIN costing.sku_internal_loaded_cost_snapshot s ON s.refresh_run_id=run_id AND s.product_id=d.product_id AND s.sku_id=d.sku_id
      WHERE d.stage='BOTTLED' AND d.product_id=l.product_id AND d.sku_id=l.sku_id AND s.pack_size=l.pack_size AND s.pack_uom=l.puom) rr ON true
    WHERE l.rec>0 OR l.bad>0 OR l.rec IS DISTINCT FROM l.biz;
    SELECT count(*),coalesce(jsonb_agg(jsonb_build_object('product_id',product_id,'batch_number',batch_number,'sku_id',sku_id,'recorded_packs',q) ORDER BY product_id,batch_number,sku_id),'[]')
     INTO excl,nkeys FROM (SELECT ps.product_id,dl.batch_number,e.sku_id,sum(e.count::numeric*lkp.affects_bottled_stock) q FROM public.packaging_events pe JOIN public.event_skus e ON e.packaging_event_id=pe.id
       JOIN public.daily_work_log dl ON dl.id=pe.work_log_id JOIN public.product_skus ps ON ps.id=e.sku_id JOIN public.event_type_lkp lkp ON lkp.code=pe.event_type::text AND lkp.is_packaging
       WHERE pe.created_at<cutoff_at AND dl.log_date<=p_end GROUP BY ps.product_id,dl.batch_number,e.sku_id HAVING sum(e.count::numeric*lkp.affects_bottled_stock)<0) z;
    notes:=notes||jsonb_build_object('stage','BOTTLED','negative_recorded_keys',excl,'negative_keys',nkeys);
   END IF;
  ELSE -- WIP: only a month-end capture can evidence it
   SELECT * INTO w FROM periodic_private.wip_close WHERE period_end=p_end AND bank_meta->'raw_capture'->'rows' IS NOT NULL;
   IF NOT FOUND THEN
    -- No month-end capture: list only batches that dated records prove open at the cutoff (lower bound; never a complete position).
    partial:=periodic_private.dept_wip_partial_rows(p_end,cutoff_at,run_id,run_basis);
    IF jsonb_array_length(partial->'rows')>0 THEN wip_partial:=true; stage_rows:=partial->'rows';
    ELSE reason:='NO_MONTH_END_CAPTURE'; END IF;
   ELSIF w.cutoff IS DISTINCT FROM cutoff_at
     OR jsonb_typeof(w.bank_meta#>'{raw_capture,rows}') IS DISTINCT FROM 'array'
     OR w.bank_meta->>'raw_capture_sha256' IS DISTINCT FROM encode(sha256(convert_to((w.bank_meta->'raw_capture')::text,'UTF8')),'hex')
     OR w.source_revision IS DISTINCT FROM 'CAPTURE:'||(w.bank_meta->>'raw_capture_sha256')
     OR (p_end>=date '2026-12-31' AND NOT periodic_private.departmental_capture_valid(p_end,w.cutoff,w.source_revision,w.expected,w.bank_meta))
   THEN reason:='MONTH_END_CAPTURE_INTEGRITY_FAILED';
   ELSE
    WITH rate AS (
  SELECT l.consume_stock_item_id sid, min(l.selected_rate) rate, min(l.selected_uom_id) uom_id
  FROM costing.product_rm_material_cost_line_snapshot l
  WHERE run_id IS NOT NULL AND l.refresh_run_id=run_id AND l.period_start=date_trunc('month',p_end)::date
    AND l.rate_resolution_status='RESOLVED' AND l.selected_rate IS NOT NULL
  GROUP BY l.consume_stock_item_id HAVING count(DISTINCT (l.selected_rate,l.selected_uom_id))=1
 )
    SELECT coalesce(jsonb_agg(jsonb_build_object('row_key','WIP:'||(x->>'product_id')||':'||(x->>'batch_number'),'stage','WIP','value_basis','STANDARD_COST_ESTIMATE','substage','STANDARD_BATCH',
     'product_id',x->'product_id','product_name',x->'product_name','sku_id',NULL::bigint,'sku_name',NULL::text,'bmr_id',x->'bmr_id',
     'batch_number',x->'batch_number','uom',x->'quantity_uom','quantity',qty.v,
     'rate',CASE WHEN qty.v IS NOT NULL THEN r.rate END,
     'rate_basis',CASE WHEN qty.v IS NOT NULL AND r.rate IS NOT NULL THEN run_basis||':'||run_id||':STANDARD_BATCH_COST' END,
     'estimated_value',CASE WHEN qty.v IS NOT NULL AND r.rate IS NOT NULL AND (x->>'identity_matches')::int=1 THEN qty.v*r.rate END,
     'value_exact',NULL::numeric,
     'incurred_material',im.j,
     'unvalued_reason',CASE WHEN qty.v IS NULL AND coalesce(w.bank_meta#>'{raw_capture,cutoff_review,affected_wip_keys}','[]') @> jsonb_build_array(jsonb_build_object('product_id',x->'product_id','batch_number',x->'batch_number')) THEN 'POST_CUTOFF_ACTIVITY_REVIEW'
        WHEN qty.v IS NULL THEN x->>'quantity_evidence'
        WHEN (x->>'identity_matches')::int IS DISTINCT FROM 1 THEN 'BATCH_IDENTITY_NOT_ESTABLISHED'
        WHEN r.rate IS NULL THEN 'NO_RATE_FOR_PRODUCT_AT_CUTOFF'
        ELSE 'STANDARD_COST_ESTIMATE_ONLY_PENDING_MATERIAL_EVIDENCE_UNAVAILABLE' END) ORDER BY (x->>'product_id')::bigint,x->>'batch_number'),'[]')
    INTO stage_rows
    FROM jsonb_array_elements(w.bank_meta->'raw_capture'->'rows') x
    CROSS JOIN LATERAL (SELECT CASE WHEN x->>'quantity_evidence'='FULL_BATCH_REFERENCE_ONLY' AND NOT (coalesce(w.bank_meta#>'{raw_capture,cutoff_review,affected_wip_keys}','[]') @> jsonb_build_array(jsonb_build_object('product_id',x->'product_id','batch_number',x->'batch_number'))) THEN (x->>'full_batch_reference_qty')::numeric END v) qty
    LEFT JOIN periodic_private.bank_rate_candidates(run_id) r ON r.stage='WIP' AND r.product_id=(x->>'product_id')::bigint AND r.uom=x->>'quantity_uom'
    LEFT JOIN app_private.ei_production_bmr_identity bi ON bi.product_id=(x->>'product_id')::bigint AND bi.bn=x->>'batch_number'
    CROSS JOIN LATERAL (SELECT (EXISTS (SELECT 1 FROM public.daily_work_log w2 JOIN public.packaging_events e ON e.work_log_id=w2.id JOIN public.products pp ON pp.id=(x->>'product_id')::bigint
          WHERE lower(btrim(w2.item))=lower(btrim(pp.item)) AND w2.batch_number=x->>'batch_number' AND e.created_at<cutoff_at)
        OR EXISTS (SELECT 1 FROM public.daily_work_log w3 JOIN public.products pp ON pp.id=(x->>'product_id')::bigint
          WHERE lower(btrim(w3.item))=lower(btrim(pp.item)) AND w3.batch_number=x->>'batch_number' AND w3.activity='FG bulk storage' AND (w3.created_at AT TIME ZONE 'UTC')<cutoff_at)) o) ot
    CROSS JOIN LATERAL (SELECT (SELECT jsonb_build_object(
   'basis','RM_ISSUES_RECORDED_BEFORE_CUTOFF_AT_COSTING_RUN_RATE','in_statement_totals',false,
   'state',CASE WHEN a.n_lines=0 THEN 'NO_ISSUE_EVIDENCE' WHEN ot.o THEN 'OUTPUT_ALREADY_RECORDED_NOT_SEPARABLE'
                WHEN a.n_valued<a.n_lines THEN 'PARTLY_VALUED_LOWER_BOUND' ELSE 'VALUED_LOWER_BOUND' END,
   'issue_lines',a.n_lines,'valued_lines',a.n_valued,'unvalued_lines',a.n_lines-a.n_valued,
   'value',CASE WHEN a.n_lines>0 AND NOT ot.o THEN a.val END,
   'value_class',CASE WHEN a.n_lines>0 AND NOT ot.o AND a.val IS NOT NULL THEN 'PROVISIONAL' END,
   'rate_basis',CASE WHEN run_id IS NOT NULL THEN coalesce(run_basis,'RUN')||':'||run_id END,
   'excludes','Packing material, conversion, overhead, returns and reversals are not evidenced; cost already attributed to bulk or packed output is not separable.',
   'issue_lines_after_cutoff_excluded',a.n_after,'issue_lines_entered_after_cutoff_excluded',a.n_late,
   'batch_quantity',CASE WHEN q.reason IS NULL THEN q.size END,
   'batch_uom',CASE WHEN q.reason IS NULL THEN q.puom END,
   'quantity_basis',CASE WHEN q.reason IS NULL THEN 'BMR_BATCH_SIZE' ELSE 'NOT_ESTABLISHED' END,
   'quantity_reason',q.reason,
   'rate_per_batch_unit',CASE WHEN q.reason IS NULL AND a.n_lines>0 AND NOT ot.o AND a.val IS NOT NULL THEN a.val/q.size END,
   'rate_unit_basis','ISSUED_RM_COST_PER_BMR_UNIT',
   'unvalued_reason',CASE WHEN a.n_lines=0 THEN 'NO_ISSUE_RECORDED_BEFORE_CUTOFF' WHEN ot.o THEN 'OUTPUT_ALREADY_RECORDED_NOT_SEPARABLE'
        WHEN a.n_valued=0 THEN 'NO_ISSUE_LINE_HAS_AN_ELIGIBLE_RATE' WHEN a.n_valued<a.n_lines THEN 'SOME_ISSUE_LINES_HAVE_NO_ELIGIBLE_RATE' END,
   'unvalued_lines_by_reason',jsonb_build_object('quantity_not_positive',a.c_nonpos,'edited_after_cutoff_unverifiable',a.c_edit,
        'no_resolved_rate',a.c_norate,'issue_unit_differs_from_rate_unit',a.c_uom))
  FROM (SELECT count(*) n_lines,count(*) FILTER (WHERE s.ok) n_valued,sum(s.qty_issued*s.rate) FILTER (WHERE s.ok) val,
          count(*) FILTER (WHERE s.qty_issued IS NULL OR s.qty_issued<=0) c_nonpos,
          count(*) FILTER (WHERE s.qty_issued>0 AND s.updated_at>=cutoff_at) c_edit,
          count(*) FILTER (WHERE s.qty_issued>0 AND coalesce(s.updated_at<cutoff_at,true) AND s.sid IS NULL) c_norate,
          count(*) FILTER (WHERE s.qty_issued>0 AND coalesce(s.updated_at<cutoff_at,true) AND s.sid IS NOT NULL AND s.uom_id IS DISTINCT FROM s.rm_uom_id) c_uom,
          (SELECT count(*) FROM public.mrp_rm_issue_lines ix WHERE ix.product_id=(x->>'product_id')::bigint AND ix.batch_number=(x->>'batch_number') AND ix.issue_date>p_end) n_after,
          (SELECT count(*) FROM public.mrp_rm_issue_lines ix WHERE ix.product_id=(x->>'product_id')::bigint AND ix.batch_number=(x->>'batch_number') AND ix.issue_date<=p_end AND ix.created_at>=cutoff_at) n_late
        FROM (SELECT m.qty_issued,m.rm_uom_id,m.updated_at,rt.sid,rt.rate,rt.uom_id,
                (rt.sid IS NOT NULL AND rt.uom_id=m.rm_uom_id AND m.qty_issued>0 AND coalesce(m.updated_at<cutoff_at,true)) ok
              FROM public.mrp_rm_issue_lines m LEFT JOIN rate rt ON rt.sid=m.rm_stock_item_id
              WHERE m.product_id=(x->>'product_id')::bigint AND m.batch_number=(x->>'batch_number') AND m.issue_date<=p_end AND m.created_at<cutoff_at) s) a
  CROSS JOIN LATERAL (
    SELECT btrim(pm.uom_base) puom,b.size,
      CASE WHEN bi.bmr_id IS NULL OR coalesce(bi.matches,0) IS DISTINCT FROM 1 THEN 'BMR_IDENTITY_NOT_ESTABLISHED'
           WHEN b.bd_id IS NULL THEN 'BMR_NOT_FOUND'
           WHEN (b.created_at AT TIME ZONE 'UTC')>=cutoff_at THEN 'BMR_CREATED_AFTER_CUTOFF'
           WHEN EXISTS (SELECT 1 FROM public.bmr_administrative_corrections c2 WHERE c2.status='COMPLETED'
                  AND c2.operation_type IN ('REMAP_BMR','UNLINK_BMR') AND c2.executed_at>=cutoff_at
                  AND (c2.old_bmr_id=bi.bmr_id OR c2.new_bmr_id=bi.bmr_id)) THEN 'BMR_RELINKED_AFTER_CUTOFF_UNRESOLVED'
           WHEN b.size IS NULL OR b.size<=0 THEN 'BMR_SIZE_NOT_POSITIVE'
           WHEN nullif(btrim(pm.uom_base),'') IS NULL THEN 'PRODUCT_UOM_MISSING'
           WHEN lower(btrim(b.uom)) IS DISTINCT FROM lower(btrim(pm.uom_base)) THEN 'BMR_PRODUCT_UOM_MISMATCH' END reason
    FROM (SELECT 1) one
    LEFT JOIN public.products pm ON pm.id=(x->>'product_id')::bigint
    LEFT JOIN LATERAL (SELECT d.id bd_id,d.uom,d.created_at,
        coalesce((SELECT c.old_bmr_batch_size FROM public.bmr_administrative_corrections c WHERE c.operation_type='CORRECT_BMR_SIZE'
                    AND c.status='COMPLETED' AND c.old_bmr_id=bi.bmr_id AND c.executed_at>=cutoff_at ORDER BY c.executed_at,c.id LIMIT 1),d.batch_size) size
      FROM public.bmr_details d WHERE d.id=bi.bmr_id) b ON true) q)  j) im
    WHERE x->>'stage'='WIP';
   END IF;
  END IF;
  IF reason IS NOT NULL THEN
   status:=status||jsonb_build_object(st,jsonb_build_object('status','NOT_ESTABLISHED','reason',reason,'position_availability','UNAVAILABLE','detail_row_count',0));
   all_complete:=false; totals:=totals||jsonb_build_object(st,NULL::numeric);
  ELSE
   any_avail:=true;
   SELECT count(*) FILTER(WHERE x->>'value_exact' IS NULL) INTO n_unvalued FROM jsonb_array_elements(stage_rows) x;
   complete:=st<>'WIP' AND n_unvalued=0 AND excl=0;
   basis:=CASE WHEN wip_partial THEN 'HISTORICAL_OPEN_BATCH_LOWER_BOUND' WHEN st='WIP' THEN 'STANDARD_COST_ESTIMATE' ELSE 'EVIDENCED_INVENTORY' END;
   pos:=CASE WHEN wip_partial THEN 'PARTIAL' WHEN st='WIP' THEN 'CAPTURED' WHEN jsonb_array_length(stage_rows)=0 AND excl=0 THEN 'ESTABLISHED_ZERO' ELSE 'RECONSTRUCTED' END;
   status:=status||jsonb_build_object(st,jsonb_build_object('status','AVAILABLE',
     'reason',CASE WHEN wip_partial THEN 'HISTORICAL_WIP_LOWER_BOUND_ONLY_COMPLETENESS_NOT_ESTABLISHED' END,
     'position_availability',pos,'detail_row_count',jsonb_array_length(stage_rows),'lines',jsonb_array_length(stage_rows),
     'unvalued_lines',n_unvalued,'excluded_exception_keys',excl,'complete',complete,'value_basis',basis)
     ||CASE WHEN wip_partial THEN jsonb_build_object('reconstruction_basis','DAILY_WORK_LOG_RECORDED_BEFORE_CUTOFF','unresolved_identity_keys',partial->'unresolved_identity_keys') ELSE '{}'::jsonb END);
   rows_out:=rows_out||stage_rows;
   IF complete THEN
    totals:=totals||jsonb_build_object(st,(SELECT coalesce(sum((x->>'value_exact')::numeric),0) FROM jsonb_array_elements(stage_rows) x));
    total:=total+(totals->>st)::numeric;
    part_stages:=part_stages||to_jsonb(st); part_total:=part_total+(totals->>st)::numeric;
   ELSE totals:=totals||jsonb_build_object(st,NULL::numeric); all_complete:=false; END IF;
   IF st='WIP' THEN
    SELECT CASE WHEN count(*)>0 AND bool_and(x->>'estimated_value' IS NOT NULL) THEN sum((x->>'estimated_value')::numeric) END
     INTO est_total FROM jsonb_array_elements(stage_rows) x;
    est:=est||jsonb_build_object('WIP',est_total);
   END IF;
  END IF;
 END LOOP;
 IF NOT any_avail THEN RETURN NULL; END IF;
 RETURN periodic_private.dept_valuation_overlay(p_end,cutoff_at,run_id,jsonb_build_object('contract','DEPARTMENTAL_MANUFACTURING_STATEMENT_V1','period_end',p_end,'cutoff',cutoff_at,
  'selected_stages',to_jsonb(sel),'excluded_stages',(SELECT coalesce(jsonb_agg(x ORDER BY o),'[]') FROM (VALUES('WIP',1),('FG_BULK',2),('BOTTLED',3)) v(x,o) WHERE x<>ALL(sel)),
  'bank_issue_allowed',false,'capture_observed_at',CASE WHEN status#>>'{WIP,status}'='AVAILABLE' THEN w.bank_meta#>'{raw_capture,observed_at}' END,'capture_cutoff_review',CASE WHEN status#>>'{WIP,status}'='AVAILABLE' THEN w.bank_meta#>'{raw_capture,cutoff_review}' END,'source_revision','LEDGER_AT_CUTOFF:'||to_char(cutoff_at,'YYYY-MM-DD"T"HH24:MI:SSOF'),
  'stage_status',status,'stage_notes',notes,'rows',rows_out,'historical_wip_evidence',CASE WHEN status#>>'{WIP,position_availability}'='PARTIAL' THEN partial-'rows' END,'totals_complete',all_complete,
  'stage_totals',totals,'statement_total',CASE WHEN all_complete THEN total END,
  'evidenced_scope',jsonb_build_object('stages',part_stages,'total',CASE WHEN jsonb_array_length(part_stages)>0 THEN part_total END,'covers_all_selected',all_complete),
  'estimate_totals',est,
  'valuation',jsonb_build_object('rate_run_id',run_id,'basis',coalesce(run_basis,'NO_RATE_RUN'),
   'footer',CASE run_basis WHEN 'APPROVED_RUN' THEN 'Valued at the approved costing run for this month-end.'
     WHEN 'DRAFT_RUN' THEN 'Valued at the latest successful draft costing run for this month-end; not approved.'
     ELSE 'No costing run exists for this month-end; lines are not valued.' END
   ||CASE WHEN 'WIP'=ANY(sel) THEN CASE WHEN status#>>'{WIP,position_availability}'='PARTIAL' THEN ' Historical WIP lists only batches that dated records prove were open at the cutoff. Completeness, quantity and value are not established, so no WIP quantity or value is shown and WIP is excluded from every total.' ELSE ' WIP is a standard batch cost estimate (full batch quantity at raw-material rate), not an evidenced inventory value: pending or unissued ingredients are not deducted because that evidence is not available, so WIP is excluded from every total.' END ELSE '' END)));
END $function$;

