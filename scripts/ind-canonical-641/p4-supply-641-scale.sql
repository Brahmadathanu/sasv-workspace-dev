-- P4 (#641): production-scale synthetic rows on top of the P4 fixture, for a DISPOSABLE local database.  Table sizes follow the production catalog's row
-- estimates (rounded); every value is invented.  Measures the calculation P4 adds; it does not claim production timings (views and the planner are stubs).
ALTER TABLE public.rm_reservation_snapshot_current_month ADD COLUMN pad text DEFAULT repeat('x',220);
ALTER TABLE public.pm_reservation_snapshot_current_month ADD COLUMN pad text DEFAULT repeat('x',220);
ALTER TABLE public.rm_status_snapshot_current_month ADD COLUMN pad text DEFAULT repeat('x',300);
ALTER TABLE public.pm_status_snapshot_current_month ADD COLUMN pad text DEFAULT repeat('x',300);
ALTER TABLE public.rm_blockers_snapshot_current_month ADD COLUMN pad text DEFAULT repeat('x',420);
ALTER TABLE public.pm_blockers_snapshot_current_month ADD COLUMN pad text DEFAULT repeat('x',420);
ALTER TABLE public.priority_queue_snapshot_current_month ADD COLUMN pad text DEFAULT repeat('x',600);

INSERT INTO public.inv_stock_item SELECT g, 'Scale Material '||g, CASE WHEN g%3=0 THEN 2 ELSE 1 END FROM generate_series(1000,3400) g;
INSERT INTO public.inv_stock_item_alias(inv_stock_item_id,source_kind,alias_key)
 SELECT g, CASE WHEN g<1700 THEN 'rm' ELSE 'plm' END, lower('Scale Material '||g) FROM generate_series(1000,3100) g;
-- stock history: many dates, the latest one is what counts
INSERT INTO public.tally_rm_stock_snapshot(as_of_date,tally_item_name,qty_value)
 SELECT current_date-d, 'Scale Material '||(1000+i), 100 FROM generate_series(0,380) d, generate_series(0,999) i;
INSERT INTO public.tally_plm_stock_snapshot(as_of_date,tally_item_name,qty_value)
 SELECT current_date-d, 'Scale Material '||(1700+i), 100 FROM generate_series(0,930) d, generate_series(0,499) i;
INSERT INTO public.tally_rm_rms_stock_snapshot(as_of_date,tally_item_name,qty_value)
 SELECT current_date-d, 'Scale Material '||(1000+i), 1 FROM generate_series(0,200) d, generate_series(0,199) i;

-- current month: about 4,600 raw and 1,900 packing lines over 344 batches and 870 materials; then older months to production's table sizes
DO $$
DECLARE m date:=date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
 INSERT INTO public.rm_reservation_snapshot_current_month(month_start,product_id,batch_number,primary_state,rm_stock_item_id,rm_name,rm_uom,required_from_stock_qty,stock_qty_current,uncovered_qty)
  SELECT m - (mm*interval '1 month'), 2+(g%200), 'SB'||(g%344), 'NOT_INITIATED', 1000+(g%600), 'Scale Material '||(1000+(g%600)),
         CASE WHEN (1000+(g%600))%3=0 THEN 'Nos' ELSE 'Kg' END, 12, 100, CASE WHEN (g%600)%4=0 THEN 3 ELSE 0 END
  FROM generate_series(0,4582) g, generate_series(0,8) mm;
 INSERT INTO public.rm_status_snapshot_current_month(month_start,product_id,batch_number,rm_stock_item_id,stock_qty,uncovered_qty,shortage_after_receiving_qty)
  SELECT r.month_start,r.product_id,r.batch_number,r.rm_stock_item_id,r.stock_qty_current,r.uncovered_qty,r.uncovered_qty
  FROM public.rm_reservation_snapshot_current_month r WHERE r.rm_stock_item_id>=1000;
 -- extra older status rows only, to reach the status table's size
 INSERT INTO public.rm_status_snapshot_current_month(month_start,product_id,batch_number,rm_stock_item_id,stock_qty,uncovered_qty,shortage_after_receiving_qty)
  SELECT m - (mm*interval '1 month'), 2+(g%200), 'OLD'||g, 1000+(g%600), 100, 0, 0 FROM generate_series(0,4582) g, generate_series(9,61) mm;
 INSERT INTO public.pm_reservation_snapshot_current_month(month_start,product_id,batch_number,primary_state,pm_stock_item_id,pm_name,pm_uom,required_from_stock_qty,stock_qty_current,uncovered_qty,is_optional_pm)
  SELECT m - (mm*interval '1 month'), 2+(g%200), 'SB'||(g%344), 'BOTTLED', 1700+(g%270), 'Scale Material '||(1700+(g%270)),
         CASE WHEN (1700+(g%270))%3=0 THEN 'Nos' ELSE 'Kg' END, 12, 100, CASE WHEN (g%270)%4=0 THEN 3 ELSE 0 END, false
  FROM generate_series(0,1856) g, generate_series(0,8) mm;
 INSERT INTO public.pm_status_snapshot_current_month(month_start,product_id,batch_number,primary_state,pm_stock_item_id,stock_qty,uncovered_qty)
  SELECT r.month_start,r.product_id,r.batch_number,r.primary_state,r.pm_stock_item_id,r.stock_qty_current,r.uncovered_qty
  FROM public.pm_reservation_snapshot_current_month r WHERE r.pm_stock_item_id>=1700;
 INSERT INTO public.pm_status_snapshot_current_month(month_start,product_id,batch_number,primary_state,pm_stock_item_id,stock_qty,uncovered_qty)
  SELECT m - (mm*interval '1 month'), 2+(g%200), 'OLD'||g, 'BOTTLED', 1700+(g%270), 100, 0 FROM generate_series(0,1856) g, generate_series(9,46) mm;
 INSERT INTO public.priority_queue_snapshot_current_month(month_start,k) SELECT m,'SB'||g FROM generate_series(1,344) g;
 INSERT INTO public.rm_blockers_snapshot_current_month(month_start,rm_stock_item_id) SELECT m - (mm*interval '1 month'), 1000+(g%600) FROM generate_series(0,2339) g, generate_series(0,8) mm;
 INSERT INTO public.pm_blockers_snapshot_current_month(month_start,pm_stock_item_id) SELECT m - (mm*interval '1 month'), 1700+(g%270) FROM generate_series(0,639) g, generate_series(0,11) mm;
END $$;
INSERT INTO public.v_proc_indent_line_balance SELECT 1000+(g*7%970), CASE WHEN (1000+(g*7%970))%3=0 THEN 'Nos' ELSE 'Kg' END, 5 FROM generate_series(1,1100) g;
INSERT INTO public.v_proc_indent_line_buylist_base SELECT CASE WHEN g%3=0 THEN 'PM' ELSE 'RM' END, current_date-(g%300), 5, 100 FROM generate_series(1,1100) g;
INSERT INTO public.v_mrp_procurement_plan SELECT date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date, CASE WHEN g<1700 THEN 1 ELSE 2 END, g, 20 FROM generate_series(1000,1969) g;
INSERT INTO public.fixture_plan SELECT CASE WHEN g<1700 THEN 1 ELSE 2 END, jsonb_build_object('stock_item_id',g,'uom_code',CASE WHEN g%3=0 THEN 'Nos' ELSE 'Kg' END,'gate','AUTO_ELIGIBLE','stock_qty',100,'mrp_net_qty',5,'outstanding_indent_qty',1,'net_after_indent',4,'moq_qty',10,'stock_as_of',current_date)
 FROM generate_series(1000,1969) g;

-- the indexes production has on these tables
CREATE INDEX ON public.rm_reservation_snapshot_current_month(month_start,product_id,batch_number);
CREATE INDEX ON public.rm_reservation_snapshot_current_month(month_start,rm_stock_item_id);
CREATE INDEX ON public.pm_reservation_snapshot_current_month(product_id,batch_number);
CREATE INDEX ON public.pm_reservation_snapshot_current_month(pm_stock_item_id);
CREATE INDEX ON public.rm_status_snapshot_current_month(month_start,product_id,batch_number);
CREATE INDEX ON public.pm_status_snapshot_current_month(month_start,product_id,batch_number);
CREATE INDEX ON public.rm_blockers_snapshot_current_month(month_start,rm_stock_item_id);
CREATE INDEX ON public.pm_blockers_snapshot_current_month(month_start,pm_stock_item_id);
CREATE INDEX ON public.priority_queue_snapshot_current_month(month_start);
CREATE INDEX ON public.tally_rm_stock_snapshot(as_of_date,tally_item_name);
CREATE INDEX ON public.tally_plm_stock_snapshot(as_of_date,tally_item_name);
CREATE INDEX ON public.tally_rm_rms_stock_snapshot(as_of_date,tally_item_name);
CREATE INDEX ON public.inv_stock_item_alias(alias_key,source_kind);
ANALYZE;
SELECT public.fixture_publish();
