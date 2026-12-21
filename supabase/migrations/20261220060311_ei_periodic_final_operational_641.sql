-- Applied 2026-12-20 06:03:11 UTC after exact PG16/17 signed HTTP acceptance.
-- Production-only preimage, current health, November exact numeric, schedule and ACL assertions were executed in the application transaction; not replayed on empty databases.
-- Prospective capture only. Never interpret live work logs as a replay of midnight.
CREATE OR REPLACE FUNCTION periodic_private.departmental_capture_valid(p_end date,p_cutoff timestamptz,p_revision text,p_expected jsonb,p_meta jsonb)
RETURNS boolean LANGUAGE plpgsql STABLE SET search_path TO pg_catalog,pg_temp AS $$
DECLARE raw jsonb:=p_meta->'raw_capture'; digest text; stage text; n bigint; observed timestamptz; completed timestamptz;
BEGIN
 IF p_end IS NULL OR p_cutoff IS DISTINCT FROM ((p_end+1)::timestamp AT TIME ZONE 'Asia/Kolkata')
 OR jsonb_typeof(raw->'rows') IS DISTINCT FROM 'array'
 OR jsonb_typeof(p_expected) IS DISTINCT FROM 'array'
 OR jsonb_typeof(raw->'summary') IS DISTINCT FROM 'array'
 OR jsonb_typeof(raw->'cutoff_review'->'affected_wip_keys') IS DISTINCT FROM 'array'
 OR raw#>>'{cutoff_review,basis}' IS DISTINCT FROM 'OBSERVATION_NOT_HISTORICAL_REPLAY'
 THEN RETURN false; END IF;
 digest:=encode(sha256(convert_to(raw::text,'UTF8')),'hex');
 IF p_meta->>'raw_capture_sha256' IS DISTINCT FROM digest OR p_revision IS DISTINCT FROM 'CAPTURE:'||digest
 OR raw->>'rows_sha256' IS DISTINCT FROM encode(sha256(convert_to((raw->'rows')::text,'UTF8')),'hex')
 THEN RETURN false; END IF;
 observed:=(raw->>'observed_at')::timestamptz; completed:=(raw->>'capture_completed_at')::timestamptz;
 IF NOT periodic_private.bank_capture_window(p_end,observed) OR NOT periodic_private.bank_capture_window(p_end,completed)
 OR completed<observed OR (raw->>'observed_date')::date IS DISTINCT FROM p_end+1 THEN RETURN false; END IF;
 IF jsonb_array_length(p_expected)<>3 OR EXISTS(SELECT 1 FROM jsonb_array_elements(raw->'rows') x
 WHERE x->>'stage' IS NULL OR x->>'stage' NOT IN ('WIP','FG_BULK','BOTTLED') OR x->>'product_id' IS NULL OR nullif(x->>'batch_number','') IS NULL
 OR (x->>'stage'='BOTTLED' AND x->>'sku_id' IS NULL))
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(raw->'rows') x GROUP BY x->>'stage',x->>'product_id',x->>'batch_number',x->>'sku_id' HAVING count(*)>1)
 THEN RETURN false; END IF;
 FOREACH stage IN ARRAY ARRAY['WIP','FG_BULK','BOTTLED'] LOOP
 SELECT count(*) INTO n FROM jsonb_array_elements(raw->'rows') x WHERE x->>'stage'=stage;
 IF (SELECT count(*) FROM jsonb_array_elements(p_expected) x WHERE x->>'stage'=stage AND (x->>'expected_rows')::bigint=n AND x->>'coverage_reconciled'='false')<>1 THEN RETURN false; END IF;
 IF n>0 AND (SELECT count(*) FROM jsonb_array_elements(raw->'summary') x WHERE x->>'stage'=stage AND (x->>'component_rows')::bigint=n
 AND (x->>'residual_allocation_rows')::bigint=(SELECT count(*) FROM jsonb_array_elements(raw->'rows') y WHERE y->>'stage'=stage AND y->>'quantity_evidence'='RESIDUAL_STAGE_ALLOCATION_REQUIRED'))<>1 THEN RETURN false; END IF;
 IF n=0 AND EXISTS(SELECT 1 FROM jsonb_array_elements(raw->'summary') x WHERE x->>'stage'=stage AND (x->>'component_rows')::bigint IS DISTINCT FROM 0) THEN RETURN false; END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(raw#>'{cutoff_review,affected_wip_keys}') k
 WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(raw->'rows') x WHERE x->>'stage'='WIP' AND x->>'product_id'=k->>'product_id' AND x->>'batch_number'=k->>'batch_number')) THEN RETURN false; END IF;
 RETURN true;
EXCEPTION WHEN data_exception THEN RETURN false;
END $$;
REVOKE ALL ON FUNCTION periodic_private.departmental_capture_valid(date,timestamptz,text,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION periodic_private.capture_bank_month_end(p_end date)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
 SET "TimeZone" TO 'Asia/Kolkata'
AS $function$
DECLARE cutoff_at timestamptz; raw jsonb; digest text; manifest jsonb; affected jsonb;
BEGIN
 IF p_end IS NULL OR NOT isfinite(p_end) OR p_end<date '2000-01-01'
 OR p_end<>(date_trunc('month',p_end)+interval '1 month - 1 day')::date THEN RAISE invalid_parameter_value; END IF;
 cutoff_at:=(p_end+1)::timestamp AT TIME ZONE 'Asia/Kolkata';
 IF NOT periodic_private.bank_capture_window(p_end,statement_timestamp()) THEN
   RAISE EXCEPTION 'Current observation outside month-end capture window' USING ERRCODE='55000';
 END IF;
 IF NOT pg_try_advisory_xact_lock(620636,p_end-date '2000-01-01') THEN
   RAISE EXCEPTION 'Close acquisition already in progress' USING ERRCODE='55000';
 END IF;
 IF EXISTS(SELECT 1 FROM periodic_private.wip_close WHERE period_end=p_end) THEN
   RAISE EXCEPTION 'Close evidence already exists' USING ERRCODE='55000';
 END IF;
 raw:=periodic_private.current_bank_observation(date_trunc('month',p_end)::date)
   ;
 -- Timestamped ledger events and dated work log activity are positive evidence of a possible change.
 -- A matching batch number alone in the work log is deliberately conservative; it never proves identity.
 SELECT coalesce(jsonb_agg(jsonb_build_object('product_id',x->'product_id','batch_number',x->'batch_number') ORDER BY x->>'product_id',x->>'batch_number'),'[]')
 INTO affected FROM jsonb_array_elements(raw->'rows') x WHERE x->>'stage'='WIP' AND (
 EXISTS(SELECT 1 FROM public.daily_work_log d WHERE d.batch_number=x->>'batch_number' AND d.log_date>p_end)
 OR EXISTS(SELECT 1 FROM public.fg_bulk_stock_ledger l WHERE l.product_id=(x->>'product_id')::bigint AND l.batch_number=x->>'batch_number'
 AND (l.created_at>=cutoff_at OR l.movement_date>=cutoff_at))
 OR EXISTS(SELECT 1 FROM public.packaging_events pe JOIN public.daily_work_log d ON d.id=pe.work_log_id
 JOIN public.event_skus e ON e.packaging_event_id=pe.id JOIN public.product_skus ps ON ps.id=e.sku_id
 WHERE ps.product_id=(x->>'product_id')::bigint AND d.batch_number=x->>'batch_number' AND (pe.created_at>=cutoff_at OR d.log_date>p_end)));
 raw:=raw||jsonb_build_object('capture_completed_at',clock_timestamp(),'cutoff_review',
 jsonb_build_object('basis','OBSERVATION_NOT_HISTORICAL_REPLAY','affected_wip_keys',affected,
 'limitation','Mutable work log stage membership cannot be reconstructed at midnight; recorded post-cutoff activity withholds affected estimates.'));

 IF NOT periodic_private.bank_capture_window(p_end,clock_timestamp()) THEN
   RAISE EXCEPTION 'Capture did not complete inside month-end window' USING ERRCODE='55000';
 END IF;
 digest:=encode(sha256(convert_to(raw::text,'UTF8')),'hex');
 SELECT jsonb_agg(jsonb_build_object('stage',a.stage,'expected_rows',
  (SELECT count(*) FROM jsonb_array_elements(raw->'rows') x WHERE x->>'stage'=a.stage),
  'coverage_reconciled',false) ORDER BY a.ord)
 INTO manifest FROM (VALUES ('WIP',1),('FG_BULK',2),('BOTTLED',3)) a(stage,ord);
 IF NOT periodic_private.departmental_capture_valid(p_end,cutoff_at,'CAPTURE:'||digest,manifest,
 jsonb_build_object('raw_capture',raw,'raw_capture_sha256',digest)) THEN
 RAISE EXCEPTION 'Invalid prospective capture evidence' USING ERRCODE='55000'; END IF;
 INSERT INTO periodic_private.wip_close(period_end,cutoff,source_revision,inputs,expected,bank_meta)
 VALUES(p_end,cutoff_at,'CAPTURE:'||digest,'[]',manifest,
 jsonb_build_object('raw_capture',raw,'raw_capture_sha256',digest,'capture_reference',digest,
 'rate_run_id',raw->'rate_run_id','shared_reconciled',false));
 RETURN digest;
END $function$;

CREATE OR REPLACE FUNCTION periodic_private.departmental_statement(p_end date, p_stages jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
 SET "TimeZone" TO 'Asia/Kolkata'
AS $function$
DECLARE cutoff_at timestamptz; run_id bigint; run_basis text;
 sel text[]; st text; status jsonb:='{}'; rows_out jsonb:='[]'; stage_rows jsonb; reason text; w periodic_private.wip_close;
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
  stage_rows:='[]'; reason:=NULL; excl:=0; est_total:=NULL;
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
   IF NOT FOUND THEN reason:='NO_MONTH_END_CAPTURE';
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
   status:=status||jsonb_build_object(st,jsonb_build_object('status','NOT_ESTABLISHED','reason',reason));
   all_complete:=false; totals:=totals||jsonb_build_object(st,NULL::numeric);
  ELSE
   any_avail:=true;
   SELECT count(*) FILTER(WHERE x->>'value_exact' IS NULL) INTO n_unvalued FROM jsonb_array_elements(stage_rows) x;
   complete:=st<>'WIP' AND n_unvalued=0 AND excl=0;
   basis:=CASE WHEN st='WIP' THEN 'STANDARD_COST_ESTIMATE' ELSE 'EVIDENCED_INVENTORY' END;
   status:=status||jsonb_build_object(st,jsonb_build_object('status','AVAILABLE','reason',NULL::text,'lines',jsonb_array_length(stage_rows),
     'unvalued_lines',n_unvalued,'excluded_exception_keys',excl,'complete',complete,'value_basis',basis));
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
  'stage_status',status,'stage_notes',notes,'rows',rows_out,'totals_complete',all_complete,
  'stage_totals',totals,'statement_total',CASE WHEN all_complete THEN total END,
  'evidenced_scope',jsonb_build_object('stages',part_stages,'total',CASE WHEN jsonb_array_length(part_stages)>0 THEN part_total END,'covers_all_selected',all_complete),
  'estimate_totals',est,
  'valuation',jsonb_build_object('rate_run_id',run_id,'basis',coalesce(run_basis,'NO_RATE_RUN'),
   'footer',CASE run_basis WHEN 'APPROVED_RUN' THEN 'Valued at the approved costing run for this month-end.'
     WHEN 'DRAFT_RUN' THEN 'Valued at the latest successful draft costing run for this month-end; not approved.'
     ELSE 'No costing run exists for this month-end; lines are not valued.' END
   ||CASE WHEN 'WIP'=ANY(sel) THEN ' WIP is a standard batch cost estimate (full batch quantity at raw-material rate), not an evidenced inventory value: pending or unissued ingredients are not deducted because that evidence is not available, so WIP is excluded from every total.' ELSE '' END)));
END $function$;

-- Bounded diagnostics reuse existing cron logs; no per-minute history store.
CREATE OR REPLACE FUNCTION app_private.periodic_operational_health(p_now timestamptz DEFAULT statement_timestamp())
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO pg_catalog,pg_temp AS $$
WITH recent AS MATERIALIZED (SELECT jobid,runid,status,start_time,end_time FROM cron.job_run_details ORDER BY runid DESC LIMIT 8192),
 jobs AS (
 SELECT j.jobname,j.active,r.status,r.start_time,r.end_time,
 (SELECT max(end_time) FROM recent s WHERE s.jobid=j.jobid AND s.status='succeeded' AND s.end_time<=p_now) last_ok
 FROM cron.job j LEFT JOIN LATERAL (SELECT * FROM recent s WHERE s.jobid=j.jobid AND s.start_time<=p_now ORDER BY runid DESC LIMIT 1) r ON true
 WHERE j.jobname IN ('ei_material_readiness_refresh','ei_material_readiness_tick','ei_periodic_month_end_capture')
 ), latest_close AS (SELECT (date_trunc('month',p_now AT TIME ZONE 'Asia/Kolkata')::date-1) d),
 due AS (SELECT max(x) scheduled_at FROM generate_series(date_trunc('day',p_now AT TIME ZONE 'UTC')-interval '1 day',
 date_trunc('day',p_now AT TIME ZONE 'UTC'),interval '1 day') day
 CROSS JOIN LATERAL (VALUES ((day + interval '4 hours 55 minutes') AT TIME ZONE 'UTC'),
 ((day + interval '22 hours 55 minutes') AT TIME ZONE 'UTC')) v(x) WHERE x<=p_now-interval '15 minutes'),
 c AS (SELECT * FROM app_private.material_readiness_control WHERE singleton),
 h AS (
 SELECT coalesce((SELECT active AND last_ok>=p_now-interval '10 minutes' AND (status='succeeded' OR (status IN ('running','starting','connecting','sending') AND start_time>=p_now-interval '4 minutes')) FROM jobs WHERE jobname='ei_material_readiness_tick'),false) tick_ok,
 coalesce((SELECT active AND last_ok>=due.scheduled_at FROM jobs CROSS JOIN due WHERE jobname='ei_material_readiness_refresh'),false) scheduled_ok,
 coalesce((SELECT last_attempt_outcome='SUCCESS' AND last_success_at>=due.scheduled_at FROM c CROSS JOIN due),false) refresh_ok,
 CASE WHEN d<date '2026-12-31' THEN 'NOT_YET_DUE'
 WHEN p_now<((d+1)::timestamp AT TIME ZONE 'Asia/Kolkata')+interval '15 minutes' THEN 'CAPTURE_WINDOW_OPEN'
 WHEN w.period_end IS NULL THEN 'MISSED_CAPTURE'
 WHEN periodic_private.departmental_capture_valid(d,w.cutoff,w.source_revision,w.expected,w.bank_meta) THEN 'CAPTURE_PRESENT'
 ELSE 'CAPTURE_INTEGRITY_FAILED' END capture_state,d
 FROM latest_close LEFT JOIN periodic_private.wip_close w ON w.period_end=d)
SELECT jsonb_build_object('tick_ok',tick_ok,'scheduled_refresh_ok',scheduled_ok,'refresh_result_ok',refresh_ok,
 'capture_state',capture_state,'capture_period_end',d,'checked_at',p_now,
 'cron',(SELECT coalesce(jsonb_object_agg(jobname,to_jsonb(j)-'jobname'),'{}') FROM jobs j)) FROM h
$$;
REVOKE ALL ON FUNCTION app_private.periodic_operational_health(timestamptz) FROM PUBLIC,anon,authenticated,service_role;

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

-- Measured single-evaluation candidate; exact source and semantics retained.
CREATE OR REPLACE FUNCTION periodic_private.section_v1(c jsonb, ops jsonb, k text, lim integer, offn integer, complete boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
 caps jsonb:=c->'capabilities'; kind text:=c->>'kind'; f date:=(c->>'from')::date;
 d date:=(c->>'to')::date; m date:=(c->>'mtd_from')::date; v jsonb; mode text;
 src text; reason text; s text:='PROVISIONAL'; scope text:='PERIOD_FLOW';
 lens text; ind_ids bigint[]; ind_preview jsonb; ind_evidence jsonb; blocker_evidence jsonb; av jsonb; lat date; terr_reasons jsonb; raw_unmapped_mtd jsonb; a date; b date; prev date; last_day date; w periodic_private.wip_close; n int;
 envelope jsonb:=jsonb_build_object('contract_version',1,'report_id',c->>'report_id','section',k,
 'retrieved_at',statement_timestamp(),'limit',CASE WHEN NOT complete THEN lim END,'offset',offn);
BEGIN
 IF k IS NULL OR (kind='wip')<>(k='wip') THEN RAISE invalid_parameter_value; END IF;
 lens:=CASE
 WHEN k IN ('sales','sales_mtd','sales_fytd','sales_territory','sales_products','sales_skus',
 'sales_coverage','sales_refresh','sales_comparison','sales_daily') THEN 'sales'
 WHEN k IN ('production_summary','production_previous','production_prior_year','production_fytd',
 'production_prior_fytd','manufacturing','filling_packing','production_exceptions','production_daily',
 'pipeline','plan_attainment','production_value') THEN 'production'
 WHEN k IN ('finance','collections','payments','profitability','wip','kyc') THEN 'finance'
 WHEN k IN ('materials','procurement','material_shortages') THEN 'materials'
 WHEN k IN ('alerts','finished_goods') THEN k END;
 IF lens IS NULL THEN RAISE invalid_parameter_value; END IF;
 IF NOT coalesce((caps->'lenses'->lens->>'view')::boolean,false)
 OR (k='kyc' AND (caps#>>'{specialized,kyc,view}') IS DISTINCT FROM 'true')
 OR (k='plan_attainment' AND ops->>'supply-batch-plan' IS DISTINCT FROM 'true')
 OR (k='material_shortages' AND NOT (ops @> '{"production-execution-queue":true,"mrp-material-board":true}'
     AND caps @> '{"lenses":{"production":{"view":true}}}'))
 OR (k='procurement' AND NOT (ops @> '{"stock-purchase-explorer":true}' AND caps @> '{"lenses":{"finance":{"view":true}}}'))
 OR (k IN ('wip','profitability','production_value') AND ops->>'costing-control-center' IS DISTINCT FROM 'true')
 OR (k='wip' AND NOT (ops @> '{"wip-stock":true}' AND caps @> '{"lenses":{"production":{"view":true},"materials":{"view":true}}}'))
 THEN RETURN envelope||jsonb_build_object('status','WITHHELD','data',NULL); END IF;
 IF k IN ('production_daily','sales_daily') AND kind<>'weekly' THEN
   RETURN envelope||jsonb_build_object('status','NOT_APPLICABLE','data',NULL);
 END IF;
 CASE k
 WHEN 'sales','sales_mtd','sales_fytd' THEN
   src:='ei_sales_period_groups'; reason:='MAPPED_ONLY_NO_CERTIFIED_GROWTH';
   prev:=(c->>'previous_from')::date; last_day:=(c->>'previous_to')::date;
   a:=(c->>'prior_year_from')::date; b:=(c->>'prior_year_to')::date;
   IF k='sales_fytd' THEN
     f:=(c->>'fy_from')::date; a:=(c->>'prior_fy_from')::date; b:=(c->>'prior_fy_to')::date;
   ELSIF k='sales_mtd' THEN
     f:=m; prev:=(m-interval '1 month')::date; last_day:=CASE WHEN d=(m+interval '1 month')::date-1 THEN m-1 ELSE least(prev+(d-m),m-1) END;
     a:=(m-interval '1 year')::date; b:=(c->>'prior_fy_to')::date;
   END IF;
   v:=jsonb_build_object('current',periodic_private.sales(f,d),'prior_year',periodic_private.sales(a,b));
   IF k<>'sales_fytd' THEN v:=v||jsonb_build_object('previous',periodic_private.sales(prev,last_day)); END IF;
   IF EXISTS(SELECT FROM jsonb_each(v) x WHERE x.value->>'status'<>'PROVISIONAL') THEN s:='PARTIAL'; END IF;
   IF NOT EXISTS(SELECT FROM jsonb_each(v) x WHERE x.value->>'status'<>'UNAVAILABLE') THEN s:='UNAVAILABLE'; END IF;
   IF v#>>'{current,availability,state}' IN ('NO_SALES_DATA','NOT_AVAILABLE_FOR_PERIOD') THEN reason:='SALES_NOT_AVAILABLE_FOR_PERIOD';
   ELSIF v#>>'{current,availability,state}'='SOURCE_LAGS_REQUEST' THEN reason:='SALES_SOURCE_LAGS_REQUESTED_PERIOD'; END IF;
 WHEN 'sales_daily' THEN
   src:='ei_sales_period_groups';
   SELECT jsonb_build_object('rows',jsonb_agg(periodic_private.sales(f+i,f+i) ORDER BY i)) INTO v FROM generate_series(0,6) i;
   IF EXISTS(SELECT FROM jsonb_array_elements(v->'rows') x WHERE x->>'status'<>'PROVISIONAL') THEN s:='PARTIAL'; END IF;
 WHEN 'sales_territory','sales_products','sales_skus' THEN
   src:='ei_sales_territory'; av:=periodic_private.sales_availability(f,d); lat:=(av->>'latest_mapped_date')::date;
   IF av->>'state' IN ('NO_SALES_DATA','NOT_AVAILABLE_FOR_PERIOD') THEN
     v:=jsonb_build_object('source_availability',av); s:='UNAVAILABLE'; reason:='SALES_NOT_AVAILABLE_FOR_PERIOD';
   ELSE
     v:=public.ei_sales_territory(p_from=>f,p_to=>least(d,lat),p_group=>CASE k WHEN 'sales_products' THEN 'product'
        WHEN 'sales_skus' THEN 'sku' ELSE 'region' END,p_period=>'custom',p_limit=>lim,p_offset=>offn,p_export=>complete);
     SELECT coalesce(jsonb_agg(jsonb_build_object('status',x.key,'sales_value',x.value->'sales_value','parent_rows',x.value->'parent_rows',
       'source_ledgers',x.value->'source_ledgers','reason',CASE x.key
         WHEN 'CLASSIFICATION_MISSING' THEN 'Debtor classification is missing (draft debtor)'
         WHEN 'KYC_INCOMPLETE' THEN 'Debtor KYC is incomplete'
         WHEN 'IDENTITY_UNMAPPED' THEN 'Customer identity is not mapped to a debtor' ELSE 'Attribution status not classified' END) ORDER BY x.key),'[]'::jsonb)
       INTO terr_reasons
       FROM jsonb_each(coalesce((SELECT p->'scope_statuses' FROM jsonb_array_elements(coalesce(v->'periods','[]'::jsonb)) p WHERE p->>'key'='CURRENT' LIMIT 1),'{}'::jsonb)) x
       WHERE x.key<>'CLASSIFIED';
     v:=v||jsonb_build_object('source_availability',av,'unassigned_reasons',terr_reasons);
     IF av->>'state'='SOURCE_LAGS_REQUEST' THEN s:='PARTIAL'; reason:='SALES_SOURCE_LAGS_REQUESTED_PERIOD'; END IF;
   END IF;
 WHEN 'sales_coverage' THEN src:='ei_sales_coverage'; scope:='ANCHOR_MONTH'; f:=m; av:=periodic_private.sales_availability(m,d); lat:=(av->>'latest_mapped_date')::date;
   IF av->>'state' IN ('NO_SALES_DATA','NOT_AVAILABLE_FOR_PERIOD') THEN
     v:=jsonb_build_object('source_availability',av,'requested_anchor',d); s:='UNAVAILABLE'; reason:='SALES_NOT_AVAILABLE_FOR_PERIOD';
   ELSE
     raw_unmapped_mtd:=periodic_private.sales_raw_unmapped(date_trunc('month',least(d,lat))::date,least(d,lat));
     v:=public.ei_sales_coverage(least(d,lat))||jsonb_build_object('source_availability',av,'requested_anchor',d,
        'raw_unmapped',raw_unmapped_mtd,
        'report_period_raw_unmapped',
        CASE
            WHEN (c->>'from')::date = date_trunc('month',least(d,lat))::date THEN raw_unmapped_mtd
            WHEN (c->>'from')::date <= least(d,lat)
            THEN periodic_private.sales_raw_unmapped(
                (c->>'from')::date,
                least(d,lat)
            )
            ELSE NULL::jsonb
        END,'days_not_yet_available',coalesce((SELECT jsonb_agg(g::date ORDER BY g) FROM generate_series(lat+1,d,interval '1 day') g WHERE d>lat),'[]'::jsonb));
     IF av->>'state'='SOURCE_LAGS_REQUEST' THEN s:='PARTIAL'; reason:='SALES_SOURCE_LAGS_REQUESTED_PERIOD'; END IF;
   END IF;
 WHEN 'sales_comparison' THEN src:='ei_sales_comparison'; scope:='ANCHOR_MTD'; f:=m;
   av:=periodic_private.sales_availability(m,d);
   IF av->>'state' IN ('NO_SALES_DATA','NOT_AVAILABLE_FOR_PERIOD','SOURCE_LAGS_REQUEST') THEN reason:='ANCHOR_NOT_AVAILABLE'; s:='UNAVAILABLE'; v:=jsonb_build_object('source_availability',av);
   ELSE v:=public.ei_sales_comparison(d)||jsonb_build_object('source_availability',av); END IF;
 WHEN 'sales_refresh' THEN scope:='LATEST_POSITION'; src:='ei_sales_refresh_status'; v:=public.ei_sales_refresh_status();
   IF v->>'coverage'='NOT_CERTIFIED' THEN s:='PARTIAL'; reason:='NOT_CERTIFIED'; END IF;
 WHEN 'production_daily' THEN
   src:='ei_production_performance';
   SELECT jsonb_build_object('rows',jsonb_agg(public.ei_production_performance('summary',f+i,f+i) ORDER BY i))
   INTO v FROM generate_series(0,6) i;
 WHEN 'production_summary','production_previous','production_prior_year','production_fytd','production_prior_fytd',
      'manufacturing','filling_packing','production_exceptions','pipeline' THEN
   src:='ei_production_performance';
   mode:=CASE k WHEN 'manufacturing' THEN k WHEN 'pipeline' THEN k WHEN 'filling_packing' THEN 'filling-packing'
     WHEN 'production_exceptions' THEN 'exceptions' ELSE 'summary' END;
   IF k='production_previous' THEN f:=(c->>'previous_from')::date; d:=(c->>'previous_to')::date;
   ELSIF k='production_prior_year' THEN f:=(c->>'prior_year_from')::date; d:=(c->>'prior_year_to')::date;
   ELSIF k='production_fytd' THEN f:=(c->>'fy_from')::date;
   ELSIF k='production_prior_fytd' THEN f:=(c->>'prior_fy_from')::date; d:=(c->>'prior_fy_to')::date;
   ELSIF mode='pipeline' THEN scope:='CURRENT_POSITION'; f:=NULL; d:=NULL; END IF;
   v:=public.ei_production_performance(mode,f,d,p_limit=>lim,p_offset=>offn,p_export=>complete);
   IF mode='pipeline' AND jsonb_typeof(v->'rows')='array' THEN
     v:=jsonb_set(v,'{rows}',(SELECT coalesce(jsonb_agg(j||jsonb_build_object('past_due_days',
       CASE WHEN j->>'primary_state'='WIP' AND j->>'wip_due_date' IS NOT NULL
            THEN greatest(current_date-(j->>'wip_due_date')::date,0) END) ORDER BY i),'[]')
       FROM jsonb_array_elements(v->'rows') WITH ORDINALITY t(j,i)));
   END IF;
   IF mode='pipeline' AND jsonb_typeof(v->'rows')='array'
      AND ops @> '{"production-execution-queue":true,"mrp-material-board":true}'
      AND caps @> '{"lenses":{"materials":{"view":true}}}' THEN
     WITH q AS MATERIALIZED (
       SELECT product_id,batch_number,min(primary_state) primary_state,
              min(rm_gate_status) rm_gate_status,bool_and(is_rm_ok_for_stage) is_rm_ok_for_stage,
              min(pm_gate_status) pm_gate_status,bool_and(is_pm_blocked) is_pm_blocked,
              max(snapshot_refreshed_at) snapshot_refreshed_at
       FROM public.priority_queue_snapshot_current_month
       WHERE month_start=date_trunc('month',current_date)::date
       GROUP BY product_id,batch_number HAVING count(*)=1
     ), enriched AS (
       SELECT j,ord,q.product_id matched,q.snapshot_refreshed_at,
         CASE WHEN q.product_id IS NOT NULL THEN jsonb_build_object(
           'rm_gate_status',q.rm_gate_status,'is_rm_ok_for_stage',q.is_rm_ok_for_stage,
           'pm_gate_status',q.pm_gate_status,'is_pm_blocked',q.is_pm_blocked) ELSE '{}'::jsonb END
         || jsonb_strip_nulls(jsonb_build_object('gate_snapshot_refreshed_at',q.snapshot_refreshed_at)) gates
       FROM jsonb_array_elements(v->'rows') WITH ORDINALITY t(j,ord)
       LEFT JOIN q ON q.product_id::text=j->>'product_id' AND q.batch_number=j->>'batch_number'
                  AND q.primary_state=j->>'primary_state'
     )
     SELECT v||jsonb_build_object('rows',coalesce(jsonb_agg(j||gates ORDER BY ord),'[]'::jsonb),
        'queue_gate_evidence',jsonb_build_object('scope','CURRENT_MONTH_QUEUE','month_start',date_trunc('month',current_date)::date,
        'matched_rows',count(matched),'page_rows',count(*),'oldest_refresh',min(snapshot_refreshed_at),'newest_refresh',max(snapshot_refreshed_at)))
     INTO v FROM enriched;
     v:=v||jsonb_build_object('active_queue_coverage',periodic_private.active_queue_coverage());
   END IF;
 WHEN 'plan_attainment' THEN src:='v_batch_plan_batches_status+ei_production_receipts'; scope:='CURRENT_APPLIED_COHORT_MTD';
   f:=m; v:=periodic_private.plan(m,d); reason:='OBSERVED_RECEIPT_NOT_COMPLETION'; s:='PARTIAL';
 WHEN 'material_shortages' THEN src:='priority_queue+rm_pm_status_snapshots'; scope:='CURRENT_POSITION';
   v:=periodic_private.constraints_v1(date_trunc('month',current_date)::date); reason:='PLANNING_EVIDENCE_NOT_PHYSICAL_SHORTAGE'; s:='PARTIAL';
   WITH queue_unique AS MATERIALIZED (
     SELECT product_id,batch_number,min(primary_state) primary_state,
       bool_and(is_rm_ok_for_stage) is_rm_ok_for_stage,bool_and(is_pm_blocked) is_pm_blocked,
       max(snapshot_refreshed_at) snapshot_refreshed_at
     FROM public.priority_queue_snapshot_current_month
     WHERE month_start=date_trunc('month',current_date)::date
       AND product_id IS NOT NULL AND batch_number IS NOT NULL
     GROUP BY product_id,batch_number HAVING count(*)=1
   ), active_unique AS MATERIALIZED (
     SELECT product_id,batch_number,min(primary_state) primary_state
     FROM public.v_batch_canonical_in_process_keyed
     WHERE primary_state<>'TRANSFERRED_ONLY'
     GROUP BY product_id,batch_number HAVING count(*)=1
   ), q AS MATERIALIZED (
     SELECT q.* FROM queue_unique q JOIN active_unique a USING(product_id,batch_number,primary_state)
   ), gates AS MATERIALIZED (
     SELECT 'RM' kind,product_id,batch_number,primary_state FROM q WHERE is_rm_ok_for_stage=false
     UNION ALL SELECT 'PM',product_id,batch_number,primary_state FROM q WHERE is_pm_blocked=true
   ), lines AS MATERIALIZED (
     SELECT 'RM' kind,b.product_id,b.batch_number,b.primary_state,b.rm_stock_item_id material_id,
       b.rm_name material,b.rm_uom uom,b.rm_blocker_class blocker_class
     FROM public.rm_blockers_snapshot_current_month b JOIN gates g
       ON g.kind='RM' AND g.product_id=b.product_id AND g.batch_number=b.batch_number AND g.primary_state=b.primary_state
     WHERE b.month_start=date_trunc('month',current_date)::date
     UNION ALL
     SELECT 'PM',b.product_id,b.batch_number,b.primary_state,b.pm_stock_item_id,b.pm_name,b.pm_uom,b.pm_blocker_class
     FROM public.pm_blockers_snapshot_current_month b JOIN gates g
       ON g.kind='PM' AND g.product_id=b.product_id AND g.batch_number=b.batch_number AND g.primary_state=b.primary_state
     WHERE b.month_start=date_trunc('month',current_date)::date
   ), material_counts AS (
     SELECT l.kind,l.material_id,min(l.material COLLATE "C") material,
       CASE WHEN count(DISTINCT uom)=1 THEN min(uom) END uom,
       count(*) blocker_lines,count(DISTINCT (product_id,batch_number)) affected_batches,
       count(DISTINCT (product_id,batch_number)) FILTER(WHERE blocker_class='RM_SHORTAGE') shortage_class_batches,
       count(DISTINCT (product_id,batch_number)) FILTER(WHERE blocker_class='RM_UNASSIGNED_ISSUE') unassigned_issue_batches,
       count(DISTINCT (product_id,batch_number)) FILTER(WHERE blocker_class='MANDATORY') mandatory_batches,
       count(DISTINCT (product_id,batch_number)) FILTER(WHERE blocker_class='LABEL_OR_OVERRIDE') label_override_batches
     FROM lines l WHERE l.material_id IS NOT NULL AND nullif(btrim(l.material),'') IS NOT NULL
     GROUP BY l.kind,l.material_id
   ), ranked AS MATERIALIZED (
     SELECT mc.*,row_number() OVER(PARTITION BY mc.kind ORDER BY mc.affected_batches DESC,mc.blocker_lines DESC,mc.material COLLATE "C",mc.material_id) rank
     FROM material_counts mc
   ), categories AS (
     SELECT k.kind,
       CASE k.kind WHEN 'RM' THEN (SELECT count(*) FROM q WHERE is_rm_ok_for_stage IS NOT NULL)
                   ELSE (SELECT count(*) FROM q WHERE is_pm_blocked IS NOT NULL) END assessed_batches,
       (SELECT count(*) FROM gates g WHERE g.kind=k.kind) gate_blocked_batches,
       (SELECT count(DISTINCT (product_id,batch_number)) FROM lines l WHERE l.kind=k.kind) explained_batches,
       (SELECT count(*) FROM lines l WHERE l.kind=k.kind) blocker_lines,
       (SELECT count(DISTINCT material_id) FROM lines l WHERE l.kind=k.kind AND material_id IS NOT NULL AND nullif(btrim(material),'') IS NOT NULL) named_materials,
       (SELECT coalesce(jsonb_agg(to_jsonb(reason_row) ORDER BY reason_row.blocker_class COLLATE "C"),'[]'::jsonb)
          FROM (SELECT coalesce(blocker_class,'UNCLASSIFIED') blocker_class,count(*) blocker_lines,
               count(DISTINCT (product_id,batch_number)) affected_batches FROM lines l WHERE l.kind=k.kind GROUP BY 1) reason_row) reason_breakdown,
       (SELECT coalesce(jsonb_agg(to_jsonb(r)-'kind' ORDER BY r.rank),'[]'::jsonb) FROM ranked r
          WHERE r.kind=k.kind AND (complete OR r.rank<=10)) priority_items
     FROM (VALUES ('RM'),('PM')) k(kind)
   )
   SELECT jsonb_build_object('contract','peq_material_blocker_evidence_v1','basis','CURRENT_QUEUE_STAGE_MATCHED_PLANNING_BLOCKERS_NOT_PHYSICAL_SHORTAGE',
      'month_start',date_trunc('month',current_date)::date,'queue_batch_count',(SELECT count(*) FROM q),
      'oldest_queue_refresh',(SELECT min(snapshot_refreshed_at) FROM q),'newest_queue_refresh',(SELECT max(snapshot_refreshed_at) FROM q),
      'categories',(SELECT jsonb_agg(jsonb_build_object('kind',cat.kind,'assessed_batches',assessed_batches,
        'gate_blocked_batches',CASE WHEN assessed_batches>0 THEN gate_blocked_batches END,
        'explained_batches',CASE WHEN assessed_batches>0 THEN explained_batches END,
        'unexplained_batches',CASE WHEN assessed_batches>0 THEN gate_blocked_batches-explained_batches END,
        'blocker_lines',CASE WHEN assessed_batches>0 THEN blocker_lines END,'named_materials',named_materials,
        'priority_items',priority_items,'reason_breakdown',reason_breakdown,
        'evidence_state',CASE WHEN assessed_batches=0 THEN 'UNASSESSED' WHEN assessed_batches<(SELECT count(*) FROM q) OR explained_batches<gate_blocked_batches THEN 'PARTIAL' ELSE 'OBSERVED_COMPLETE' END)
        ORDER BY cat.kind DESC) FROM categories cat),
      'rows',CASE WHEN complete THEN (SELECT coalesce(jsonb_agg(to_jsonb(l) ORDER BY l.kind,l.product_id,l.batch_number,l.material_id,l.blocker_class,l.material),'[]'::jsonb) FROM lines l) END,
      'rows_included',complete,'line_count',(SELECT count(*) FROM lines))
   INTO blocker_evidence;
   v:=coalesce(v,jsonb_build_object('rows','[]'::jsonb))||jsonb_build_object(
     'blocker_evidence',blocker_evidence,
     'independent_material_evidence',app_private.material_readiness_serving_v1(complete),'rm_material_priority',periodic_private.rm_material_priority(complete),
     'material_ranking',jsonb_build_object('state','NOT_ESTABLISHED','basis','BATCH_LEVEL_INDEPENDENT_EVIDENCE_ONLY',
       'limitation','The independent evidence is assessed per batch. Per-material stage-aware requirements are not established by the canonical source, so no material ranking or material total is made.',
       'queue_scope','QUEUE_ALLOCATION_DIAGNOSTIC_NOT_INDEPENDENT_SHORTAGE'));
   src:='independent_stage_material_evidence+queue_allocation_diagnostics';

 WHEN 'procurement' THEN src:='v_purchases_by_item'; v:=periodic_private.purchases(f,d); reason:='OBSERVED_VOUCHERS_ONLY'; s:='PARTIAL';
 WHEN 'production_value' THEN src:='get_mis_production_value_summary'; f:=m; v:=public.get_mis_production_value_summary(m,d);
   IF v->>'receipt_value_status'='PARTIAL_COVERAGE' THEN s:='PARTIAL'; reason:='PARTIAL_COVERAGE'; END IF;
 WHEN 'finance' THEN src:='get_mis_finance_ageing_summary'; scope:='LATEST_POSITION'; v:=public.get_mis_finance_ageing_summary();
 WHEN 'materials' THEN src:='get_mis_inventory_scope_analytics'; scope:='LATEST_POSITION'; v:=public.get_mis_inventory_scope_analytics();
   IF v IS NOT NULL AND ops->>'stock-purchase-explorer'='true'
      AND coalesce(public.app_has_permission('module:inventory-c2-preview','view') OR public.app_has_permission('module:inventory-c2-preview','edit'),false)
      AND EXISTS(SELECT 1 FROM app_private.inv_c2_preview_control WHERE singleton AND enabled)
      AND EXISTS(SELECT 1 FROM app_private.inv_c2_serving_state st WHERE singleton AND serving_enabled AND status='FRESH'
         AND materialised_at IS NOT NULL AND now()-materialised_at<max_age AND row_count>0
         AND fingerprint IS NOT NULL AND fingerprint=app_private.inv_c2_serving_fingerprint())
   THEN
     SELECT array_agg(DISTINCT inv_stock_item_id) INTO ind_ids FROM app_private.ei_inventory_scope()
       WHERE category_code='IND' AND NOT f_unclassified AND NOT f_duplicate_identity AND NOT f_missing_identity AND inv_stock_item_id IS NOT NULL;
     IF cardinality(ind_ids) BETWEEN 1 AND 500 THEN
       BEGIN ind_preview:=public.inv_c2_stock_mos_preview('stock-purchase-explorer',ind_ids);
       EXCEPTION WHEN insufficient_privilege THEN ind_preview:=NULL; END;
       IF ind_preview->>'source'='SERVING' AND ind_preview->>'enabled'='true' THEN
         WITH names AS MATERIALIZED (
           SELECT inv_stock_item_id,item_name,uom FROM app_private.ei_inventory_scope()
           WHERE category_code='IND' AND NOT f_unclassified AND NOT f_duplicate_identity AND NOT f_missing_identity
             AND inv_stock_item_id=ANY(ind_ids)
         ), observed AS (
           SELECT n.*,x,(x->>'stock_qty')::numeric stock,(x->>'avg_monthly_6m')::numeric monthly,(x->>'mos_months')::numeric cover
           FROM jsonb_array_elements(ind_preview->'rows') x JOIN names n ON n.inv_stock_item_id::text=x->>'stock_item_id'
           WHERE x->>'stock_status' IN ('VERIFIED_BOOK_STOCK','VERIFIED_ZERO_STOCK')
             AND x->>'rate_status_6m'='VALID' AND x->>'mos_status'='AVAILABLE'
         ), ranked AS (
           SELECT *,row_number() OVER(ORDER BY cover,item_name COLLATE "C",inv_stock_item_id) rank
           FROM observed WHERE stock>=0 AND monthly>0 AND cover>=0 AND cover<1
         )
         SELECT jsonb_build_object('priority_items',coalesce((SELECT jsonb_agg(jsonb_build_object(
           'item_id',inv_stock_item_id,'name',item_name,'uom',uom,'stock_qty',stock,'monthly_consumption',monthly,
           'months_of_cover',cover,'rank',rank,'basis','CERTIFIED_OBSERVED_LOW_COVER',
           'stock_as_of_date',x->>'stock_as_of_date','certified_cutoff',x->>'certified_cutoff') ORDER BY rank)
           FROM ranked WHERE rank<=10),'[]'::jsonb),
           'priority_evidence',jsonb_build_object('basis','C2_CERTIFIED_OBSERVED_SCOPE','scope_items',cardinality(ind_ids),
           'assessed_items',(SELECT count(*) FROM observed),'low_cover_items',(SELECT count(*) FROM ranked),
           'materialised_at',ind_preview->>'materialised_at')) INTO ind_evidence;
         SELECT jsonb_set(v,'{by_category}',coalesce(jsonb_agg(CASE WHEN x->>'code'='IND' THEN x||ind_evidence ELSE x END ORDER BY ord),'[]'::jsonb))
         INTO v FROM jsonb_array_elements(v->'by_category') WITH ORDINALITY t(x,ord);
       END IF;
     END IF;
   END IF;
 WHEN 'finished_goods' THEN src:='get_mis_finished_goods_scope_analytics'; scope:='LATEST_POSITION'; v:=public.get_mis_finished_goods_scope_analytics();
 WHEN 'kyc' THEN src:='ei_debtor_kyc_overview'; scope:='CURRENT_POSITION'; v:=public.ei_debtor_kyc_overview();
 WHEN 'alerts' THEN src:='ei_management_alerts'; scope:='CURRENT_POSITION'; v:=public.ei_management_alerts();
   IF (v->>'unavailable_checks')::int>0 OR v->>'partial_reason' IS NOT NULL THEN s:='PARTIAL'; END IF;
 WHEN 'wip' THEN src:='wip_close'; scope:='CLOSING_POSITION'; f:=d;
   v:=periodic_private.read_bank_close(d,c->'bank_stages');
   IF v->>'qualified'='true' THEN s:='CERTIFIED';
   ELSE s:='PARTIAL'; reason:=coalesce(v->>'reason','APPROVED_CLOSE_REQUIRED'); END IF;
 WHEN 'collections','payments','profitability' THEN
   RETURN envelope||jsonb_build_object('status','COMING_SOON','reason','SOURCE_INTEGRATION_PENDING',
     'scope',scope,'from',f,'to',d,'source',NULL,'data',NULL);
 END CASE;
 IF lens='sales' AND v->>'import_completeness'='NOT_CERTIFIED' THEN IF s<>'UNAVAILABLE' THEN s:='PARTIAL'; END IF; reason:=coalesce(reason,'NOT_CERTIFIED'); END IF;
 IF v IS NULL OR v='null'::jsonb THEN s:='UNAVAILABLE'; reason:=coalesce(reason,'NO_EVIDENCE'); END IF;
 IF scope IN ('CURRENT_POSITION','LATEST_POSITION') THEN f:=NULL; d:=NULL; END IF;
 IF complete AND k IN ('sales_products','sales_skus','sales_territory','manufacturing','filling_packing','pipeline','production_exceptions')
   AND v IS NOT NULL AND s<>'UNAVAILABLE' AND (v->>'export_scope' IS DISTINCT FROM 'ALL_FILTERED'
     OR jsonb_array_length(v->'rows') IS DISTINCT FROM coalesce(v->>'total_rows',v->>'total')::int) THEN
   RAISE EXCEPTION 'Source export did not reconcile' USING ERRCODE='54000';
 END IF;
 IF v->>'export_scope'='LIMIT_EXCEEDED' OR (complete AND (v->>'has_more')::boolean) THEN
   RAISE EXCEPTION 'Incomplete source export' USING ERRCODE='54000'; END IF;
 IF k IN ('material_shortages','plan_attainment','procurement','wip','production_daily','sales_daily') AND v IS NOT NULL THEN
   n:=jsonb_array_length(v->'rows');
   IF NOT complete THEN
     v:=jsonb_set(v,'{rows}',(SELECT coalesce(jsonb_agg(x ORDER BY i),'[]') FROM jsonb_array_elements(v->'rows')
       WITH ORDINALITY t(x,i) WHERE i>offn AND i<=offn+lim));
   END IF;
   v:=v||jsonb_build_object('total_rows',n,'has_more',NOT complete AND n>offn+lim);
 END IF;
 RETURN envelope||jsonb_build_object('status',s,'scope',scope,'from',f,'to',d,'source',src,'reason',reason,'data',v);
EXCEPTION WHEN insufficient_privilege THEN RETURN envelope||jsonb_build_object('status','WITHHELD','data',NULL);
END $function$;
