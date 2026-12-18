-- DEPARTMENTAL_MANUFACTURING_STATEMENT_V1. Production-prepared, not a bank document.
-- No new tables, rate masters or public RPCs: reads existing ledgers, the existing costing run
-- designation and the existing month-end capture row. Stage availability is independent;
-- an unavailable stage is NOT_ESTABLISHED, never zero. Reversible: rollback restores render().
CREATE FUNCTION periodic_private.departmental_statement(p_end date,p_stages jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp
SET "TimeZone" TO 'Asia/Kolkata' AS $dept$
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
  SELECT r.id INTO run_id FROM costing.v_costing_period_run_status s JOIN costing.costing_refresh_run r ON r.id=s.latest_success_run_id
   AND r.period_start=s.period_start AND r.valuation_date=p_end AND r.overall_status='SUCCESS' AND r.final_snapshot_status='SUCCESS'
   WHERE s.period_start=date_trunc('month',p_end)::date;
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
     'uom',r.uom,'quantity',q.qty,'rate',CASE WHEN q.qty IS NOT NULL THEN r.rate END,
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
    LEFT JOIN periodic_private.bank_rate_candidates(run_id) r ON r.stage='FG_BULK' AND r.product_id=l.product_id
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
   ELSE
    SELECT coalesce(jsonb_agg(jsonb_build_object('row_key','WIP:'||(x->>'product_id')||':'||(x->>'batch_number'),'stage','WIP','value_basis','STANDARD_COST_ESTIMATE','substage','STANDARD_BATCH',
     'product_id',x->'product_id','product_name',x->'product_name','sku_id',NULL::bigint,'sku_name',NULL::text,'bmr_id',x->'bmr_id',
     'batch_number',x->'batch_number','uom',x->'quantity_uom','quantity',qty.v,
     'rate',CASE WHEN qty.v IS NOT NULL THEN r.rate END,
     'rate_basis',CASE WHEN qty.v IS NOT NULL AND r.rate IS NOT NULL THEN run_basis||':'||run_id||':STANDARD_BATCH_COST' END,
     'estimated_value',CASE WHEN qty.v IS NOT NULL AND r.rate IS NOT NULL AND (x->>'identity_matches')::int=1 THEN qty.v*r.rate END,
     'value_exact',NULL::numeric,
     'unvalued_reason',CASE WHEN qty.v IS NULL THEN x->>'quantity_evidence'
        WHEN (x->>'identity_matches')::int IS DISTINCT FROM 1 THEN 'BATCH_IDENTITY_NOT_ESTABLISHED'
        WHEN r.rate IS NULL THEN 'NO_RATE_FOR_PRODUCT_AT_CUTOFF'
        ELSE 'STANDARD_COST_ESTIMATE_ONLY_PENDING_MATERIAL_EVIDENCE_UNAVAILABLE' END) ORDER BY (x->>'product_id')::bigint,x->>'batch_number'),'[]')
    INTO stage_rows
    FROM jsonb_array_elements(w.bank_meta->'raw_capture'->'rows') x
    CROSS JOIN LATERAL (SELECT CASE WHEN x->>'quantity_evidence'='FULL_BATCH_REFERENCE_ONLY' THEN (x->>'full_batch_reference_qty')::numeric END v) qty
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
   complete:=n_unvalued=0 AND excl=0;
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
 RETURN jsonb_build_object('contract','DEPARTMENTAL_MANUFACTURING_STATEMENT_V1','period_end',p_end,'cutoff',cutoff_at,
  'selected_stages',to_jsonb(sel),'excluded_stages',(SELECT coalesce(jsonb_agg(x ORDER BY o),'[]') FROM (VALUES('WIP',1),('FG_BULK',2),('BOTTLED',3)) v(x,o) WHERE x<>ALL(sel)),
  'bank_issue_allowed',false,'source_revision','LEDGER_AT_CUTOFF:'||to_char(cutoff_at,'YYYY-MM-DD"T"HH24:MI:SSOF'),
  'stage_status',status,'stage_notes',notes,'rows',rows_out,'totals_complete',all_complete,
  'stage_totals',totals,'statement_total',CASE WHEN all_complete THEN total END,
  'evidenced_scope',jsonb_build_object('stages',part_stages,'total',CASE WHEN jsonb_array_length(part_stages)>0 THEN part_total END,'covers_all_selected',all_complete),
  'estimate_totals',est,
  'valuation',jsonb_build_object('rate_run_id',run_id,'basis',coalesce(run_basis,'NO_RATE_RUN'),
   'footer',CASE run_basis WHEN 'APPROVED_RUN' THEN 'Valued at the approved costing run for this month-end.'
     WHEN 'DRAFT_RUN' THEN 'Valued at the latest successful draft costing run for this month-end; not approved.'
     ELSE 'No costing run exists for this month-end; lines are not valued.' END
   ||CASE WHEN 'WIP'=ANY(sel) THEN ' WIP is a standard batch cost estimate (full batch quantity at raw-material rate), not an evidenced inventory value: pending or unissued ingredients are not deducted because that evidence is not available, so WIP is excluded from every total.' ELSE '' END));
END $dept$;
REVOKE ALL ON FUNCTION periodic_private.departmental_statement(date,jsonb) FROM PUBLIC,anon,authenticated,service_role;

-- Scheduled month-end capture (cron is installed separately, never by this migration). Fires daily at 18:31 UTC =
-- 00:01 IST; acts only when the previous IST date was a month end on or after the first prospective period
-- (31 Dec 2026). A run outside the 15-minute capture window raises, so a missed run is a visible failed job and
-- never a silently late observation; failures leave no partial close row (one transaction).
CREATE FUNCTION periodic_private.scheduled_month_end_capture(p_now timestamptz DEFAULT statement_timestamp()) RETURNS text
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp SET "TimeZone" TO 'Asia/Kolkata' AS $cap$
DECLARE d date:=(p_now AT TIME ZONE 'Asia/Kolkata')::date-1;
BEGIN
 IF d<>(date_trunc('month',d)+interval '1 month - 1 day')::date THEN RETURN 'NOT_MONTH_END'; END IF;
 IF d<date '2026-12-31' THEN RETURN 'BEFORE_FIRST_PROSPECTIVE_PERIOD'; END IF;
 IF EXISTS(SELECT 1 FROM periodic_private.wip_close WHERE period_end=d) THEN RETURN 'ALREADY_CAPTURED'; END IF;
 IF NOT periodic_private.bank_capture_window(d,p_now) THEN
   RAISE EXCEPTION 'Month-end capture window missed for %',d USING ERRCODE='55000';
 END IF;
 RETURN periodic_private.capture_bank_month_end(d);
END $cap$;
REVOKE ALL ON FUNCTION periodic_private.scheduled_month_end_capture(timestamptz) FROM PUBLIC,anon,authenticated,service_role;

-- render(): bank close stays first. Without an approved close, return the departmental statement;
-- if no requested stage can be established, keep the previous 55000 answer for installed clients.
CREATE OR REPLACE FUNCTION periodic_private.render(c jsonb,ops jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path=pg_catalog AS $$
DECLARE sections jsonb; kind text:=c->>'kind'; keys text[]; dept jsonb;
BEGIN
 IF kind='wip' THEN keys:=ARRAY['wip'];
 ELSE
  keys:=ARRAY['sales','sales_mtd','sales_territory','sales_products','sales_skus','sales_coverage',
    'sales_refresh','sales_comparison','production_summary','production_previous','manufacturing','filling_packing',
    'pipeline','production_exceptions','plan_attainment','material_shortages','finance','collections',
    'payments','materials','finished_goods','procurement','alerts'];
  IF kind='weekly' THEN keys:=keys||ARRAY['sales_daily','production_daily']; END IF;
  IF kind='monthly' THEN keys:=keys||ARRAY['sales_fytd','production_prior_year','production_fytd',
    'production_prior_fytd','kyc','production_value','profitability']; END IF;
 END IF;
 -- Aggregate once so large pipeline and material arrays are not copied for each later section.
 WITH parts AS MATERIALIZED (
   SELECT k,periodic_private.section_v1(c,ops,k,200,0,true) AS part
   FROM unnest(keys) t(k) WHERE kind<>'monthly' OR k<>'sales_mtd'
 ), expanded AS (
   SELECT k,part FROM parts
   UNION ALL
   SELECT 'sales_mtd',jsonb_set(part,'{section}','"sales_mtd"')
   FROM parts WHERE kind='monthly' AND k='sales'
 )
 SELECT jsonb_object_agg(k,part) INTO sections FROM expanded;
 IF kind='wip' THEN
   IF sections#>>'{wip,status}'='WITHHELD' THEN RAISE insufficient_privilege; END IF;
   IF sections#>>'{wip,status}' IS DISTINCT FROM 'CERTIFIED' THEN
     dept:=periodic_private.departmental_statement((c->>'to')::date,c->'bank_stages');
     IF dept IS NULL THEN RAISE EXCEPTION 'Approved reconciled close required' USING ERRCODE='55000'; END IF;
     sections:=jsonb_set(sections,'{wip}',(sections->'wip')||jsonb_build_object('status','AVAILABLE','reason',NULL::text,
       'source','departmental_statement','data',dept));
   END IF;
 END IF;
 RETURN (c-'capabilities')||jsonb_build_object('sections',sections,'audience','ISSUER_ONLY','generation_state','FROZEN');
END $$;
