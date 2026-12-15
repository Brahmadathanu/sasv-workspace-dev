-- Disposable, empty PostgreSQL cluster only.
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth;
CREATE SCHEMA app_private;
GRANT USAGE ON SCHEMA auth TO authenticated;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.actor',true),'')::uuid $$;
CREATE FUNCTION public.app_is_external_reviewer() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT coalesce(current_setting('test.external',true)='yes',false) $$;
CREATE FUNCTION public.app_has_permission(text,text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT current_setting('test.ops',true)='yes' $$;
CREATE FUNCTION public.ei_can_read_executive() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT auth.uid() IS NOT NULL AND current_setting('test.entry',true)='yes' $$;
CREATE FUNCTION public.ei_capabilities() RETURNS jsonb LANGUAGE sql STABLE AS $$
 SELECT jsonb_build_object('entry',jsonb_build_object('view',public.ei_can_read_executive(),'edit',true),
 'lenses', (SELECT jsonb_object_agg(k,jsonb_build_object('view',k='sales' OR current_setting('test.full',true)='yes'))
 FROM unnest(ARRAY['sales','production','materials','finished_goods','alerts','finance']) k),
 'specialized',jsonb_build_object('export',jsonb_build_object('view',current_setting('test.export',true)='yes'),
 'kyc',jsonb_build_object('view',true),'kyc_export',jsonb_build_object('view',true)),
 'controls',jsonb_build_object('finance_export',current_setting('test.finance_export',true)='yes'))
$$;
CREATE TABLE batch_plan_headers(id int,status text,updated_at timestamptz);
INSERT INTO batch_plan_headers VALUES(1,'applied',now()),(2,'draft',now());
CREATE TABLE v_batch_plan_batches_status(batch_id int,header_id int,product_id int,product_name text,bmr_id int,
 mapped_bn text,batch_size numeric,mapped_uom text,bmr_linked_at timestamptz,chronology_status text,commenced_on date,month_start date);
INSERT INTO v_batch_plan_batches_status VALUES
 (1,1,22,'Oil',8,'A',25,'L','2026-11-01','VALID','2026-11-02','2026-11-01'),
 (2,1,23,'Powder',NULL,NULL,30,NULL,NULL,'UNMAPPED',NULL,'2026-11-01'),
 (3,2,22,'Oil',9,'B',15,'L',NULL,NULL,NULL,'2026-11-01');
CREATE FUNCTION app_private.ei_production_receipts(date) RETURNS TABLE(product_id int,bmr_id int,evidence_state text,net_qty numeric,receipt_date date)
 LANGUAGE sql STABLE AS $$ VALUES(22,8,'RECORDED',12::numeric,date '2026-11-03'),(22,8,'RECORDED',13,date '2026-11-04') $$;
CREATE TABLE priority_queue_snapshot_current_month(month_start date,product_id int,batch_number text,product_name text,top_sku_id int,primary_state text,snapshot_refreshed_at timestamptz);
CREATE TABLE rm_status_snapshot_current_month(month_start date,product_id int,batch_number text,rm_stock_item_id int,rm_name text,rm_uom text,
 required_from_stock_qty numeric,stock_qty numeric,ready_stock_qty numeric,receiving_stock_qty numeric,available_before_reservation numeric,
 shortage_after_receiving_qty numeric,rm_status_class text,refreshed_at timestamptz,is_optional_rm bool,is_blocking_line bool);
CREATE TABLE pm_status_snapshot_current_month(month_start date,product_id int,batch_number text,pm_stock_item_id int,pm_name text,pm_uom text,
 required_from_stock_qty numeric,stock_qty numeric,available_before_reservation numeric,pm_status_class text,
 refreshed_at timestamptz,is_optional_pm bool,is_blocking_line bool);
SET timezone='Asia/Kolkata';
INSERT INTO priority_queue_snapshot_current_month VALUES(date_trunc('month',now()),22,'A','Oil',33,'WIP',now());
INSERT INTO rm_status_snapshot_current_month VALUES
 (date_trunc('month',now()),22,'A',31,'Seed','Kg',12,4,4,1,4,7,'BLOCKING_SHORTAGE',now(),false,true),
 (date_trunc('month',now()),22,'A',32,'Oil','L',1,4,4,0,4,0,'SUFFICIENT_STOCK_REQUIRED',now(),false,false);
INSERT INTO pm_status_snapshot_current_month VALUES
 (date_trunc('month',now()),22,'A',11,'Cap','Nos',12,14,2,'BLOCKING_SHORTAGE',now(),false,true);
CREATE TABLE v_purchases_by_item(source_kind text,inv_stock_item_id int,name text,voucher_date date,billed_amount_value numeric,purchase_fact_id int);
INSERT INTO v_purchases_by_item VALUES('RM',1,'Seed','2026-11-03',100,1),('RM',1,'Seed','2026-12-01',12,2);
CREATE FUNCTION public.ei_debtor_kyc_overview() RETURNS jsonb
 LANGUAGE sql STABLE AS $$ select jsonb_build_object('source','ei_debtor_kyc_overview') $$;
CREATE FUNCTION public.get_mis_production_value_summary(p_report_month date, p_as_of_date date DEFAULT NULL::date) RETURNS jsonb
 LANGUAGE sql STABLE AS $$ select jsonb_build_object('source','get_mis_production_value_summary') $$;
CREATE FUNCTION public.ei_sales_coverage(p_anchor date DEFAULT NULL::date) RETURNS jsonb
 LANGUAGE sql STABLE AS $$ select jsonb_build_object('source','ei_sales_coverage') $$;
CREATE FUNCTION public.ei_sales_territory(p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date, p_group text DEFAULT 'region'::text, p_period text DEFAULT 'mtd'::text, p_filters jsonb DEFAULT '{}'::jsonb, p_sort text DEFAULT 'value_desc'::text, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0, p_export boolean DEFAULT false, p_include_dimensions boolean DEFAULT false, p_search text DEFAULT NULL::text) RETURNS jsonb
 LANGUAGE sql STABLE AS $$ select jsonb_build_object('export_scope','ALL_FILTERED','total',0,'period',p_period,'group',p_group,'has_more',false,'rows','[]'::jsonb) $$;
CREATE FUNCTION public.ei_management_alerts() RETURNS jsonb
 LANGUAGE sql STABLE AS $$ select jsonb_build_object('source','ei_management_alerts') $$;
CREATE FUNCTION public.ei_sales_comparison(p_anchor date DEFAULT NULL::date, p_region integer DEFAULT NULL::integer, p_godown integer DEFAULT NULL::integer, p_product bigint DEFAULT NULL::bigint, p_sku integer DEFAULT NULL::integer, p_active_only boolean DEFAULT false, p_category integer DEFAULT NULL::integer, p_subcategory integer DEFAULT NULL::integer, p_group_id integer DEFAULT NULL::integer, p_subgroup integer DEFAULT NULL::integer) RETURNS jsonb
 LANGUAGE sql STABLE AS $$ select jsonb_build_object('source','ei_sales_comparison') $$;
CREATE FUNCTION public.ei_sales_refresh_status() RETURNS jsonb
 LANGUAGE sql STABLE AS $$ select jsonb_build_object('source','ei_sales_refresh_status') $$;
CREATE FUNCTION public.get_mis_inventory_scope_analytics(p_source_kind text DEFAULT 'all'::text, p_search text DEFAULT ''::text, p_exception text DEFAULT 'all'::text, p_subcategory_id bigint DEFAULT NULL::bigint, p_group_id bigint DEFAULT NULL::bigint, p_subgroup_id bigint DEFAULT NULL::bigint) RETURNS jsonb
 LANGUAGE sql STABLE AS $$ select jsonb_build_object('source','get_mis_inventory_scope_analytics') $$;
CREATE FUNCTION public.get_mis_finance_ageing_summary(p_as_of date DEFAULT NULL::date, p_basis text DEFAULT 'bill_date'::text, p_bounds integer[] DEFAULT ARRAY[30, 60, 90], p_age_min integer DEFAULT NULL::integer, p_age_max integer DEFAULT NULL::integer, p_region_id integer DEFAULT NULL::integer, p_godown_id integer DEFAULT NULL::integer, p_district_id bigint DEFAULT NULL::bigint, p_area_id bigint DEFAULT NULL::bigint, p_type_id bigint DEFAULT NULL::bigint, p_partition text DEFAULT 'all'::text, p_state_id bigint DEFAULT NULL::bigint) RETURNS jsonb
 LANGUAGE sql STABLE AS $$ select jsonb_build_object('source','get_mis_finance_ageing_summary') $$;
CREATE FUNCTION public.ei_sales_period_groups(p_from date, p_to date, p_region integer DEFAULT NULL::integer, p_godown integer DEFAULT NULL::integer, p_product bigint DEFAULT NULL::bigint, p_sku integer DEFAULT NULL::integer) RETURNS TABLE(sku_id integer, product_id bigint, region_id integer, godown_id integer, n bigint, n_nu bigint, n_nb bigint, n_amb bigint, qty_units numeric, qty_billed numeric, billed_amount numeric, source_max_inserted_at timestamp with time zone)
 LANGUAGE sql STABLE AS $$ select 33,22::bigint,1,2,1::bigint,0::bigint,0::bigint,0::bigint,1::numeric,1::numeric,
 case when p_from='2024-01-02' then 0 else 100 end::numeric, statement_timestamp() where p_from<>'2024-01-01' $$;
CREATE FUNCTION public.ei_production_performance(p_mode text, p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date, p_product_id bigint DEFAULT NULL::bigint, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0, p_export boolean DEFAULT false, p_search text DEFAULT NULL::text, p_filters jsonb DEFAULT '{}'::jsonb) RETURNS jsonb
 LANGUAGE sql STABLE AS $$ select jsonb_build_object('export_scope','ALL_FILTERED','total_rows',1,'mode',p_mode,'period_from',p_from,'rows',
 jsonb_build_array(jsonb_build_object('product_id',22,'batch_number','A','sku_id',33)),'has_more',false) $$;
CREATE FUNCTION public.get_mis_finished_goods_scope_analytics(p_mos_filter text DEFAULT 'all'::text, p_search text DEFAULT ''::text, p_location text DEFAULT 'all'::text) RETURNS jsonb
 LANGUAGE sql STABLE AS $$ select jsonb_build_object('source','get_mis_finished_goods_scope_analytics') $$;
