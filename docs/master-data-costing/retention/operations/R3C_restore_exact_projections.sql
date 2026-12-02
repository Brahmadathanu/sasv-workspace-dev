-- Exact catalog definitions captured 2 December, before the R3C candidate.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL search_path=pg_catalog;
DO $$ BEGIN
 IF EXISTS (SELECT FROM costing.costing_run_retention_ledger WHERE detail_state='PURGE_IN_PROGRESS') THEN
  RAISE EXCEPTION 'A partial purge still requires the exact-run view guard';
 END IF;
 IF to_regclass('costing_retention.retention_policy') IS NOT NULL THEN
  LOCK TABLE costing_retention.retention_policy IN EXCLUSIVE MODE;
  IF EXISTS (SELECT FROM costing_retention.retention_policy WHERE purge_enabled OR pilot_run_id IS NOT NULL) THEN
   RAISE EXCEPTION 'Pause retention before restoring API view definitions';
  END IF;
 END IF;
END $$;
-- v_costing_pricing_cost_sheet_line_traceability owner=postgres ACL={postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres,authenticated=r/postgres} md5=927e5daaf57e817400a551fa7f8b2c2a
CREATE OR REPLACE VIEW public.v_costing_pricing_cost_sheet_line_traceability AS
 SELECT line_trace_id,
    period_start,
    product_id,
    product_name,
    sku_id,
    sku_column_label,
    section_code,
    section_title,
    line_order,
    line_label,
    value_numeric,
    value_text,
    value_type,
    line_description,
    calculation_basis,
    source_note,
    trace_summary,
    trace_formula,
    trace_source_type,
    trace_source_snapshot,
    source_module_key,
    source_lens_id,
    source_module_label,
    drill_route_module_key,
    drill_route_lens_id,
    drill_filter_json,
    evidence_json,
    audit_hint,
    control_hint,
    refresh_stage_code,
    cost_sheet_status,
    cost_sheet_note,
    evidence_refreshed_at,
    refreshed_at,
    created_at,
    valuation_date,
    refresh_run_id,
    material_cost_snapshot_id,
    selected_scheme_policy_context_id,
    scheme_viability_snapshot_id
   FROM ( SELECT t.line_trace_id,
            t.period_start,
            t.product_id,
            t.product_name,
            t.sku_id,
            t.sku_column_label,
            t.section_code,
            t.section_title,
            t.line_order,
            t.line_label,
            t.value_numeric,
            t.value_text,
            t.value_type,
                CASE t.line_label
                    WHEN 'Direct Labour (DL)'::text THEN 'Direct labour absorbed by the SKU from the frozen monthly Direct Labour pool using the approved Product route-attendance workload driver.'::text
                    WHEN 'Production Overhead'::text THEN 'Production overhead absorbed from the frozen monthly Production Overhead pool using the approved rounded-standard-batch Product route-workload driver.'::text
                    WHEN 'Quality Control Overhead'::text THEN 'Quality Control overhead absorbed from the frozen monthly QC pool using the governed Product QC workload driver.'::text
                    WHEN 'Materials / Stores Overhead'::text THEN 'Materials and Stores overhead absorbed from the frozen monthly pool using the governed SKU RM/PM workload driver.'::text
                    WHEN 'Administrative Overhead'::text THEN 'Administration overhead absorbed from the frozen monthly pool using the approved Product sales-unit-share driver.'::text
                    WHEN 'Finance Admin Overhead'::text THEN 'Finance/Admin overhead absorbed from the frozen monthly pool using the approved Product sales-unit-share driver.'::text
                    WHEN 'Marketing Expense'::text THEN 'Marketing expense absorbed from the one frozen company Marketing pool using signed billed-value evidence, with IK/OK decomposition of that same pool for regional pricing.'::text
                    ELSE t.line_description
                END AS line_description,
                CASE t.line_label
                    WHEN 'Direct Labour (DL)'::text THEN 'Frozen Direct Labour pool × Product route-attendance workload share; Product allocation is absorbed to SKU using the governed exact-run SKU quantity basis.'::text
                    WHEN 'Production Overhead'::text THEN 'Frozen Production Overhead pool × Product rounded-standard-batch route-workload share; Product allocation is absorbed to SKU using the governed exact-run SKU quantity basis.'::text
                    WHEN 'Quality Control Overhead'::text THEN 'Frozen Quality Control pool × governed Product QC workload share; Product allocation is absorbed to SKU using the governed exact-run SKU quantity basis.'::text
                    WHEN 'Materials / Stores Overhead'::text THEN 'Frozen Materials / Stores pool × governed SKU RM/PM workload share; monthly SKU allocation ÷ governed monthly SKU units.'::text
                    WHEN 'Administrative Overhead'::text THEN 'Frozen Administration pool × governed Product sales-unit share; Product allocation is absorbed to SKU using the exact-run Product/SKU quantity basis.'::text
                    WHEN 'Finance Admin Overhead'::text THEN 'Frozen Finance/Admin pool × governed Product sales-unit share; Product allocation is absorbed to SKU using the exact-run Product/SKU quantity basis.'::text
                    WHEN 'Marketing Expense'::text THEN 'Frozen Marketing pool × governed signed billed-value Product share, then absorbed to SKU; regional pricing uses the governed IK/OK decomposition of the same pool.'::text
                    ELSE t.calculation_basis
                END AS calculation_basis,
                CASE t.line_label
                    WHEN 'Direct Labour (DL)'::text THEN 'Source: exact-run Direct Labour Product workload, route-step and SKU allocation snapshots.'::text
                    WHEN 'Production Overhead'::text THEN 'Source: exact-run Production Overhead Product workload, route-step and SKU allocation snapshots.'::text
                    WHEN 'Quality Control Overhead'::text THEN 'Source: exact-run QC Product workload/allocation and SKU allocation snapshots.'::text
                    WHEN 'Materials / Stores Overhead'::text THEN 'Source: canonical exact-run Materials / Stores workload and monetary allocation snapshots.'::text
                    WHEN 'Administrative Overhead'::text THEN 'Source: exact-run Administration allocation snapshot with approved envelope and frozen-pool lineage.'::text
                    WHEN 'Finance Admin Overhead'::text THEN 'Source: exact-run Finance/Admin allocation snapshot with approved envelope and frozen-pool lineage.'::text
                    WHEN 'Marketing Expense'::text THEN 'Source: exact-run Marketing common/regional snapshots with approved policy-envelope and frozen-pool lineage.'::text
                    ELSE t.source_note
                END AS source_note,
                CASE t.line_label
                    WHEN 'Direct Labour (DL)'::text THEN 'Direct Labour is traced to the approved route-attendance policy, Product workload, standard batch count, frozen pool and exact SKU allocation basis.'::text
                    WHEN 'Production Overhead'::text THEN 'Production Overhead is traced to the approved rounded-batch route-workload policy, Product workload, frozen pool and exact SKU allocation basis.'::text
                    WHEN 'Quality Control Overhead'::text THEN 'QC is traced to the governed QC workload policy, Product workload/allocation, frozen QC pool and exact SKU absorption basis.'::text
                    WHEN 'Materials / Stores Overhead'::text THEN 'Materials / Stores is traced to the governed RM/PM workload policy, frozen pool and exact SKU workload share.'::text
                    WHEN 'Administrative Overhead'::text THEN 'Administration is traced to its approved policy envelope, frozen pool and governed Product sales-unit allocation basis.'::text
                    WHEN 'Finance Admin Overhead'::text THEN 'Finance/Admin is traced to its approved policy envelope, frozen pool and governed Product sales-unit allocation basis.'::text
                    WHEN 'Marketing Expense'::text THEN 'Marketing is traced to the approved signed billed-value policy, frozen company pool and common/regional allocation evidence.'::text
                    ELSE t.trace_summary
                END AS trace_summary,
                CASE t.line_label
                    WHEN 'Direct Labour (DL)'::text THEN 'Pool × Product workload share → Product DL allocation → exact-run SKU quantity absorption.'::text
                    WHEN 'Production Overhead'::text THEN 'Pool × Product rounded-batch route-workload share → Product POH allocation → exact-run SKU quantity absorption.'::text
                    WHEN 'Quality Control Overhead'::text THEN 'Pool × Product QC workload share → Product QC allocation → exact-run SKU quantity absorption.'::text
                    WHEN 'Materials / Stores Overhead'::text THEN 'Pool × SKU unified RM/PM workload share → monthly SKU allocation ÷ governed monthly SKU units.'::text
                    WHEN 'Administrative Overhead'::text THEN 'Pool × Product sales-unit share → Product allocation ÷ Product base quantity × SKU base quantity per unit.'::text
                    WHEN 'Finance Admin Overhead'::text THEN 'Pool × Product sales-unit share → Product allocation ÷ Product base quantity × SKU base quantity per unit.'::text
                    WHEN 'Marketing Expense'::text THEN 'Company pool × signed billed-value Product share → SKU absorption; IK/OK regional decomposition remains a decomposition of the same company pool.'::text
                    ELSE t.trace_formula
                END AS trace_formula,
            t.trace_source_type,
                CASE t.line_label
                    WHEN 'Direct Labour (DL)'::text THEN 'costing.sku_direct_labour_allocation_snapshot / costing.product_direct_labour_workload_snapshot'::text
                    WHEN 'Production Overhead'::text THEN 'costing.sku_production_overhead_allocation_snapshot / costing.product_production_overhead_workload_snapshot'::text
                    WHEN 'Quality Control Overhead'::text THEN 'costing.sku_qc_allocation_snapshot / costing.product_qc_allocation_snapshot'::text
                    WHEN 'Materials / Stores Overhead'::text THEN 'costing.sku_materials_stores_workload_snapshot / costing.sku_materials_stores_allocation_snapshot'::text
                    WHEN 'Administrative Overhead'::text THEN 'costing.sku_admin_finance_overhead_allocation_snapshot'::text
                    WHEN 'Finance Admin Overhead'::text THEN 'costing.sku_admin_finance_overhead_allocation_snapshot'::text
                    WHEN 'Marketing Expense'::text THEN 'costing.sku_marketing_expense_allocation_snapshot / costing.sku_regional_marketing_expense_allocation_snapshot'::text
                    ELSE t.trace_source_snapshot
                END AS trace_source_snapshot,
            t.source_module_key,
            t.source_lens_id,
            t.source_module_label,
            t.drill_route_module_key,
            t.drill_route_lens_id,
            t.drill_filter_json,
                CASE t.line_label
                    WHEN 'Direct Labour (DL)'::text THEN (COALESCE(t.evidence_json, '{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object('policy_id', dl.policy_id, 'pool_snapshot_id', dl.direct_labour_pool_snapshot_id, 'frozen_pool_amount', dl.direct_labour_pool_amount, 'product_workload_snapshot_id', dl.product_workload_snapshot_id, 'standard_batch_count', dl.standard_batch_count, 'product_workload_units', dl.direct_labour_workload_units, 'product_workload_share', dl.product_workload_share, 'product_allocation_amount', dl.product_direct_labour_allocation, 'allocation_basis_snapshot_id', dl.allocation_basis_snapshot_id, 'allocation_basis_source', dl.allocation_basis_source, 'allocation_resolution_status', dl.allocation_resolution_status, 'component_status', dl.direct_labour_allocation_status, 'component_note', dl.direct_labour_allocation_note)))
                    WHEN 'Production Overhead'::text THEN (COALESCE(t.evidence_json, '{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object('policy_id', poh.policy_id, 'pool_snapshot_id', poh.pool_snapshot_id, 'frozen_pool_amount', poh.production_overhead_pool_amount, 'product_workload_snapshot_id', poh.product_workload_snapshot_id, 'product_workload_share', poh.product_workload_share, 'product_allocation_amount', poh.product_production_overhead_allocation, 'component_status', poh.allocation_status, 'component_note', poh.allocation_note)))
                    WHEN 'Quality Control Overhead'::text THEN (COALESCE(t.evidence_json, '{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object('product_qc_allocation_snapshot_id', qcs.product_qc_allocation_snapshot_id, 'policy_id', qcp.policy_id, 'pool_snapshot_id', qcp.quality_control_pool_snapshot_id, 'frozen_pool_amount', qcp.quality_control_pool_amount, 'product_workload_units', qcp.workload_units, 'company_workload_units', qcp.company_resolved_workload_units, 'product_workload_share', qcp.product_workload_share, 'product_allocation_amount', qcp.product_qc_allocation_amount, 'absorption_basis_source', qcp.absorption_basis_source, 'absorption_basis_status', qcp.absorption_basis_status, 'component_status', qcs.allocation_status, 'component_note', qcs.allocation_note)))
                    WHEN 'Materials / Stores Overhead'::text THEN (COALESCE(t.evidence_json, '{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object('policy_id', msw.policy_id, 'pool_snapshot_id', msa.pool_snapshot_id, 'frozen_pool_amount', msa.frozen_pool_amount, 'workload_snapshot_id', msa.workload_snapshot_id, 'rm_workload_units', msw.rm_workload_units, 'pm_workload_units', msw.pm_workload_units, 'unified_workload_units', msa.unified_workload_units, 'company_eligible_workload_units', msa.company_eligible_workload_units, 'workload_share', msa.workload_share, 'monthly_sku_allocation_amount', msa.monthly_sku_allocation_amount, 'monthly_driver_source', msw.monthly_driver_source, 'monthly_driver_status', msw.monthly_driver_status, 'component_status', msa.allocation_status, 'component_note', msa.allocation_note)))
                    WHEN 'Administrative Overhead'::text THEN (COALESCE(t.evidence_json, '{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object('policy_envelope_id', af.admin_policy_envelope_id, 'pool_snapshot_id', af.admin_pool_snapshot_id, 'allocation_basis_snapshot_id', af.allocation_basis_snapshot_id, 'allocation_basis_source', af.allocation_basis_source, 'allocation_resolution_status', af.allocation_resolution_status, 'product_allocation_share', af.resolved_product_allocation_share, 'component_status', af.admin_overhead_allocation_status, 'component_note', af.admin_overhead_allocation_note)))
                    WHEN 'Finance Admin Overhead'::text THEN (COALESCE(t.evidence_json, '{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object('policy_envelope_id', af.finance_admin_policy_envelope_id, 'pool_snapshot_id', af.finance_admin_pool_snapshot_id, 'allocation_basis_snapshot_id', af.allocation_basis_snapshot_id, 'allocation_basis_source', af.allocation_basis_source, 'allocation_resolution_status', af.allocation_resolution_status, 'product_allocation_share', af.resolved_product_allocation_share, 'component_status', af.finance_admin_overhead_allocation_status, 'component_note', af.finance_admin_overhead_allocation_note)))
                    WHEN 'Marketing Expense'::text THEN (COALESCE(t.evidence_json, '{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object('policy_id', mk.marketing_policy_id, 'policy_envelope_id', mk.marketing_policy_envelope_id, 'pool_snapshot_id', mk.marketing_pool_snapshot_id, 'allocation_basis_snapshot_id', mk.allocation_basis_snapshot_id, 'allocation_basis_source', mk.allocation_basis_source, 'allocation_resolution_status', mk.allocation_resolution_status, 'product_monetary_allocation_share', mk.product_monetary_allocation_share, 'product_marketing_allocation', mk.product_marketing_allocation, 'marketing_value_source', mk.marketing_value_source, 'marketing_evidence_status', mk.marketing_evidence_status, 'region_code',
                    CASE
                        WHEN (t.section_code = 'C_IK_PRICING'::text) THEN 'IK'::text
                        WHEN (t.section_code = 'D_OK_PRICING'::text) THEN 'OK'::text
                        ELSE NULL::text
                    END, 'regional_basis_source', rmk.regional_basis_source, 'regional_basis_status', rmk.regional_basis_status, 'product_region_monetary_allocation_share', rmk.product_region_monetary_allocation_share, 'regional_component_status', rmk.marketing_expense_allocation_status, 'component_status', mk.marketing_expense_allocation_status, 'component_note', mk.marketing_expense_allocation_note)))
                    ELSE t.evidence_json
                END AS evidence_json,
            t.audit_hint,
            t.control_hint,
            t.refresh_stage_code,
            t.cost_sheet_status,
            t.cost_sheet_note,
            t.evidence_refreshed_at,
            t.refreshed_at,
            t.created_at,
            t.valuation_date,
            t.refresh_run_id,
            t.material_cost_snapshot_id,
            t.selected_scheme_policy_context_id,
            t.scheme_viability_snapshot_id
           FROM (((((((((costing.cost_sheet_line_traceability_snapshot t
             LEFT JOIN costing.sku_direct_labour_allocation_snapshot dl ON (((t.line_label = 'Direct Labour (DL)'::text) AND (dl.refresh_run_id = t.refresh_run_id) AND (dl.valuation_date = t.valuation_date) AND (dl.period_start = t.period_start) AND (dl.sku_id = t.sku_id))))
             LEFT JOIN costing.sku_production_overhead_allocation_snapshot poh ON (((t.line_label = 'Production Overhead'::text) AND (poh.refresh_run_id = t.refresh_run_id) AND (poh.valuation_date = t.valuation_date) AND (poh.period_start = t.period_start) AND (poh.sku_id = t.sku_id))))
             LEFT JOIN costing.sku_qc_allocation_snapshot qcs ON (((t.line_label = 'Quality Control Overhead'::text) AND (qcs.refresh_run_id = t.refresh_run_id) AND (qcs.valuation_date = t.valuation_date) AND (qcs.period_start = t.period_start) AND (qcs.sku_id = t.sku_id))))
             LEFT JOIN costing.product_qc_allocation_snapshot qcp ON ((qcs.product_qc_allocation_snapshot_id = qcp.id)))
             LEFT JOIN costing.sku_materials_stores_allocation_snapshot msa ON (((t.line_label = 'Materials / Stores Overhead'::text) AND (msa.refresh_run_id = t.refresh_run_id) AND (msa.valuation_date = t.valuation_date) AND (msa.period_start = t.period_start) AND (msa.sku_id = t.sku_id))))
             LEFT JOIN costing.sku_materials_stores_workload_snapshot msw ON ((msa.workload_snapshot_id = msw.id)))
             LEFT JOIN costing.sku_admin_finance_overhead_allocation_snapshot af ON (((t.line_label = ANY (ARRAY['Administrative Overhead'::text, 'Finance Admin Overhead'::text])) AND (af.refresh_run_id = t.refresh_run_id) AND (af.valuation_date = t.valuation_date) AND (af.period_start = t.period_start) AND (af.sku_id = t.sku_id))))
             LEFT JOIN costing.sku_marketing_expense_allocation_snapshot mk ON (((t.line_label = 'Marketing Expense'::text) AND (mk.refresh_run_id = t.refresh_run_id) AND (mk.valuation_date = t.valuation_date) AND (mk.period_start = t.period_start) AND (mk.sku_id = t.sku_id))))
             LEFT JOIN costing.sku_regional_marketing_expense_allocation_snapshot rmk ON (((t.line_label = 'Marketing Expense'::text) AND (rmk.refresh_run_id = t.refresh_run_id) AND (rmk.valuation_date = t.valuation_date) AND (rmk.period_start = t.period_start) AND (rmk.sku_id = t.sku_id) AND (rmk.region_code =
                CASE
                    WHEN (t.section_code = 'C_IK_PRICING'::text) THEN 'IK'::text
                    WHEN (t.section_code = 'D_OK_PRICING'::text) THEN 'OK'::text
                    ELSE NULL::text
                END))))) q
  WHERE ( SELECT ((CURRENT_USER = ANY (ARRAY['postgres'::name, 'service_role'::name])) OR public.app_has_permission('module:cost-sheet-review'::text, 'view'::text)));

-- v_costing_pricing_cost_sheet_rm_line_traceability owner=postgres ACL={postgres=arwdDxtm/postgres,service_role=r/postgres} md5=27c6034c12a0d945c5cd705b6677d375
CREATE OR REPLACE VIEW public.v_costing_pricing_cost_sheet_rm_line_traceability AS
 SELECT line_trace_key,
    period_start,
    product_id,
    product_name,
    sku_id,
    sku_column_label,
    pack_size,
    pack_uom,
    product_base_uom,
    conversion_to_base,
    line_sort,
    bom_source,
    level,
    parent_bom_type,
    consume_stock_item_id,
    consume_stock_item_name,
    purchase_stock_item_id,
    purchase_stock_item_name,
    qty_consume_form_per_base_unit,
    consume_uom_code,
    qty_purchase_form_per_base_unit,
    purchase_uom_code,
    sku_qty_purchase_form,
    form_conversion_applied,
    form_conversion_factor,
    selected_rate,
    rate_source,
    rate_date,
    rm_cost_per_base_unit_line,
    rm_cost_per_sku_line,
    rm_cost_share_percent,
    rate_warning_flag,
    rate_warning_code,
    rate_warning_text,
    action_required,
    approval_block_flag,
    calculation_warning_flag,
    calculation_warning_code,
    explosion_path,
    semi_stock_item_ids,
    semi_stock_item_names,
    expansion_note,
    review_state_label,
    drill_route_module_key,
    drill_route_lens_id,
    drill_filter_json,
    snapshot_refreshed_at,
    valuation_date,
    refresh_run_id,
    product_rm_material_cost_line_snapshot_id,
    sku_rm_material_cost_line_snapshot_id,
    sku_material_cost_snapshot_id
   FROM ( SELECT cost_sheet_rm_line_traceability_snapshot.line_trace_key,
            cost_sheet_rm_line_traceability_snapshot.period_start,
            cost_sheet_rm_line_traceability_snapshot.product_id,
            cost_sheet_rm_line_traceability_snapshot.product_name,
            cost_sheet_rm_line_traceability_snapshot.sku_id,
            cost_sheet_rm_line_traceability_snapshot.sku_column_label,
            cost_sheet_rm_line_traceability_snapshot.pack_size,
            cost_sheet_rm_line_traceability_snapshot.pack_uom,
            cost_sheet_rm_line_traceability_snapshot.product_base_uom,
            cost_sheet_rm_line_traceability_snapshot.conversion_to_base,
            cost_sheet_rm_line_traceability_snapshot.line_sort,
            cost_sheet_rm_line_traceability_snapshot.bom_source,
            cost_sheet_rm_line_traceability_snapshot.level,
            cost_sheet_rm_line_traceability_snapshot.parent_bom_type,
            cost_sheet_rm_line_traceability_snapshot.consume_stock_item_id,
            cost_sheet_rm_line_traceability_snapshot.consume_stock_item_name,
            cost_sheet_rm_line_traceability_snapshot.purchase_stock_item_id,
            cost_sheet_rm_line_traceability_snapshot.purchase_stock_item_name,
            cost_sheet_rm_line_traceability_snapshot.qty_consume_form_per_base_unit,
            cost_sheet_rm_line_traceability_snapshot.consume_uom_code,
            cost_sheet_rm_line_traceability_snapshot.qty_purchase_form_per_base_unit,
            cost_sheet_rm_line_traceability_snapshot.purchase_uom_code,
            cost_sheet_rm_line_traceability_snapshot.sku_qty_purchase_form,
            cost_sheet_rm_line_traceability_snapshot.form_conversion_applied,
            cost_sheet_rm_line_traceability_snapshot.form_conversion_factor,
            cost_sheet_rm_line_traceability_snapshot.selected_rate,
            cost_sheet_rm_line_traceability_snapshot.rate_source,
            cost_sheet_rm_line_traceability_snapshot.rate_date,
            cost_sheet_rm_line_traceability_snapshot.rm_cost_per_base_unit_line,
            cost_sheet_rm_line_traceability_snapshot.rm_cost_per_sku_line,
            cost_sheet_rm_line_traceability_snapshot.rm_cost_share_percent,
            cost_sheet_rm_line_traceability_snapshot.rate_warning_flag,
            cost_sheet_rm_line_traceability_snapshot.rate_warning_code,
            cost_sheet_rm_line_traceability_snapshot.rate_warning_text,
            cost_sheet_rm_line_traceability_snapshot.action_required,
            cost_sheet_rm_line_traceability_snapshot.approval_block_flag,
            cost_sheet_rm_line_traceability_snapshot.calculation_warning_flag,
            cost_sheet_rm_line_traceability_snapshot.calculation_warning_code,
            cost_sheet_rm_line_traceability_snapshot.explosion_path,
            cost_sheet_rm_line_traceability_snapshot.semi_stock_item_ids,
            cost_sheet_rm_line_traceability_snapshot.semi_stock_item_names,
            cost_sheet_rm_line_traceability_snapshot.expansion_note,
            cost_sheet_rm_line_traceability_snapshot.review_state_label,
            cost_sheet_rm_line_traceability_snapshot.drill_route_module_key,
            cost_sheet_rm_line_traceability_snapshot.drill_route_lens_id,
            cost_sheet_rm_line_traceability_snapshot.drill_filter_json,
            cost_sheet_rm_line_traceability_snapshot.snapshot_refreshed_at,
            cost_sheet_rm_line_traceability_snapshot.valuation_date,
            cost_sheet_rm_line_traceability_snapshot.refresh_run_id,
            cost_sheet_rm_line_traceability_snapshot.product_rm_material_cost_line_snapshot_id,
            cost_sheet_rm_line_traceability_snapshot.sku_rm_material_cost_line_snapshot_id,
            cost_sheet_rm_line_traceability_snapshot.sku_material_cost_snapshot_id
           FROM costing.cost_sheet_rm_line_traceability_snapshot) q
  WHERE ( SELECT public.fn_costing_view_allowed() AS fn_costing_view_allowed);

-- v_costing_pricing_printable_cost_sheet_lines owner=postgres ACL={postgres=arwdDxtm/postgres,authenticated=r/postgres,service_role=arwdDxtm/postgres} md5=14f699ca332674966f23eda1d1d9a936
CREATE OR REPLACE VIEW public.v_costing_pricing_printable_cost_sheet_lines AS
 SELECT period_start,
    product_id,
    product_name,
    category_name,
    subcategory_name,
    group_name,
    sub_group_name,
    product_hierarchy,
    sku_id,
    pack_size,
    pack_uom,
    sku_column_label,
    section_code,
    section_title,
    line_order,
    line_label,
    line_description,
    calculation_basis,
    value_numeric,
    value_text,
    value_type,
    cost_sheet_status,
    cost_sheet_note,
    refreshed_at,
    source_note,
    valuation_date,
    refresh_run_id,
    material_cost_snapshot_id,
    ik_selected_scheme_policy_context_id,
    ok_selected_scheme_policy_context_id,
    ik_scheme_viability_snapshot_id,
    ok_scheme_viability_snapshot_id,
    ik_policy_resolution_status,
    ok_policy_resolution_status
   FROM ( WITH base AS (
                 SELECT d.period_start,
                    d.product_id,
                    d.product_name,
                    pd.category_name,
                    pd.subcategory_name,
                    pd.group_name,
                    pd.sub_group_name,
                    pd.product_hierarchy,
                    d.sku_id,
                    d.pack_size,
                    d.pack_uom,
                    d.mrp_ik,
                    d.mrp_ok,
                    m.rm_cost_per_sku,
                    m.pm_cost_per_sku,
                    d.material_cost_per_sku,
                    d.direct_labour_cost_per_sku,
                    d.internal_material_conversion_cost_per_sku,
                    d.prime_cost_per_sku,
                    d.production_overhead_cost_per_sku,
                    d.quality_control_overhead_cost_per_sku,
                    d.materials_stores_overhead_cost_per_sku,
                    d.manufacturing_cop_per_sku,
                    d.admin_overhead_cost_per_sku,
                    d.finance_admin_overhead_cost_per_sku,
                    d.internal_loaded_cost_per_sku,
                    d.marketing_expense_cost_per_sku,
                    d.pricing_cost_per_sku,
                    d.gst_percent,
                    d.ik_basic_price,
                    d.ok_basic_price,
                    d.ik_discount_percent,
                    d.ok_discount_percent,
                    d.ik_discount_amount,
                    d.ok_discount_amount,
                    d.ik_selling_price,
                    d.ok_selling_price,
                    d.contingency_percent,
                    d.ik_contingency_value,
                    d.ok_contingency_value,
                    ikp.scheme_id AS ik_selected_scheme_id,
                    ikp.scheme_name AS ik_selected_scheme_name,
                    ikp.paid_qty AS ik_paid_qty,
                    ikp.free_qty AS ik_free_qty,
                    okp.scheme_id AS ok_selected_scheme_id,
                    okp.scheme_name AS ok_selected_scheme_name,
                    okp.paid_qty AS ok_paid_qty,
                    okp.free_qty AS ok_free_qty,
                    iksv.ik_scheme_effective_selling_price,
                    oksv.ok_scheme_effective_selling_price,
                    iksv.ik_net_sales_realisation,
                    oksv.ok_net_sales_realisation,
                    iksv.ik_margin_amount_after_scheme AS ik_profit_value,
                    oksv.ok_margin_amount_after_scheme AS ok_profit_value,
                    iksv.ik_margin_percent_after_scheme AS ik_profit_percent,
                    oksv.ok_margin_percent_after_scheme AS ok_profit_percent,
                        CASE
                            WHEN ((d.ik_selling_price IS NULL) OR (iksv.ik_scheme_effective_selling_price IS NULL)) THEN NULL::numeric
                            ELSE (d.ik_selling_price - iksv.ik_scheme_effective_selling_price)
                        END AS ik_scheme_value,
                        CASE
                            WHEN ((d.ok_selling_price IS NULL) OR (oksv.ok_scheme_effective_selling_price IS NULL)) THEN NULL::numeric
                            ELSE (d.ok_selling_price - oksv.ok_scheme_effective_selling_price)
                        END AS ok_scheme_value,
                        CASE
                            WHEN ((m.id IS NULL) OR (ikp.id IS NULL) OR (okp.id IS NULL) OR (iksv.id IS NULL) OR (oksv.id IS NULL)) THEN 'BLOCKED'::text
                            WHEN ((ikp.resolution_status = 'BLOCKED'::text) OR (okp.resolution_status = 'BLOCKED'::text) OR (iksv.scheme_viability_status = 'BLOCKED'::text) OR (oksv.scheme_viability_status = 'BLOCKED'::text)) THEN 'BLOCKED'::text
                            WHEN (d.cost_sheet_status = 'BLOCKED'::text) THEN 'BLOCKED'::text
                            WHEN ((d.cost_sheet_status = 'REVIEW_REQUIRED'::text) OR (iksv.scheme_viability_status = 'REVIEW_REQUIRED'::text) OR (oksv.scheme_viability_status = 'REVIEW_REQUIRED'::text)) THEN 'REVIEW_REQUIRED'::text
                            WHEN ((d.cost_sheet_status = 'READY'::text) AND (iksv.scheme_viability_status = 'READY'::text) AND (oksv.scheme_viability_status = 'READY'::text)) THEN 'READY'::text
                            ELSE 'BLOCKED'::text
                        END AS cost_sheet_status,
                        CASE
                            WHEN (m.id IS NULL) THEN 'Cost sheet is blocked because the exact material-cost snapshot is missing.'::text
                            WHEN (ikp.id IS NULL) THEN 'Cost sheet is blocked because the frozen IK selected-scheme policy context is missing.'::text
                            WHEN (okp.id IS NULL) THEN 'Cost sheet is blocked because the frozen OK selected-scheme policy context is missing.'::text
                            WHEN (iksv.id IS NULL) THEN 'Cost sheet is blocked because the exact IK Scheme Viability row is missing.'::text
                            WHEN (oksv.id IS NULL) THEN 'Cost sheet is blocked because the exact OK Scheme Viability row is missing.'::text
                            WHEN (ikp.resolution_status = 'BLOCKED'::text) THEN ikp.resolution_note
                            WHEN (okp.resolution_status = 'BLOCKED'::text) THEN okp.resolution_note
                            WHEN (d.cost_sheet_status = 'BLOCKED'::text) THEN d.cost_sheet_note
                            WHEN (iksv.scheme_viability_status = 'BLOCKED'::text) THEN iksv.scheme_viability_note
                            WHEN (oksv.scheme_viability_status = 'BLOCKED'::text) THEN oksv.scheme_viability_note
                            WHEN (d.cost_sheet_status = 'REVIEW_REQUIRED'::text) THEN d.cost_sheet_note
                            WHEN (iksv.scheme_viability_status = 'REVIEW_REQUIRED'::text) THEN iksv.scheme_viability_note
                            WHEN (oksv.scheme_viability_status = 'REVIEW_REQUIRED'::text) THEN oksv.scheme_viability_note
                            WHEN ((d.cost_sheet_status = 'READY'::text) AND (iksv.scheme_viability_status = 'READY'::text) AND (oksv.scheme_viability_status = 'READY'::text)) THEN 'Cost sheet is ready.'::text
                            ELSE 'Cost sheet is blocked because one or more exact-tuple sources or statuses are incomplete.'::text
                        END AS cost_sheet_note,
                    GREATEST(d.refreshed_at, m.calculated_at, ikp.captured_at, okp.captured_at, iksv.refreshed_at, oksv.refreshed_at) AS refreshed_at,
                    d.valuation_date,
                    d.refresh_run_id,
                    m.id AS material_cost_snapshot_id,
                    ikp.id AS ik_selected_scheme_policy_context_id,
                    okp.id AS ok_selected_scheme_policy_context_id,
                    iksv.id AS ik_scheme_viability_snapshot_id,
                    oksv.id AS ok_scheme_viability_snapshot_id,
                    ikp.resolution_status AS ik_policy_resolution_status,
                    okp.resolution_status AS ok_policy_resolution_status
                   FROM ((((((costing.v_sku_detailed_cost_sheet d
                     LEFT JOIN costing.sku_material_cost_snapshot m ON (((m.period_start = d.period_start) AND (m.valuation_date = d.valuation_date) AND (m.refresh_run_id = d.refresh_run_id) AND (m.sku_id = d.sku_id))))
                     LEFT JOIN public.v_product_details pd ON ((pd.product_id = (d.product_id)::integer)))
                     LEFT JOIN costing.sku_selected_scheme_policy_context_snapshot ikp ON (((ikp.period_start = d.period_start) AND (ikp.valuation_date = d.valuation_date) AND (ikp.refresh_run_id = d.refresh_run_id) AND (ikp.sku_id = d.sku_id) AND (ikp.region_code = 'IK'::text))))
                     LEFT JOIN costing.sku_selected_scheme_policy_context_snapshot okp ON (((okp.period_start = d.period_start) AND (okp.valuation_date = d.valuation_date) AND (okp.refresh_run_id = d.refresh_run_id) AND (okp.sku_id = d.sku_id) AND (okp.region_code = 'OK'::text))))
                     LEFT JOIN costing.sku_scheme_viability_snapshot iksv ON (((iksv.period_start = d.period_start) AND (iksv.valuation_date = d.valuation_date) AND (iksv.refresh_run_id = d.refresh_run_id) AND (iksv.sku_id = d.sku_id) AND (iksv.scheme_id = ikp.scheme_id))))
                     LEFT JOIN costing.sku_scheme_viability_snapshot oksv ON (((oksv.period_start = d.period_start) AND (oksv.valuation_date = d.valuation_date) AND (oksv.refresh_run_id = d.refresh_run_id) AND (oksv.sku_id = d.sku_id) AND (oksv.scheme_id = okp.scheme_id))))
                )
         SELECT b.period_start,
            b.product_id,
            b.product_name,
            b.category_name,
            b.subcategory_name,
            b.group_name,
            b.sub_group_name,
            b.product_hierarchy,
            b.sku_id,
            b.pack_size,
            b.pack_uom,
            concat(b.pack_size, ' ', b.pack_uom) AS sku_column_label,
            x.section_code,
            x.section_title,
            x.line_order,
            x.line_label,
            x.line_description,
            x.calculation_basis,
            x.value_numeric,
            x.value_text,
            x.value_type,
            b.cost_sheet_status,
            b.cost_sheet_note,
            b.refreshed_at,
            x.source_note,
            b.valuation_date,
            b.refresh_run_id,
            b.material_cost_snapshot_id,
            b.ik_selected_scheme_policy_context_id,
            b.ok_selected_scheme_policy_context_id,
            b.ik_scheme_viability_snapshot_id,
            b.ok_scheme_viability_snapshot_id,
            b.ik_policy_resolution_status,
            b.ok_policy_resolution_status
           FROM (base b
             CROSS JOIN LATERAL ( VALUES ('A_COP'::text,'PART A: COST OF PRODUCTION'::text,10,'Raw Material Cost (RM)'::text,'Raw material cost consumed for the SKU pack size.'::text,'Product RM standard cost per base UOM × SKU pack quantity.'::text,b.rm_cost_per_sku,NULL::text,'currency'::text,'Source: exact material cost snapshot / RM BOM rate engine.'::text), ('A_COP'::text,'PART A: COST OF PRODUCTION'::text,20,'Packing & Labelling Material Cost (PM)'::text,'Packing and labelling material cost applicable to the SKU.'::text,'Sum of SKU packing/labelling material requirements × selected material rate.'::text,b.pm_cost_per_sku,NULL::text,'currency'::text,'Source: exact material cost snapshot / PM BOM rate engine.'::text), ('A_COP'::text,'PART A: COST OF PRODUCTION'::text,30,'Total Material Cost'::text,'Total direct material cost for the SKU.'::text,'Raw Material Cost + Packing & Labelling Material Cost.'::text,b.material_cost_per_sku,NULL::text,'currency'::text,'Source: exact SKU material cost snapshot.'::text), ('A_COP'::text,'PART A: COST OF PRODUCTION'::text,40,'Direct Labour (DL)'::text,'Direct labour absorbed by the SKU from the frozen monthly Direct Labour pool using the approved Product route-attendance workload driver.'::text,'Frozen Direct Labour pool × Product route-attendance workload share; Product allocation is absorbed to SKU using the governed exact-run SKU quantity basis.'::text,b.direct_labour_cost_per_sku,NULL::text,'currency'::text,'Source: exact-run Direct Labour Product workload, route-step and SKU allocation snapshots.'::text), ('A_COP'::text,'PART A: COST OF PRODUCTION'::text,45,'Internal Material Conversion Cost'::text,'Manufacturing conversion burden inherited from approved internally manufactured source materials consumed by this Product.'::text,'Approved internal-material lineage quantity × source Product manufacturing-only conversion burden (manufacturing labour + Production OH + QC + RM-share of Materials/Stores OH), recursively resolved.'::text,b.internal_material_conversion_cost_per_sku,NULL::text,'currency'::text,'Source: exact-run internal material conversion snapshot and approved source-product lineage.'::text), ('A_COP'::text,'PART A: COST OF PRODUCTION'::text,50,'Production Overhead'::text,'Production overhead allocated to the SKU.'::text,'Frozen Production Overhead pool × Product rounded-standard-batch route-workload share; Product allocation is absorbed to SKU using the governed exact-run SKU quantity basis.'::text,b.production_overhead_cost_per_sku,NULL::text,'currency'::text,'Source: exact-run governed overhead allocation snapshot chain.'::text), ('A_COP'::text,'PART A: COST OF PRODUCTION'::text,60,'Quality Control Overhead'::text,'Quality control overhead allocated to the SKU.'::text,'Frozen Quality Control pool × governed Product QC workload share; Product allocation is absorbed to SKU using the governed exact-run SKU quantity basis.'::text,b.quality_control_overhead_cost_per_sku,NULL::text,'currency'::text,'Source: exact-run governed overhead allocation snapshot chain.'::text), ('A_COP'::text,'PART A: COST OF PRODUCTION'::text,70,'Materials / Stores Overhead'::text,'Materials and stores handling overhead absorbed by the SKU from the frozen monthly Stores pool.'::text,'Frozen Materials / Stores pool × governed SKU RM/PM workload share; monthly SKU allocation ÷ governed monthly SKU units.'::text,b.materials_stores_overhead_cost_per_sku,NULL::text,'currency'::text,'Source: canonical exact-run Materials / Stores workload and monetary allocation snapshots.'::text), ('A_COP'::text,'PART A: COST OF PRODUCTION'::text,80,'Manufacturing COP'::text,'Manufacturing cost of production for the SKU before administrative, finance and marketing allocations.'::text,'Total Material Cost + Direct Labour + Internal Material Conversion Cost + Production Overhead + Quality Control Overhead + Materials/Stores Overhead.'::text,b.manufacturing_cop_per_sku,NULL::text,'currency'::text,'Source: exact manufacturing COP snapshot.'::text), ('B_INTERNAL_COST'::text,'PART B: INTERNAL LOADED COST'::text,110,'Administrative Overhead'::text,'Administrative overhead allocated to the SKU.'::text,'Frozen Administration pool × governed Product sales-unit share; Product allocation is absorbed to SKU using the exact-run Product/SKU quantity basis.'::text,b.admin_overhead_cost_per_sku,NULL::text,'currency'::text,'Source: exact-run Administration allocation snapshot with approved policy-envelope and frozen-pool lineage.'::text), ('B_INTERNAL_COST'::text,'PART B: INTERNAL LOADED COST'::text,120,'Finance Admin Overhead'::text,'Finance and related administrative overhead allocated to the SKU.'::text,'Frozen Finance/Admin pool × governed Product sales-unit share; Product allocation is absorbed to SKU using the exact-run Product/SKU quantity basis.'::text,b.finance_admin_overhead_cost_per_sku,NULL::text,'currency'::text,'Source: exact-run Finance/Admin allocation snapshot with approved policy-envelope and frozen-pool lineage.'::text), ('B_INTERNAL_COST'::text,'PART B: INTERNAL LOADED COST'::text,130,'Internal Loaded Cost'::text,'Internal business cost before marketing and pricing-side deductions.'::text,'Manufacturing COP + Administrative Overhead + Finance Admin Overhead.'::text,b.internal_loaded_cost_per_sku,NULL::text,'currency'::text,'Source: exact internal loaded cost snapshot.'::text), ('C_IK_PRICING'::text,'PART C: INSIDE KERALA PRICING & SALES REALISATION'::text,210,'MRP: Inside Kerala (MRP IK)'::text,'Maximum retail price applicable for Inside Kerala.'::text,'MRP IK from the frozen Pricing Bridge context.'::text,b.mrp_ik,NULL::text,'currency'::text,'Source: exact Pricing Bridge snapshot.'::text), ('C_IK_PRICING'::text,'PART C: INSIDE KERALA PRICING & SALES REALISATION'::text,220,'GST Rate (%)'::text,'GST rate used to derive taxable/basic price.'::text,'GST percent from the frozen Selling Price Bridge context.'::text,b.gst_percent,NULL::text,'percent'::text,'Source: exact Selling Price Bridge snapshot.'::text), ('C_IK_PRICING'::text,'PART C: INSIDE KERALA PRICING & SALES REALISATION'::text,230,'Basic Price: IK'::text,'Taxable/basic price derived from MRP IK.'::text,'MRP IK ÷ (1 + GST%).'::text,b.ik_basic_price,NULL::text,'currency'::text,'Source: exact Selling Price Bridge snapshot.'::text), ('C_IK_PRICING'::text,'PART C: INSIDE KERALA PRICING & SALES REALISATION'::text,240,'Discount: IK (%)'::text,'Trade discount percentage applicable for Inside Kerala.'::text,'IK discount percent from the frozen Selling Price Bridge policy.'::text,b.ik_discount_percent,NULL::text,'percent'::text,'Source: exact Selling Price Bridge snapshot.'::text), ('C_IK_PRICING'::text,'PART C: INSIDE KERALA PRICING & SALES REALISATION'::text,250,'Discount Value: IK'::text,'Discount value deducted from IK basic price.'::text,'IK Basic Price × IK Discount Percentage.'::text,b.ik_discount_amount,NULL::text,'currency'::text,'Source: exact Selling Price Bridge snapshot.'::text), ('C_IK_PRICING'::text,'PART C: INSIDE KERALA PRICING & SALES REALISATION'::text,260,'Selling Price: IK'::text,'Net billing/selling price for Inside Kerala before contingency, marketing and scheme impact.'::text,'IK Basic Price - IK Discount Value.'::text,b.ik_selling_price,NULL::text,'currency'::text,'Source: exact Selling Price Bridge snapshot.'::text), ('C_IK_PRICING'::text,'PART C: INSIDE KERALA PRICING & SALES REALISATION'::text,265,'Contingency / Other Expense: IK (%)'::text,'Contingency or other expense percentage applicable for Inside Kerala pricing viability.'::text,'Contingency percent from the frozen Selling Price Bridge policy.'::text,b.contingency_percent,NULL::text,'percent'::text,'Source: exact Selling Price Bridge snapshot.'::text), ('C_IK_PRICING'::text,'PART C: INSIDE KERALA PRICING & SALES REALISATION'::text,270,'Contingency / Other Expense Value: IK'::text,'Other expense or contingency deducted for pricing viability.'::text,'IK Selling Price × Contingency Percentage.'::text,b.ik_contingency_value,NULL::text,'currency'::text,'Source: exact Selling Price Bridge snapshot.'::text), ('C_IK_PRICING'::text,'PART C: INSIDE KERALA PRICING & SALES REALISATION'::text,280,'Marketing Expense'::text,'Marketing expense allocation considered in pricing viability.'::text,'Frozen Marketing pool × governed signed billed-value Product share, then absorbed to the exact SKU context; regional pricing uses the governed IK/OK decomposition of the same pool.'::text,b.marketing_expense_cost_per_sku,NULL::text,'currency'::text,'Source: exact-run Marketing common/regional allocation snapshots with approved policy-envelope and frozen-pool lineage.'::text), ('C_IK_PRICING'::text,'PART C: INSIDE KERALA PRICING & SALES REALISATION'::text,290,'Selected Scheme: IK'::text,'Selected scheme policy applicable for this SKU in Inside Kerala.'::text,'Frozen IK selected-scheme policy context for the refresh run.'::text,NULL::numeric,b.ik_selected_scheme_name,'text'::text,'Source: frozen selected-scheme policy context.'::text), ('C_IK_PRICING'::text,'PART C: INSIDE KERALA PRICING & SALES REALISATION'::text,300,'Scheme Value: IK'::text,'Value impact of the selected IK scheme on effective selling price.'::text,'IK Selling Price - frozen IK Scheme Effective Selling Price.'::text,b.ik_scheme_value,NULL::text,'currency'::text,'Source: exact Scheme Viability snapshot.'::text), ('C_IK_PRICING'::text,'PART C: INSIDE KERALA PRICING & SALES REALISATION'::text,310,'Sales Realisation: IK'::text,'Net sales realisation after contingency, marketing expense and selected scheme impact.'::text,'Frozen IK net sales realisation from Scheme Viability.'::text,b.ik_net_sales_realisation,NULL::text,'currency'::text,'Source: exact Scheme Viability snapshot.'::text), ('D_OK_PRICING'::text,'PART D: OUTSIDE KERALA PRICING & SALES REALISATION'::text,410,'MRP: Outside Kerala (MRP OK)'::text,'Maximum retail price applicable for Outside Kerala.'::text,'MRP OK from the frozen Pricing Bridge context.'::text,b.mrp_ok,NULL::text,'currency'::text,'Source: exact Pricing Bridge snapshot.'::text), ('D_OK_PRICING'::text,'PART D: OUTSIDE KERALA PRICING & SALES REALISATION'::text,415,'GST Rate (%)'::text,'GST rate used to derive taxable/basic price.'::text,'GST percent from the frozen Selling Price Bridge context.'::text,b.gst_percent,NULL::text,'percent'::text,'Source: exact Selling Price Bridge snapshot.'::text), ('D_OK_PRICING'::text,'PART D: OUTSIDE KERALA PRICING & SALES REALISATION'::text,420,'Basic Price: OK'::text,'Taxable/basic price derived from MRP OK.'::text,'MRP OK ÷ (1 + GST%).'::text,b.ok_basic_price,NULL::text,'currency'::text,'Source: exact Selling Price Bridge snapshot.'::text), ('D_OK_PRICING'::text,'PART D: OUTSIDE KERALA PRICING & SALES REALISATION'::text,430,'Discount: OK (%)'::text,'Trade discount percentage applicable for Outside Kerala.'::text,'OK discount percent from the frozen Selling Price Bridge policy.'::text,b.ok_discount_percent,NULL::text,'percent'::text,'Source: exact Selling Price Bridge snapshot.'::text), ('D_OK_PRICING'::text,'PART D: OUTSIDE KERALA PRICING & SALES REALISATION'::text,440,'Discount Value: OK'::text,'Discount value deducted from OK basic price.'::text,'OK Basic Price × OK Discount Percentage.'::text,b.ok_discount_amount,NULL::text,'currency'::text,'Source: exact Selling Price Bridge snapshot.'::text), ('D_OK_PRICING'::text,'PART D: OUTSIDE KERALA PRICING & SALES REALISATION'::text,450,'Selling Price: OK'::text,'Net billing/selling price for Outside Kerala before contingency, marketing and scheme impact.'::text,'OK Basic Price - OK Discount Value.'::text,b.ok_selling_price,NULL::text,'currency'::text,'Source: exact Selling Price Bridge snapshot.'::text), ('D_OK_PRICING'::text,'PART D: OUTSIDE KERALA PRICING & SALES REALISATION'::text,455,'Contingency / Other Expense: OK (%)'::text,'Contingency or other expense percentage applicable for Outside Kerala pricing viability.'::text,'Contingency percent from the frozen Selling Price Bridge policy.'::text,b.contingency_percent,NULL::text,'percent'::text,'Source: exact Selling Price Bridge snapshot.'::text), ('D_OK_PRICING'::text,'PART D: OUTSIDE KERALA PRICING & SALES REALISATION'::text,460,'Contingency / Other Expense Value: OK'::text,'Other expense or contingency deducted for pricing viability.'::text,'OK Selling Price × Contingency Percentage.'::text,b.ok_contingency_value,NULL::text,'currency'::text,'Source: exact Selling Price Bridge snapshot.'::text), ('D_OK_PRICING'::text,'PART D: OUTSIDE KERALA PRICING & SALES REALISATION'::text,465,'Marketing Expense'::text,'Marketing expense allocation considered in pricing viability.'::text,'Frozen Marketing pool × governed signed billed-value Product share, then absorbed to the exact SKU context; regional pricing uses the governed IK/OK decomposition of the same pool.'::text,b.marketing_expense_cost_per_sku,NULL::text,'currency'::text,'Source: exact-run Marketing common/regional allocation snapshots with approved policy-envelope and frozen-pool lineage.'::text), ('D_OK_PRICING'::text,'PART D: OUTSIDE KERALA PRICING & SALES REALISATION'::text,470,'Selected Scheme: OK'::text,'Selected scheme policy applicable for this SKU in Outside Kerala.'::text,'Frozen OK selected-scheme policy context for the refresh run.'::text,NULL::numeric,b.ok_selected_scheme_name,'text'::text,'Source: frozen selected-scheme policy context.'::text), ('D_OK_PRICING'::text,'PART D: OUTSIDE KERALA PRICING & SALES REALISATION'::text,480,'Scheme Value: OK'::text,'Value impact of the selected OK scheme on effective selling price.'::text,'OK Selling Price - frozen OK Scheme Effective Selling Price.'::text,b.ok_scheme_value,NULL::text,'currency'::text,'Source: exact Scheme Viability snapshot.'::text), ('D_OK_PRICING'::text,'PART D: OUTSIDE KERALA PRICING & SALES REALISATION'::text,490,'Sales Realisation: OK'::text,'Net sales realisation after contingency, marketing expense and selected scheme impact.'::text,'Frozen OK net sales realisation from Scheme Viability.'::text,b.ok_net_sales_realisation,NULL::text,'currency'::text,'Source: exact Scheme Viability snapshot.'::text), ('E_PROFIT'::text,'PART E: PROFIT CALCULATION'::text,510,'Profit Value: IK'::text,'Profit value for Inside Kerala after selected scheme and pricing-side deductions.'::text,'Frozen IK Margin Amount After Scheme.'::text,b.ik_profit_value,NULL::text,'currency'::text,'Source: exact Scheme Viability snapshot.'::text), ('E_PROFIT'::text,'PART E: PROFIT CALCULATION'::text,520,'Profit on Sales Realisation: IK (%)'::text,'IK profit percentage on sales realisation.'::text,'Frozen IK Margin Percentage After Scheme.'::text,b.ik_profit_percent,NULL::text,'percent'::text,'Source: exact Scheme Viability snapshot.'::text), ('E_PROFIT'::text,'PART E: PROFIT CALCULATION'::text,530,'COP Percentage on MRP IK'::text,'Manufacturing COP as a percentage of MRP IK.'::text,'Manufacturing COP ÷ MRP IK × 100.'::text,
                        CASE
                            WHEN ((b.manufacturing_cop_per_sku IS NULL) OR (NULLIF(b.mrp_ik, (0)::numeric) IS NULL)) THEN NULL::numeric
                            ELSE ((b.manufacturing_cop_per_sku / NULLIF(b.mrp_ik, (0)::numeric)) * (100)::numeric)
                        END,NULL::text,'percent'::text,'Source: exact Manufacturing COP and Pricing Bridge snapshots.'::text), ('E_PROFIT'::text,'PART E: PROFIT CALCULATION'::text,540,'Profit Value: OK'::text,'Profit value for Outside Kerala after selected scheme and pricing-side deductions.'::text,'Frozen OK Margin Amount After Scheme.'::text,b.ok_profit_value,NULL::text,'currency'::text,'Source: exact Scheme Viability snapshot.'::text), ('E_PROFIT'::text,'PART E: PROFIT CALCULATION'::text,550,'Profit on Sales Realisation: OK (%)'::text,'OK profit percentage on sales realisation.'::text,'Frozen OK Margin Percentage After Scheme.'::text,b.ok_profit_percent,NULL::text,'percent'::text,'Source: exact Scheme Viability snapshot.'::text), ('E_PROFIT'::text,'PART E: PROFIT CALCULATION'::text,560,'COP Percentage on MRP OK'::text,'Manufacturing COP as a percentage of MRP OK.'::text,'Manufacturing COP ÷ MRP OK × 100.'::text,
                        CASE
                            WHEN ((b.manufacturing_cop_per_sku IS NULL) OR (NULLIF(b.mrp_ok, (0)::numeric) IS NULL)) THEN NULL::numeric
                            ELSE ((b.manufacturing_cop_per_sku / NULLIF(b.mrp_ok, (0)::numeric)) * (100)::numeric)
                        END,NULL::text,'percent'::text,'Source: exact Manufacturing COP and Pricing Bridge snapshots.'::text), ('Z_STATUS'::text,'STATUS AND TRACEABILITY'::text,900,'Cost Sheet Status'::text,'Overall costing status for the SKU.'::text,'Derived from the exact material, costing, pricing, selected-policy and Scheme Viability context.'::text,NULL::numeric,b.cost_sheet_status,'text'::text,'Source: exact-tuple Cost Sheet status.'::text), ('Z_STATUS'::text,'STATUS AND TRACEABILITY'::text,910,'Cost Sheet Note'::text,'Diagnostic note explaining whether the cost sheet is ready, blocked or review-required.'::text,'Derived from exact-tuple Cost Sheet diagnostics.'::text,NULL::numeric,b.cost_sheet_note,'text'::text,'Source: exact-tuple Cost Sheet diagnostics.'::text)) x(section_code, section_title, line_order, line_label, line_description, calculation_basis, value_numeric, value_text, value_type, source_note))) q
  WHERE ( SELECT public.fn_costing_view_allowed() AS fn_costing_view_allowed);

-- v_costing_pricing_sku_control_status_by_run owner=postgres ACL={postgres=arwdDxtm/postgres,authenticated=r/postgres,service_role=r/postgres} md5=1f309dd08980c5e9d70c9bbf708bfd21
CREATE OR REPLACE VIEW public.v_costing_pricing_sku_control_status_by_run WITH (security_invoker=true) AS
 SELECT s.period_start,
    s.snapshot_refreshed_at,
    s.sku_id,
    s.product_id,
    s.product_name,
    s.pack_size,
    s.pack_uom,
    s.material_costing_status,
    s.rm_costing_status,
    s.pm_costing_status,
    s.manufacturing_cop_status,
    s.internal_loaded_cost_status,
    s.pricing_bridge_status,
    s.selling_price_bridge_status,
    s.cost_sheet_status,
        CASE
            WHEN ((s.material_costing_status <> 'BLOCKED'::text) AND (dl.direct_labour_allocation_status = 'BLOCKED'::text) AND (dl.allocation_reason_code = 'BLOCKED_NO_VALID_EFFECTIVE_ROUTE'::text)) THEN 'DIRECT_LABOUR_ROUTE_BLOCKED'::text
            ELSE s.first_control_status
        END AS first_control_status,
        CASE
            WHEN ((s.material_costing_status <> 'BLOCKED'::text) AND (dl.direct_labour_allocation_status = 'BLOCKED'::text) AND (dl.allocation_reason_code = 'BLOCKED_NO_VALID_EFFECTIVE_ROUTE'::text)) THEN 'BLOCKER'::text
            ELSE s.control_severity
        END AS control_severity,
        CASE
            WHEN ((s.material_costing_status <> 'BLOCKED'::text) AND (dl.direct_labour_allocation_status = 'BLOCKED'::text) AND (dl.allocation_reason_code = 'BLOCKED_NO_VALID_EFFECTIVE_ROUTE'::text)) THEN 'PRODUCTION_ROUTE_MANAGER'::text
            ELSE s.recommended_ui_route
        END AS recommended_ui_route,
        CASE
            WHEN ((s.material_costing_status <> 'BLOCKED'::text) AND (dl.direct_labour_allocation_status = 'BLOCKED'::text) AND (dl.allocation_reason_code = 'BLOCKED_NO_VALID_EFFECTIVE_ROUTE'::text)) THEN 'No valid effective Production Route is available for this Product.'::text
            ELSE s.control_note
        END AS control_note,
    s.rm_blocking_line_count,
    s.pm_blocking_line_count,
    s.rm_review_rate_line_count,
    s.pm_review_rate_line_count,
    s.rm_stale_purchase_rate_line_count,
    s.pm_stale_purchase_rate_line_count,
    s.rm_stock_valuation_fallback_line_count,
    s.pm_stock_valuation_fallback_line_count,
    s.rm_manual_rate_line_count,
    s.pm_manual_rate_line_count,
    s.material_cost_per_sku,
    s.mrp_ik,
    s.mrp_ok,
    s.ik_selling_price,
    s.ok_selling_price,
    s.ik_margin_amount_before_scheme,
    s.ik_margin_percent_before_scheme,
    s.ok_margin_amount_before_scheme,
    s.ok_margin_percent_before_scheme,
    s.valuation_date,
    s.refresh_run_id
   FROM ((costing.sku_costing_control_status_snapshot s
     JOIN public.v_costing_pricing_period_run_status p ON (((p.period_start = s.period_start) AND (((s.refresh_run_id = p.displayed_run_id) OR (s.refresh_run_id = p.approved_run_id)) OR (s.refresh_run_id = p.newer_draft_run_id)))))
     LEFT JOIN costing.sku_direct_labour_allocation_snapshot dl ON (((dl.period_start = s.period_start) AND (dl.valuation_date = s.valuation_date) AND (dl.refresh_run_id = s.refresh_run_id) AND (dl.sku_id = s.sku_id))))
  WHERE ((CURRENT_USER = ANY (ARRAY['service_role'::name, 'postgres'::name])) OR public.app_has_permission('module:costing-control-center'::text, 'view'::text));
DROP FUNCTION costing_retention.fn_hidden_detail_runs();
COMMIT;
