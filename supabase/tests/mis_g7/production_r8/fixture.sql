-- Minimal typed source fixture for the migration, kept independent of production data.
CREATE ROLE authenticated;
CREATE ROLE anon;
CREATE SCHEMA app_private;
CREATE SCHEMA costing;
GRANT USAGE ON SCHEMA app_private TO authenticated;
CREATE FUNCTION app_private.ei_has_capability(key text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT coalesce(key=ANY(string_to_array(current_setting('test.capabilities',true),',')),false)
$$;
CREATE TABLE public.products(id bigint PRIMARY KEY, item text, uom_base text);
CREATE TABLE public.product_skus(id bigint PRIMARY KEY, product_id bigint, pack_size numeric,uom text);
CREATE TABLE public.inv_uom(id bigint PRIMARY KEY, code text);
CREATE TABLE public.inv_stock_item(id bigint PRIMARY KEY, default_uom_id bigint);
CREATE TABLE public.bmr_details(id integer PRIMARY KEY, product_id bigint, bn text, batch_size numeric, uom text,lifecycle_status text);
CREATE TABLE public.bmr_administrative_corrections(id bigint PRIMARY KEY,product_id bigint,old_bmr_id integer,new_bmr_id integer,
  old_bn text,new_bn text,old_bmr_batch_size numeric,operation_type text,status text,executed_at timestamptz);
CREATE TABLE public.batch_plan_headers(id bigint PRIMARY KEY, plan_month date, window_from date, window_to date, status text,
  created_at timestamptz, updated_at timestamptz);
CREATE TABLE public.batch_plan_batches(id bigint PRIMARY KEY, product_id bigint, bmr_id integer, header_id bigint,month_start date,batch_size numeric,bmr_linked_at timestamptz);
CREATE TABLE public.rm_bom_header(product_id bigint,process_loss_pct numeric,reference_output_qty numeric,
  reference_output_uom_id bigint,created_at timestamptz,last_updated_at timestamptz);
CREATE TABLE public.fg_bulk_stock_ledger(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,product_id bigint,batch_number text,
  source_id integer,uom text,movement_date timestamptz,created_at timestamptz,qty_base numeric,source_table text,reason_code text);
ALTER TABLE public.fg_bulk_stock_ledger ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.daily_work_log(id bigint PRIMARY KEY,batch_number text,completed_on date,log_date date,sku_breakdown text);
CREATE TABLE public.packaging_events(id bigint PRIMARY KEY,work_log_id bigint,event_type text);
CREATE TABLE public.event_skus(id bigint PRIMARY KEY,packaging_event_id bigint,sku_id bigint,count integer);
CREATE TABLE public.event_type_lkp(label text PRIMARY KEY,code text,is_packaging boolean,affects_bulk_stock integer,affects_bottled_stock integer);
CREATE TABLE public.tally_fg_transfer_voucher_lines(as_of_date date,voucher_date date,transfer_amount numeric,is_cancelled boolean DEFAULT false,is_optional boolean DEFAULT false);
CREATE TABLE public.v_fg_transfer_reconciliation(recon_status text,transfer_date date,
  exists_in_log boolean,exists_in_tally boolean,is_exact_breakdown_match boolean);
CREATE TABLE public.v_mis_inventory_tab_summary(report_date date,valuation_gap_item_count bigint,unclassified_item_count bigint,
  duplicate_item_row_count bigint,missing_item_id_count bigint);
CREATE TABLE public.v_mis_batch_pipeline(overdue_work_in_process_batch_count bigint);
CREATE TABLE public.v_mis_finance_outstanding_detail(report_date date,group_name text,debtor_id bigint,
  party_name text,kyc_status text,outstanding_amount_tally_value numeric);
CREATE TABLE public.v_batch_canonical_in_process_keyed(product_id bigint,product_name text,batch_number text,bmr_id bigint,
  primary_state text,state_sources text[],base_uom_code text,fg_bulk_on_hand_base_qty numeric,bottled_on_hand_units numeric,
  bottled_on_hand_base_qty numeric,wip_started_on date,wip_due_date date,last_fg_bulk_updated timestamptz,last_transfer_date date);
CREATE TABLE public.v_rm_pm_issues_clean(id bigint, bmr_id integer, product_id bigint, stock_item_id bigint, batch_number text,
  product_name_raw text, issue_type text, voucher_date date,inserted_at timestamptz,allocation_approx boolean,
  bn_count integer,bn_source text,material_qty_original numeric,material_qty_split numeric,material_uom_raw text);
CREATE TABLE costing.costing_refresh_run(id bigint PRIMARY KEY,period_start date,valuation_date date,overall_status text,
  valuation_context_source text,finished_at timestamptz);
CREATE TABLE costing.costing_run_designation(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,refresh_run_id bigint,
  period_start date,designation text,designated_at timestamptz);
CREATE TABLE costing.costing_run_retention_ledger(refresh_run_id bigint PRIMARY KEY, detail_state text);
CREATE TABLE costing.v_costing_period_run_status(period_start date,approved_run_id bigint,approved_run_valuation_date date,approved_at timestamptz);
CREATE TABLE costing.sku_material_cost_snapshot(refresh_run_id bigint,product_id bigint,rm_cost_per_base_unit numeric);
CREATE TABLE costing.product_direct_labour_workload_snapshot(refresh_run_id bigint,product_id bigint,
  product_direct_labour_allocation numeric,monthly_product_base_qty numeric);
CREATE TABLE costing.sku_production_overhead_allocation_snapshot(refresh_run_id bigint,product_id bigint,production_overhead_cost_per_base_uom numeric);
CREATE TABLE costing.product_qc_allocation_snapshot(refresh_run_id bigint,product_id bigint,qc_cost_per_product_base_uom numeric);
CREATE TABLE costing.sku_internal_material_conversion_snapshot(refresh_run_id bigint,product_id bigint,internal_conversion_cost_per_product_base_uom numeric);
CREATE TABLE costing.sku_materials_stores_allocation_snapshot(refresh_run_id bigint,sku_id bigint,product_id bigint,
  monthly_sku_allocation_amount numeric,allocation_status text);
CREATE TABLE costing.sku_materials_stores_workload_snapshot(refresh_run_id bigint,sku_id bigint,rm_workload_units numeric,
  pm_workload_units numeric,unified_workload_units numeric,monthly_sku_base_qty numeric,allocation_status text);
CREATE TABLE costing.product_rm_material_cost_line_snapshot(refresh_run_id bigint,product_id bigint,purchase_stock_item_id bigint,
  purchase_uom_code text,selected_rate numeric,approval_block_flag boolean,calculation_warning_flag boolean,
  selected_uom_id bigint,purchase_uom_id bigint,rate_date date,valuation_date date);
CREATE TABLE costing.sku_pm_material_cost_line_snapshot(refresh_run_id bigint,product_id bigint,stock_item_id bigint,
  uom_code text,selected_rate numeric,approval_block_flag boolean,required_missing_rate_block_flag boolean,rate_date date,valuation_date date,selected_uom_id bigint,uom_id bigint);
CREATE FUNCTION public.ei_sales_exceptions(p_limit integer DEFAULT 50,p_activity text DEFAULT NULL) RETURNS jsonb
LANGUAGE sql STABLE AS $$ SELECT '{"anchor":"2026-10-31","total":2}'::jsonb $$;
GRANT SELECT ON public.v_mis_inventory_tab_summary,public.v_mis_batch_pipeline,
  public.v_fg_transfer_reconciliation,public.v_mis_finance_outstanding_detail TO authenticated;

CREATE TABLE public.bottled_stock_on_hand(sku_id bigint,batch_number text,on_hand numeric);
CREATE TABLE costing.sku_prime_cost_snapshot(refresh_run_id bigint,sku_id bigint,product_id bigint,
  pack_size numeric,pack_uom text,prime_costing_status text,prime_cost_per_sku numeric);

CREATE TABLE app_private.mis_fg_pack_correction(correction_id bigint,event_sku_id bigint,packaging_event_id bigint,
  sku_id bigint,product_id integer,old_count integer,corrected_at timestamptz);
