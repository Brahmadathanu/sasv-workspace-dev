-- Banibro external ERP reviewer: aggregate-only operational reporting for PWA.
-- No broad Executive Intelligence lens grants; no financial values, rates,
-- formula lines, customer/staff identity, batch-level results, or export endpoint.
BEGIN;
CREATE OR REPLACE FUNCTION public.app_external_reviewer_read_allowed(p_target text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public
AS $fn$
 SELECT EXISTS (
   SELECT 1 FROM public.external_reviewer_access_subject e
   JOIN public.user_permissions_canonical p ON p.user_id=e.user_id
   WHERE e.user_id=auth.uid() AND e.status='review_approved'
     AND p.target=p_target AND p.can_view AND NOT p.can_edit
     AND p_target IN (
       'module:manage-categories','module:manage-subcategories',
       'module:manage-product-groups','module:manage-subgroups',
       'module:manage-products','module:plant-occupancy',
       'module:erp-reviewer-overview','module:fg-bulk-stock',
       'module:bottled-stock','module:bmr-card-not-initiated',
       'module:erp-operational-reporting')
 );
$fn$;
REVOKE ALL ON FUNCTION public.app_external_reviewer_read_allowed(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.app_external_reviewer_read_allowed(text) TO authenticated;

INSERT INTO public.permission_targets(key,kind,label,sort_order,is_assignable,meta)
VALUES ('module:erp-operational-reporting','module','ERP Operational Reporting',455,true,
 '{"scope":"pwa_external_aggregate_reporting","read_only":true}'::jsonb)
ON CONFLICT(key) DO UPDATE SET label=EXCLUDED.label,is_assignable=true;

INSERT INTO public.app_modules
(module_key,target_key,label,description,section_key,sort_order,icon_key,is_active,is_assignable,show_in_navigation,min_nav_mode)
VALUES ('erp-operational-reporting','module:erp-operational-reporting','ERP Operational Reporting',
 'Restricted operational rollups for ERP implementation: production, materials, FG, WIP, stock, Quality and illustrative exceptions.',
 'product-reference-master',35,'bar-chart-3',true,true,true,'read')
ON CONFLICT(module_key) DO UPDATE SET
 label=EXCLUDED.label,description=EXCLUDED.description,
 section_key=EXCLUDED.section_key,sort_order=EXCLUDED.sort_order,
 min_nav_mode='read',is_active=true,is_assignable=true,show_in_navigation=true,updated_at=now();

INSERT INTO public.app_module_clients(module_key,client_key,route_path,nav_enabled,launch_mode)
VALUES ('erp-operational-reporting','pwa','public/shared/erp-operational-reporting.html',true,'direct')
ON CONFLICT(module_key,client_key) DO UPDATE SET
 route_path=EXCLUDED.route_path,nav_enabled=true,launch_mode='direct',updated_at=now();

CREATE OR REPLACE FUNCTION public.erp_external_operational_reporting()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,costing,lab
AS $fn$
BEGIN
 IF NOT public.app_external_reviewer_read_allowed('module:erp-operational-reporting') THEN
   RAISE EXCEPTION 'External ERP operational report access denied' USING ERRCODE='42501';
 END IF;
 RETURN jsonb_build_object(
  'generated_on',CURRENT_DATE,
  'disclosure','Aggregate workflow illustrations. Not the official Executive Intelligence dashboard, financial report, QA release decision, or reconciled planning statement.',
  'production_batch_states',(
    SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM
       (SELECT coalesce(lifecycle_status,'Not specified') AS state, count(*) AS batch_records
        FROM public.bmr_details GROUP BY lifecycle_status ORDER BY lifecycle_status) x),
  'production_work_months',(
    SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM
      (SELECT to_char(date_trunc('month',log_date),'YYYY-MM') AS work_month,
              count(*) AS work_log_entries,
              count(DISTINCT (coalesce(item,'')||' / '||coalesce(batch_number,''))) AS distinct_item_batch_references
       FROM public.daily_work_log
       WHERE log_date >= date_trunc('month', CURRENT_DATE) - interval '5 months'
         AND log_date <= CURRENT_DATE
       GROUP BY date_trunc('month',log_date) ORDER BY date_trunc('month',log_date)) x),
  'materials_classification',(
    SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM
      (SELECT c.code AS material_category,c.label AS category_label,
        count(DISTINCT m.stock_item_id) AS classified_stock_items
       FROM public.inv_class_category c
       LEFT JOIN public.inv_stock_item_class_map m ON m.category_id=c.id
       GROUP BY c.id,c.code,c.label ORDER BY c.code) x),
  'materials_classification_health',jsonb_build_array(
     jsonb_build_object('check','Active inventory stock items',
       'records',(SELECT count(*) FROM public.inv_stock_item WHERE active)),
     jsonb_build_object('check','Active items without category classification',
       'records',(SELECT count(*) FROM public.inv_stock_item s
         WHERE s.active AND NOT EXISTS (SELECT 1 FROM public.inv_stock_item_class_map m WHERE m.stock_item_id=s.id))),
     jsonb_build_object('check','Material classes',
       'records',(SELECT count(*) FROM public.inv_class_category))
  ),
  'finished_bulk_categories',(
    SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM
      (SELECT coalesce(category_name,'Not classified') AS category,
        count(*) AS nonzero_batch_stock_positions,
        count(DISTINCT product_id) AS distinct_products
       FROM public.fg_bulk_stock WHERE qty_on_hand<>0
       GROUP BY category_name ORDER BY category) x),
  'finished_pack_summary',jsonb_build_array(
    jsonb_build_object('measure','Packed SKU batch stock positions',
      'count',(SELECT count(*) FROM public.bottled_stock_on_hand)),
    jsonb_build_object('measure','Distinct packed SKUs with stock',
      'count',(SELECT count(DISTINCT sku_id) FROM public.bottled_stock_on_hand))
  ),
  'sku_stock_godowns',(
    SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM
      (SELECT godown_id, count(DISTINCT sku_id) AS skus_in_snapshot,
        count(*) AS stock_snapshot_rows,
        max(as_of_date) AS latest_source_date
       FROM public.sku_stock_snapshot
       GROUP BY godown_id ORDER BY godown_id) x),
  'work_in_progress',(
    SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM
      (SELECT coalesce(status,'Not specified') AS recorded_status, count(*) AS work_log_entries
       FROM public.daily_work_log
       GROUP BY status ORDER BY count(*) DESC LIMIT 15) x),
  'quality_analysis_subjects',(
    SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM
      (SELECT coalesce(analysis_subject_type,'Not specified') AS subject_type,
         count(*) AS registered_analyses
       FROM lab.analysis_record GROUP BY analysis_subject_type ORDER BY subject_type) x),
  'quality_analysis_states',(
    SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM
      (SELECT coalesce(status,'Not specified') AS analysis_status,
         count(*) AS registered_analyses
       FROM lab.analysis_record GROUP BY status ORDER BY count(*) DESC LIMIT 18) x),
  'quality_governance',jsonb_build_array(
     jsonb_build_object('area','Laboratory protocol categories',
        'records',(SELECT count(*) FROM lab.protocol_category)),
     jsonb_build_object('area','Specification profile versions',
        'records',(SELECT count(*) FROM lab.spec_profile)),
     jsonb_build_object('area','Control sample records',
        'records',(SELECT count(*) FROM lab.control_sample)),
     jsonb_build_object('area','COA issue versions',
        'records',(SELECT count(*) FROM lab.coa_issue))
  ),
  'illustrative_exception_signals',jsonb_build_array(
    jsonb_build_object('signal','BMR records without linked Product ID',
      'count',(SELECT count(*) FROM public.bmr_details WHERE product_id IS NULL)),
    jsonb_build_object('signal','Active inventory items missing material classification',
      'count',(SELECT count(*) FROM public.inv_stock_item s WHERE s.active
        AND NOT EXISTS(SELECT 1 FROM public.inv_stock_item_class_map m WHERE m.stock_item_id=s.id))),
    jsonb_build_object('signal','Analysis records without linked Specification Profile',
      'count',(SELECT count(*) FROM lab.analysis_record WHERE spec_profile_id IS NULL))
  )
 );
END;
$fn$;
REVOKE ALL ON FUNCTION public.erp_external_operational_reporting() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.erp_external_operational_reporting() TO authenticated;
COMMIT;