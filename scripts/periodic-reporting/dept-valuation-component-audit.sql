-- READ-ONLY diagnostic (no writes). For one costing run, lists every product that the departmental statement can hold in FG_BULK stock and the state of each
-- cost component the canonical bulk rate requires, so a missing component is identified individually instead of being reported as "no rate".
-- Usage: psql -v run=158 -f dept-valuation-component-audit.sql
SELECT c.product_id,p.item AS product,c.valuation_class,c.reason,c.provenance,
 (b.product_id IS NOT NULL) AS bulk_rate_complete,
 (m.product_id IS NOT NULL) AS has_material_snapshot,m.rm_costing_status,m.rm_blocking_line_count,m.rm_unaccepted_review_rate_line_count,
 s.materials_stores_state
FROM periodic_private.dept_valuation_candidates(:run) c
LEFT JOIN public.products p ON p.id=c.product_id
LEFT JOIN app_private.ei_production_bulk_rate(:run) b ON b.product_id=c.product_id
LEFT JOIN (SELECT DISTINCT ON (product_id) product_id,rm_costing_status,rm_blocking_line_count,rm_unaccepted_review_rate_line_count FROM costing.sku_material_cost_snapshot WHERE refresh_run_id=:run ORDER BY product_id) m ON m.product_id=c.product_id
LEFT JOIN LATERAL (SELECT string_agg(DISTINCT allocation_resolution_status,',') materials_stores_state FROM costing.sku_internal_loaded_cost_snapshot l WHERE l.refresh_run_id=:run AND l.product_id=c.product_id) s ON true
WHERE c.stage='FG_BULK' AND c.valuation_class<>'ESTABLISHED'
ORDER BY c.valuation_class,c.reason,p.item;
