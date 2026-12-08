-- REVIEW CANDIDATE ONLY. Do not install before permission, lineage and rollback acceptance.
-- Source-level manufacturing receipts and SKU operations; no stock writes.
-- Deliberately no client-facing grants or permanent tables in this candidate.
CREATE VIEW app_private.ei_production_receipt_source
WITH (security_invoker=true) AS
WITH receipt AS (
 SELECT l.product_id,l.batch_number,l.source_id,l.uom,
 min(l.movement_date::date) FILTER (WHERE l.reason_code IN ('FG bulk storage','FG bulk storage (In Storage)')) AS receipt_date,
 count(*) FILTER (WHERE l.reason_code IN ('FG bulk storage','FG bulk storage (In Storage)')) AS originals,
 sum(l.qty_base) AS net_qty
 FROM public.fg_bulk_stock_ledger l
 WHERE l.source_table='daily_work_log' AND l.reason_code IN ('FG bulk storage','FG bulk storage (In Storage)','FG bulk storage (update)','FG bulk storage (delete)')
 GROUP BY 1,2,3,4
)
SELECT r.*,b.id AS bmr_id,b.batch_size,b.uom AS bmr_uom,b.lifecycle_status,
 h.process_loss_pct,h.last_updated_at AS bom_updated_at,
 CASE WHEN r.originals<>1 OR r.source_id IS NULL OR r.net_qty<0 THEN 'REVIEW_LINEAGE'
 WHEN r.net_qty=0 THEN 'REVERSED'
 WHEN b.id IS NULL THEN 'MISSING_BMR'
 WHEN b.uom IS DISTINCT FROM r.uom THEN 'UOM_MISMATCH'
 ELSE 'RECORDED' END AS evidence_state
FROM receipt r LEFT JOIN public.bmr_details b ON b.product_id=r.product_id AND b.bn=r.batch_number
LEFT JOIN public.rm_bom_header h ON h.product_id=r.product_id;
REVOKE ALL ON app_private.ei_production_receipt_source FROM PUBLIC,anon,authenticated;

CREATE VIEW app_private.ei_production_sku_operation_source
WITH (security_invoker=true) AS
SELECT e.id AS event_id,s.id AS event_sku_id,s.sku_id,p.product_id,w.batch_number,
 coalesce(w.completed_on,w.log_date) AS operational_date,s.count AS packs,
 e.event_type::text AS event_type,
 CASE WHEN t.is_packaging AND t.affects_bulk_stock=-1 AND t.affects_bottled_stock=1 THEN 'FILLING'
 WHEN t.affects_bottled_stock=-1 AND t.affects_bulk_stock=0 THEN 'FG_TRANSFER'
 WHEN t.code IS NULL THEN 'UNCLASSIFIED'
 ELSE 'OTHER' END AS measure,
 CASE WHEN s.id IS NULL THEN 'MISSING_SKU_LINE'
 WHEN p.id IS NULL THEN 'MISSING_SKU'
 WHEN w.id IS NULL OR coalesce(w.completed_on,w.log_date) IS NULL THEN 'MISSING_DATE'
 WHEN t.code IS NULL THEN 'MISSING_CLASSIFICATION'
 WHEN s.count IS NULL OR s.count<=0 THEN 'INVALID_COUNT'
 ELSE 'RECORDED' END AS evidence_state
FROM public.packaging_events e
LEFT JOIN public.event_skus s ON s.packaging_event_id=e.id
LEFT JOIN public.product_skus p ON p.id=s.sku_id
LEFT JOIN public.event_type_lkp t ON t.label=e.event_type::text
LEFT JOIN public.daily_work_log w ON w.id=e.work_log_id;
REVOKE ALL ON app_private.ei_production_sku_operation_source FROM PUBLIC,anon,authenticated;

-- Candidate reconciliation queries: run within isolated test transaction after installing views.
-- Receipt quantities are assigned to each source's original receipt date, not last batch receipt.
SELECT date_trunc('month',receipt_date)::date AS period_month,uom,
 sum(net_qty) AS recorded_receipt_qty,count(*) AS receipt_groups
FROM app_private.ei_production_receipt_source WHERE evidence_state='RECORDED'
GROUP BY 1,2 ORDER BY 1,2;
SELECT evidence_state,count(*) FROM app_private.ei_production_receipt_source GROUP BY 1;
SELECT date_trunc('month',operational_date)::date AS period_month,measure,sum(packs) AS recorded_packs,count(*) AS sku_lines
FROM app_private.ei_production_sku_operation_source WHERE evidence_state='RECORDED'
GROUP BY 1,2 ORDER BY 1,2;
-- Outstanding: manual correction lineage, cross-key receipt correction and identity reuse,
-- as-of correction policy, historical BOM applicability, partial receipt completion,
-- direct-filling coverage, transfer/Tally parity, frozen plan eligibility, capabilities,
-- paging/export, monetary reference, alert integration. Do not expose as final RPCs.
-- Rollback (candidate objects only):
-- DROP VIEW app_private.ei_production_sku_operation_source;
-- DROP VIEW app_private.ei_production_receipt_source;
