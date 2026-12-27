SELECT * FROM mrp_rm_overlay_season_build('2026-12-01','2027-03-01',NULL,NULL,true);
DO $$
BEGIN
 IF EXISTS (SELECT FROM mrp_rm_overlay_season_detail WHERE procure_month_start>baseline_month_start)
    OR (SELECT sum(procure_qty) FROM v_mrp_rm_seasonal_purchase_timing) <> 120
    OR (SELECT round(sum(procure_qty),8) FROM v_mrp_rm_seasonal_purchase_timing WHERE timing_status='before_horizon')<>40
    OR (SELECT round(sum(procure_qty),8) FROM v_mrp_rm_seasonal_purchase_timing WHERE timing_status='scheduled' AND approved_window_month='2026-12-01')<>40
 THEN RAISE EXCEPTION 'Season window, carry across years, or conservation failed'; END IF;
 IF (SELECT round(sum(final_required_pre_net_qty),8) FROM v_mrp_rm_procurement_pre_net) <> 130
    OR (SELECT round(sum(final_required_pre_net_qty),8) FROM v_mrp_rm_procurement_pre_net_purchase_form WHERE rm_stock_item_id=3) <> 160
    OR (SELECT count(*) FROM v_mrp_rm_procurement_pre_net WHERE month_start='2026-12-01') <> 1
 THEN RAISE EXCEPTION 'Legacy scheduling, overlay-only key, or purchase conversion failed'; END IF;
END $$;
