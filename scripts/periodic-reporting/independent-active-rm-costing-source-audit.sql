-- Custodian-only diagnostic; all active production batches (not just WIP). No database objects or official close created.
-- Explicit draft costing run for 17 Dec 2026 source investigation. Do not select latest implicitly.
-- Sources are current positions, NOT a month-end capture. No monetary values or pending
-- deduction are produced. The eventual close adapter must replace current_scope with
-- independently verified frozen cutoff evidence.
WITH parameters AS (
  SELECT 160::bigint AS run_id
), current_scope AS (
  SELECT p.product_id, p.product_name, p.batch_number, p.primary_state,
         p.state_sources, p.expected_output_base_qty, p.base_uom_code,
         p.batch_size_declared, p.batch_uom, p.process_loss_pct,
         i.bmr_id, i.matches
  FROM public.v_batch_canonical_in_process_keyed p
  LEFT JOIN app_private.ei_production_bmr_identity i
    ON i.product_id=p.product_id AND i.bn=p.batch_number AND i.matches=1
  WHERE p.primary_state<>'TRANSFERRED_ONLY'
), frozen_lines AS (
  SELECT s.*, count(*) OVER (PARTITION BY s.product_id,s.source_line_key) AS line_multiplicity
  FROM costing.product_rm_material_cost_line_snapshot s
  JOIN parameters p ON p.run_id=s.refresh_run_id
), evidence AS (
  SELECT w.*, p.run_id, s.id AS snapshot_line_id, s.source_line_key,
    s.root_bom_id,s.valuation_date,s.product_base_uom,s.reference_output_uom_code,
    s.consume_stock_item_id,s.consume_stock_item_name,s.consume_uom_id,s.consume_uom_code,
    s.purchase_stock_item_id,s.purchase_stock_item_name,s.purchase_uom_id,s.purchase_uom_code,
    s.qty_consume_form_per_base_unit,s.qty_purchase_form_per_base_unit,
    s.form_conversion_id,s.form_conversion_status,s.explosion_path,s.is_optional,
    s.selected_rate,s.selected_uom_id,s.rate_source,s.rate_resolution_status,
    s.approval_block_flag,s.calculation_warning_flag,s.line_multiplicity,
    CASE
      WHEN w.bmr_id IS NULL OR w.matches IS DISTINCT FROM 1 THEN 'BMR_IDENTITY_MISSING'
      WHEN s.id IS NULL THEN 'BOM_SNAPSHOT_MISSING'
      WHEN s.source_line_key IS NULL OR s.line_multiplicity<>1 THEN 'LINE_IDENTITY_AMBIGUOUS'
      WHEN w.expected_output_base_qty IS NULL OR w.expected_output_base_qty<=0
        OR nullif(lower(btrim(w.base_uom_code)),'') IS NULL
        OR lower(btrim(w.base_uom_code)) IS DISTINCT FROM lower(btrim(s.product_base_uom))
        OR lower(btrim(s.reference_output_uom_code)) IS DISTINCT FROM lower(btrim(s.product_base_uom))
        THEN 'OUTPUT_BASIS_UNRESOLVED'
      WHEN s.is_optional IS NULL THEN 'OPTIONAL_STATUS_UNKNOWN'
      WHEN s.is_optional THEN 'OPTIONAL_REQUIRES_BATCH_EVIDENCE'
      WHEN s.calculation_warning_flag IS DISTINCT FROM false
        OR s.consume_stock_item_id IS NULL OR s.purchase_stock_item_id IS NULL
        OR s.consume_uom_id IS NULL OR s.purchase_uom_id IS NULL
        OR s.qty_consume_form_per_base_unit IS NULL OR s.qty_consume_form_per_base_unit<=0
        OR s.qty_purchase_form_per_base_unit IS NULL OR s.qty_purchase_form_per_base_unit<=0
        THEN 'REQUIREMENT_LINE_UNRESOLVED'
      ELSE 'REQUIREMENT_LINE_PRESENT'
    END AS requirement_status,
    CASE
      WHEN s.id IS NULL THEN 'BOM_SNAPSHOT_MISSING'
      WHEN s.selected_rate IS NULL OR s.selected_rate<0
        OR s.approval_block_flag IS DISTINCT FROM false
        OR s.rate_resolution_status IS DISTINCT FROM 'RESOLVED' THEN 'RATE_UNRESOLVED'
      WHEN s.selected_uom_id IS NULL THEN 'RATE_UOM_PROVENANCE_MISSING'
      WHEN s.selected_uom_id IS DISTINCT FROM s.purchase_uom_id THEN 'RATE_UOM_MISMATCH'
      ELSE 'RATE_LINE_PRESENT'
    END AS rate_status
  FROM current_scope w CROSS JOIN parameters p
  LEFT JOIN frozen_lines s ON s.product_id=w.product_id
), result AS (
  SELECT *, CASE WHEN requirement_status='REQUIREMENT_LINE_PRESENT'
    -- Costing BOM already incorporates process loss in per-net-output quantities.
    -- Use canonical expected net output, not gross declared BMR size.
    THEN expected_output_base_qty*qty_purchase_form_per_base_unit END
    AS full_batch_standard_purchase_requirement,
    CASE WHEN cardinality(state_sources)=1 AND state_sources[1]='wip'
      THEN 'WIP_ONLY'
      WHEN primary_state='MIXED' THEN 'MIXED_REQUIRES_RESIDUAL_ALLOCATION'
      ELSE 'WIP_WITH_TRANSFER_REQUIRES_RESIDUAL_ALLOCATION' END AS stage_allocation_status,
    false AS bank_valuation_qualified
  FROM evidence
)
SELECT * FROM result ORDER BY product_id,batch_number,source_line_key;
