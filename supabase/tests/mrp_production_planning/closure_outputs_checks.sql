DO $$
BEGIN
 IF NOT EXISTS (
   SELECT 1 FROM v_mrp_material_planning_stages
   WHERE gross_requirement_qty=20 AND stock_adjusted_net_qty=15 AND moq_adjusted_before_incoming_qty=20
     AND final_purchase_qty IS NULL AND final_purchase_status='pending_verified_incoming_supply'
 ) THEN RAISE EXCEPTION 'Projected and unreconciled purchase quantities were conflated'; END IF;
 IF (SELECT count(*) FROM v_mrp_packaging_filling_requirements) <> 3
    OR NOT EXISTS(SELECT 1 FROM v_mrp_packaging_filling_requirements WHERE sku_id=3 AND missing_bom)
    OR (SELECT sum(packaging_gap_qty) FROM v_mrp_packaging_filling_requirements) <> 45
 THEN RAISE EXCEPTION 'Packaging gap, eligibility, or BOM exception failed'; END IF;
END $$;
