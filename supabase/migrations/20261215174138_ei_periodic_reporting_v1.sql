BEGIN;
CREATE SCHEMA periodic_private;
REVOKE ALL ON SCHEMA periodic_private FROM public,anon,authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA periodic_private REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
CREATE FUNCTION public.ei_periodic_report_context_v1(p_kind text,p_end date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER
SET DateStyle='ISO, YMD' SET search_path TO pg_catalog,pg_temp SET "TimeZone" TO 'Asia/Kolkata'
AS $$
DECLARE d date; f date; m date; fy date; prior_f date; prior_t date; caps jsonb;
BEGIN
 IF auth.uid() IS NULL OR public.app_is_external_reviewer() IS DISTINCT FROM false OR NOT coalesce(public.ei_can_read_executive(),false) THEN
  RAISE EXCEPTION 'Reporting access denied' USING ERRCODE='42501';
 END IF;
 d:=p_end;
 IF p_kind IS NULL OR p_kind NOT IN ('daily','weekly','monthly','wip') OR d IS NULL OR NOT isfinite(d) OR d<date '2000-01-01' OR d>=current_date THEN
  RAISE EXCEPTION 'Invalid closed reporting period' USING ERRCODE='22023';
 END IF;
 m:=date_trunc('month',d)::date;
 fy:=make_date(extract(year from d)::int-case when extract(month from d)<4 then 1 else 0 end,4,1);
 IF p_kind='weekly' AND extract(isodow from d)<>7 THEN RAISE EXCEPTION 'Week must end Sunday' USING ERRCODE='22023'; END IF;
 IF p_kind IN ('monthly','wip') AND d<>(m+interval '1 month')::date-1 THEN RAISE EXCEPTION 'Month must end on last calendar day' USING ERRCODE='22023'; END IF;
 f:=case p_kind when 'daily' then d when 'weekly' then d-6 else m end;
 prior_f:=case p_kind when 'daily' then f-1 when 'weekly' then f-7 else (f-interval '1 month')::date end;
 caps:=public.ei_capabilities();
 IF (caps#>>'{entry,view}')::boolean IS DISTINCT FROM true THEN
   RAISE insufficient_privilege;
 END IF;
 -- Complete calendar months stay complete across leap years. Compare ISO weeks 52 weeks apart.
 IF p_kind='monthly' OR p_kind='wip' THEN
   prior_t := (m - interval '11 months')::date-1;
 ELSIF p_kind='weekly' THEN prior_t:=d-364;
 ELSE prior_t:=(d-interval '1 year')::date; END IF;
 RETURN jsonb_build_object('contract_version',1,'kind',p_kind,'report_id','sasv:'||p_kind||':'||d::text,
 'generated_at',statement_timestamp(),'timezone','Asia/Kolkata','from',f,'to',d,
 'start_inclusive',f::timestamp at time zone 'Asia/Kolkata','end_exclusive',(d+1)::timestamp at time zone 'Asia/Kolkata',
 'previous_from',prior_f,'previous_to',f-1,'mtd_from',m,'fy_from',fy,
 'prior_year_from',case when p_kind='weekly' then f-364 else (f-interval '1 year')::date end,'prior_year_to',prior_t,
 'prior_fy_from',(fy-interval '1 year')::date,'prior_fy_to',case when d=(m+interval '1 month')::date-1 then (m-interval '11 months')::date-1 else (d-interval '1 year')::date end,
 'publication_state','DRAFT','capabilities',caps);
END $$;
REVOKE ALL ON FUNCTION public.ei_periodic_report_context_v1(text,date) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ei_periodic_report_context_v1(text,date) TO authenticated;
-- No API grants on evidence or snapshots. Only a controlled database load can supply a close.
CREATE TABLE periodic_private.wip_close(
 period_end date PRIMARY KEY, cutoff timestamptz NOT NULL, source_revision text NOT NULL CHECK(btrim(source_revision)<>''),
 inputs jsonb NOT NULL CHECK(jsonb_array_length(inputs)>0),
 expected jsonb NOT NULL CHECK(jsonb_array_length(expected)>0),
 finance_approval text CHECK(btrim(finance_approval)<>''),
 CHECK(cutoff=((period_end+1)::timestamp AT TIME ZONE 'Asia/Kolkata'))
);
ALTER TABLE periodic_private.wip_close ENABLE ROW LEVEL SECURITY;
-- Workbook order selects the first batch rate. Keep missing inputs separate from
-- the workbook's spreadsheet arithmetic, including empty SUMIF and blank rates.
CREATE FUNCTION periodic_private.value_wip(inputs jsonb, expected jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
WITH raw AS (
 SELECT n,x.*,
   CASE WHEN stage<>'bottle' THEN qty WHEN uom IN ('g','mL') THEN qty*pack/1000
        WHEN uom='Nos' THEN qty*pack END q,
   CASE WHEN stage='bottle' AND uom='g' THEN 'Kg'
        WHEN stage='bottle' AND uom='mL' THEN 'L' ELSE uom END unit,
   CASE WHEN stage IN ('bulk','bottle') THEN 'fg' ELSE stage END bucket,
   CASE WHEN stage='pending' THEN rate*qty-deduction END signed_value
 FROM jsonb_array_elements(inputs) WITH ORDINALITY a(j,n)
 CROSS JOIN LATERAL jsonb_to_record(j) x(item text,stage text,uom text,qty numeric,rate numeric,
   batch text,pack numeric,deduction numeric,report_uom text)
), lines AS (
 SELECT *,CASE WHEN stage='pending' THEN abs(rate*qty-coalesce(deduction,0))/nullif(q,0) ELSE rate END effective
 FROM raw WHERE stage<>'siddha' OR (rate IS NOT NULL AND qty IS NOT NULL)
), grouped AS (
 SELECT item,bucket,min(report_uom) u,sum(q) q,
  CASE WHEN bucket='fg' THEN sum(q*effective)/nullif(sum(q),0)
       ELSE (array_agg(effective ORDER BY n))[1] END r,
  sum(q*effective) actual,
  bool_or(unit IS DISTINCT FROM report_uom OR report_uom IS NULL OR effective IS NULL
    OR q IS NULL OR q<=0 OR rate<0 OR (stage='pending' AND (batch IS NULL OR deduction IS NULL OR deduction<0))) bad,
  bucket<>'fg' AND count(distinct effective)>1 varied,
  count(*) FILTER (WHERE signed_value<0) flips,
  sum(-2*signed_value) FILTER (WHERE signed_value<0) abs_effect,
  count(batch)-count(distinct batch) repeats
 FROM lines GROUP BY item,bucket
), items AS (
 SELECT item,min(u) u,jsonb_object_agg(bucket,jsonb_build_array(q,r,q*r)) stages,
  bool_or(bad OR varied OR flips>0 OR repeats>0) OR count(distinct u)>1
    OR (bool_or(bucket='fg') AND bool_or(bucket='siddha')) review,
  sum(q*r-actual) first_rate_delta,sum(abs_effect) abs_effect,sum(repeats) repeats
 FROM grouped GROUP BY item
), matched AS (
 SELECT i.*,e.j,e.sn,coalesce(stages->'fg',stages->'siddha','[0,0,0]') a,
   coalesce(stages->'final','[0,0,0]') b,coalesce(stages->'pending','[0,0,0]') c
 FROM items i FULL JOIN jsonb_array_elements(expected) WITH ORDINALITY e(j,sn) ON i.item=e.j->>1
), valued AS (
 SELECT *, (a->>2)::numeric av,(b->>2)::numeric bv,(c->>2)::numeric cv FROM matched
), checked AS (
 SELECT *,jsonb_build_array(sn,item,u)||a||b||c||jsonb_build_array(av+bv+cv) row13
 FROM valued
), verified AS (
 SELECT *,item IS NOT NULL AND j IS NOT NULL AND jsonb_array_length(j)=13
 AND j->>0=sn::text AND j->>2 IS NOT DISTINCT FROM u
 AND NOT EXISTS (SELECT 1 FROM generate_series(3,12) k
    WHERE (j->>k IS NULL)<>(row13->>k IS NULL)
       OR abs((j->>k)::numeric-(row13->>k)::numeric)>0.0000001) parity
 FROM checked
)
SELECT jsonb_build_object('rows',jsonb_agg(row13 ORDER BY sn,item),
 'review_items',jsonb_agg(item ORDER BY sn) FILTER(WHERE review OR parity IS NOT TRUE),
 'matched',count(*) FILTER(WHERE parity),'items',count(*),
 'totals',jsonb_build_array(CASE WHEN count(av)=count(*) THEN sum(av) END,
 CASE WHEN count(bv)=count(*) THEN sum(bv) END,CASE WHEN count(cv)=count(*) THEN sum(cv) END,CASE WHEN count(av+bv+cv)=count(*) THEN sum(av+bv+cv) END),
 'observed_subtotals',jsonb_build_array(sum(av),sum(bv),sum(cv),sum(av)+sum(bv)+sum(cv)),
 'first_rate_delta',sum(first_rate_delta),'abs_effect',sum(abs_effect),'repeated_keys',sum(repeats),
 'unit_conflicts',(SELECT count(*) FROM lines WHERE unit IS DISTINCT FROM report_uom),
 'missing_deductions',(SELECT count(*) FROM raw WHERE stage='pending' AND deduction IS NULL),
 'missing_rates',(SELECT count(*) FROM raw WHERE rate IS NULL),
 'excluded_siddha', (SELECT count(*) FROM raw WHERE stage='siddha' AND (rate IS NULL OR qty IS NULL)),
 'qualified',count(*)>0 AND count(distinct item)=count(*) AND bool_and(coalesce(parity AND NOT review,false))
 AND NOT EXISTS(SELECT FROM raw WHERE stage IS NULL OR stage NOT IN ('bulk','bottle','siddha','final','pending')
   OR nullif(btrim(item),'') IS NULL OR nullif(btrim(report_uom),'') IS NULL OR qty IS NULL OR rate IS NULL))
FROM verified
$$;
CREATE FUNCTION periodic_private.plan(m date,d date) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
WITH cohort AS MATERIALIZED (
 SELECT b.batch_id,b.header_id,b.product_id,b.product_name,b.bmr_id,b.mapped_bn,b.batch_size,
 b.mapped_uom,b.bmr_linked_at,b.chronology_status,b.commenced_on,h.updated_at plan_observed_at,
 count(*) OVER(PARTITION BY b.bmr_id) links
 FROM public.v_batch_plan_batches_status b JOIN public.batch_plan_headers h ON h.id=b.header_id
 WHERE b.month_start=m AND h.status='applied'
), evidence AS (
 SELECT c.batch_id,min(r.receipt_date) first_receipt
 FROM cohort c JOIN app_private.ei_production_receipts(d) r ON r.product_id=c.product_id AND r.bmr_id=c.bmr_id
 WHERE c.links=1 AND r.evidence_state='RECORDED' AND r.net_qty>0
 AND r.receipt_date BETWEEN greatest(m,c.bmr_linked_at::date) AND d AND c.bmr_linked_at IS NOT NULL
 GROUP BY c.batch_id
)
SELECT jsonb_build_object('month',m,'through',d,'applied_batches',count(*),
 'linked',count(bmr_id),'with_receipt',count(first_receipt),
 'observed_receipt_pct',100.0*count(first_receipt)/nullif(count(*),0),
 'rows',jsonb_agg((to_jsonb(c)-'links')||jsonb_build_object('first_receipt',e.first_receipt,
 'ambiguous_link',c.bmr_id IS NOT NULL AND links>1) ORDER BY c.header_id,c.batch_id))
FROM cohort c LEFT JOIN evidence e USING(batch_id) HAVING count(*)>0
$$;
CREATE FUNCTION periodic_private.constraints_v1(m date) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
WITH materials AS (
 SELECT 'RM' kind,product_id,batch_number,rm_stock_item_id material_id,rm_name material,rm_uom uom,
 required_from_stock_qty required,coalesce(ready_stock_qty,stock_qty) ready,receiving_stock_qty receiving,
 available_before_reservation available,shortage_after_receiving_qty shortage,
 rm_status_class source_class,refreshed_at
 FROM public.rm_status_snapshot_current_month
 WHERE month_start=m AND is_optional_rm IS FALSE AND (required_from_stock_qty>0 OR is_blocking_line)
 UNION ALL
 SELECT 'PM',product_id,batch_number,pm_stock_item_id,pm_name,pm_uom,required_from_stock_qty,
 stock_qty,NULL,available_before_reservation,
 CASE WHEN stock_qty IS NOT NULL AND required_from_stock_qty IS NOT NULL THEN greatest(required_from_stock_qty-stock_qty,0) END,
 pm_status_class,refreshed_at
 FROM public.pm_status_snapshot_current_month
 WHERE month_start=m AND is_optional_pm IS FALSE AND (required_from_stock_qty>0 OR is_blocking_line)
), classified AS (
 SELECT a.*,q.product_name,q.top_sku_id,q.primary_state,q.snapshot_refreshed_at,
 CASE WHEN source_class IN ('UNASSIGNED_ISSUE','LABEL_OR_OVERRIDE_BLOCKING','JIT_NON_BLOCKING')
      OR required IS NULL OR required<=0 OR ready IS NULL THEN 'REVIEW'
 WHEN kind='RM' AND ready<required AND receiving IS NULL THEN 'STOCK_GAP_RECEIVING_UNKNOWN'
 WHEN shortage>0 AND ready<required AND (kind='PM' OR ready+receiving<required) THEN 'PHYSICAL_SHORTAGE'
 WHEN kind='RM' AND ready<required AND receiving>=required-ready THEN 'RECEIVING_BACKED'
 WHEN ready>=required AND available>=required AND source_class IN ('SUFFICIENT_MANDATORY','SUFFICIENT_STOCK_REQUIRED') THEN 'ISSUE_PENDING_STOCK_AVAILABLE'
 ELSE 'RESERVATION_OR_EVIDENCE_REVIEW' END assessment
 FROM materials a JOIN public.priority_queue_snapshot_current_month q USING(product_id,batch_number)
 WHERE q.month_start=m
)
SELECT jsonb_build_object('rows',jsonb_agg(to_jsonb(c) ORDER BY kind,product_id,batch_number,material_id,to_jsonb(c)),
 'oldest_refresh',min(refreshed_at),'newest_refresh',max(refreshed_at)) FROM classified c HAVING count(*)>0
$$;
CREATE FUNCTION periodic_private.purchases(f date,d date) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
WITH lines AS MATERIALIZED (
 SELECT source_kind,inv_stock_item_id,name,voucher_date,billed_amount_value,purchase_fact_id
 FROM public.v_purchases_by_item WHERE voucher_date BETWEEN f AND d
), items AS (
 SELECT source_kind,inv_stock_item_id,name,max(voucher_date) last_voucher,
 CASE WHEN count(billed_amount_value)=count(*) THEN sum(billed_amount_value) END observed_inr
 FROM lines GROUP BY 1,2,3
)
SELECT jsonb_build_object('observed_inr',CASE WHEN count(observed_inr)=count(*) THEN sum(observed_inr) END,
 'last_voucher',max(last_voucher),'rows',jsonb_agg(to_jsonb(i) ORDER BY source_kind,inv_stock_item_id,name))
FROM items i HAVING count(*)>0 AND (SELECT count(*)=count(distinct purchase_fact_id) FROM lines)
$$;
CREATE FUNCTION periodic_private.access_v1() RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT jsonb_object_agg(k,coalesce(public.app_has_permission('module:'||k,'view')
   OR public.app_has_permission('module:'||k,'edit'),false))
 FROM unnest(ARRAY['supply-batch-plan','production-execution-queue','mrp-material-board',
 'stock-purchase-explorer','costing-control-center','wip-stock']) t(k)
$$;
CREATE FUNCTION periodic_private.sales(a date,b date) RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('from',a,'to',b,'source_watermark',max(source_max_inserted_at),
 'observed_mapped_amount',CASE WHEN bool_and(n_amb=0 AND billed_amount IS NOT NULL) THEN sum(billed_amount) END,
 'status',CASE WHEN count(*)=0 THEN 'UNAVAILABLE'
 WHEN bool_and(n_amb=0 AND billed_amount IS NOT NULL) THEN 'PROVISIONAL' ELSE 'PARTIAL' END)
 FROM public.ei_sales_period_groups(a,b)
$$;
CREATE FUNCTION periodic_private.section_v1(c jsonb,ops jsonb,k text,lim int,offn int,complete boolean)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path=pg_catalog AS $$
DECLARE
 caps jsonb:=c->'capabilities'; kind text:=c->>'kind'; f date:=(c->>'from')::date;
 d date:=(c->>'to')::date; m date:=(c->>'mtd_from')::date; v jsonb; mode text;
 src text; reason text; s text:='PROVISIONAL'; scope text:='PERIOD_FLOW';
 lens text; a date; b date; prev date; last_day date; w periodic_private.wip_close; n int;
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
 WHEN 'sales_daily' THEN
   src:='ei_sales_period_groups';
   SELECT jsonb_build_object('rows',jsonb_agg(periodic_private.sales(f+i,f+i) ORDER BY i)) INTO v FROM generate_series(0,6) i;
   IF EXISTS(SELECT FROM jsonb_array_elements(v->'rows') x WHERE x->>'status'<>'PROVISIONAL') THEN s:='PARTIAL'; END IF;
 WHEN 'sales_territory','sales_products','sales_skus' THEN
   src:='ei_sales_territory';
   v:=public.ei_sales_territory(p_from=>f,p_to=>d,p_group=>CASE k WHEN 'sales_products' THEN 'product'
      WHEN 'sales_skus' THEN 'sku' ELSE 'region' END,p_period=>'custom',p_limit=>lim,p_offset=>offn,p_export=>complete);
 WHEN 'sales_coverage' THEN src:='ei_sales_coverage'; scope:='ANCHOR_MONTH'; f:=m; v:=public.ei_sales_coverage(d);
 WHEN 'sales_comparison' THEN src:='ei_sales_comparison'; scope:='ANCHOR_MTD'; f:=m;
   BEGIN v:=public.ei_sales_comparison(d); EXCEPTION WHEN invalid_parameter_value THEN reason:='ANCHOR_NOT_AVAILABLE'; END;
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
 WHEN 'plan_attainment' THEN src:='v_batch_plan_batches_status+ei_production_receipts'; scope:='CURRENT_APPLIED_COHORT_MTD';
   f:=m; v:=periodic_private.plan(m,d); reason:='OBSERVED_RECEIPT_NOT_COMPLETION'; s:='PARTIAL';
 WHEN 'material_shortages' THEN src:='priority_queue+rm_pm_status_snapshots'; scope:='CURRENT_POSITION';
   v:=periodic_private.constraints_v1(date_trunc('month',current_date)::date); reason:='LINE_EVIDENCE_NOT_ADDITIVE'; s:='PARTIAL';
 WHEN 'procurement' THEN src:='v_purchases_by_item'; v:=periodic_private.purchases(f,d); reason:='OBSERVED_VOUCHERS_ONLY'; s:='PARTIAL';
 WHEN 'production_value' THEN src:='get_mis_production_value_summary'; f:=m; v:=public.get_mis_production_value_summary(m,d);
   IF v->>'receipt_value_status'='PARTIAL_COVERAGE' THEN s:='PARTIAL'; reason:='PARTIAL_COVERAGE'; END IF;
 WHEN 'finance' THEN src:='get_mis_finance_ageing_summary'; scope:='LATEST_POSITION'; v:=public.get_mis_finance_ageing_summary();
 WHEN 'materials' THEN src:='get_mis_inventory_scope_analytics'; scope:='LATEST_POSITION'; v:=public.get_mis_inventory_scope_analytics();
 WHEN 'finished_goods' THEN src:='get_mis_finished_goods_scope_analytics'; scope:='LATEST_POSITION'; v:=public.get_mis_finished_goods_scope_analytics();
 WHEN 'kyc' THEN src:='ei_debtor_kyc_overview'; scope:='CURRENT_POSITION'; v:=public.ei_debtor_kyc_overview();
 WHEN 'alerts' THEN src:='ei_management_alerts'; scope:='CURRENT_POSITION'; v:=public.ei_management_alerts();
   IF (v->>'unavailable_checks')::int>0 OR v->>'partial_reason' IS NOT NULL THEN s:='PARTIAL'; END IF;
 WHEN 'wip' THEN src:='wip_close'; scope:='CLOSING_POSITION'; f:=d;
   SELECT * INTO w FROM periodic_private.wip_close WHERE period_end=d;
   IF FOUND THEN
     v:=periodic_private.value_wip(w.inputs,w.expected)||jsonb_build_object('cutoff',w.cutoff,'revision',w.source_revision);
     IF v->>'qualified'='true' AND w.finance_approval IS NOT NULL THEN s:='CERTIFIED';
     ELSE s:='PARTIAL'; reason:='PARITY_OR_APPROVAL_REQUIRED'; END IF;
   ELSE reason:='NO_CUTOFF_EVIDENCE'; END IF;
 WHEN 'collections','payments','profitability' THEN
   -- Check lenses first. Planned integrations never consult balances or cost estimates.
   RETURN envelope||jsonb_build_object('status','COMING_SOON','reason','SOURCE_INTEGRATION_PENDING',
     'scope',scope,'from',f,'to',d,'source',NULL,'data',NULL);
 END CASE;
 IF lens='sales' AND v->>'import_completeness'='NOT_CERTIFIED' THEN s:='PARTIAL'; reason:='NOT_CERTIFIED'; END IF;
 IF v IS NULL OR v='null'::jsonb THEN s:='UNAVAILABLE'; reason:=coalesce(reason,'NO_EVIDENCE'); END IF;
 IF scope IN ('CURRENT_POSITION','LATEST_POSITION') THEN f:=NULL; d:=NULL; END IF;
 IF complete AND k IN ('sales_products','sales_skus','sales_territory','manufacturing','filling_packing','pipeline','production_exceptions')
   AND v IS NOT NULL AND (v->>'export_scope' IS DISTINCT FROM 'ALL_FILTERED'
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
END $$;
CREATE FUNCTION public.ei_periodic_report_section_v1(p_kind text,p_end date,p_section text,p_limit int DEFAULT 50,p_offset int DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp
SET timezone='Asia/Kolkata' SET DateStyle='ISO, YMD' AS $$
DECLARE c jsonb:=public.ei_periodic_report_context_v1(p_kind,p_end);
BEGIN
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 200 OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 20000 THEN
   RAISE invalid_parameter_value;
 END IF;
 RETURN periodic_private.section_v1(c,periodic_private.access_v1(),p_section,p_limit,p_offset,false);
END $$;
CREATE TABLE periodic_private.snapshots(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor uuid NOT NULL, kind text NOT NULL, period_end date NOT NULL,
 rights jsonb NOT NULL, body jsonb NOT NULL, published_at timestamptz);
ALTER TABLE periodic_private.snapshots ENABLE ROW LEVEL SECURITY;
-- Stable renderer shares one statement snapshot across every source.
CREATE FUNCTION periodic_private.render(c jsonb,ops jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path=pg_catalog AS $$
DECLARE sections jsonb; kind text:=c->>'kind'; keys text[];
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
     RAISE EXCEPTION 'Approved reconciled close required' USING ERRCODE='55000';
   END IF;
 END IF;
 RETURN (c-'capabilities')||jsonb_build_object('sections',sections,'audience','ISSUER_ONLY','generation_state','FROZEN');
END $$;
CREATE FUNCTION periodic_private.require_issuer(c jsonb) RETURNS void LANGUAGE plpgsql STABLE SET search_path=pg_catalog AS $$
DECLARE caps jsonb:=c->'capabilities';
BEGIN
 IF (caps#>>'{entry,edit}') IS DISTINCT FROM 'true' OR (caps#>>'{specialized,export,view}') IS DISTINCT FROM 'true'
 OR (caps#>>'{lenses,finance,view}'='true' AND caps#>>'{controls,finance_export}' IS DISTINCT FROM 'true')
 OR ((c->>'kind'='monthly' OR caps#>>'{lenses,alerts,view}'='true') AND c->>'kind'<>'wip'
     AND caps#>>'{lenses,finance,view}'='true' AND caps#>>'{specialized,kyc,view}'='true'
     AND caps#>>'{specialized,kyc_export,view}' IS DISTINCT FROM 'true')
 THEN RAISE insufficient_privilege; END IF;
END $$;
CREATE FUNCTION public.ei_periodic_generate_v1(p_kind text,p_end date)
-- Supabase REST hoists this limit for generation only. Leave all role defaults intact.
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET statement_timeout='30s'
SET timezone='Asia/Kolkata' SET DateStyle='ISO, YMD' AS $$
DECLARE c jsonb; ops jsonb; result uuid;
BEGIN
 SELECT public.ei_periodic_report_context_v1(p_kind,p_end),periodic_private.access_v1() INTO c,ops;
 PERFORM periodic_private.require_issuer(c);
 INSERT INTO periodic_private.snapshots(actor,kind,period_end,rights,body)
 VALUES(auth.uid(),p_kind,p_end,jsonb_build_array(c->'capabilities',ops),periodic_private.render(c,ops))
 RETURNING id INTO result;
 RETURN result;
END $$;
CREATE FUNCTION public.ei_periodic_retrieve_v1(p_snapshot uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp
SET timezone='Asia/Kolkata' SET DateStyle='ISO, YMD' AS $$
DECLARE r periodic_private.snapshots; c jsonb;
BEGIN
 SELECT * INTO r FROM periodic_private.snapshots WHERE id=p_snapshot AND actor=auth.uid();
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 c:=public.ei_periodic_report_context_v1(r.kind,r.period_end);
 PERFORM periodic_private.require_issuer(c);
 IF r.rights IS DISTINCT FROM jsonb_build_array(c->'capabilities',periodic_private.access_v1()) THEN
   RAISE insufficient_privilege;
 END IF;
 RETURN r.body||jsonb_build_object('snapshot_id',r.id,'published_at',r.published_at,
 'publication_state',CASE WHEN r.published_at IS NULL THEN 'DRAFT' ELSE 'PUBLISHED' END);
END $$;
-- Publication is a local issuer record. No grants to additional readers or delivery jobs.
CREATE FUNCTION public.ei_periodic_publish_v1(p_snapshot uuid)
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE ts timestamptz;
BEGIN
 PERFORM public.ei_periodic_retrieve_v1(p_snapshot);
 UPDATE periodic_private.snapshots SET published_at=coalesce(published_at,statement_timestamp())
 WHERE id=p_snapshot AND actor=auth.uid() RETURNING published_at INTO ts;
 RETURN ts;
END $$;
-- Stable page reads for large frozen documents. A NULL section returns the manifest.
CREATE FUNCTION public.ei_periodic_page_v1(p_snapshot uuid,p_section text DEFAULT NULL,
 p_limit int DEFAULT 100,p_offset int DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE doc jsonb:=public.ei_periodic_retrieve_v1(p_snapshot); part jsonb; n int;
BEGIN
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 200 OR p_offset IS NULL OR p_offset<0 THEN RAISE invalid_parameter_value; END IF;
 IF p_section IS NULL THEN
  RETURN (doc-'sections')||jsonb_build_object('sections',
    (SELECT jsonb_object_agg(key,value-'data') FROM jsonb_each(doc->'sections')));
 END IF;
 part:=doc->'sections'->p_section;
 IF part IS NULL THEN RAISE invalid_parameter_value; END IF;
 IF jsonb_typeof(part#>'{data,rows}')='array' THEN
   n:=jsonb_array_length(part#>'{data,rows}');
   part:=jsonb_set(part,'{data,rows}',(SELECT coalesce(jsonb_agg(x ORDER BY i),'[]')
     FROM jsonb_array_elements(part#>'{data,rows}') WITH ORDINALITY t(x,i)
     WHERE i>p_offset AND i<=p_offset::bigint+p_limit));
 END IF;
 RETURN part||jsonb_build_object('snapshot_id',p_snapshot,'limit',p_limit,'offset',p_offset,
 'page_total',n,'page_more',coalesce(n>p_offset::bigint+p_limit,false));
END $$;
REVOKE ALL ON FUNCTION public.ei_periodic_page_v1(uuid,text,int,int) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ei_periodic_page_v1(uuid,text,int,int) TO authenticated;
REVOKE ALL ON ALL TABLES IN SCHEMA periodic_private FROM PUBLIC,anon,authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA periodic_private FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.ei_periodic_report_section_v1(text,date,text,int,int),
 public.ei_periodic_generate_v1(text,date),public.ei_periodic_retrieve_v1(uuid),
 public.ei_periodic_publish_v1(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ei_periodic_report_section_v1(text,date,text,int,int),
 public.ei_periodic_generate_v1(text,date),public.ei_periodic_retrieve_v1(uuid),
 public.ei_periodic_publish_v1(uuid) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
