-- Existing PWA modules: strictly scoped external-reviewer display contracts.
-- No changes to normal staff routes, underlying confidential tables, or reviewer DML quarantine.
BEGIN;
CREATE OR REPLACE FUNCTION public.erp_external_module_workflow(p_module_key text)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,costing
AS $fn$
DECLARE v_data jsonb;
BEGIN
 IF p_module_key NOT IN (
   'production-route-manager','costing-control-center','material-cost-manager',
   'cost-build-manager','view-logs','wip-stock'
 ) THEN RAISE EXCEPTION 'Unsupported reviewer module' USING ERRCODE='42501'; END IF;
 IF NOT public.app_is_external_reviewer()
    OR NOT EXISTS (
      SELECT 1 FROM public.external_reviewer_access_subject er
      JOIN public.user_permissions_canonical up ON up.user_id=er.user_id
      WHERE er.user_id=auth.uid() AND er.status='review_approved'
        AND up.target='module:'||p_module_key
        AND up.can_view=true AND up.can_edit=false
    )
 THEN RAISE EXCEPTION 'Restricted reviewer module permission denied' USING ERRCODE='42501';
 END IF;
 CASE p_module_key
  WHEN 'production-route-manager' THEN
    SELECT jsonb_build_object(
      'families', (SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)
        FROM (SELECT id,family_code,family_name,status FROM costing.production_route_family
          ORDER BY family_name LIMIT 300)x),
      'routes', (SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)
        FROM (SELECT id,route_family_id,route_code,route_name,route_version,status
          FROM costing.production_route_family_route ORDER BY route_name LIMIT 500)x),
      'steps', (SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)
        FROM (SELECT family_route_id,sequence_no,step_key,behaviour_code,is_mandatory,
          allows_repeat,allows_skip_with_approval
          FROM costing.production_route_family_route_step
          ORDER BY family_route_id,sequence_no LIMIT 1200)x)
    ) INTO v_data;
  WHEN 'costing-control-center' THEN
    SELECT jsonb_build_object(
      'stages', (SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)
        FROM (SELECT stage_order,stage_code,stage_name,stage_description,is_active
          FROM costing.costing_refresh_stage_definition ORDER BY stage_order)x),
      'periods', (SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)
        FROM (SELECT period_start,period_end,status,valuation_date_status
          FROM costing.cost_periods ORDER BY period_start DESC LIMIT 12)x),
      'runs', (SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)
        FROM (SELECT period_start,requested_scope,overall_status,
          material_snapshot_status,cost_build_status,cost_sheet_status,control_status,
          final_snapshot_status FROM costing.costing_refresh_run
          ORDER BY requested_at DESC LIMIT 18)x)
    ) INTO v_data;
  WHEN 'material-cost-manager' THEN
    SELECT jsonb_build_object(
      'review_groups', (SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)
        FROM (SELECT period_start,material_line_status,material_issue_code,bom_source,
          issue_line_count,affected_product_count,affected_sku_count
          FROM costing.costing_review_workbench_summary_snapshot
          ORDER BY period_start DESC,issue_line_count DESC LIMIT 100)x),
      'coverage', (SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)
        FROM (SELECT period_start,count(*) AS review_groups,
           sum(issue_line_count) AS affected_lines
          FROM costing.costing_review_workbench_summary_snapshot
          GROUP BY period_start ORDER BY period_start DESC LIMIT 12)x)
    ) INTO v_data;
  WHEN 'cost-build-manager' THEN
    SELECT jsonb_build_object(
      'cost_sheet_sections', (SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)
        FROM (SELECT section_title,count(DISTINCT line_label) AS defined_line_types,
               count(DISTINCT product_id) AS affected_products
          FROM costing.cost_sheet_line_monthly_snapshot
          WHERE period_start=(SELECT max(period_start)
            FROM costing.cost_sheet_line_monthly_snapshot)
          GROUP BY section_title ORDER BY section_title LIMIT 80)x),
      'cost_sheet_statuses',(SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)
        FROM (SELECT period_start,cost_sheet_status,count(DISTINCT sku_id) AS sku_records
          FROM costing.cost_sheet_line_monthly_snapshot
          WHERE period_start=(SELECT max(period_start)
            FROM costing.cost_sheet_line_monthly_snapshot)
          GROUP BY period_start,cost_sheet_status ORDER BY cost_sheet_status)x)
    ) INTO v_data;
  WHEN 'view-logs' THEN
    SELECT jsonb_build_object(
      'recent_work',(SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)
        FROM (SELECT log_date,item,batch_number,activity,status,started_on,due_date,completed_on
          FROM public.daily_work_log ORDER BY log_date DESC,id DESC LIMIT 220)x),
      'work_statuses',(SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)
        FROM (SELECT coalesce(status,'Not specified') AS status,count(*) AS entries
          FROM public.daily_work_log GROUP BY status ORDER BY count(*) DESC LIMIT 20)x)
    ) INTO v_data;
  WHEN 'wip-stock' THEN
    SELECT jsonb_build_object(
      'open_work',(SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)
        FROM (SELECT log_date,item,batch_number,activity,status,started_on,due_date
          FROM public.daily_work_log
          WHERE completed_on IS NULL
          ORDER BY log_date DESC,id DESC LIMIT 220)x),
      'work_statuses',(SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)
        FROM (SELECT coalesce(status,'Not specified') AS status,count(*) AS entries
          FROM public.daily_work_log
          WHERE completed_on IS NULL GROUP BY status ORDER BY count(*) DESC LIMIT 20)x)
    ) INTO v_data;
 END CASE;
 RETURN jsonb_build_object('module_key',p_module_key,
   'note','Restricted live workflow reference. No cost/rate amounts, formulation quantities, confidential work remarks, operator identities, lab results, approvals or exports.',
   'data',coalesce(v_data,'{}'::jsonb));
END;
$fn$;
REVOKE ALL ON FUNCTION public.erp_external_module_workflow(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.erp_external_module_workflow(text) TO authenticated;
COMMIT;