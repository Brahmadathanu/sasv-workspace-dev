CREATE TEMP TABLE report AS
SELECT * FROM mrp_plm_fill_plan_rebuild_range_fast('2026-12-01','2027-01-01');
DO $$
BEGIN
 IF (SELECT array_agg(used_base_qty ORDER BY out_horizon_start) FROM report)
      IS DISTINCT FROM ARRAY[40,24]::numeric[]
    OR (SELECT array_agg(remainder_base_qty ORDER BY out_horizon_start) FROM report)
      IS DISTINCT FROM ARRAY[2,0]::numeric[] THEN
   RAISE EXCEPTION 'Mixed pack allocation or stock/WIP/carry reconciliation failed';
 END IF;
 IF (SELECT count(*) FROM mrp_plm_fill_plan_monthly) <> 6
    OR EXISTS (SELECT 1 FROM mrp_plm_fill_plan_monthly WHERE sku_id=3)
    OR (SELECT planned_plm_qty FROM mrp_plm_fill_plan_monthly
        WHERE horizon_start='2026-12-01' and sku_id=2) IS DISTINCT FROM 10.5::numeric
    OR (SELECT count(*) FROM mrp_plm_fill_plan_monthly WHERE is_optional_plm) <> 2 THEN
   RAISE EXCEPTION 'Packaging eligibility, wastage or secondary coverage failed';
 END IF;
END
$$;
SELECT * FROM mrp_plm_fill_plan_rebuild_range_fast('2027-01-01','2027-01-01',NULL,false);
DO $$
BEGIN
 IF (SELECT count(*) FROM mrp_plm_fill_plan_monthly) <> 6
    OR (SELECT min(units_to_fill) FROM mrp_plm_fill_plan_monthly WHERE horizon_start='2027-01-01') <> 6 THEN
   RAISE EXCEPTION 'Subrange carry or repeat rebuild failed';
 END IF;
END
$$;
