-- Support live canonical sales corroboration without scanning unrelated vouchers.
SET LOCAL lock_timeout = '3s';
CREATE INDEX IF NOT EXISTS inv_movement_sale_evidence_name_day_idx
  ON public.inv_movement_unmapped_evidence (company, tally_item_name, uom_orig, voucher_date)
  WHERE movement_class = 'sales' AND direction = 'OUT';
CREATE INDEX IF NOT EXISTS tally_sales_vreg_item_day_nonzero_idx
  ON public.tally_sales_vreg_snapshot (tally_item_name, voucher_date)
  WHERE abs(act_qty_value) > 0;
