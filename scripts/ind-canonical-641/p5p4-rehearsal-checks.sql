-- One JSON row of counts and pass/fail flags only (no names, quantities or values).  Read-only; used by p5p4-rehearse.sql and the P4 local run.
WITH g AS (SELECT queue_month m FROM app_private.material_refresh_generation ORDER BY generation_id DESC LIMIT 1),
p AS MATERIALIZED (SELECT * FROM periodic_private.material_shortage_population_v1()),
-- the same population worked out directly from the reservation sets, independently of the population function
d AS MATERIALIZED (
  SELECT kind, id, bool_or(unc IS NULL) unknown, count(DISTINCT (product_id,batch_number)) FILTER (WHERE unc>0) short_b, sum(unc) FILTER (WHERE unc>0) short_qty
  FROM (SELECT 'RM'::text kind, r.rm_stock_item_id id, r.product_id, r.batch_number, r.uncovered_qty unc
          FROM public.rm_reservation_snapshot_current_month r, g WHERE r.month_start=g.m AND r.rm_stock_item_id IS NOT NULL
        UNION ALL SELECT 'PM', r.pm_stock_item_id, r.product_id, r.batch_number, r.uncovered_qty
          FROM public.pm_reservation_snapshot_current_month r, g WHERE r.month_start=g.m AND r.pm_stock_item_id IS NOT NULL AND r.is_optional_pm IS NOT TRUE) x
  GROUP BY kind, id),
ind AS (SELECT stock_item_id id, sum(remaining_qty) qty FROM public.v_proc_indent_line_balance WHERE remaining_qty>0 GROUP BY 1),
pr AS MATERIALIZED (SELECT periodic_private.material_priority_v1('[]','{"state":"ESTABLISHED","items":[]}',true) j),
ip AS MATERIALIZED (SELECT periodic_private.ind_priority_v1(true) j)
SELECT jsonb_build_object(
  'generation_state', periodic_private.material_generation_v1()->>'state',
  'materials', (SELECT jsonb_object_agg(kind, n) FROM (SELECT kind, count(*) n FROM p GROUP BY kind) z),
  'short', (SELECT jsonb_object_agg(kind, n) FROM (SELECT kind, count(*) n FROM p WHERE state='SHORT' GROUP BY kind) z),
  'coverage', (SELECT jsonb_object_agg(coverage, n) FROM (SELECT coverage, count(*) n FROM p WHERE state='SHORT' GROUP BY coverage) z),
  'not_assessed', (SELECT jsonb_object_agg(reason, n) FROM (SELECT reason, count(*) n FROM p WHERE state='NOT_ASSESSED' GROUP BY reason) z),
  'every_queue_material_once', (SELECT count(*) FROM d)=(SELECT count(*) FROM p) AND NOT EXISTS(SELECT 1 FROM p GROUP BY kind, stock_item_id HAVING count(*)>1),
  'short_set_matches_direct', NOT EXISTS((SELECT kind, id, short_b, short_qty FROM d WHERE NOT unknown AND short_b>0)
      EXCEPT (SELECT kind, stock_item_id, batches_short, short_qty FROM p WHERE state='SHORT'))
    AND (SELECT count(*) FROM d WHERE NOT unknown AND short_b>0)=(SELECT count(*) FROM p WHERE state='SHORT'),
  'uncovered_matches_direct', NOT EXISTS(SELECT 1 FROM p JOIN d ON d.kind=p.kind AND d.id=p.stock_item_id LEFT JOIN ind ON ind.id=p.stock_item_id
      WHERE p.coverage IN ('FULL','PART','NONE') AND p.uncovered_qty IS DISTINCT FROM greatest(d.short_qty-coalesce(ind.qty,0),0)),
  'classes_add_up', (SELECT count(*) FILTER (WHERE coverage IN ('FULL','PART','NONE','NOT_ASSESSED'))=count(*) FROM p WHERE state='SHORT'),
  'rank_is_complete', (SELECT coalesce(max(impact_rank),0)=count(*) AND count(DISTINCT impact_rank)=count(*) FROM p WHERE state='SHORT'),
  'report_block_has_no_restricted_fields', (SELECT j::text !~* '"[a-z_]*(qty|quantity|indent|uncovered|value|coverage|amount)[a-z_]*"\s*:' FROM pr),
  'indirect_restricted_without_permission', (SELECT coalesce(bool_and(i->'outstanding_indent_qty'='null' AND i->'net_requirement_qty'='null'),true) FROM ip, jsonb_array_elements(ip.j->'items') i),
  'indirect_items', (SELECT jsonb_array_length(j->'items') FROM ip),
  'report_block_bytes', (SELECT length(j::text) FROM pr),
  'supply_position_state', periodic_private.material_supply_position_v1(NULL, (SELECT m FROM g))->>'state'
) AS checks;
