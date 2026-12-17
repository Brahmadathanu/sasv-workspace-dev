-- Bank manufacturing inventory: custodian-only read-only diagnostic.
-- November 2026 candidate; change parameters explicitly for another period.
-- Never issue this result to the bank. No schema change, close write or approval.
WITH
p AS (
  SELECT DATE '2026-11-30' AS period_end, 158::bigint AS run_id,
         TIMESTAMPTZ '2026-12-01 00:00:00+05:30' AS cutoff
),
run_check AS (
 SELECT r.id, r.period_start, r.valuation_date, r.overall_status,
        coalesce(s.approved_run_id=r.id,false) AS designated_approved_now,
        coalesce(r.valuation_date=p.period_end AND r.period_start=date_trunc('month',p.period_end)::date,false) AS exact_month_end_rate
 FROM p JOIN costing.costing_refresh_run r ON r.id=p.run_id
 LEFT JOIN costing.v_costing_period_run_status s ON s.period_start=r.period_start
),
bulk_events AS (
 SELECT l.product_id,l.batch_number,
   sum(l.qty_base) AS business_balance,
   sum(l.qty_base) FILTER(WHERE l.created_at<p.cutoff) AS recorded_balance,
   count(*) FILTER(WHERE l.created_at>=p.cutoff OR l.created_at IS NULL) AS late_or_unknown
 FROM public.fg_bulk_stock_ledger l CROSS JOIN p
 WHERE l.movement_date<p.cutoff
 GROUP BY 1,2
),
packed_events AS (
 SELECT ps.product_id,dl.batch_number,e.sku_id,ps.pack_size,ps.uom,
   sum(e.count::numeric*lkp.affects_bottled_stock) AS business_balance,
   sum(e.count::numeric*lkp.affects_bottled_stock) FILTER(WHERE pe.created_at<p.cutoff) AS recorded_balance,
   count(*) FILTER(WHERE pe.created_at>=p.cutoff OR pe.created_at IS NULL) AS late_or_unknown
 FROM public.packaging_events pe
 JOIN public.event_skus e ON e.packaging_event_id=pe.id
 JOIN public.daily_work_log dl ON dl.id=pe.work_log_id
 JOIN public.product_skus ps ON ps.id=e.sku_id
 JOIN public.event_type_lkp lkp ON lkp.code=pe.event_type::text AND lkp.is_packaging
 CROSS JOIN p WHERE dl.log_date<=p.period_end
 GROUP BY 1,2,3,4,5
),
bulk_rates AS (
 SELECT product_id,base_uom,per_base
 FROM p CROSS JOIN LATERAL app_private.ei_production_bulk_rate(p.run_id)
),
sku_rates AS (
 SELECT c.sku_id,c.product_id,min(c.pack_size) AS pack_size,min(c.pack_uom) AS pack_uom,
  CASE WHEN count(*)=1 AND bool_and(c.cost_sheet_status='READY'
      AND c.manufacturing_cop_per_sku>0) THEN min(c.manufacturing_cop_per_sku) END AS cop
 FROM costing.v_sku_detailed_cost_sheet c CROSS JOIN p
 WHERE c.refresh_run_id=p.run_id GROUP BY 1,2
),
bulk_checked AS (
 SELECT b.*,r.per_base,
   coalesce(i.matches=1,false) AS unique_identity
 FROM bulk_events b LEFT JOIN bulk_rates r USING(product_id)
 LEFT JOIN app_private.ei_production_bmr_identity i ON i.product_id=b.product_id AND i.bn=b.batch_number
),
packed_checked AS (
 SELECT b.*,r.cop,
   coalesce(i.matches=1,false) AS unique_identity,
   coalesce(b.pack_size=r.pack_size AND b.uom=r.pack_uom,false) AS pack_compatible
 FROM packed_events b LEFT JOIN sku_rates r USING(product_id,sku_id)
 LEFT JOIN app_private.ei_production_bmr_identity i ON i.product_id=b.product_id AND i.bn=b.batch_number
),
transfer_check AS (
 SELECT count(*) AS groups,count(*) FILTER(WHERE is_exact_breakdown_match IS TRUE) AS exact_groups,
 count(*) FILTER(WHERE exists_in_tally AND NOT exists_in_log) AS tally_only,
 count(*) FILTER(WHERE exists_in_log AND NOT exists_in_tally) AS log_only
 FROM public.v_fg_transfer_reconciliation t CROSS JOIN p
 WHERE t.transfer_date BETWEEN date_trunc('month',p.period_end)::date AND p.period_end
)
SELECT jsonb_build_object(
 'period_end',p.period_end,'cutoff',p.cutoff,'mode','DIAGNOSTIC_NOT_BANK_VALUATION',
 'run', (SELECT to_jsonb(r) FROM run_check r),
 'bulk',(SELECT jsonb_build_object(
   'positive_recorded_keys',count(*) FILTER(WHERE recorded_balance>0),
   'negative_recorded_keys',count(*) FILTER(WHERE recorded_balance<0),
   'positive_business_keys',count(*) FILTER(WHERE business_balance>0),
   'late_keys',count(*) FILTER(WHERE late_or_unknown>0),
   'positive_with_reference_and_identity',count(*) FILTER(WHERE recorded_balance>0 AND per_base>0 AND unique_identity),
   'positive_without_reference_or_identity',count(*) FILTER(WHERE recorded_balance>0 AND NOT coalesce(per_base>0 AND unique_identity,false))
 ) FROM bulk_checked),
 'bottled',(SELECT jsonb_build_object(
   'positive_recorded_keys',count(*) FILTER(WHERE recorded_balance>0),
   'negative_recorded_keys',count(*) FILTER(WHERE recorded_balance<0),
   'positive_business_keys',count(*) FILTER(WHERE business_balance>0),
   'late_keys',count(*) FILTER(WHERE late_or_unknown>0),
   'positive_with_reference_identity_pack',count(*) FILTER(WHERE recorded_balance>0 AND cop>0 AND unique_identity AND pack_compatible),
   'positive_without_reference_identity_pack',count(*) FILTER(WHERE recorded_balance>0 AND NOT coalesce(cop>0 AND unique_identity AND pack_compatible,false))
 ) FROM packed_checked),
 'transfer',(SELECT to_jsonb(t) FROM transfer_check t),
 'wip_status','HISTORICAL_STAGE_AND_PENDING_RM_NOT_ESTABLISHED',
 'bank_issue_allowed',false,'bank_total',NULL,
 'limitations',jsonb_build_array('DRAFT_OR_UNAPPROVED_COST_RUN','HISTORICAL_OPENING_AND_EDIT_HISTORY_UNVERIFIED','TALLY_SCOPE_AND_TRANSFER_RECONCILIATION_PENDING','SIDDHA_AND_WIP_SCOPE_PENDING')
) AS audit FROM p;
