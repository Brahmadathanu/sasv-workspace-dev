-- Gate A draft. Recheck the installed preimage and reviewed SQL before promotion.
DO $guard$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public.ei_management_alerts()')))
      IS DISTINCT FROM '659c78ef5c5a5b6e2351b313f24dc0fe' THEN
    RAISE EXCEPTION 'Management Alerts preimage differs from the reviewed definition';
  END IF;
END
$guard$;

CREATE OR REPLACE FUNCTION public.ei_management_alerts()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
 SET "TimeZone" TO 'Asia/Kolkata'
AS $function$
DECLARE
 result jsonb;
 prod jsonb;
 sales_review jsonb;
 sales_attribution jsonb;
BEGIN
 IF NOT app_private.ei_has_capability('role:ei-lens-alerts') THEN RAISE EXCEPTION 'Executive access denied' USING ERRCODE='42501'; END IF;
 IF app_private.ei_has_capability('role:ei-lens-production') THEN
   prod := public.ei_production_performance('exceptions',p_limit=>1);
 END IF;
 IF app_private.ei_has_capability('role:ei-lens-sales') THEN
   sales_review := public.ei_sales_exceptions(p_limit=>1,p_activity=>NULL);
   IF sales_review->>'anchor' IS NOT NULL THEN
     SELECT period INTO sales_attribution
     FROM jsonb_array_elements(public.ei_sales_territory(
       p_to=>(sales_review->>'anchor')::date,p_group=>'status',p_limit=>1)->'periods') period
     WHERE period->>'key'='CURRENT';
   END IF;
 END IF;
 WITH allowed AS MATERIALIZED (
 SELECT app_private.ei_has_capability('role:ei-lens-materials') AS materials,
        app_private.ei_has_capability('role:ei-lens-production') AS production,
        app_private.ei_has_capability('role:ei-lens-finished-goods') AS finished_goods,
        app_private.ei_has_capability('role:ei-lens-finance') AS finance,
        app_private.ei_has_capability('role:ei-debtor-kyc') AS kyc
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
   'expected_checks',count(*),
   'checks_assessed',count(findings),
   'unavailable_checks',count(*) FILTER(WHERE findings IS NULL),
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
 ORDER BY alerts.key),'[]'::jsonb)) INTO result FROM alerts JOIN presentation p ON p.key=alerts.key;
 RETURN result;
END $function$;
