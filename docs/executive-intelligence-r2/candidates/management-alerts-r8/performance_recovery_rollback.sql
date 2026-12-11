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
BEGIN
 IF NOT app_private.ei_has_capability('role:ei-lens-alerts') THEN RAISE EXCEPTION 'Executive access denied' USING ERRCODE='42501'; END IF;
 IF app_private.ei_has_capability('role:ei-lens-production') THEN
   prod := public.ei_production_performance('exceptions',p_limit=>1);
 END IF;
 IF app_private.ei_has_capability('role:ei-lens-sales') THEN
   sales_review := public.ei_sales_exceptions(p_limit=>1,p_activity=>'NET_RETURNS');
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
   max(transfer_date) AS evidence_date
 FROM public.v_fg_transfer_reconciliation WHERE transfer_date>=date_trunc('month',current_date)::date AND transfer_date<=current_date AND (SELECT finished_goods FROM allowed)
 ), debtor_kyc AS (
 SELECT max(report_date) AS evidence_date,
   count(DISTINCT coalesce('debtor:'||debtor_id,'ledger:'||nullif(lower(btrim(party_name)),'')))
     FILTER (WHERE group_name='Sundry Debtors' AND kyc_status<>'ACTIVE') AS findings,
   coalesce(sum(outstanding_amount_tally_value) FILTER (WHERE group_name='Sundry Debtors' AND kyc_status<>'ACTIVE'),0)
     * CASE WHEN sum(outstanding_amount_tally_value) FILTER (WHERE group_name='Sundry Debtors')<0 THEN -1 ELSE 1 END AS exposure_amount
 FROM public.v_mis_finance_outstanding_detail WHERE (SELECT finance FROM allowed)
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
   CASE WHEN sales_review->>'anchor' IS NOT NULL THEN (sales_review->>'total')::bigint END
 WHERE sales_review IS NOT NULL
 )
 SELECT jsonb_build_object('catalogue','EXECUTIVE_REVIEW','coverage','PARTIAL_CATALOGUE','rows',coalesce(jsonb_agg(to_jsonb(alerts)||jsonb_build_object('state',CASE WHEN findings IS NULL THEN 'UNAVAILABLE' WHEN findings>0 THEN 'REVIEW' ELSE 'CLEAR' END,'severity','REVIEW_ONLY') || CASE WHEN key='finance.debtor_kyc_incomplete' THEN jsonb_build_object(
   'exposure_amount',(SELECT CASE WHEN evidence_date IS NOT NULL THEN exposure_amount END FROM debtor_kyc),
   'deep_link',CASE WHEN (SELECT kyc FROM allowed) THEN jsonb_build_object('lens','finance','panel','debtor-kyc','partition','unclassified') END) WHEN key='production.evidence_gaps' THEN jsonb_build_object(
   'evidence_basis','OBSERVED_PRODUCTION_RECORDS',
   'deep_link',jsonb_build_object('lens','production','panel','exceptions'))
 WHEN key='sales.net_returns' THEN jsonb_build_object(
   'evidence_basis','RECORDED_NET_PACKAGE_COUNTS',
   'deep_link',CASE WHEN evidence_date IS NOT NULL THEN jsonb_build_object('lens','sales','panel','exceptions','activity','NET_RETURNS') END)
 WHEN key LIKE 'inventory.%' THEN jsonb_build_object(
   'deep_link',jsonb_build_object('lens','inventory','panel','exceptions'))
 WHEN key='production.overdue_wip' THEN jsonb_build_object(
   'deep_link',jsonb_build_object('lens','production','panel','pipeline'))
 ELSE '{}'::jsonb END
 ORDER BY key),'[]'::jsonb)) INTO result FROM alerts;
 RETURN result;
END $function$;

DROP FUNCTION app_private.ei_alerts_refresh(uuid,text,timestamptz,timestamptz);
DROP TABLE app_private.ei_alerts_verified;
DROP TABLE app_private.ei_alerts_status;
DROP FUNCTION app_private.ei_alerts_scope(text);
DROP FUNCTION app_private.ei_alerts_compute(text);
DROP FUNCTION app_private.ei_alerts_manifest();
