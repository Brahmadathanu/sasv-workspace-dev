create or replace view public.v_inv_consumption_month_scoped with (security_invoker=true) as
 WITH agg AS (
         SELECT l.company,
            l.inv_stock_item_id AS item_id,
            date_trunc('month'::text, l.voucher_date::timestamp with time zone)::date AS month_start,
            COALESCE(sum(
                CASE
                    WHEN r.id IS NOT NULL THEN r.consumption_delta
                    ELSE l.consumption_sign::numeric * abs(l.qty_norm_signed)
                END) FILTER (WHERE l.norm_status = 'OK'::text), 0::numeric) AS consumed_qty,
            COALESCE(sum(l.wastage_sign::numeric * abs(l.qty_norm_signed)) FILTER (WHERE l.norm_status = 'OK'::text), 0::numeric) AS wastage_qty,
            COALESCE(sum(
                CASE
                    WHEN r.id IS NOT NULL THEN r.consumption_delta
                    ELSE l.replenishment_sign::numeric * abs(l.qty_norm_signed)
                END) FILTER (WHERE l.norm_status = 'OK'::text), 0::numeric) AS replenishment_qty,
            COALESCE(sum(abs(l.qty_norm_signed)) FILTER (WHERE l.movement_class = 'adjustment_positive'::text AND l.norm_status = 'OK'::text), 0::numeric) AS adjustment_positive_qty,
            COALESCE(sum(abs(l.qty_norm_signed)) FILTER (WHERE l.movement_class = 'adjustment_negative'::text AND l.norm_status = 'OK'::text), 0::numeric) AS adjustment_negative_qty,
            count(*) FILTER (WHERE
                CASE
                    WHEN r.id IS NOT NULL THEN r.return_status <> 'VERIFIED_RETURN'::text
                    ELSE l.classification_status = 'UNCLASSIFIED'::text
                END) AS unclassified_lines,
            count(*) FILTER (WHERE l.norm_status <> 'OK'::text AND (l.movement_class <> ALL (ARRAY['production_stub'::text, 'order_no_stock_effect'::text]))) AS unnormalised_lines,
            count(*) FILTER (WHERE l.norm_status <> 'OK'::text AND (l.consumption_sign <> 0 OR l.replenishment_sign <> 0)) AS consumption_uom_issues
           FROM inv_movement_line l
             LEFT JOIN v_inv_movement_return_projection r ON r.id = l.id
          WHERE l.inv_stock_item_id IS NOT NULL
          GROUP BY l.company, l.inv_stock_item_id, (date_trunc('month'::text, l.voucher_date::timestamp with time zone)::date)
        ), scopes as materialized (
    select company,date_trunc('month',voucher_date)::date month_start,
        scope_kind,affected_items,category_code,group_code,count(*)::bigint lines
    from public.v_inv_movement_demand_scope_shadow where scope_kind<>'FINISHED_GOODS'
    group by 1,2,3,4,5,6
), global_counts as (
    select company,month_start,sum(lines)::bigint lines from scopes where scope_kind='GLOBAL' group by 1,2
), target_counts as (
    select s.company,s.month_start,i.stock_item_id,sum(s.lines)::bigint lines
    from scopes s join public.v_inv_stock_item_with_class i
      on (s.scope_kind in ('ITEM','CANDIDATES') and i.stock_item_id=any(s.affected_items))
      or (s.scope_kind='CATEGORY' and i.category_code=s.category_code
          and (s.group_code is null or i.group_code=s.group_code))
    group by 1,2,3
), non_demand as (
    select l.company,date_trunc('month',l.voucher_date)::date month_start,count(*) lines
    from public.inv_movement_line l
    left join public.v_inv_movement_fg_line_shadow f on f.id=l.id
    where l.inv_stock_item_id is null and f.id is null
      and l.movement_class not in ('production_stub','order_no_stock_effect')
      and (l.consumption_sign<>0 or l.replenishment_sign<>0 or l.classification_status='UNCLASSIFIED') is not true
    group by 1,2
)
 SELECT i.id AS inv_stock_item_id,
    mc.month_start,
    mc.expected_company,
    mc.is_elapsed,
    mc.extraction_complete,
    COALESCE(a.consumed_qty, 0::numeric) AS consumed_qty,
    COALESCE(a.wastage_qty, 0::numeric) AS wastage_qty,
    COALESCE(a.replenishment_qty, 0::numeric) AS replenishment_qty,
    COALESCE(a.adjustment_positive_qty, 0::numeric) AS adjustment_positive_qty,
    COALESCE(a.adjustment_negative_qty, 0::numeric) AS adjustment_negative_qty,
    COALESCE(a.unclassified_lines, 0::bigint) AS unclassified_lines,
    COALESCE(a.unnormalised_lines, 0::bigint) AS unnormalised_lines,
    (coalesce(g.lines,0::bigint)+coalesce(t.lines,0::bigint)) AS month_unmapped_relevant_lines,
    mc.is_elapsed AND mc.extraction_complete AND (coalesce(g.lines,0::bigint)+coalesce(t.lines,0::bigint)) = 0 AND COALESCE(a.unclassified_lines, 0::bigint) = 0 AND COALESCE(a.consumption_uom_issues, 0::bigint) = 0 AS month_valid,
        CASE
            WHEN NOT mc.is_elapsed THEN 'MONTH_IN_PROGRESS'::text
            WHEN NOT mc.extraction_complete THEN 'INCOMPLETE_EXTRACTION'::text
            WHEN (coalesce(g.lines,0::bigint)+coalesce(t.lines,0::bigint)) > 0 THEN 'UNRESOLVED_IDENTITIES'::text
            WHEN COALESCE(a.unclassified_lines, 0::bigint) > 0 THEN 'CLASSIFICATION_INCOMPLETE'::text
            WHEN COALESCE(a.consumption_uom_issues, 0::bigint) > 0 THEN 'UOM_INCOMPLETE'::text
            WHEN COALESCE(a.consumed_qty, 0::numeric) = 0::numeric THEN 'VERIFIED_ZERO'::text
            ELSE 'VALID'::text
        END AS month_status,
    COALESCE(a.consumption_uom_issues, 0::bigint) AS consumption_unnormalised_lines,
    coalesce(n.lines,0::bigint) AS month_unmapped_non_demand_lines
   FROM inv_stock_item i
     CROSS JOIN v_inv_movement_month_coverage mc
     LEFT JOIN agg a ON a.company = mc.expected_company AND a.item_id = i.id AND a.month_start = mc.month_start
     LEFT JOIN global_counts g ON g.company=mc.expected_company AND g.month_start=mc.month_start
     LEFT JOIN target_counts t ON t.company=mc.expected_company AND t.month_start=mc.month_start AND t.stock_item_id=i.id
     LEFT JOIN non_demand n ON n.company=mc.expected_company AND n.month_start=mc.month_start
  WHERE (EXISTS ( SELECT 1
           FROM inv_stock_item_class_map cm
             JOIN inv_class_category c ON c.id = cm.category_id
          WHERE cm.stock_item_id = i.id AND (c.code = ANY (ARRAY['RM'::text, 'PM'::text, 'IND'::text]))));
