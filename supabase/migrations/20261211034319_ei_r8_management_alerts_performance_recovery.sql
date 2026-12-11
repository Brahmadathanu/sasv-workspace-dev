-- Recovery candidate. Apply as one transaction after the restored production preimage is independently approved.
DO $guard$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public.ei_management_alerts()')))
      IS DISTINCT FROM '659c78ef5c5a5b6e2351b313f24dc0fe' THEN
    RAISE EXCEPTION 'Management Alerts preimage differs from the reviewed definition';
  END IF;
END
$guard$;

CREATE FUNCTION app_private.ei_alerts_manifest()
RETURNS TABLE(rule_key text,area text,kind text,label text,rank integer,singular text,plural text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO pg_catalog
AS $manifest$
 WITH visible AS MATERIALIZED (
   SELECT a.area FROM (VALUES ('FINANCE'),('FINISHED_GOODS'),('MATERIALS'),('PRODUCTION'),('SALES')) a(area)
   WHERE current_user='postgres' OR (auth.uid() IS NOT NULL AND app_private.ei_has_capability('role:ei-lens-alerts')
     AND app_private.ei_has_capability('role:ei-lens-'||replace(lower(a.area),'_','-')))
 )
 SELECT m.* FROM (VALUES
 ('production.overdue_wip','PRODUCTION','BUSINESS','Overdue work in process',10,'WIP batch','WIP batches'),
 ('sales.net_returns','SALES','BUSINESS','SKUs with net recorded returns',20,'SKU','SKUs'),
 ('production.evidence_gaps','PRODUCTION','DATA_INTEGRITY','Production records requiring evidence review',30,'finding','findings'),
 ('fg.missing_log','FINISHED_GOODS','DATA_INTEGRITY','FG transfer groups missing production log',40,'transfer group','transfer groups'),
 ('fg.transfer_breakdown_mismatch','FINISHED_GOODS','DATA_INTEGRITY','FG transfer groups with different pack breakdowns',50,'transfer group','transfer groups'),
 ('inventory.valuation_gap','MATERIALS','DATA_INTEGRITY','Inventory valuation gaps',60,'inventory item','inventory items'),
 ('inventory.unclassified','MATERIALS','DATA_INTEGRITY','Unclassified inventory',70,'inventory item','inventory items'),
 ('inventory.duplicate_identity','MATERIALS','DATA_INTEGRITY','Duplicate inventory identities',80,'report row','report rows'),
 ('inventory.missing_identity','MATERIALS','DATA_INTEGRITY','Missing inventory identities',90,'report row','report rows'),
 ('finance.debtor_kyc_incomplete','FINANCE','DATA_INTEGRITY','Outstanding debtors without active KYC',100,'debtor','debtors'),
 ('sales.missing_measures','SALES','DATA_INTEGRITY','SKUs with missing recorded sales measures',110,'SKU','SKUs'),
 ('sales.attribution_gaps','SALES','DATA_INTEGRITY','Sales attribution and classification gaps',120,'status partition','status partitions'),
 ('sales.overall_decline.mtd','SALES','BUSINESS','Overall sales decline · MTD',201,'organization','organizations'),
 ('sales.regional_decline.mtd','SALES','BUSINESS','Regional sales decline · MTD',202,'region','regions'),
 ('sales.selling_godown_decline.mtd','SALES','BUSINESS','Selling-godown sales decline · MTD',203,'selling godown','selling godowns'),
 ('sales.product_group_decline.mtd','SALES','BUSINESS','Product-group sales decline · MTD',204,'product group','product groups'),
 ('sales.product_decline.mtd','SALES','BUSINESS','Product sales decline · MTD',205,'product','products'),
 ('sales.product_growth.mtd','SALES','BUSINESS','Product sales growth opportunity · MTD',206,'product','products'),
 ('sales.overall_decline.fytd','SALES','BUSINESS','Overall sales decline · FYTD',211,'organization','organizations'),
 ('sales.regional_decline.fytd','SALES','BUSINESS','Regional sales decline · FYTD',212,'region','regions'),
 ('sales.selling_godown_decline.fytd','SALES','BUSINESS','Selling-godown sales decline · FYTD',213,'selling godown','selling godowns'),
 ('sales.product_group_decline.fytd','SALES','BUSINESS','Product-group sales decline · FYTD',214,'product group','product groups'),
 ('sales.product_decline.fytd','SALES','BUSINESS','Product sales decline · FYTD',215,'product','products'),
 ('sales.product_growth.fytd','SALES','BUSINESS','Product sales growth opportunity · FYTD',216,'product','products'),
 ('sales.comparison_input_gaps','SALES','DATA_INTEGRITY','Sales comparison evidence gaps',230,'assessment day','assessment days'),
 ('sales.projection_reconciliation','SALES','DATA_INTEGRITY','Sales daily and monthly projection variance',240,'projection comparison','projection comparisons'),
 ('finance.aged_90','FINANCE','BUSINESS','Long-aged receivables',250,'bill','bills'),
 ('finance.aged_180','FINANCE','BUSINESS','Very long-aged receivables',251,'bill','bills'),
 ('finance.significant_aged_debtors','FINANCE','BUSINESS','Debtors with significant long-aged exposure',252,'identified debtor','identified debtors'),
 ('fg.zero_demand_stock','FINISHED_GOODS','BUSINESS','Active demand with explicitly recorded zero stock',260,'SKU and godown pair','SKU and godown pairs'),
 ('fg.low_demand_cover','FINISHED_GOODS','BUSINESS','Finished goods below one month of cover',261,'SKU and godown pair','SKU and godown pairs'),
 ('fg.excess_demand_cover','FINISHED_GOODS','BUSINESS','Finished goods above six months of cover',262,'SKU and godown pair','SKU and godown pairs'),
 ('fg.unobserved_demand_stock','FINISHED_GOODS','DATA_INTEGRITY','Demand positions without usable stock evidence',263,'SKU and godown pair','SKU and godown pairs')
 ) m(rule_key,area,kind,label,rank,singular,plural) JOIN visible v USING (area);
$manifest$;

CREATE FUNCTION app_private.ei_alerts_compute(p_area text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
 SET "TimeZone" TO 'Asia/Kolkata'
AS $function$
DECLARE
 result jsonb;
 allow_materials boolean := (p_area IS NULL OR p_area='MATERIALS') AND app_private.ei_has_capability('role:ei-lens-materials');
 allow_production boolean := (p_area IS NULL OR p_area='PRODUCTION') AND app_private.ei_has_capability('role:ei-lens-production');
 allow_fg boolean := (p_area IS NULL OR p_area='FINISHED_GOODS') AND app_private.ei_has_capability('role:ei-lens-finished-goods');
 allow_finance boolean := (p_area IS NULL OR p_area='FINANCE') AND app_private.ei_has_capability('role:ei-lens-finance');
 allow_sales boolean := (p_area IS NULL OR p_area='SALES') AND app_private.ei_has_capability('role:ei-lens-sales');
 prod jsonb;
 sales_review jsonb;
 sales_attribution jsonb;
 sales_anchor date;
 sales_month date;
 sales_prior_month date;
 sales_prior_end date;
 sales_fy_start date;
 sales_day_health jsonb;
 sales_refresh jsonb;
 projection_ready boolean := false;
 projection_expected_refresh timestamptz;
 forecast_month date := (date_trunc('month',current_date) +
   CASE WHEN extract(day FROM current_date)>=25 THEN interval '1 month' ELSE interval '0' END)::date;
BEGIN
 IF NOT app_private.ei_has_capability('role:ei-lens-alerts') THEN RAISE EXCEPTION 'Executive access denied' USING ERRCODE='42501'; END IF;
 IF allow_production THEN
   prod := public.ei_production_performance('exceptions',p_limit=>1);
 END IF;
 IF allow_sales THEN
   sales_review := public.ei_sales_exceptions(p_limit=>1,p_activity=>NULL);
   IF sales_review->>'anchor' IS NOT NULL THEN
     SELECT period INTO sales_attribution
     FROM jsonb_array_elements(public.ei_sales_territory(
       p_to=>(sales_review->>'anchor')::date,p_group=>'status',p_limit=>1)->'periods') period
     WHERE period->>'key'='CURRENT';
     sales_anchor := (sales_review->>'anchor')::date;
     sales_month := date_trunc('month',sales_anchor)::date;
     sales_prior_month := (sales_month-interval '1 year')::date;
     sales_prior_end := least(sales_prior_month+(sales_anchor-sales_month),
       (sales_prior_month+interval '1 month')::date-1);
     sales_fy_start := make_date(extract(year FROM sales_anchor)::integer
       - CASE WHEN extract(month FROM sales_anchor)<4 THEN 1 ELSE 0 END,4,1);
     SELECT jsonb_agg(day)
     INTO sales_day_health
     FROM (VALUES (sales_anchor),(sales_prior_end)) v(anchor)
     CROSS JOIN LATERAL jsonb_array_elements(public.ei_sales_coverage(v.anchor)->'days') day;
     sales_refresh := public.ei_sales_refresh_status();
     IF sales_refresh->>'daily_source_max_inserted_at' IS NOT NULL THEN
       projection_expected_refresh := date_trunc('day',(sales_refresh->>'daily_source_max_inserted_at')::timestamptz)
         + interval '3 hours 15 minutes';
       IF projection_expected_refresh <= (sales_refresh->>'daily_source_max_inserted_at')::timestamptz THEN
         projection_expected_refresh := projection_expected_refresh + interval '1 day';
       END IF;
       projection_ready := coalesce(sales_refresh->>'refresh_job_status'='succeeded'
         AND (sales_refresh#>>'{refresh_job,last_started_at}')::timestamptz >=
             (sales_refresh->>'daily_source_max_inserted_at')::timestamptz,false);
     END IF;
   END IF;
 END IF;
 WITH allowed AS MATERIALIZED (
 SELECT allow_materials AS materials,allow_production AS production,allow_fg AS finished_goods,
        allow_finance AS finance,allow_finance AND app_private.ei_has_capability('role:ei-debtor-kyc') AS kyc
 ), inventory AS (
 SELECT CASE WHEN count(*)=1 THEN max(report_date) END AS report_date,CASE WHEN count(*)=1 THEN max(valuation_gap_item_count) END AS valuation_gap_item_count,CASE WHEN count(*)=1 THEN max(unclassified_item_count) END AS unclassified_item_count,CASE WHEN count(*)=1 THEN max(duplicate_item_row_count) END AS duplicate_item_row_count,CASE WHEN count(*)=1 THEN max(missing_item_id_count) END AS missing_item_id_count FROM public.v_mis_inventory_tab_summary WHERE (SELECT materials FROM allowed)
 ), pipeline AS (
 SELECT CASE WHEN count(*)=1 THEN max(overdue_work_in_process_batch_count) END AS overdue_work_in_process_batch_count FROM public.v_mis_batch_pipeline WHERE (SELECT production FROM allowed)
 ), fg AS (
 SELECT count(*) AS observed_groups,count(*) FILTER(WHERE recon_status='MISSING_LOG') AS missing_log_groups,
   count(*) FILTER(WHERE exists_in_log AND exists_in_tally AND is_exact_breakdown_match IS NOT NULL) AS comparable_groups,
   count(*) FILTER(WHERE exists_in_log AND exists_in_tally AND is_exact_breakdown_match IS FALSE) AS different_breakdown_groups,
   max(transfer_date) AS evidence_date,
   max(transfer_date) FILTER(WHERE exists_in_log AND exists_in_tally AND is_exact_breakdown_match IS NOT NULL) AS comparable_evidence_date
 FROM public.v_fg_transfer_reconciliation WHERE transfer_date>=date_trunc('month',current_date)::date AND transfer_date<=current_date AND (SELECT finished_goods FROM allowed)
 ), debtor_kyc AS (
 SELECT max(report_date) AS evidence_date,
   count(DISTINCT coalesce('debtor:'||debtor_id,'ledger:'||nullif(lower(btrim(party_name)),'')))
     FILTER (WHERE group_name='Sundry Debtors' AND kyc_status<>'ACTIVE') AS findings,
   coalesce(sum(outstanding_amount_tally_value) FILTER (WHERE group_name='Sundry Debtors' AND kyc_status<>'ACTIVE'),0)
     * CASE WHEN sum(outstanding_amount_tally_value) FILTER (WHERE group_name='Sundry Debtors')<0 THEN -1 ELSE 1 END AS exposure_amount
 FROM public.v_mis_finance_outstanding_detail WHERE (SELECT finance FROM allowed)
 ), attribution AS (
 SELECT (sales_attribution#>>'{coverage_pct,absolute_sales_classified}')::numeric AS classified_pct,
        (sales_attribution#>>'{scope,absolute_sales_value}')::numeric AS absolute_sales,
        (sales_attribution#>>'{attribution,classified_absolute}')::numeric AS classified_amount,
        (sales_attribution#>>'{residual,absolute_sales_value}')::numeric AS residual,
        (SELECT count(*) FROM jsonb_object_keys(coalesce(sales_attribution->'scope_statuses','{}')) s(status)
         WHERE status <> 'CLASSIFIED') AS unresolved_partitions


 ), sales_elapsed AS MATERIALIZED (
 SELECT w.* FROM (VALUES (false,sales_month,sales_anchor),(true,sales_prior_month,sales_prior_end))
   w(is_prior,from_date,to_date) WHERE sales_anchor IS NOT NULL
 ), sales_projection AS MATERIALIZED (
 SELECT w.is_prior,x.sales_date,x.raw_row_id,x.region_id,x.godown_id,x.product_id,x.billed_amount
 FROM sales_elapsed w CROSS JOIN LATERAL public.ei_sales_product_rows(w.from_date,w.to_date) x
 ), sales_scoped_raw AS MATERIALIZED (
 SELECT t.id,t.voucher_date,
   (s.scope IS NULL OR s.scope IN ('UNCLASSIFIED','SASV_HISTORICAL_PACK','SASV_SAMPLE')) AS in_scope
 FROM sales_elapsed w JOIN public.tally_sales_vreg_snapshot t ON t.voucher_date BETWEEN w.from_date AND w.to_date
 LEFT JOIN LATERAL (
   SELECT e.scope FROM public.sales_item_scope e
   WHERE e.alias_key=public.normalize_key(t.tally_item_name) AND e.effective_from<=t.voucher_date
   ORDER BY e.effective_from DESC,e.id DESC LIMIT 1
 ) s ON true
 ), sales_source_days AS (
 SELECT t.voucher_date,count(*) raw_rows,count(*) FILTER(WHERE NOT t.in_scope) excluded,
   count(*) FILTER(WHERE t.in_scope) included,
   count(*) FILTER(WHERE t.in_scope AND (x.raw_row_id IS NULL OR x.billed_amount IS NULL)) unresolved
 FROM sales_scoped_raw t LEFT JOIN sales_projection x ON x.sales_date=t.voucher_date AND x.raw_row_id=t.id
 GROUP BY t.voucher_date
 ), sales_projected_days AS (
 SELECT sales_date,count(*) mapped_rows,count(DISTINCT raw_row_id) distinct_source_rows
 FROM sales_projection GROUP BY sales_date
 ), sales_comparison_evidence AS (
 SELECT count(*) AS days,coalesce(sum(r.excluded),0) AS scope_exclusions,
   count(*) FILTER(WHERE r.raw_rows IS NULL OR r.raw_rows=0) AS unobserved_days,
   count(*) FILTER(WHERE d->>'latest_job_status' IS DISTINCT FROM 'done'
     OR r.raw_rows IS NULL OR r.raw_rows IS DISTINCT FROM (d->>'raw_rows')::bigint
     OR r.unresolved<>0 OR r.included<>coalesce(p.mapped_rows,0)
     OR p.mapped_rows IS DISTINCT FROM p.distinct_source_rows) AS gaps,
   count(DISTINCT d->>'transaction_date') AS distinct_days
 FROM jsonb_array_elements(sales_day_health) d
 LEFT JOIN sales_source_days r ON r.voucher_date=(d->>'transaction_date')::date
 LEFT JOIN sales_projected_days p ON p.sales_date=(d->>'transaction_date')::date
 ), sales_periods AS MATERIALIZED (
 SELECT w.period,w.is_prior,w.from_date,w.to_date,w.ready,w.coverage_reason
 FROM (VALUES
  ('MTD',false,sales_month,sales_anchor,(SELECT gaps=0 AND days=distinct_days AND days=(sales_anchor-sales_month+1)+(sales_prior_end-sales_prior_month+1) FROM sales_comparison_evidence),'DAILY_MAPPING_OR_OBSERVATION_GAP'),
  ('MTD',true,sales_prior_month,sales_prior_end,(SELECT gaps=0 AND days=distinct_days AND days=(sales_anchor-sales_month+1)+(sales_prior_end-sales_prior_month+1) FROM sales_comparison_evidence),'DAILY_MAPPING_OR_OBSERVATION_GAP'),
  ('FYTD',false,sales_fy_start,sales_anchor,(SELECT gaps=0 AND days=distinct_days AND days=(sales_anchor-sales_month+1)+(sales_prior_end-sales_prior_month+1) FROM sales_comparison_evidence) AND sales_fy_start=sales_month,'CLOSED_MONTH_IMPORT_NOT_CERTIFIED'),
  ('FYTD',true,(sales_fy_start-interval '1 year')::date,sales_prior_end,(SELECT gaps=0 AND days=distinct_days AND days=(sales_anchor-sales_month+1)+(sales_prior_end-sales_prior_month+1) FROM sales_comparison_evidence) AND sales_fy_start=sales_month,'CLOSED_MONTH_IMPORT_NOT_CERTIFIED')
 ) w(period,is_prior,from_date,to_date,ready,coverage_reason)
 WHERE sales_review IS NOT NULL
 ), sales_values AS MATERIALIZED (
 SELECT w.period,w.is_prior,x.region_id,x.godown_id,x.product_id,h.group_id,x.billed_amount
 FROM sales_periods w JOIN sales_projection x USING (is_prior)

 LEFT JOIN public.v_ei_sales_product_hierarchy h ON h.product_id=x.product_id
 WHERE w.ready
 ), sales_grouped AS (
 SELECT period,CASE WHEN grouping(region_id)=0 THEN 'REGION' WHEN grouping(godown_id)=0 THEN 'SELLING_GODOWN'
   WHEN grouping(group_id)=0 THEN 'PRODUCT_GROUP' WHEN grouping(product_id)=0 THEN 'PRODUCT' ELSE 'OVERALL' END AS grain,
   coalesce(region_id::bigint,godown_id::bigint,group_id::bigint,product_id) AS entity_id,
   CASE WHEN count(*) FILTER(WHERE NOT is_prior AND billed_amount IS NULL)=0
      THEN sum(billed_amount) FILTER(WHERE NOT is_prior) END AS current_value,
   CASE WHEN count(*) FILTER(WHERE is_prior AND billed_amount IS NULL)=0
      THEN sum(billed_amount) FILTER(WHERE is_prior) END AS previous_value
 FROM sales_values
 GROUP BY period,GROUPING SETS ((),(region_id),(godown_id),(group_id),(product_id))
 ), sales_rules(grain,rule,rule_label,direction,percentage,floor,presentation_rank) AS (VALUES
   ('OVERALL','overall_decline','Overall sales decline',-1,10,100000,201),
   ('REGION','regional_decline','Regional sales decline',-1,10,50000,202),
   ('SELLING_GODOWN','selling_godown_decline','Selling-godown sales decline',-1,15,25000,203),
   ('PRODUCT_GROUP','product_group_decline','Product-group sales decline',-1,15,25000,204),
   ('PRODUCT','product_decline','Product sales decline',-1,20,10000,205),
   ('PRODUCT','product_growth','Product sales growth opportunity',1,20,10000,206)
 ), sales_comparison AS (
 SELECT w.period,w.from_date,w.to_date,p.from_date prior_from,p.to_date prior_to,w.ready,w.coverage_reason,r.*,
        m.qualified,m.findings,
        m.current_value,m.previous_value,m.impact,
        coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY abs(t.absolute_change) DESC,t.entity_id)
          FROM (
            SELECT g.entity_id,g.current_value,g.previous_value,g.current_value-g.previous_value AS absolute_change,
                   round(100*(g.current_value-g.previous_value)/nullif(g.previous_value,0),4) AS percentage_change
            FROM sales_grouped g WHERE g.period=w.period AND g.grain=r.grain AND g.entity_id IS NOT NULL
              AND g.previous_value>0 AND r.direction*(g.current_value-g.previous_value)>=r.floor
              AND 100*r.direction*(g.current_value-g.previous_value)>=r.percentage*g.previous_value
            ORDER BY abs(g.current_value-g.previous_value) DESC,g.entity_id LIMIT 5
          ) t),'[]'::jsonb) AS affected_entities
 FROM sales_periods w JOIN sales_periods p ON p.period=w.period AND p.is_prior
 CROSS JOIN sales_rules r
 CROSS JOIN LATERAL (
   SELECT count(*) AS qualified,
     count(*) FILTER (WHERE r.direction*(g.current_value-g.previous_value)>=r.floor
       AND 100*r.direction*(g.current_value-g.previous_value)>=r.percentage*g.previous_value) AS findings,
     max(g.current_value) FILTER(WHERE r.grain='OVERALL') AS current_value,
     max(g.previous_value) FILTER(WHERE r.grain='OVERALL') AS previous_value,
     sum(g.current_value-g.previous_value) FILTER (WHERE r.direction*(g.current_value-g.previous_value)>=r.floor
       AND 100*r.direction*(g.current_value-g.previous_value)>=r.percentage*g.previous_value) AS impact
   FROM sales_grouped g
   WHERE g.period=w.period AND g.grain=r.grain AND (r.grain='OVERALL' OR g.entity_id IS NOT NULL)
     AND g.previous_value>0 AND g.current_value IS NOT NULL
 ) m
 WHERE NOT w.is_prior

 ), ageing_bills AS MATERIALIZED (
 SELECT (b.bill).debtor_id AS debtor_id,b.age,b.company_polarity*(b.bill).outstanding_amount_tally_value AS amount
 FROM (SELECT evidence_date FROM debtor_kyc WHERE evidence_date IS NOT NULL AND (SELECT finance FROM allowed)) s
 CROSS JOIN LATERAL app_private.ei_debtor_ageing_bills(s.evidence_date,ARRAY[90,180],
   NULL,NULL,'receivables','',NULL,NULL,NULL,NULL,NULL,NULL,'all',NULL) b
 WHERE b.selected AND (b.bill).group_name='Sundry Debtors'
 ), ageing_by_debtor AS (
 SELECT debtor_id,sum(amount) AS exposure,count(*) AS bill_count
 FROM ageing_bills WHERE age>90 AND debtor_id IS NOT NULL
 GROUP BY debtor_id HAVING sum(amount)>=50000
 ), finance_band AS (
 SELECT v.key,v.minimum_days,count(b.age) AS bill_count,sum(b.amount) AS exposure,
   count(DISTINCT b.debtor_id) AS identified_debtors,
   count(b.age) FILTER(WHERE b.debtor_id IS NULL) AS unidentified_bills,
   count(b.age) FILTER(WHERE b.amount<0) AS credit_bills,
   sum(b.amount) FILTER(WHERE b.amount<0) AS aged_credit_amount
 FROM (VALUES ('finance.aged_90',90),('finance.aged_180',180)) v(key,minimum_days)
 LEFT JOIN ageing_bills b ON b.age>v.minimum_days GROUP BY 1,2
 ), finance_population AS (
 SELECT count(*) AS observed,count(*) FILTER(WHERE age>=0) AS dated,
   count(*) FILTER(WHERE age IS NULL OR age<0) AS unusable_dates
 FROM ageing_bills

 ), fg_demand AS MATERIALIZED (
 SELECT f.sku_id,k.product_id,g.id AS godown_id,upper(g.code) AS godown_code,
    sum(f.y_hat) AS monthly_packs
 FROM public.sku_forecast_monthly_base f JOIN public.product_skus k ON k.id=f.sku_id
 JOIN public.godowns g ON g.id=f.godown_id AND g.region_id=f.region_id
 WHERE (SELECT finished_goods FROM allowed) AND k.is_active IS TRUE AND k.is_sample IS NOT TRUE
   AND f.month_start=forecast_month
   AND ((upper(g.code) IN ('HO_IK','KKD') AND k.price_list_ik IS TRUE)
       OR (upper(g.code)='HO_OK' AND k.price_list_ok IS TRUE))
 GROUP BY 1,2,3,4 HAVING count(f.y_hat)=count(*) AND min(f.y_hat)>=0 AND sum(f.y_hat)>0
 ), fg_position AS MATERIALIZED (
 SELECT x.sku_id,x.godown_id,sum(x.qty_units) AS stock_packs,max(x.as_of_date) AS evidence_date
 FROM public.v_sku_stock_current x JOIN fg_demand d USING (sku_id,godown_id)
 GROUP BY x.sku_id,x.godown_id HAVING count(*)=1 AND min(x.qty_units)>=0
 ), fg_eligible AS MATERIALIZED (
 SELECT d.*,s.stock_packs,s.evidence_date,round(s.stock_packs/d.monthly_packs,3) AS months_of_cover
 FROM fg_demand d LEFT JOIN fg_position s USING (sku_id,godown_id)
 ), fg_godown_population AS (
 SELECT godown_code,count(*) AS forecast_positions,count(stock_packs) AS stock_positions,
   count(*) FILTER(WHERE stock_packs IS NULL) AS unobserved_positions,
   count(*) FILTER(WHERE stock_packs=0) AS explicit_zero_positions,
   count(*) FILTER(WHERE stock_packs>0 AND months_of_cover<1) AS low_positions,
   count(*) FILTER(WHERE months_of_cover>6) AS excess_positions
 FROM fg_eligible GROUP BY godown_code
 ), fg_population AS (
 SELECT count(*) AS demand_positions,count(stock_packs) AS assessed_positions,max(evidence_date) AS evidence_date,
   count(*) FILTER (WHERE stock_packs=0) AS zero_positions,
   count(*) FILTER (WHERE stock_packs>0 AND months_of_cover<1) AS low_positions,
   count(*) FILTER (WHERE months_of_cover>6) AS high_positions
 FROM fg_eligible

 ), new_checks(key,label,evidence_date,findings,kind,area,rank,singular,plural,summary,details) AS (
 SELECT 'sales.'||rule||'.'||lower(period),rule_label||' · '||period,to_date,
   CASE WHEN ready AND qualified>0 THEN findings END,
   'BUSINESS','SALES',presentation_rank+CASE WHEN period='FYTD' THEN 10 ELSE 0 END,
   CASE grain WHEN 'OVERALL' THEN 'organization' WHEN 'REGION' THEN 'region' WHEN 'SELLING_GODOWN' THEN 'selling godown'
     WHEN 'PRODUCT_GROUP' THEN 'product group' ELSE 'product' END,
   CASE grain WHEN 'OVERALL' THEN 'organizations' WHEN 'REGION' THEN 'regions' WHEN 'SELLING_GODOWN' THEN 'selling godowns'
     WHEN 'PRODUCT_GROUP' THEN 'product groups' ELSE 'products' END,
   'Net billed sales value against the equivalent elapsed period last year.',
   jsonb_build_object('condition',CASE WHEN direction=1 THEN 'OPPORTUNITY' ELSE 'ADVERSE' END,
     'scope',jsonb_build_object('assessment_basis','MATCHED_ELAPSED_PRIOR_YEAR_NET_BILLED_INR','assessment_date',current_date,
       'period',period,'period_start',from_date,'period_end',to_date,'comparison_start',prior_from,'comparison_end',prior_to,
       'entity_scope',grain,'source_evidence_date',sales_anchor,'completeness',CASE WHEN NOT ready THEN coverage_reason
          WHEN qualified=0 THEN 'NO_POSITIVE_COMPARABLE_BASELINE' ELSE 'RECONCILED_OBSERVED_SCOPE' END),
     'comparison',jsonb_build_object('current_value',current_value,'previous_value',previous_value,
       'absolute_change',current_value-previous_value,
       'percentage_change',round(100*(current_value-previous_value)/nullif(previous_value,0),4),
       'threshold_percentage',percentage,'threshold_absolute',floor,'currency','INR'),
     'denominator',CASE WHEN ready AND qualified>0 THEN qualified END,
     'affected_entities',affected_entities,
     'metrics',jsonb_build_object('signed_impact_inr',impact,'additivity','NON_ADDITIVE_ACROSS_GRAINS_AND_PERIODS'))
 FROM sales_comparison
 UNION ALL SELECT 'sales.comparison_input_gaps','Sales comparison evidence gaps',sales_anchor,
   CASE WHEN sales_anchor IS NOT NULL AND e.days>0 THEN e.gaps END,
   'DATA_INTEGRITY','SALES',230,'assessment day','assessment days',
   'Matched MTD days with incomplete or unreconciled Sales mapping, source observations or load status.',
   jsonb_build_object('denominator',nullif(e.days,0),'metrics',jsonb_build_object(
     'approved_scope_exclusion_rows',e.scope_exclusions,'unobserved_days',e.unobserved_days),'scope',jsonb_build_object(
     'assessment_basis','SALES_DATA_HEALTH_MTD_AND_PRIOR_YEAR','assessment_date',current_date,'period_start',sales_month,
     'period_end',sales_anchor,'comparison_start',sales_prior_month,'comparison_end',sales_prior_end,'source_evidence_date',sales_anchor))
 FROM sales_comparison_evidence e WHERE sales_review IS NOT NULL
 UNION ALL SELECT 'sales.projection_reconciliation','Sales daily and monthly projection variance',
   (sales_refresh->>'daily_last_date_in_month')::date,
   CASE WHEN projection_ready AND sales_refresh->>'amount_difference' IS NOT NULL THEN
     CASE WHEN (sales_refresh->>'amount_difference')::numeric=0 THEN 0 ELSE 1 END END,
   'DATA_INTEGRITY','SALES',240,'projection comparison','projection comparisons',
   'Amount reconciliation after the monthly projection has run against the latest observed daily load.',
   jsonb_build_object('metrics',(sales_refresh-'refresh_job')||jsonb_build_object('expected_refresh_at',projection_expected_refresh,
       'last_refresh_started_at',sales_refresh#>>'{refresh_job,last_started_at}',
       'last_refresh_finished_at',sales_refresh#>>'{refresh_job,last_finished_at}'),'scope',jsonb_build_object(
     'assessment_basis','SALES_DATA_HEALTH_DAILY_VERSUS_MONTHLY','assessment_date',current_date,
     'period_start',(sales_refresh->>'monthly_latest_month')::date,
     'period_end',(sales_refresh->>'daily_last_date_in_month')::date,
     'source_evidence_date',(sales_refresh->>'daily_last_date_in_month')::date,
     'completeness',CASE WHEN projection_ready THEN 'OBSERVED_POST_REFRESH_COMPARISON'
       WHEN projection_expected_refresh>statement_timestamp() THEN 'AWAITING_SCHEDULED_REFRESH'
       ELSE 'POST_SOURCE_REFRESH_UNVERIFIED' END))
 WHERE sales_review IS NOT NULL
 UNION ALL SELECT b.key,CASE b.minimum_days WHEN 90 THEN 'Long-aged receivables' ELSE 'Very long-aged receivables' END,
   d.evidence_date,CASE WHEN f.dated>0 THEN CASE WHEN b.exposure>0 THEN b.bill_count ELSE 0 END END,
   'BUSINESS','FINANCE',CASE b.minimum_days WHEN 90 THEN 250 ELSE 251 END,'bill','bills',
   'Signed receivable exposure measured from recorded bill dates.',
   jsonb_build_object('exposure_amount',CASE WHEN f.dated>0 THEN coalesce(b.exposure,0) END,
     'exposure_basis',jsonb_build_object('currency','INR','basis','COMPANY_POLARITY_NET_OF_IN_BAND_CREDITS'),
     'metrics',jsonb_build_object('minimum_days_exclusive',b.minimum_days,'identified_debtors',b.identified_debtors,
       'bills_in_band',b.bill_count,'bills_with_unidentified_debtor',b.unidentified_bills,'credit_bills',b.credit_bills,
       'credit_amount_inr',b.aged_credit_amount,'unusable_bill_dates',f.unusable_dates,
       'additivity','OVERLAPPING_AGE_BANDS_AND_DEBTOR_EXPOSURE'),
     'scope',jsonb_build_object('assessment_basis','LATEST_SNAPSHOT_BILL_DATE','assessment_date',current_date,
       'source_evidence_date',d.evidence_date,'entity_scope','SUNDRY_DEBTORS',
       'completeness',CASE WHEN f.dated=0 THEN 'NO_VALID_DATED_BILLS' WHEN f.unusable_dates>0 THEN 'PARTIAL_DATED_SCOPE'
         ELSE 'OBSERVED_SNAPSHOT' END))
 FROM finance_band b CROSS JOIN finance_population f CROSS JOIN debtor_kyc d WHERE (SELECT finance FROM allowed)
 UNION ALL SELECT 'finance.significant_aged_debtors','Debtors with significant long-aged exposure',d.evidence_date,
   CASE WHEN f.dated>0 AND EXISTS(SELECT FROM ageing_bills WHERE debtor_id IS NOT NULL AND age>=0)
     THEN (SELECT count(*) FROM ageing_by_debtor) END,
   'BUSINESS','FINANCE',252,'identified debtor','identified debtors',
   'Identified debtors with at least INR 50,000 net receivable exposure aged above 90 days by bill date.',
   jsonb_build_object('exposure_amount',CASE WHEN f.dated>0 AND EXISTS(SELECT FROM ageing_bills WHERE debtor_id IS NOT NULL AND age>=0)
     THEN (SELECT coalesce(sum(exposure),0) FROM ageing_by_debtor) END,
     'exposure_basis',jsonb_build_object('currency','INR','basis','COMPANY_POLARITY_NET_OF_IN_BAND_CREDITS'),
     'metrics',jsonb_build_object('minimum_exposure_inr',50000,'minimum_days_exclusive',90,
       'bill_count',(SELECT sum(bill_count) FROM ageing_by_debtor),'additivity','SUBSET_OF_LONG_AGED_EXPOSURE'),
     'affected_entities',coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.exposure DESC,t.debtor_id)
        FROM (SELECT * FROM ageing_by_debtor ORDER BY exposure DESC,debtor_id LIMIT 5) t),'[]'::jsonb),
     'scope',jsonb_build_object('assessment_basis','LATEST_SNAPSHOT_BILL_DATE','assessment_date',current_date,
       'source_evidence_date',d.evidence_date,'entity_scope','IDENTIFIED_SUNDRY_DEBTORS'))
 FROM finance_population f CROSS JOIN debtor_kyc d WHERE (SELECT finance FROM allowed)
 UNION ALL SELECT 'fg.'||v.rule,v.label,p.evidence_date,
   CASE WHEN v.rule='unobserved_demand_stock' AND p.demand_positions>0 THEN p.demand_positions-p.assessed_positions
        WHEN v.rule='zero_demand_stock' AND (p.zero_positions>0 OR (p.assessed_positions>0 AND p.assessed_positions=p.demand_positions)) THEN p.zero_positions
        WHEN v.rule='low_demand_cover' AND p.assessed_positions>0 THEN p.low_positions
        WHEN v.rule='excess_demand_cover' AND p.assessed_positions>0 THEN p.high_positions END,
   v.kind,'FINISHED_GOODS',v.rank,'SKU and godown pair','SKU and godown pairs',v.summary,
   jsonb_build_object('denominator',CASE WHEN v.kind='DATA_INTEGRITY' THEN nullif(p.demand_positions,0)
     WHEN v.rule='zero_demand_stock' THEN CASE WHEN p.zero_positions>0 OR p.assessed_positions=p.demand_positions THEN nullif(p.assessed_positions,0) END
     ELSE nullif(p.assessed_positions,0) END,
     'metrics',jsonb_build_object('positive_forecast_positions',p.demand_positions,'observed_stock_positions',p.assessed_positions,
       'forecast_month',forecast_month,'godowns',(SELECT jsonb_agg(to_jsonb(s) ORDER BY godown_code) FROM fg_godown_population s)),
     'scope',jsonb_build_object('assessment_basis','GODOWN_STOCK_PACKS_DIVIDED_BY_MONTHLY_FORECAST_PACKS',
       'assessment_date',current_date,'entity_scope','HO_IK_KKD_HO_OK','source_evidence_date',p.evidence_date,
       'completeness',CASE WHEN p.assessed_positions=0 THEN 'NO_MATCHED_STOCK_EVIDENCE'
         WHEN p.assessed_positions<p.demand_positions THEN 'PARTIAL_MATCHED_STOCK_EVIDENCE'
         ELSE 'OBSERVED_MATCHED_STOCK_EVIDENCE' END))
 FROM fg_population p CROSS JOIN (VALUES
   ('zero_demand_stock','Active demand with explicitly recorded zero stock','BUSINESS',260,
     'Positive forecast and explicit zero stock for a listed selling SKU and godown.'),
   ('low_demand_cover','Finished goods below one month of cover','BUSINESS',261,
     'Explicit positive stock below one month of positive forecast at the selling godown.'),
   ('excess_demand_cover','Finished goods above six months of cover','BUSINESS',262,
     'Explicit stock above six months of positive forecast at the selling godown.'),
   ('unobserved_demand_stock','Demand positions without usable stock evidence','DATA_INTEGRITY',263,
     'Positive forecast positions without one valid explicit stock observation at that godown.')
 ) v(rule,label,kind,rank,summary) WHERE (SELECT finished_goods FROM allowed)
 ), additions AS (
 SELECT coalesce(jsonb_agg(jsonb_build_object(
   'key',key,'label',label,'title',label,'evidence_date',evidence_date,'findings',findings,
   'state',CASE WHEN findings IS NULL THEN 'UNAVAILABLE' WHEN findings>0 THEN 'REVIEW' ELSE 'CLEAR' END,
   'severity','REVIEW_ONLY','kind',kind,'area',area,'rank',rank,'summary',summary,
   'next_step',CASE area WHEN 'SALES' THEN 'Review the matching Sales evidence and scope.'
     WHEN 'FINANCE' THEN 'Review the matching bill-date ageing population in Finance.'
     ELSE 'Review stock evidence for the affected selling godown.' END,
   'unit',jsonb_build_object('singular',singular,'plural',plural))||details ORDER BY key),'[]'::jsonb) AS rows,
   count(*) AS expected,count(findings) AS assessed,count(*) FILTER(WHERE findings IS NULL) AS unavailable
 FROM new_checks

 ), alerts AS (
 SELECT v.key,v.label,i.report_date AS evidence_date,v.findings FROM inventory i CROSS JOIN LATERAL (VALUES
 ('inventory.valuation_gap','Inventory valuation gaps',i.valuation_gap_item_count),
 ('inventory.unclassified','Unclassified inventory',i.unclassified_item_count),
 ('inventory.duplicate_identity','Duplicate inventory identities',i.duplicate_item_row_count),
 ('inventory.missing_identity','Missing inventory identities',i.missing_item_id_count)) v(key,label,findings) WHERE (SELECT materials FROM allowed)
 UNION ALL SELECT 'production.overdue_wip','Overdue work in process',current_date,overdue_work_in_process_batch_count FROM pipeline WHERE (SELECT production FROM allowed)
 UNION ALL SELECT 'fg.missing_log','FG transfer groups missing production log',evidence_date,CASE WHEN observed_groups>0 THEN missing_log_groups END FROM fg WHERE (SELECT finished_goods FROM allowed)
 UNION ALL SELECT 'fg.transfer_breakdown_mismatch','FG transfer groups with different pack breakdowns',
   evidence_date,CASE WHEN comparable_groups>0 THEN different_breakdown_groups END FROM fg WHERE (SELECT finished_goods FROM allowed)
 UNION ALL SELECT 'finance.debtor_kyc_incomplete','Outstanding debtors without active KYC',evidence_date,
   CASE WHEN evidence_date IS NOT NULL THEN findings END FROM debtor_kyc WHERE (SELECT finance FROM allowed)
 UNION ALL SELECT 'production.evidence_gaps','Production records requiring evidence review',
   (prod->>'as_of_date')::date,
   CASE WHEN (prod->>'observed_receipt_groups')::bigint+(prod->>'observed_sku_rows')::bigint>0
     THEN (prod->>'total_rows')::bigint END
 WHERE prod IS NOT NULL
 UNION ALL SELECT 'sales.net_returns','SKUs with net recorded returns',
   (sales_review->>'anchor')::date,
   CASE WHEN sales_review->>'anchor' IS NOT NULL THEN coalesce((sales_review#>>'{activity_counts,NET_RETURNS}')::bigint,0) END
 WHERE sales_review IS NOT NULL
 UNION ALL SELECT 'sales.missing_measures','SKUs with missing recorded sales measures',
   (sales_review->>'anchor')::date,
   CASE WHEN sales_review->>'anchor' IS NOT NULL
     AND jsonb_typeof(sales_review->'activity_counts')='object'
     THEN coalesce((sales_review#>>'{activity_counts,MISSING_MEASURES}')::bigint,0) END
 WHERE sales_review IS NOT NULL
 UNION ALL SELECT 'sales.attribution_gaps','Sales attribution and classification gaps',
   (sales_attribution->>'to')::date,
   CASE WHEN classified_pct BETWEEN 0 AND 100 AND absolute_sales>0 AND residual=0
             AND (classified_pct=100 OR unresolved_partitions>0)
     THEN CASE WHEN classified_pct=100 THEN 0 ELSE unresolved_partitions END END
 FROM attribution WHERE sales_review IS NOT NULL
 ), presentation(key,kind,area,rank,singular,plural,basis,summary,implication,next_step) AS (VALUES
   ('production.overdue_wip', 'BUSINESS', 'PRODUCTION', 10, 'WIP batch', 'WIP batches', 'CANONICAL_WIP_DUE_DATE', 'WIP batches with a known due date before the assessment date.', 'Open batches have passed their recorded due date.', 'Review the affected batches in Pipeline.'),
   ('sales.net_returns', 'BUSINESS', 'SALES', 20, 'SKU', 'SKUs', 'RECORDED_NET_PACKAGE_COUNTS', 'SKUs with negative net recorded billed package movement.', 'Returns exceeded billed package movement in the observed period.', 'Review recorded movement in Sales Exceptions.'),
   ('production.evidence_gaps', 'DATA_INTEGRITY', 'PRODUCTION', 30, 'finding', 'findings', 'OBSERVED_PRODUCTION_RECORDS', 'Receipt groups and SKU event rows flagged by Production Exceptions.', 'Gaps limit reconciliation of the observed production records.', 'Review the individual exceptions and their evidence states.'),
   ('fg.missing_log', 'DATA_INTEGRITY', 'FINISHED_GOODS', 40, 'transfer group', 'transfer groups', 'OBSERVED_FG_TRANSFER_GROUPS', 'Observed transfer groups flagged as missing a production log.', 'Transfer evidence is incomplete for the affected groups.', 'Review the affected source records with Finished Goods.'),
   ('fg.transfer_breakdown_mismatch', 'DATA_INTEGRITY', 'FINISHED_GOODS', 50, 'transfer group', 'transfer groups', 'COMPARABLE_FG_TRANSFER_GROUPS', 'Comparable transfer groups whose production and Tally pack breakdowns differ.', 'Pack composition differs across the two sources.', 'Reconcile pack breakdowns with Finished Goods.'),
   ('inventory.valuation_gap', 'DATA_INTEGRITY', 'MATERIALS', 60, 'inventory item', 'inventory items', 'CURRENT_INVENTORY_REPORT', 'Inventory items with a missing quantity or a missing or invalid applicable rate.', 'Reported inventory value has incomplete valuation evidence.', 'Review valuation evidence in Materials Exceptions.'),
   ('inventory.unclassified', 'DATA_INTEGRITY', 'MATERIALS', 70, 'inventory item', 'inventory items', 'CURRENT_INVENTORY_REPORT', 'Inventory items outside the canonical material classifications.', 'Category totals lack classification for these items.', 'Review material classification in Materials Exceptions.'),
   ('inventory.duplicate_identity', 'DATA_INTEGRITY', 'MATERIALS', 80, 'report row', 'report rows', 'CURRENT_INVENTORY_REPORT', 'Extra report rows sharing an inventory identity.', 'Duplicate report identities complicate item-level reconciliation.', 'Review duplicate identities in Materials Exceptions.'),
   ('inventory.missing_identity', 'DATA_INTEGRITY', 'MATERIALS', 90, 'report row', 'report rows', 'CURRENT_INVENTORY_REPORT', 'Inventory report rows without an inventory identity.', 'These rows cannot be reliably linked to canonical items.', 'Review missing identities in Materials Exceptions.'),
   ('finance.debtor_kyc_incomplete', 'DATA_INTEGRITY', 'FINANCE', 100, 'debtor', 'debtors', 'LATEST_FINANCE_OUTSTANDING_SNAPSHOT', 'Distinct outstanding debtor identities or normalized ledger names without active KYC.', 'Debtor classification is incomplete for the associated outstanding balances.', 'Review Finance KYC if authorized.'),
   ('sales.missing_measures', 'DATA_INTEGRITY', 'SALES', 110, 'SKU', 'SKUs', 'RECORDED_SALES_MEASURES', 'SKUs whose canonical Sales exception state is Missing Measures.', 'Recorded package or billed value fields are incomplete.', 'Review Missing Measures in Sales Exceptions.'),
   ('sales.attribution_gaps', 'DATA_INTEGRITY', 'SALES', 120, 'status partition', 'status partitions', 'SALES_CURRENT_CLASSIFICATION_COVERAGE', 'Unresolved attribution status partitions where classified absolute sales coverage is below 100%.', 'Part of the observed absolute Sales value lacks current classification.', 'Review customer attribution and classification in Sales Exceptions.')
 )
 SELECT jsonb_build_object('catalogue','EXECUTIVE_REVIEW','coverage','PARTIAL_CATALOGUE','generated_at',statement_timestamp(),
   'partial_reason','CATALOGUE_EXPANSION_IN_PROGRESS',
   'expected_checks',count(*)+(SELECT expected FROM additions),
   'checks_assessed',count(findings)+(SELECT assessed FROM additions),
   'unavailable_checks',count(*) FILTER(WHERE findings IS NULL)+(SELECT unavailable FROM additions),
   'rows',coalesce(jsonb_agg(to_jsonb(alerts) || jsonb_build_object(
     'kind',p.kind,'area',p.area,'rank',p.rank,'title',label,
     'unit',jsonb_build_object('singular',p.singular,'plural',p.plural),
     'summary',p.summary,'implication',p.implication,'next_step',p.next_step,
     'scope',jsonb_build_object('assessment_basis',p.basis,'assessment_date',current_date,
       'entity_scope','VISIBLE_LENS_POPULATION',
       'period_start',CASE WHEN alerts.key LIKE 'fg.%' THEN date_trunc('month',current_date)::date
         WHEN alerts.key='production.evidence_gaps' THEN (prod->>'period_from')::date
         WHEN alerts.key='sales.attribution_gaps' THEN (sales_attribution->>'from')::date
         WHEN alerts.key LIKE 'sales.%' THEN (sales_review->>'start_date')::date END,
       'period_end',CASE WHEN alerts.key LIKE 'fg.%' THEN current_date
         WHEN alerts.key='production.evidence_gaps' OR alerts.key LIKE 'sales.%' THEN evidence_date END,
       'source_evidence_date',CASE WHEN alerts.key='fg.transfer_breakdown_mismatch' THEN (SELECT comparable_evidence_date FROM fg)
         WHEN alerts.key='sales.attribution_gaps' THEN NULL::date
         WHEN alerts.key IN ('finance.debtor_kyc_incomplete','fg.missing_log') OR alerts.key LIKE 'sales.%' THEN evidence_date END,
       'evidence_date_basis',CASE WHEN alerts.key LIKE 'inventory.%' OR alerts.key='production.overdue_wip' THEN 'ASSESSMENT_DATE'
         WHEN alerts.key IN ('production.evidence_gaps','sales.attribution_gaps') THEN 'PERIOD_CUTOFF'
         WHEN alerts.key='finance.debtor_kyc_incomplete' THEN 'SNAPSHOT_DATE' ELSE 'LAST_OBSERVED_DATE' END,
       'completeness',CASE WHEN findings IS NULL THEN 'UNAVAILABLE'
         WHEN alerts.key='sales.attribution_gaps' THEN 'OBSERVED_NOT_CERTIFIED'
         WHEN alerts.key LIKE 'sales.%' THEN sales_review->>'import_completeness'
         WHEN alerts.key='production.evidence_gaps' THEN prod->>'coverage' END))||jsonb_build_object('state',CASE WHEN findings IS NULL THEN 'UNAVAILABLE' WHEN findings>0 THEN 'REVIEW' ELSE 'CLEAR' END,'severity','REVIEW_ONLY') || CASE WHEN alerts.key='finance.debtor_kyc_incomplete' THEN jsonb_build_object(
   'exposure_basis',jsonb_build_object('currency','INR','basis','SIGNED_OUTSTANDING_LINES_NORMALIZED_BY_DEBTOR_GROUP_POLARITY'),
   'exposure_amount',(SELECT CASE WHEN evidence_date IS NOT NULL THEN exposure_amount END FROM debtor_kyc),
   'deep_link',CASE WHEN (SELECT kyc FROM allowed) THEN jsonb_build_object('lens','finance','panel','debtor-kyc','partition','unclassified') END) WHEN alerts.key='production.evidence_gaps' THEN jsonb_build_object(
   'evidence_basis','OBSERVED_PRODUCTION_RECORDS',
   'findings_note','Legacy count combines flagged receipt groups and SKU event rows. It is not a count of distinct batches.',
   'metrics',jsonb_build_object('observed_receipt_groups',(prod->>'observed_receipt_groups')::bigint,
     'observed_sku_rows',(prod->>'observed_sku_rows')::bigint),
   'deep_link',jsonb_build_object('lens','production','panel','exceptions'))
 WHEN alerts.key='sales.net_returns' THEN jsonb_build_object(
   'evidence_basis','RECORDED_NET_PACKAGE_COUNTS',
   'deep_link',CASE WHEN evidence_date IS NOT NULL THEN jsonb_build_object('lens','sales','panel','exceptions','activity','NET_RETURNS') END)
 WHEN alerts.key LIKE 'inventory.%' THEN jsonb_build_object(
   'deep_link',jsonb_build_object('lens','inventory','panel','exceptions'))
 WHEN alerts.key='production.overdue_wip' THEN jsonb_build_object(
   'deep_link',jsonb_build_object('lens','production','panel','pipeline'))
 WHEN alerts.key='sales.attribution_gaps' THEN jsonb_build_object(
   'findings_note','Counts distinct status partitions. Amounts describe absolute recorded Sales and may relate to the same evidence as other checks.',
   'metrics',(SELECT jsonb_build_object('classified_pct',classified_pct,'classified_absolute_sales',classified_amount,
     'absolute_sales',absolute_sales,'absolute_sales_residual',residual,'currency','INR') FROM attribution),
   'deep_link',CASE WHEN findings IS NOT NULL THEN
      jsonb_build_object('lens','sales','panel','exceptions','filters',jsonb_build_object('review','attribution')) END)
 WHEN alerts.key='sales.missing_measures' THEN jsonb_build_object(
   'deep_link',CASE WHEN evidence_date IS NOT NULL THEN jsonb_build_object('lens','sales','panel','exceptions','activity','MISSING_MEASURES') END)
 WHEN alerts.key LIKE 'fg.%' THEN jsonb_build_object('denominator',CASE WHEN findings IS NOT NULL THEN
   CASE WHEN alerts.key='fg.missing_log' THEN (SELECT observed_groups FROM fg) ELSE (SELECT comparable_groups FROM fg) END END,
   'navigation_status','UNAVAILABLE')
 ELSE '{}'::jsonb END
 ORDER BY alerts.key),'[]'::jsonb)||(SELECT rows FROM additions)) INTO result FROM alerts JOIN presentation p ON p.key=alerts.key;
 RETURN result;
END $function$;


REVOKE ALL ON FUNCTION app_private.ei_alerts_compute(text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION app_private.ei_alerts_compute(text) TO authenticated;
REVOKE ALL ON FUNCTION app_private.ei_alerts_manifest() FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION app_private.ei_alerts_manifest() TO authenticated;

CREATE FUNCTION app_private.ei_alerts_scope(p_area text)
RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO pg_catalog
AS $scope$
 SELECT CASE WHEN auth.uid() IS NOT NULL
   AND app_private.ei_has_capability('role:ei-lens-alerts')
   AND p_area IN ('FINANCE','FINISHED_GOODS','MATERIALS','PRODUCTION','SALES')
   AND app_private.ei_has_capability('role:ei-lens-'||replace(lower(p_area),'_','-'))
 THEN concat('v1:',public.app_is_external_reviewer()::text,':',
   encode(sha256(convert_to(public.app_get_my_permissions()::text,'UTF8')),'hex')) END;
$scope$;
REVOKE ALL ON FUNCTION app_private.ei_alerts_scope(text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION app_private.ei_alerts_scope(text) TO authenticated;

CREATE TABLE app_private.ei_alerts_status (
 actor uuid REFERENCES auth.users(id) ON DELETE CASCADE,
 area text CHECK (area IN ('FINANCE','FINISHED_GOODS','MATERIALS','PRODUCTION','SALES')),
 scope_token text NOT NULL,
 last_slot timestamptz NOT NULL,
 last_attempt_at timestamptz NOT NULL,
 last_status text NOT NULL CHECK (last_status IN ('SUCCEEDED','FAILED')),
 computed_at timestamptz,
 published_at timestamptz,
 valid_until timestamptz,
 evidence_dates jsonb NOT NULL DEFAULT '{}'::jsonb,
 PRIMARY KEY (actor,area)
);
CREATE TABLE app_private.ei_alerts_verified (
 actor uuid NOT NULL,
 area text NOT NULL,
 rows jsonb NOT NULL CHECK (jsonb_typeof(rows)='array' AND octet_length(rows::text)<=65536),
 PRIMARY KEY (actor,area),
 FOREIGN KEY (actor,area) REFERENCES app_private.ei_alerts_status(actor,area) ON DELETE CASCADE
);
ALTER TABLE app_private.ei_alerts_status ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_private.ei_alerts_verified ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_private.ei_alerts_status,app_private.ei_alerts_verified FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON app_private.ei_alerts_status,app_private.ei_alerts_verified TO authenticated;

CREATE POLICY ei_alerts_read_status ON app_private.ei_alerts_status FOR SELECT TO authenticated
 USING (actor=(SELECT auth.uid()) AND scope_token=app_private.ei_alerts_scope(area));
CREATE POLICY ei_alerts_read_verified ON app_private.ei_alerts_verified FOR SELECT TO authenticated
 USING (actor=(SELECT auth.uid()) AND EXISTS (
   SELECT FROM app_private.ei_alerts_status s
   WHERE s.actor=ei_alerts_verified.actor AND s.area=ei_alerts_verified.area
     AND s.last_status='SUCCEEDED' AND s.valid_until>statement_timestamp()
 ));

-- Trusted reporting caller only. The assessment itself runs with the subject's
-- authenticated role, including the same source permissions and RLS as before.
CREATE FUNCTION app_private.ei_alerts_refresh(
 p_actor uuid,p_area text,p_slot timestamptz,p_valid_until timestamptz
) RETURNS text
LANGUAGE plpgsql SECURITY INVOKER SET search_path TO pg_catalog,pg_temp
AS $refresh$
DECLARE
 prior app_private.ei_alerts_status%ROWTYPE;
 prior_claims text := current_setting('request.jwt.claims',true);
 prior_sub text := current_setting('request.jwt.claim.sub',true);
 prior_role_claim text := current_setting('request.jwt.claim.role',true);
 v_scope text;
 v_rows jsonb;
 v_dates jsonb;
 v_keys text[];
 v_expected text[];
 v_started timestamptz := clock_timestamp();
 v_computed timestamptz;
 v_valid_until timestamptz;
BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' THEN
   RAISE EXCEPTION 'Reporting publisher denied' USING ERRCODE='42501';
 END IF;
 IF p_actor IS NULL OR p_area IS NULL OR p_area NOT IN ('FINANCE','FINISHED_GOODS','MATERIALS','PRODUCTION','SALES')
   OR p_slot IS NULL OR p_valid_until IS NULL OR NOT isfinite(p_slot) OR NOT isfinite(p_valid_until)
   OR p_slot>v_started OR p_valid_until<=v_started OR p_valid_until>v_started+interval '1 day'
   OR NOT EXISTS(SELECT FROM auth.users u WHERE u.id=p_actor) THEN
   RAISE EXCEPTION 'Invalid assessment publication request' USING ERRCODE='22023';
 END IF;
 v_valid_until := least(p_valid_until,
   (((v_started AT TIME ZONE 'Asia/Kolkata')::date+1)::timestamp AT TIME ZONE 'Asia/Kolkata'));
 IF NOT pg_try_advisory_xact_lock(hashtextextended('ei_alerts:'||p_actor::text||':'||p_area,0)) THEN
   RETURN 'BUSY';
 END IF;
 SELECT * INTO prior FROM app_private.ei_alerts_status s WHERE s.actor=p_actor AND s.area=p_area;
 IF prior.last_slot>p_slot OR (prior.last_slot=p_slot AND prior.last_status='SUCCEEDED') THEN
   RETURN 'ALREADY_PROCESSED';
 END IF;
 BEGIN
   SET LOCAL ROLE authenticated;
   PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',p_actor,'role','authenticated','is_anonymous',false)::text,true);
   PERFORM set_config('request.jwt.claim.sub',p_actor::text,true);
   PERFORM set_config('request.jwt.claim.role','authenticated',true);
   v_scope := app_private.ei_alerts_scope(p_area);
   IF v_scope IS NOT NULL THEN
     v_rows := app_private.ei_alerts_compute(p_area)->'rows';
     v_computed := clock_timestamp();
   END IF;
   SET LOCAL ROLE NONE;
   PERFORM set_config('request.jwt.claims',coalesce(prior_claims,''),true);
   PERFORM set_config('request.jwt.claim.sub',coalesce(prior_sub,''),true);
   PERFORM set_config('request.jwt.claim.role',coalesce(prior_role_claim,''),true);

   IF v_scope IS NULL THEN
     DELETE FROM app_private.ei_alerts_status WHERE actor=p_actor AND area=p_area;
     RETURN 'OUT_OF_SCOPE';
   END IF;
   SELECT array_agg(rule_key ORDER BY rule_key) INTO v_expected
   FROM app_private.ei_alerts_manifest() m WHERE m.area=p_area;
   SELECT array_agg(item->>'key' ORDER BY item->>'key'),
          jsonb_object_agg(item->>'key',item->'evidence_date')
   INTO v_keys,v_dates FROM jsonb_array_elements(v_rows) item;
   IF v_keys IS DISTINCT FROM v_expected OR octet_length(v_rows::text)>65536 OR v_valid_until<=clock_timestamp() OR EXISTS (
     SELECT FROM jsonb_array_elements(v_rows) item
     JOIN app_private.ei_alerts_manifest() m ON m.rule_key=item->>'key'
     WHERE item->>'area' IS DISTINCT FROM p_area OR item->>'label' IS DISTINCT FROM m.label
       OR item->>'kind' IS DISTINCT FROM m.kind OR item->>'rank' IS DISTINCT FROM m.rank::text
       OR item->>'severity' IS DISTINCT FROM 'REVIEW_ONLY'
       OR item->>'state' IS DISTINCT FROM CASE
         WHEN (item->>'findings')::numeric IS NULL THEN 'UNAVAILABLE'
         WHEN (item->>'findings')::numeric>0 THEN 'REVIEW' ELSE 'CLEAR' END
   ) THEN
     RAISE EXCEPTION 'Incomplete or invalid assessment publication' USING ERRCODE='22023';
   END IF;

   INSERT INTO app_private.ei_alerts_status(actor,area,scope_token,last_slot,last_attempt_at,last_status,
     computed_at,published_at,valid_until,evidence_dates)
   VALUES (p_actor,p_area,v_scope,p_slot,v_started,'SUCCEEDED',v_computed,clock_timestamp(),v_valid_until,v_dates)
   ON CONFLICT (actor,area) DO UPDATE SET scope_token=excluded.scope_token,last_slot=excluded.last_slot,
     last_attempt_at=excluded.last_attempt_at,last_status=excluded.last_status,computed_at=excluded.computed_at,
     published_at=excluded.published_at,valid_until=excluded.valid_until,evidence_dates=excluded.evidence_dates;
   INSERT INTO app_private.ei_alerts_verified(actor,area,rows) VALUES (p_actor,p_area,v_rows)
   ON CONFLICT (actor,area) DO UPDATE SET rows=excluded.rows;
   RETURN 'SUCCEEDED';
 EXCEPTION WHEN query_canceled OR OTHERS THEN
   -- The failed publication subtransaction restores role, claims and both tables.
   -- The old payload stays private. Failure metadata never contains source rows.
   IF v_scope IS NOT NULL THEN
     IF prior.scope_token IS DISTINCT FROM v_scope THEN
       DELETE FROM app_private.ei_alerts_status WHERE actor=p_actor AND area=p_area;
     END IF;
     INSERT INTO app_private.ei_alerts_status(actor,area,scope_token,last_slot,last_attempt_at,last_status)
     VALUES (p_actor,p_area,v_scope,p_slot,v_started,'FAILED')
     ON CONFLICT (actor,area) DO UPDATE SET last_slot=excluded.last_slot,
       last_attempt_at=excluded.last_attempt_at,last_status=excluded.last_status;
   END IF;
   RAISE LOG 'Management Alerts reporting publication failed in % (%).',p_area,SQLSTATE;
   RETURN 'FAILED';
 END;
END;
$refresh$;
REVOKE ALL ON FUNCTION app_private.ei_alerts_refresh(uuid,text,timestamptz,timestamptz)
 FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.ei_management_alerts()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER
SET search_path TO pg_catalog,public
SET "TimeZone" TO 'Asia/Kolkata'
AS $deliver$
DECLARE
 result jsonb;
BEGIN
 IF NOT app_private.ei_has_capability('role:ei-lens-alerts') THEN
   RAISE EXCEPTION 'Executive access denied' USING ERRCODE='42501';
 END IF;
 WITH areas AS MATERIALIZED (
   SELECT a.area FROM (VALUES ('FINANCE'),('FINISHED_GOODS'),('MATERIALS'),('PRODUCTION'),('SALES')) a(area)
   WHERE app_private.ei_alerts_scope(a.area) IS NOT NULL
 ), support AS MATERIALIZED (
   SELECT a.area,s.last_slot,s.last_attempt_at,s.last_status,s.computed_at,s.published_at,s.valid_until,s.evidence_dates,v.rows,
     CASE WHEN v.rows IS NOT NULL THEN 'PUBLISHED'
          WHEN s.last_status='FAILED' THEN 'REFRESH_FAILED'
          WHEN s.published_at IS NOT NULL THEN 'STALE'
          ELSE 'MISSING' END AS delivery_state
   FROM areas a LEFT JOIN app_private.ei_alerts_status s ON s.actor=auth.uid() AND s.area=a.area
   LEFT JOIN app_private.ei_alerts_verified v ON v.actor=auth.uid() AND v.area=a.area
 ), published AS MATERIALIZED (
   SELECT s.area,item->>'key' rule_key,item
   FROM support s CROSS JOIN LATERAL jsonb_array_elements(s.rows) item
 ), visible_rows AS (
   SELECT m.rule_key,m.rank,coalesce(p.item,jsonb_build_object(
     'key',m.rule_key,'label',m.label,'title',m.label,'kind',m.kind,'area',m.area,'rank',m.rank,
     'severity','REVIEW_ONLY','state','UNAVAILABLE','findings',NULL,
     'evidence_date',s.evidence_dates->m.rule_key,
     'unit',jsonb_build_object('singular',m.singular,'plural',m.plural))) ||
     jsonb_build_object('assessment_refresh',jsonb_build_object('state',s.delivery_state,
       'scheduled_for',s.last_slot,'last_attempt_at',s.last_attempt_at,'last_attempt_status',s.last_status,'computed_at',s.computed_at,
       'published_at',s.published_at,'valid_until',s.valid_until)) AS row
   FROM app_private.ei_alerts_manifest() m JOIN support s USING (area)
   LEFT JOIN published p ON p.area=m.area AND p.rule_key=m.rule_key
 )
 SELECT jsonb_build_object('catalogue','EXECUTIVE_REVIEW','coverage','PARTIAL_CATALOGUE',
   'generated_at',(SELECT max(computed_at) FROM support),'served_at',statement_timestamp(),
   'partial_reason','CATALOGUE_EXPANSION_IN_PROGRESS','expected_checks',count(*),
   'checks_assessed',count(*) FILTER(WHERE row->>'state'<>'UNAVAILABLE'),
   'unavailable_checks',count(*) FILTER(WHERE row->>'state'='UNAVAILABLE'),
   'rows',coalesce(jsonb_agg(row ORDER BY (rank>=200),rule_key),'[]'::jsonb))
 INTO result FROM visible_rows;
 RETURN result;
END;
$deliver$;
