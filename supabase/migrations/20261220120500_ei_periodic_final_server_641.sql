-- SASV periodic reporting final server correction (#641, server only, forward-only, additive).
-- WP-01/02/03: historical WIP at a past cutoff without a month-end capture is no longer a blanket
-- NOT_ESTABLISHED. Batches that dated records PROVE open at the cutoff are listed as a lower bound
-- (stage position PARTIAL) with null quantity/rate/value; completeness is never claimed, current WIP is never
-- substituted, and WIP stays excluded from every total. A stage with no provable rows stays UNAVAILABLE.
-- Adds per-row position_basis and per-stage position_availability/detail_row_count (additive).
-- Existing signatures, grants, RPCs and the FG_BULK/BOTTLED valuation logic are unchanged.
-- Rollback: scripts/periodic-reporting/final-server-641-rollback.sql restores the exact prior definitions.

CREATE OR REPLACE FUNCTION periodic_private.dept_wip_partial_rows(p_end date, p_cutoff timestamptz, p_run bigint DEFAULT NULL, p_run_basis text DEFAULT NULL)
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
 ), inc AS (
  SELECT r.pid, r.batch_number,
    count(m.id) n_lines, count(m.id) FILTER (WHERE rt.sid IS NOT NULL AND rt.uom_id=m.rm_uom_id AND m.qty_issued>0) n_valued,
    sum(m.qty_issued*rt.rate) FILTER (WHERE rt.sid IS NOT NULL AND rt.uom_id=m.rm_uom_id AND m.qty_issued>0) val,
    (SELECT count(*) FROM public.mrp_rm_issue_lines x WHERE x.product_id=r.pid AND x.batch_number=r.batch_number AND x.issue_date>p_end) n_after_cutoff,
    (SELECT count(*) FROM public.mrp_rm_issue_lines x WHERE x.product_id=r.pid AND x.batch_number=r.batch_number AND x.issue_date<=p_end AND x.created_at>=p_cutoff) n_entered_late
  FROM rows_ r
  LEFT JOIN public.mrp_rm_issue_lines m ON m.product_id=r.pid AND m.batch_number=r.batch_number AND m.issue_date<=p_end AND m.created_at<p_cutoff
  LEFT JOIN rate rt ON rt.sid=m.rm_stock_item_id
  GROUP BY r.pid, r.batch_number
 )
 SELECT jsonb_build_object(
   'basis','DAILY_WORK_LOG_RECORDED_BEFORE_CUTOFF','position','LOWER_BOUND_ONLY',
   'candidate_batches',(SELECT count(*) FROM grp),
   'unresolved_identity_keys',(SELECT count(*) FROM grp WHERE n_match<>1),
   'incurred_material_summary',(SELECT jsonb_build_object(
       'basis','RM_ISSUES_RECORDED_BEFORE_CUTOFF_AT_COSTING_RUN_RATE','in_statement_totals',false,
       'rate_basis',CASE WHEN p_run IS NOT NULL THEN coalesce(p_run_basis,'RUN')||':'||p_run END,
       'batches',count(*),
       'no_issue_evidence',count(*) FILTER (WHERE a.n_lines=0),
       'output_already_recorded',count(*) FILTER (WHERE a.n_lines>0 AND r.output_at_cutoff),
       'partly_valued',count(*) FILTER (WHERE a.n_lines>0 AND NOT r.output_at_cutoff AND a.n_valued<a.n_lines),
       'fully_valued',count(*) FILTER (WHERE a.n_lines>0 AND NOT r.output_at_cutoff AND a.n_valued=a.n_lines),
       'lower_bound_amount_fully_valued',sum(a.val) FILTER (WHERE a.n_lines>0 AND NOT r.output_at_cutoff AND a.n_valued=a.n_lines),
       'lower_bound_amount_partly_valued',sum(a.val) FILTER (WHERE a.n_lines>0 AND NOT r.output_at_cutoff AND a.n_valued<a.n_lines),
       'issue_lines_after_cutoff_excluded',sum(a.n_after_cutoff),'issue_lines_entered_after_cutoff_excluded',sum(a.n_entered_late))
     FROM rows_ r JOIN inc a ON a.pid=r.pid AND a.batch_number=r.batch_number),
   'rows',coalesce((SELECT jsonb_agg(jsonb_build_object(
     'row_key','WIP:'||r.pid||':'||r.batch_number,'stage','WIP','value_basis','HISTORICAL_OPEN_BATCH_LOWER_BOUND','substage','OPEN_AT_CUTOFF',
     'product_id',r.pid,'product_name',r.pname,'sku_id',NULL::bigint,'sku_name',NULL::text,'bmr_id',r.bmr_id,'batch_number',r.batch_number,
     'uom',NULL::text,'quantity',NULL::numeric,'rate',NULL::numeric,'rate_basis',NULL::text,'value_exact',NULL::numeric,'estimated_value',NULL::numeric,
     'identity_matches',r.idm,'position_basis','RECONSTRUCTED',
     'unvalued_reason','HISTORICAL_WIP_QUANTITY_NOT_EVIDENCED',
     'reconstruction',jsonb_build_object('commenced_on',r.commenced,'open_activities',to_jsonb(r.acts),'work_log_rows',r.n_rows,
        'open_at_read_rows',r.n_open_now,'completed_after_cutoff_rows',r.n_done_after,'conflicting_batch_sizes',r.n_sizes>1,
        'bulk_recorded_at_cutoff',r.bulk_at_cutoff,'output_recorded_at_cutoff',r.output_at_cutoff),
     'incurred_material',jsonb_build_object('basis','RM_ISSUES_RECORDED_BEFORE_CUTOFF_AT_COSTING_RUN_RATE','in_statement_totals',false,
        'state',CASE WHEN a.n_lines=0 THEN 'NO_ISSUE_EVIDENCE'
                     WHEN r.output_at_cutoff THEN 'OUTPUT_ALREADY_RECORDED_NOT_SEPARABLE'
                     WHEN a.n_valued<a.n_lines THEN 'PARTLY_VALUED_LOWER_BOUND' ELSE 'VALUED_LOWER_BOUND' END,
        'issue_lines',a.n_lines,'valued_lines',a.n_valued,'unvalued_lines',a.n_lines-a.n_valued,
        'value',CASE WHEN a.n_lines>0 AND NOT r.output_at_cutoff THEN a.val END,
        'value_class',CASE WHEN a.n_lines>0 AND NOT r.output_at_cutoff AND a.val IS NOT NULL THEN 'PROVISIONAL' END,
        'rate_basis',CASE WHEN p_run IS NOT NULL THEN coalesce(p_run_basis,'RUN')||':'||p_run END,
        'excludes','Packing material, conversion, overhead, returns and reversals are not evidenced; cost already attributed to bulk or packed output is not separable.',
        'issue_lines_after_cutoff_excluded',a.n_after_cutoff,'issue_lines_entered_after_cutoff_excluded',a.n_entered_late),
     'remarks','Open at cutoff per dated work-log records; remaining quantity and value not evidenced.'
       ||CASE WHEN r.bulk_at_cutoff THEN ' Bulk was also recorded for this batch at the cutoff (mixed stage); residual not allocated.' ELSE '' END)
     ORDER BY r.pid,r.batch_number) FROM rows_ r JOIN inc a ON a.pid=r.pid AND a.batch_number=r.batch_number),'[]'::jsonb))
$function$;
REVOKE ALL ON FUNCTION periodic_private.dept_wip_partial_rows(date,timestamptz,bigint,text) FROM PUBLIC,anon,authenticated,service_role;

-- WP-06: category-specific source freshness for the materials section (additive; the original source_dates are untouched).
-- A daily snapshot older than one day is STALE: an unchanged stock position still produces a new dated snapshot row each day,
-- so an old date means the refresh did not persist, not that nothing moved.
CREATE OR REPLACE FUNCTION periodic_private.materials_source_freshness(v jsonb, p_today date)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
 SELECT CASE WHEN v IS NULL OR jsonb_typeof(v->'source_dates') IS DISTINCT FROM 'object' THEN v
  ELSE v||jsonb_build_object('source_freshness',jsonb_build_object('basis','DAILY_SNAPSHOT_AGE_DAYS','stale_after_days',1,'as_of',p_today,
   'sources',(SELECT coalesce(jsonb_agg(jsonb_build_object('source_kind',e.key,'source_as_at',e.value,
      'age_days',CASE WHEN jsonb_typeof(e.value)='string' THEN p_today-(e.value #>> '{}')::date END,
      'state',CASE WHEN jsonb_typeof(e.value)<>'string' THEN 'MISSING'
                   WHEN p_today-(e.value #>> '{}')::date<=1 THEN 'CURRENT' ELSE 'STALE' END) ORDER BY e.key),'[]'::jsonb)
    FROM jsonb_each(v->'source_dates') e))) END
$function$;
REVOKE ALL ON FUNCTION periodic_private.materials_source_freshness(jsonb,date) FROM PUBLIC,anon,authenticated,service_role;
DO $freshness$
DECLARE d text; n text; acl text; hook constant text:='v:=public.get_mis_inventory_scope_analytics();';
BEGIN
 SELECT proacl::text INTO acl FROM pg_proc WHERE oid='periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure;
 d:=pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure);
 IF position('materials_source_freshness' in d)>0 THEN RETURN; END IF;
 IF (length(d)-length(replace(d,hook,'')))/length(hook)<>1 THEN RAISE EXCEPTION 'section_v1 materials hook not found exactly once'; END IF;
 n:=replace(d,hook,hook||' v:=periodic_private.materials_source_freshness(v,current_date);');
 EXECUTE n;
 IF (SELECT proacl::text FROM pg_proc WHERE oid='periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure) IS DISTINCT FROM acl THEN RAISE EXCEPTION 'section_v1 ACL changed'; END IF;
END $freshness$;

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
    SELECT coalesce(jsonb_agg(jsonb_build_object('row_key','WIP:'||(x->>'product_id')||':'||(x->>'batch_number'),'stage','WIP','value_basis','STANDARD_COST_ESTIMATE','substage','STANDARD_BATCH',
     'product_id',x->'product_id','product_name',x->'product_name','sku_id',NULL::bigint,'sku_name',NULL::text,'bmr_id',x->'bmr_id',
     'batch_number',x->'batch_number','uom',x->'quantity_uom','quantity',qty.v,
     'rate',CASE WHEN qty.v IS NOT NULL THEN r.rate END,
     'rate_basis',CASE WHEN qty.v IS NOT NULL AND r.rate IS NOT NULL THEN run_basis||':'||run_id||':STANDARD_BATCH_COST' END,
     'estimated_value',CASE WHEN qty.v IS NOT NULL AND r.rate IS NOT NULL AND (x->>'identity_matches')::int=1 THEN qty.v*r.rate END,
     'value_exact',NULL::numeric,
     'unvalued_reason',CASE WHEN qty.v IS NULL AND coalesce(w.bank_meta#>'{raw_capture,cutoff_review,affected_wip_keys}','[]') @> jsonb_build_array(jsonb_build_object('product_id',x->'product_id','batch_number',x->'batch_number')) THEN 'POST_CUTOFF_ACTIVITY_REVIEW'
        WHEN qty.v IS NULL THEN x->>'quantity_evidence'
        WHEN (x->>'identity_matches')::int IS DISTINCT FROM 1 THEN 'BATCH_IDENTITY_NOT_ESTABLISHED'
        WHEN r.rate IS NULL THEN 'NO_RATE_FOR_PRODUCT_AT_CUTOFF'
        ELSE 'STANDARD_COST_ESTIMATE_ONLY_PENDING_MATERIAL_EVIDENCE_UNAVAILABLE' END) ORDER BY (x->>'product_id')::bigint,x->>'batch_number'),'[]')
    INTO stage_rows
    FROM jsonb_array_elements(w.bank_meta->'raw_capture'->'rows') x
    CROSS JOIN LATERAL (SELECT CASE WHEN x->>'quantity_evidence'='FULL_BATCH_REFERENCE_ONLY' AND NOT (coalesce(w.bank_meta#>'{raw_capture,cutoff_review,affected_wip_keys}','[]') @> jsonb_build_array(jsonb_build_object('product_id',x->'product_id','batch_number',x->'batch_number'))) THEN (x->>'full_batch_reference_qty')::numeric END v) qty
    LEFT JOIN periodic_private.bank_rate_candidates(run_id) r ON r.stage='WIP' AND r.product_id=(x->>'product_id')::bigint AND r.uom=x->>'quantity_uom'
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
CREATE OR REPLACE FUNCTION periodic_private.dept_valuation_overlay(p_end date, p_cutoff timestamp with time zone, p_run bigint, j jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE out_rows jsonb; st text; stg jsonb:=j->'stage_status'; ss jsonb; est_t numeric; prv_t numeric; n_est int; n_prv int; n_un int; tot_est numeric:=0; tot_prv numeric:=0;
 tot_un int:=0; excl int:=0; unavailable_stage boolean:=false; classes jsonb:='{}'; notes jsonb:=j->'stage_notes'; nk jsonb; i int; blocked_total boolean:=false; cand jsonb:='[]'; baseuom jsonb:='{}'; wip_partial_n int:=0;
BEGIN
 SELECT coalesce(jsonb_object_agg(id::text,uom_base),'{}') INTO baseuom FROM public.products WHERE nullif(btrim(uom_base),'') IS NOT NULL;
 IF p_run IS NOT NULL THEN SELECT coalesce(jsonb_agg(to_jsonb(c)),'[]') INTO cand FROM periodic_private.dept_valuation_candidates(p_run) c; END IF;
 SELECT coalesce(jsonb_agg((
   CASE
        WHEN x->>'stage'='WIP' AND x->>'position_basis'='RECONSTRUCTED' THEN x||jsonb_build_object('valuation_class','UNAVAILABLE','valuation_reason',x->>'unvalued_reason')
        WHEN x->>'stage'='WIP' THEN x||jsonb_build_object('valuation_class','STANDARD_COST_ESTIMATE','valuation_reason',x->>'unvalued_reason')
        WHEN x->>'value_exact' IS NOT NULL THEN x||jsonb_build_object('valuation_class','ESTABLISHED','valuation_reason',NULL::text)
        WHEN x->>'unvalued_reason'='RECORDED_AND_BUSINESS_DATE_BALANCE_DIFFER' THEN x||jsonb_build_object('valuation_class','UNAVAILABLE','valuation_reason','HISTORICAL_BALANCE_DISCREPANCY',
          'balance_evidence',periodic_private.dept_balance_evidence(x->>'stage',(x->>'product_id')::bigint,x->>'batch_number',(x->>'sku_id')::bigint,p_end,p_cutoff))
        WHEN x->>'unvalued_reason'='BATCH_IDENTITY_NOT_ESTABLISHED' THEN x||jsonb_build_object('valuation_class','UNAVAILABLE','valuation_reason','BATCH_IDENTITY_NOT_ESTABLISHED')
        WHEN x->>'stage'='FG_BULK' AND x->>'quantity' IS NOT NULL AND c.valuation_class IN ('PROVISIONAL','ESTABLISHED')
          AND (NOT (baseuom ? (x->>'product_id')) OR lower(btrim(c.uom)) IS DISTINCT FROM lower(btrim(baseuom->>(x->>'product_id'))))
          THEN x||jsonb_build_object('valuation_class','UNAVAILABLE','valuation_reason','UOM_INCONSISTENT','provenance',c.provenance)
        WHEN c.valuation_class='PROVISIONAL' AND x->>'quantity' IS NOT NULL THEN x||jsonb_build_object('valuation_class','PROVISIONAL','valuation_reason','PROVISIONAL_RATE_WITH_REVIEWED_WARNINGS',
          'unvalued_reason','PROVISIONAL_RATE_WITH_REVIEWED_WARNINGS','uom',CASE WHEN x->>'stage'='FG_BULK' THEN baseuom->>(x->>'product_id') ELSE x->>'uom' END,'uom_source',CASE WHEN x->>'stage'<>'FG_BULK' THEN 'PACK' ELSE 'PRODUCT_BASE_UOM' END,'rate',c.rate,'rate_basis',(SELECT j->'valuation'->>'basis')||':'||p_run||':PROVISIONAL',
          'value_provisional',(x->>'quantity')::numeric*c.rate,'provenance',c.provenance)
        ELSE x||jsonb_build_object('valuation_class','UNAVAILABLE','valuation_reason',coalesce(c.reason,CASE x->>'stage' WHEN 'FG_BULK' THEN 'NO_COSTING_SNAPSHOT_FOR_PRODUCT' ELSE 'NO_SKU_COST_SNAPSHOT' END),'provenance',c.provenance) END) || jsonb_build_object('position_basis',coalesce(x->>'position_basis',CASE WHEN x->>'stage'='WIP' THEN 'CAPTURED' ELSE 'RECONSTRUCTED' END))
   ORDER BY ord),'[]') INTO out_rows
 FROM jsonb_array_elements(j->'rows') WITH ORDINALITY t(x,ord)
 LEFT JOIN jsonb_to_recordset(cand) AS c(stage text,product_id bigint,sku_id bigint,uom text,rate numeric,valuation_class text,reason text,provenance jsonb) ON c.stage=x->>'stage' AND c.product_id=(x->>'product_id')::bigint AND c.sku_id IS NOT DISTINCT FROM (x->>'sku_id')::bigint;
 FOR st IN SELECT jsonb_object_keys(stg) LOOP
  ss:=stg->st;
  IF st='WIP' AND ss->>'position_availability'='PARTIAL' THEN
   SELECT count(*) INTO wip_partial_n FROM jsonb_array_elements(out_rows) x WHERE x->>'stage'='WIP';
   stg:=jsonb_set(stg,ARRAY[st],ss||jsonb_build_object('established_lines',0,'provisional_lines',0,'unavailable_lines',wip_partial_n,
     'established_subtotal',NULL::numeric,'provisional_subtotal',NULL::numeric,'subtotal_basis','NOT_VALUED_HISTORICAL_LOWER_BOUND'));
   CONTINUE;
  END IF;
  IF ss->>'status'<>'AVAILABLE' THEN IF st<>'WIP' THEN unavailable_stage:=true; END IF; CONTINUE; END IF;
  IF st='WIP' THEN CONTINUE; END IF;
  SELECT count(*) FILTER(WHERE x->>'valuation_class'='ESTABLISHED'),count(*) FILTER(WHERE x->>'valuation_class'='PROVISIONAL'),count(*) FILTER(WHERE x->>'valuation_class'='UNAVAILABLE'),
   sum((x->>'value_exact')::numeric) FILTER(WHERE x->>'valuation_class'='ESTABLISHED'),sum((x->>'value_provisional')::numeric) FILTER(WHERE x->>'valuation_class'='PROVISIONAL')
   INTO n_est,n_prv,n_un,est_t,prv_t FROM jsonb_array_elements(out_rows) x WHERE x->>'stage'=st;
  stg:=jsonb_set(stg,ARRAY[st],ss||jsonb_build_object('established_lines',n_est,'provisional_lines',n_prv,'unavailable_lines',n_un,
    'established_subtotal',coalesce(est_t,0),'provisional_subtotal',coalesce(prv_t,0),'subtotal_basis','ESTABLISHED_AND_PROVISIONAL_REPORTED_SEPARATELY'));
  tot_est:=tot_est+coalesce(est_t,0); tot_prv:=tot_prv+coalesce(prv_t,0); tot_un:=tot_un+n_un; excl:=excl+coalesce((ss->>'excluded_exception_keys')::int,0);
 END LOOP;
 -- Diagnose every excluded negative bottled key individually (evidence only).
 IF jsonb_typeof(notes)='array' THEN
  SELECT coalesce(jsonb_agg(CASE WHEN n->>'stage'='BOTTLED' AND jsonb_typeof(n->'negative_keys')='array' THEN
    n||jsonb_build_object('negative_keys',(SELECT coalesce(jsonb_agg(k||jsonb_build_object('diagnosis',periodic_private.dept_negative_bottled_diagnosis((k->>'product_id')::bigint,k->>'batch_number',(k->>'sku_id')::bigint,p_end,p_cutoff)) ORDER BY ord2),'[]')
      FROM jsonb_array_elements(n->'negative_keys') WITH ORDINALITY u(k,ord2))) ELSE n END ORDER BY ord),'[]') INTO notes FROM jsonb_array_elements(notes) WITH ORDINALITY t(n,ord);
 END IF;
 RETURN (j-'rows'-'stage_status'-'stage_notes')||jsonb_build_object('rows',out_rows,'stage_status',stg,'stage_notes',notes,
  'valuation_totals',jsonb_build_object('contract','DEPARTMENTAL_VALUATION_CLASSES_V1',
    'wip_position_availability',stg#>>'{WIP,position_availability}',
    'wip_incurred_material',(SELECT CASE WHEN count(*)>0 THEN jsonb_build_object('basis','RM_ISSUES_RECORDED_BEFORE_CUTOFF_AT_COSTING_RUN_RATE','in_statement_totals',false,
        'value_class','PROVISIONAL','rows',count(*),
        'no_issue_evidence_rows',count(*) FILTER (WHERE x#>>'{incurred_material,state}'='NO_ISSUE_EVIDENCE'),
        'output_recorded_rows',count(*) FILTER (WHERE x#>>'{incurred_material,state}'='OUTPUT_ALREADY_RECORDED_NOT_SEPARABLE'),
        'partly_valued_rows',count(*) FILTER (WHERE x#>>'{incurred_material,state}'='PARTLY_VALUED_LOWER_BOUND'),
        'valued_rows',count(*) FILTER (WHERE x#>>'{incurred_material,state}'='VALUED_LOWER_BOUND'),
        'valued_lower_bound',sum((x#>>'{incurred_material,value}')::numeric) FILTER (WHERE x#>>'{incurred_material,state}'='VALUED_LOWER_BOUND'),
        'partly_valued_lower_bound',sum((x#>>'{incurred_material,value}')::numeric) FILTER (WHERE x#>>'{incurred_material,state}'='PARTLY_VALUED_LOWER_BOUND')) END
      FROM jsonb_array_elements(out_rows) x WHERE x->>'stage'='WIP' AND x ? 'incurred_material'),
    'established_total',tot_est,'provisional_total',tot_prv,'unavailable_lines',tot_un,'wip_partial_unavailable_lines',wip_partial_n,'unavailable_lines_all_stages',tot_un+wip_partial_n,'detail_row_count',jsonb_array_length(out_rows),'excluded_exception_keys',excl,'stage_unavailable',unavailable_stage,
    'established_and_provisional_total',CASE WHEN (stg ? 'FG_BULK' OR stg ? 'BOTTLED') AND tot_un=0 AND excl=0 AND NOT unavailable_stage THEN tot_est+tot_prv END,
    'total_state',CASE WHEN NOT (stg ? 'FG_BULK' OR stg ? 'BOTTLED') THEN 'INCOMPLETE' WHEN tot_un=0 AND excl=0 AND NOT unavailable_stage THEN CASE WHEN tot_prv=0 THEN 'COMPLETE_ESTABLISHED' ELSE 'COMPLETE_INCLUDES_PROVISIONAL' END ELSE 'INCOMPLETE' END,
    'wip_estimate_included',false),
  'valuation',(j->'valuation')||jsonb_build_object('footer',(j->'valuation'->>'footer')||CASE WHEN tot_prv>0 OR EXISTS(SELECT 1 FROM jsonb_array_elements(out_rows) x WHERE x->>'valuation_class'='PROVISIONAL')
    THEN ' Provisional lines use the costing run''s complete cost for the month-end; their raw- or packing-material rates carry reviewed warnings (stale purchase rate, stock-valuation fallback or manual rate) that are not yet accepted. They are shown and subtotalled separately and are not part of the established total.' ELSE '' END));
END $function$;
