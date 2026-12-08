-- Route only the IAM-gated opt-in RPCs through the faster live evidence query.
-- Preserve the reviewed shared view chain for existing readers during Approval C.
SET LOCAL lock_timeout = '3s';
SET LOCAL search_path = public, pg_catalog;

-- Corroborate only candidates that need sales evidence. Two distinct nonzero
-- posted days are sufficient, and every voucher-specific evidence predicate
-- remains bound to its original source line and supporting records.
CREATE VIEW app_private.inv_movement_fg_line_preview AS
WITH pairs AS MATERIALIZED (
         SELECT inv_movement_line.company,
            inv_movement_line.voucher_guid,
            inv_movement_line.tally_item_name,
            inv_movement_line.uom_orig,
            inv_movement_line.qty_orig
           FROM inv_movement_line
          WHERE inv_movement_line.inv_stock_item_id IS NULL AND (inv_movement_line.voucher_type = ANY (ARRAY['Material In'::text, 'Material Out'::text])) AND inv_movement_line.voucher_shape = 'BOTH'::text AND inv_movement_line.qty_orig > 0::numeric AND inv_movement_line.godown ~* '^(Head Office Depot|Kozhikode Depot|Exhibition|FG Production Return|Santhigiri Fest Stall($| - (Flower Show|Amusement Park)$))'::text
          GROUP BY inv_movement_line.company, inv_movement_line.voucher_guid, inv_movement_line.tally_item_name, inv_movement_line.uom_orig, inv_movement_line.qty_orig
         HAVING count(DISTINCT inv_movement_line.direction) = 2 AND count(DISTINCT inv_movement_line.godown) = 2 AND (count(*) = 2 OR inv_movement_line.company = 'SASV 2026-2027'::text AND inv_movement_line.voucher_guid = '750e8aaf-4355-4afd-869c-7ad826df5c40-001479ce'::text AND inv_movement_line.tally_item_name = 'NEELIBHRINGADI KERAM 200 ML'::text AND inv_movement_line.uom_orig = 'Btl'::text AND count(*) FILTER (WHERE inv_movement_line.direction = 'IN'::text AND inv_movement_line.godown = 'Exhibition - TVM'::text) = 2 AND count(*) FILTER (WHERE inv_movement_line.direction = 'OUT'::text AND inv_movement_line.godown = 'Head Office Depot - IK'::text) = 2 AND array_agg(inv_movement_line.line_hash ORDER BY inv_movement_line.line_hash) = ARRAY['2fcf15aa6b80b2762195aa74d4e1582d6136477ade316b1c94d9b9ba0e913dd0'::text, '8d7087a0f5ccecb134dd4b0a9db5da6211a7d138782a2175c2dd2f01770f123d'::text, 'ef02d1426c66a0cc55d2832211b58eae8cc185559497a0bf03bc0acf83be039a'::text, 'fda85b8e455e852619b3fa0d4ac23146c42854beebb1059a0f2c7e13cc05d0f9'::text])
        ), eligible AS MATERIALIZED (
         SELECT l.id, l.company, l.voucher_date, l.voucher_type, l.voucher_number,
            l.voucher_shape, l.narration, l.tally_item_name, l.godown,
            l.direction, l.uom_orig, l.line_hash,
                CASE
                    WHEN l.voucher_type = 'POS'::text AND l.direction = 'OUT'::text OR l.voucher_type = 'Receipt Note : Kkd'::text AND l.direction = 'IN'::text OR l.voucher_type = 'Receipt Note : Tvm'::text AND l.direction = 'IN'::text THEN 'SALE_CORROBORATED'::text
                    WHEN l.voucher_type = 'Receipt Note Production'::text AND l.direction = 'IN'::text AND l.voucher_shape = 'IN_ONLY'::text AND l.godown ~* '^FG Production Return'::text THEN 'FG_RETURN_LOCATION'::text
                    WHEN l.voucher_type = 'Production Return'::text AND l.direction = 'OUT'::text AND l.voucher_shape = 'OUT_ONLY'::text AND l.godown ~* '^(Head Office Depot|Kozhikode Depot|FG Production Return)'::text THEN 'FG_RETURN_LOCATION'::text
                    WHEN (l.voucher_type = ANY (ARRAY['Stock Journal : Tvm'::text, 'Stock Journal : Kkd'::text])) AND l.entry_mode = 'Use for Stock Journal'::text AND l.godown ~* '^(Head Office Depot|Kozhikode Depot|Exhibition)'::text THEN 'DEPOT_JOURNAL'::text
                    WHEN (l.voucher_type = ANY (ARRAY['Material In'::text, 'Material Out'::text])) AND l.voucher_shape = 'BOTH'::text AND l.godown ~* '^(Head Office Depot|Kozhikode Depot|Exhibition|FG Production Return|Santhigiri Fest Stall($| - (Flower Show|Amusement Park)$))'::text AND p.company IS NOT NULL THEN 'PAIRED_DEPOT_MOVEMENT'::text
                    WHEN (l.voucher_type = 'Purchase'::text AND l.direction = 'IN'::text OR l.voucher_type = 'Purchase Return'::text AND l.direction = 'OUT'::text) AND l.entry_mode = 'Item Invoice'::text AND l.godown ~* '^(Head Office Depot|Kozhikode Depot)'::text AND (EXISTS ( SELECT 1
                       FROM tally_purchases_vreg_snapshot p_1
                      WHERE p_1.voucher_date = l.voucher_date AND p_1.tally_item_name = l.tally_item_name AND p_1.godown_label = l.godown)) THEN 'SALE_CORROBORATED'::text
                    ELSE NULL::text
                END AS evidence
           FROM inv_movement_line l
             LEFT JOIN pairs p ON p.company = l.company AND p.voucher_guid = l.voucher_guid AND p.tally_item_name = l.tally_item_name AND p.uom_orig = l.uom_orig AND p.qty_orig = l.qty_orig
          WHERE l.inv_stock_item_id IS NULL AND l.uom_orig IS NOT NULL AND (l.voucher_type = ANY (ARRAY['POS'::text, 'Receipt Note : Kkd'::text, 'Receipt Note : Tvm'::text, 'Receipt Note Production'::text, 'Production Return'::text, 'Stock Journal : Tvm'::text, 'Stock Journal : Kkd'::text, 'Material In'::text, 'Material Out'::text, 'Purchase'::text, 'Purchase Return'::text])) AND (l.movement_class <> ALL (ARRAY['production_stub'::text, 'order_no_stock_effect'::text]))
        ), classified AS MATERIALIZED (
         SELECT e.*, normalise_alias_key(e.tally_item_name) AS name_key
         FROM eligible e
         WHERE e.evidence IS NOT NULL
           AND e.company IS NOT NULL AND e.voucher_date IS NOT NULL
           AND e.tally_item_name IS NOT NULL AND e.voucher_type IS NOT NULL
           AND e.direction IS NOT NULL AND e.uom_orig IS NOT NULL
        ), sku AS MATERIALIZED (
         SELECT normalise_alias_key(s_1.alias_text) AS name_key,
            (array_agg(DISTINCT s_1.sku_id))[1] AS sku_id
           FROM sku_aliases s_1
          GROUP BY (normalise_alias_key(s_1.alias_text))
         HAVING count(DISTINCT s_1.sku_id) = 1
        ), sku_keys AS MATERIALIZED (
         SELECT DISTINCT normalise_alias_key(a.alias_text) AS name_key
           FROM sku_aliases a
        ), material_names AS MATERIALIZED (
         SELECT normalise_alias_key(i.name) AS name_key
           FROM inv_stock_item i
        UNION
         SELECT a.alias_key
           FROM inv_stock_item_alias a
          WHERE a.source_system = 'tally'::text
        UNION
         SELECT normalise_alias_key(l.tally_item_name) AS normalise_alias_key
           FROM ( SELECT DISTINCT inv_movement_line.tally_item_name
                   FROM inv_movement_line
                  WHERE inv_movement_line.consumption_sign <> 0 OR (inv_movement_line.voucher_type = ANY (ARRAY['Wastage'::text, 'Stock Journal : RMS'::text, 'Receipt Note - WH'::text]))) l
        ), candidate_names AS MATERIALIZED (
         SELECT DISTINCT c_1.company,
            c_1.tally_item_name,
            c_1.uom_orig
           FROM classified c_1
          WHERE NOT (EXISTS ( SELECT 1
                   FROM material_names m
                  WHERE m.name_key = c_1.name_key))
            AND (c_1.evidence = 'SALE_CORROBORATED' OR NOT EXISTS (
              SELECT 1 FROM sku_keys k WHERE k.name_key = c_1.name_key
            ))
        ), sales AS MATERIALIZED (
         SELECT c.company, c.tally_item_name, c.uom_orig,
           CASE WHEN NOT EXISTS (
             SELECT 1 FROM sku_keys k WHERE k.name_key = normalise_alias_key(c.tally_item_name)
           ) THEN (
             SELECT count(*) = 2
             FROM (
               SELECT DISTINCT e.voucher_date
               FROM inv_movement_unmapped_evidence e
               WHERE e.company = c.company
                 AND e.tally_item_name = c.tally_item_name AND e.uom_orig = c.uom_orig
                 AND e.movement_class = 'sales' AND e.direction = 'OUT'
                 AND EXISTS (
                   SELECT 1 FROM tally_sales_vreg_snapshot l
                   WHERE l.voucher_date = e.voucher_date
                     AND l.tally_item_name = e.tally_item_name AND abs(l.act_qty_value) > 0
                 )
               ORDER BY e.voucher_date
               LIMIT 2
             ) days
           ) ELSE false END AS historical_name
         FROM candidate_names c
         WHERE EXISTS (
           SELECT 1 FROM inv_movement_unmapped_evidence e
           WHERE e.company = c.company
             AND e.tally_item_name = c.tally_item_name AND e.uom_orig = c.uom_orig
             AND e.movement_class = 'sales' AND e.direction = 'OUT'
         )
        )
 SELECT e.id,
    e.company,
    e.voucher_date,
    e.line_hash,
    e.evidence
   FROM classified e
     LEFT JOIN sku s ON s.name_key = e.name_key
     LEFT JOIN sales x ON x.company = e.company AND x.tally_item_name = e.tally_item_name AND x.uom_orig = e.uom_orig
  WHERE NOT EXISTS (SELECT 1 FROM material_names m WHERE m.name_key = e.name_key) AND (s.sku_id IS NOT NULL OR e.line_hash = '0dd20782981f2494192ec9bb2ada8d446dcb6f5d802522c775be6ea9839fe138'::text AND e.voucher_type = 'Production Return'::text AND e.direction = 'OUT'::text AND e.voucher_shape = 'OUT_ONLY'::text AND e.godown = 'Head Office Depot - IK'::text AND e.uom_orig = 'Kg.'::text AND e.voucher_number = 'PR/057'::text AND e.narration = 'Not received goods'::text AND (EXISTS ( SELECT 1
           FROM tally_sales_vreg_snapshot sale
          WHERE sale.tally_item_name = e.tally_item_name AND sale.godown_label = e.godown AND sale.voucher_date = '2026-06-11'::date AND sale.act_qty_value > 0::numeric)) AND (EXISTS ( SELECT 1
           FROM inv_movement_unmapped_evidence sale
          WHERE sale.company = e.company AND sale.tally_item_name = e.tally_item_name AND sale.uom_orig = e.uom_orig AND sale.movement_class = 'sales'::text AND sale.direction = 'OUT'::text AND sale.voucher_date = '2026-06-11'::date)) OR (e.line_hash = ANY (ARRAY['67508ecec8452cdea966f768da3720116c59f13989067c148c6daae743cfbb66'::text, '196fd3091d82d795579aaca1e07b37799928d290e011151406778547037a2fd1'::text, '292a488dcd47f5ad5b7768cb478c1f1b31abdf085e48afc7f2e042cca4dc70fc'::text, 'edef22558a4979a5b5c599333ce8643c080b5bf795f1be9a20da3257e028deaa'::text, 'b55c80b862848e080f9bd1c8f684616d323839c17e18f6ab415a05e09cdabe9d'::text, '589a2d8229819086d95b75d9d6e5e0440bc8b553f15a745a7fb0186e599dbc5b'::text, 'bcd737c2f97656c7629ae3cba01fe887bf6f6035195ec3ab512ff9e46ea8ce30'::text, 'c2258c013e0cf19bebe91eeadcb074068b89a50b001b0e8d3840a7a09f28fe5c'::text, '75f4d460d2309b1953e96883f7b04baaa710978a822008010427619a8b286c65'::text, '594cfc49c4ca0f131bf96b6ce853eb66276487d3fb369812fe06e4c74d8d486b'::text, '463a2bc82286fe42096f5f2ba658ddde9f6978bf0327ffd903df70182b72d998'::text, '99ea37d85b7762d912a702714cedc819f84990b557a22993286fce06034f1ee5'::text, '1d04edaee1232aa3d4b95ee77aa81f95fb4945bdfbea89099b512683476b2946'::text, '643f64a4e2b407d78154c18a70003fe1724527c3beff7698ccafe5b353ef5f9c'::text, '534f9de181ae125e57fc0822c51435272e598fb0691ce9f100b134f7cd0124da'::text, 'ce9b170a22a4879360bb725dddfcc73cccd57b84a5652c31b2d0d58df678829a'::text, '8ff31c5ea4b85d8b98a26ab51ba65c8ead1bab1c2c0935811537fb37debbdea6'::text, 'e819ac3a9fdd503dcbc74c1b484e71d9bf05c5f9b761ccc0b61499b2528abfe2'::text, '67b31c1b69f847d08f57b65da35da178b8941a7eb6424f11c8e4e5fad6f4a8cf'::text, 'd388890f0412733301cf85f5b942c947f8b8e06e744378008a7821c7d7de3c89'::text, 'f86c00eacd33e77debcdec59601f707270a6bf4496c30d3a4dbe7e717c5af084'::text, '6236755244a4c950c7144f3c6c9ebd59a1bce2da83b1fc3c0cabb314e1bd0bb0'::text, 'fb0ede4864a7e4a7a0e4bb3513022bbc7cf1fd62f19730890d4754e78e58fe39'::text, 'e30779f6cac90ea86109ef56495d8e15519aebd16414fcc1d79b406173dc1592'::text, '779961fe45ee677c8f127861cfb2ad9ece762bb0d63f47120336dd9ab366aa5b'::text, '9c7a86f6844170ab4a0dabc644efb648cabd9de132531ffb283103a48b4a73fd'::text, 'f53d80521b003a64266bd564d7b9ac3cd4a386493038ac485a1b4ca7b36bb30c'::text, '4801666960a87483e9da51abdc204cce85b838f173cd87bca4ec9e737753c205'::text])) AND e.voucher_type = 'Production Return'::text AND e.direction = 'OUT'::text AND e.voucher_shape = 'OUT_ONLY'::text AND e.godown = 'Head Office Depot - IK'::text AND e.uom_orig = 'Kg.'::text AND e.narration = 'Being non salable anagadi returnfrom total shoppy pdd/shcp/return/229/26'::text AND (EXISTS ( SELECT 1
           FROM inv_movement_unmapped_evidence sale
             JOIN tally_sales_vreg_snapshot posted ON posted.tally_item_name = sale.tally_item_name AND posted.voucher_date = sale.voucher_date
          WHERE sale.company = e.company AND sale.tally_item_name = e.tally_item_name AND sale.uom_orig = e.uom_orig AND sale.movement_class = 'sales'::text AND sale.direction = 'OUT'::text AND sale.voucher_date < e.voucher_date AND abs(posted.act_qty_value) > 0::numeric)) OR (e.line_hash IN ( SELECT l.line_hash
           FROM inv_movement_line l
          WHERE l.id = e.id AND l.company = 'SASV 2026-2027'::text AND l.voucher_date = '2026-11-12'::date AND l.voucher_number = 'PR/061'::text AND l.tally_item_name = 'VEMBADAPATTA THAILAM 100 ML'::text AND l.uom_orig = 'Btl'::text AND l.godown = 'Head Office Depot - IK'::text AND l.narration = 'Being medicinereturn to production due to damage as 12/11/26'::text)) AND (EXISTS ( SELECT 1
           FROM tally_sales_vreg_snapshot sale
          WHERE sale.tally_item_name = e.tally_item_name AND sale.voucher_date <= e.voucher_date AND abs(sale.act_qty_value) > 0::numeric)) OR x.historical_name IS TRUE) AND (e.evidence <> 'SALE_CORROBORATED'::text OR x.company IS NOT NULL);

CREATE VIEW app_private.inv_consumption_month_preview AS
WITH fg AS MATERIALIZED (SELECT * FROM app_private.inv_movement_fg_line_preview), demand_scope AS (
SELECT l.id,
    l.company,
    l.voucher_guid,
    l.line_key,
    l.voucher_date,
    l.line_hash,
    l.tally_item_name,
    l.voucher_type,
        CASE
            WHEN f.id IS NOT NULL THEN 'FINISHED_GOODS'::text
            ELSE COALESCE(s.scope_kind, 'GLOBAL'::text)
        END AS scope_kind,
    s.affected_items,
    s.category_code,
    s.group_code,
    COALESCE(f.evidence, s.evidence) AS evidence
   FROM inv_movement_line l
     LEFT JOIN fg f ON f.id = l.id
     LEFT JOIN inv_movement_demand_scope s ON s.company = l.company AND s.voucher_guid = l.voucher_guid AND s.line_key = l.line_key AND s.voucher_date = l.voucher_date AND s.line_hash = l.line_hash AND s.master_hash = inv_movement_scope_master_hash(l.tally_item_name, s.affected_items || s.evidence_item_ids, s.category_code, s.group_code)
  WHERE l.inv_stock_item_id IS NULL AND (l.movement_class <> ALL (ARRAY['production_stub'::text, 'order_no_stock_effect'::text])) AND (l.consumption_sign <> 0 OR l.replenishment_sign <> 0 OR l.classification_status = 'UNCLASSIFIED'::text)
), agg AS (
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
        ), scopes AS MATERIALIZED (
         SELECT v_inv_movement_demand_scope_shadow.company,
            date_trunc('month'::text, v_inv_movement_demand_scope_shadow.voucher_date::timestamp with time zone)::date AS month_start,
            v_inv_movement_demand_scope_shadow.scope_kind,
            v_inv_movement_demand_scope_shadow.affected_items,
            v_inv_movement_demand_scope_shadow.category_code,
            v_inv_movement_demand_scope_shadow.group_code,
            count(*) AS lines
           FROM demand_scope v_inv_movement_demand_scope_shadow
          WHERE v_inv_movement_demand_scope_shadow.scope_kind <> 'FINISHED_GOODS'::text
          GROUP BY v_inv_movement_demand_scope_shadow.company, (date_trunc('month'::text, v_inv_movement_demand_scope_shadow.voucher_date::timestamp with time zone)::date), v_inv_movement_demand_scope_shadow.scope_kind, v_inv_movement_demand_scope_shadow.affected_items, v_inv_movement_demand_scope_shadow.category_code, v_inv_movement_demand_scope_shadow.group_code
        ), global_counts AS (
         SELECT scopes.company,
            scopes.month_start,
            sum(scopes.lines)::bigint AS lines
           FROM scopes
          WHERE scopes.scope_kind = 'GLOBAL'::text
          GROUP BY scopes.company, scopes.month_start
        ), target_counts AS (
         SELECT s.company,
            s.month_start,
            i_1.stock_item_id,
            sum(s.lines)::bigint AS lines
           FROM scopes s
             JOIN v_inv_stock_item_with_class i_1 ON (s.scope_kind = ANY (ARRAY['ITEM'::text, 'CANDIDATES'::text])) AND (i_1.stock_item_id = ANY (s.affected_items)) OR s.scope_kind = 'CATEGORY'::text AND i_1.category_code = s.category_code AND (s.group_code IS NULL OR i_1.group_code = s.group_code)
          GROUP BY s.company, s.month_start, i_1.stock_item_id
        ), non_demand AS (
         SELECT l.company,
            date_trunc('month'::text, l.voucher_date::timestamp with time zone)::date AS month_start,
            count(*) AS lines
           FROM inv_movement_line l
             LEFT JOIN fg f ON f.id = l.id
          WHERE l.inv_stock_item_id IS NULL AND f.id IS NULL AND (l.movement_class <> ALL (ARRAY['production_stub'::text, 'order_no_stock_effect'::text])) AND (l.consumption_sign <> 0 OR l.replenishment_sign <> 0 OR l.classification_status = 'UNCLASSIFIED'::text) IS NOT TRUE
          GROUP BY l.company, (date_trunc('month'::text, l.voucher_date::timestamp with time zone)::date)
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
    COALESCE(g.lines, 0::bigint) + COALESCE(t.lines, 0::bigint) AS month_unmapped_relevant_lines,
    mc.is_elapsed AND mc.extraction_complete AND (COALESCE(g.lines, 0::bigint) + COALESCE(t.lines, 0::bigint)) = 0 AND COALESCE(a.unclassified_lines, 0::bigint) = 0 AND COALESCE(a.consumption_uom_issues, 0::bigint) = 0 AS month_valid,
        CASE
            WHEN NOT mc.is_elapsed THEN 'MONTH_IN_PROGRESS'::text
            WHEN NOT mc.extraction_complete THEN 'INCOMPLETE_EXTRACTION'::text
            WHEN (COALESCE(g.lines, 0::bigint) + COALESCE(t.lines, 0::bigint)) > 0 THEN 'UNRESOLVED_IDENTITIES'::text
            WHEN COALESCE(a.unclassified_lines, 0::bigint) > 0 THEN 'CLASSIFICATION_INCOMPLETE'::text
            WHEN COALESCE(a.consumption_uom_issues, 0::bigint) > 0 THEN 'UOM_INCOMPLETE'::text
            WHEN COALESCE(a.consumed_qty, 0::numeric) = 0::numeric THEN 'VERIFIED_ZERO'::text
            ELSE 'VALID'::text
        END AS month_status,
    COALESCE(a.consumption_uom_issues, 0::bigint) AS consumption_unnormalised_lines,
    COALESCE(n.lines, 0::bigint) AS month_unmapped_non_demand_lines
   FROM inv_stock_item i
     CROSS JOIN v_inv_movement_month_coverage mc
     LEFT JOIN agg a ON a.company = mc.expected_company AND a.item_id = i.id AND a.month_start = mc.month_start
     LEFT JOIN global_counts g ON g.company = mc.expected_company AND g.month_start = mc.month_start
     LEFT JOIN target_counts t ON t.company = mc.expected_company AND t.month_start = mc.month_start AND t.stock_item_id = i.id
     LEFT JOIN non_demand n ON n.company = mc.expected_company AND n.month_start = mc.month_start
  WHERE (EXISTS ( SELECT 1
           FROM inv_stock_item_class_map cm
             JOIN inv_class_category c ON c.id = cm.category_id
          WHERE cm.stock_item_id = i.id AND (c.code = ANY (ARRAY['RM'::text, 'PM'::text, 'IND'::text]))));

CREATE VIEW app_private.inv_consumption_rate_preview AS
WITH clock AS (
         SELECT (now() AT TIME ZONE 'Asia/Kolkata'::text)::date AS today
        ), anchor AS (
         SELECT (date_trunc('month'::text, clock.today::timestamp with time zone) - '1 mon'::interval)::date AS m
           FROM clock
        ), expected AS (
         SELECT clock.today - offset_days.offset_days AS reporting_date
           FROM clock
             CROSS JOIN generate_series(1, 8) offset_days(offset_days)
        ), fresh AS (
         SELECT count(*) = 8 AND count(b.extract_date) = 8 AND COALESCE(bool_and(b.last_attempt_status = 'SUCCESS'::text), false) AS data_fresh,
            max(b.last_success_at) AS last_success_at,
            max(b.last_attempt_at) AS last_attempt_at
           FROM expected e
             LEFT JOIN inv_movement_company c ON c.active AND e.reporting_date >= c.fy_from AND e.reporting_date <= c.fy_to
             LEFT JOIN v_inv_movement_receipted_day b ON b.company = c.company AND b.extract_date = e.reporting_date
        ), w AS (
         SELECT v.inv_stock_item_id,
            count(*) FILTER (WHERE v.month_start > ((( SELECT anchor.m
                   FROM anchor)) - '3 mons'::interval)) AS n3,
            count(*) FILTER (WHERE v.month_start > ((( SELECT anchor.m
                   FROM anchor)) - '3 mons'::interval) AND v.month_valid) AS v3,
            count(*) FILTER (WHERE v.month_start > ((( SELECT anchor.m
                   FROM anchor)) - '3 mons'::interval) AND NOT v.extraction_complete) AS x3,
            count(*) FILTER (WHERE v.month_start > ((( SELECT anchor.m
                   FROM anchor)) - '3 mons'::interval) AND v.unclassified_lines > 0) AS c3,
            count(*) FILTER (WHERE v.month_start > ((( SELECT anchor.m
                   FROM anchor)) - '3 mons'::interval) AND v.month_unmapped_relevant_lines > 0) AS i3,
            count(*) FILTER (WHERE v.month_start > ((( SELECT anchor.m
                   FROM anchor)) - '3 mons'::interval) AND v.consumption_unnormalised_lines > 0) AS u3,
            avg(v.replenishment_qty) FILTER (WHERE v.month_start > ((( SELECT anchor.m
                   FROM anchor)) - '3 mons'::interval)) AS a3,
            count(*) FILTER (WHERE v.month_start > ((( SELECT anchor.m
                   FROM anchor)) - '6 mons'::interval)) AS n6,
            count(*) FILTER (WHERE v.month_start > ((( SELECT anchor.m
                   FROM anchor)) - '6 mons'::interval) AND v.month_valid) AS v6,
            count(*) FILTER (WHERE v.month_start > ((( SELECT anchor.m
                   FROM anchor)) - '6 mons'::interval) AND NOT v.extraction_complete) AS x6,
            count(*) FILTER (WHERE v.month_start > ((( SELECT anchor.m
                   FROM anchor)) - '6 mons'::interval) AND v.unclassified_lines > 0) AS c6,
            count(*) FILTER (WHERE v.month_start > ((( SELECT anchor.m
                   FROM anchor)) - '6 mons'::interval) AND v.month_unmapped_relevant_lines > 0) AS i6,
            count(*) FILTER (WHERE v.month_start > ((( SELECT anchor.m
                   FROM anchor)) - '6 mons'::interval) AND v.consumption_unnormalised_lines > 0) AS u6,
            avg(v.replenishment_qty) FILTER (WHERE v.month_start > ((( SELECT anchor.m
                   FROM anchor)) - '6 mons'::interval)) AS a6,
            avg(v.consumed_qty) FILTER (WHERE v.month_start > ((( SELECT anchor.m
                   FROM anchor)) - '6 mons'::interval)) AS o6,
            count(*) FILTER (WHERE v.month_start > ((( SELECT anchor.m
                   FROM anchor)) - '1 year'::interval)) AS n12,
            count(*) FILTER (WHERE v.month_start > ((( SELECT anchor.m
                   FROM anchor)) - '1 year'::interval) AND v.month_valid) AS v12,
            count(*) FILTER (WHERE v.month_start > ((( SELECT anchor.m
                   FROM anchor)) - '1 year'::interval) AND NOT v.extraction_complete) AS x12,
            count(*) FILTER (WHERE v.month_start > ((( SELECT anchor.m
                   FROM anchor)) - '1 year'::interval) AND v.unclassified_lines > 0) AS c12,
            count(*) FILTER (WHERE v.month_start > ((( SELECT anchor.m
                   FROM anchor)) - '1 year'::interval) AND v.month_unmapped_relevant_lines > 0) AS i12,
            count(*) FILTER (WHERE v.month_start > ((( SELECT anchor.m
                   FROM anchor)) - '1 year'::interval) AND v.consumption_unnormalised_lines > 0) AS u12,
            avg(v.replenishment_qty) FILTER (WHERE v.month_start > ((( SELECT anchor.m
                   FROM anchor)) - '1 year'::interval)) AS a12
           FROM app_private.inv_consumption_month_preview v
          WHERE v.month_start <= (( SELECT anchor.m
                   FROM anchor))
          GROUP BY v.inv_stock_item_id
        )
 SELECT w.inv_stock_item_id,
    ( SELECT anchor.m
           FROM anchor) AS anchor_month,
        CASE
            WHEN w.n3 < 3 THEN 'INCOMPLETE_HISTORICAL_WINDOW'::text
            WHEN w.x3 > 0 THEN 'INCOMPLETE_EXTRACTION'::text
            WHEN w.i3 > 0 THEN 'UNRESOLVED_IDENTITIES'::text
            WHEN w.c3 > 0 THEN 'CLASSIFICATION_INCOMPLETE'::text
            WHEN w.u3 > 0 THEN 'UOM_INCOMPLETE'::text
            WHEN NOT f.data_fresh THEN 'STALE_REPORTING_COVERAGE'::text
            WHEN w.a3 = 0::numeric THEN 'VERIFIED_ZERO'::text
            WHEN w.v3 = 3 THEN 'VALID'::text
            ELSE 'NO_DATA'::text
        END AS window_status_3m,
        CASE
            WHEN w.n6 < 6 THEN 'INCOMPLETE_HISTORICAL_WINDOW'::text
            WHEN w.x6 > 0 THEN 'INCOMPLETE_EXTRACTION'::text
            WHEN w.i6 > 0 THEN 'UNRESOLVED_IDENTITIES'::text
            WHEN w.c6 > 0 THEN 'CLASSIFICATION_INCOMPLETE'::text
            WHEN w.u6 > 0 THEN 'UOM_INCOMPLETE'::text
            WHEN NOT f.data_fresh THEN 'STALE_REPORTING_COVERAGE'::text
            WHEN w.a6 = 0::numeric THEN 'VERIFIED_ZERO'::text
            WHEN w.v6 = 6 THEN 'VALID'::text
            ELSE 'NO_DATA'::text
        END AS window_status_6m,
        CASE
            WHEN w.n12 < 12 THEN 'INCOMPLETE_HISTORICAL_WINDOW'::text
            WHEN w.x12 > 0 THEN 'INCOMPLETE_EXTRACTION'::text
            WHEN w.i12 > 0 THEN 'UNRESOLVED_IDENTITIES'::text
            WHEN w.c12 > 0 THEN 'CLASSIFICATION_INCOMPLETE'::text
            WHEN w.u12 > 0 THEN 'UOM_INCOMPLETE'::text
            WHEN NOT f.data_fresh THEN 'STALE_REPORTING_COVERAGE'::text
            WHEN w.a12 = 0::numeric THEN 'VERIFIED_ZERO'::text
            WHEN w.v12 = 12 THEN 'VALID'::text
            ELSE 'NO_DATA'::text
        END AS window_status_12m,
        CASE
            WHEN f.data_fresh AND w.n3 = 3 AND w.v3 = 3 THEN w.a3
            ELSE NULL::numeric
        END AS replenishment_avg_3m,
        CASE
            WHEN f.data_fresh AND w.n6 = 6 AND w.v6 = 6 THEN w.a6
            ELSE NULL::numeric
        END AS replenishment_avg_6m,
        CASE
            WHEN f.data_fresh AND w.n12 = 12 AND w.v12 = 12 THEN w.a12
            ELSE NULL::numeric
        END AS replenishment_avg_12m,
        CASE
            WHEN f.data_fresh AND w.n6 = 6 AND w.v6 = 6 THEN w.o6
            ELSE NULL::numeric
        END AS operational_consumption_avg_6m,
    f.data_fresh AND w.n3 = 3 AND w.v3 = 3 AND w.a3 = 0::numeric AS verified_zero_3m,
    f.data_fresh AND w.n6 = 6 AND w.v6 = 6 AND w.a6 = 0::numeric AS verified_zero_6m,
    f.data_fresh AND w.n12 = 12 AND w.v12 = 12 AND w.a12 = 0::numeric AS verified_zero_12m,
    w.v3 AS valid_months_3m,
    w.v6 AS valid_months_6m,
    w.v12 AS valid_months_12m,
    f.data_fresh,
    f.last_success_at,
    f.last_attempt_at,
    f.data_fresh AND w.n6 = 6 AND w.v6 = 6 AS rate_authoritative_6m
   FROM w
     CROSS JOIN fresh f;

REVOKE ALL ON app_private.inv_movement_fg_line_preview, app_private.inv_consumption_month_preview, app_private.inv_consumption_rate_preview FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.inv_explorer_consumption_canonical_preview(p_from_date date, p_to_date date, p_source_kind text, p_search text, p_category_code text, p_subcategory_code text, p_group_code text, p_subgroup_code text, p_limit integer, p_offset integer, p_item bigint DEFAULT NULL::bigint)
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET jit TO 'off'
 SET enable_nestloop TO 'off'
 SET statement_timeout TO '45s'
AS $function$
begin
  if auth.uid() is null then
    raise exception 'Authenticated session required' using errcode='42501';
  end if;
  perform public.require_permission('module:stock-purchase-explorer',false);
  return query
  with bounds as (
    select date_trunc('month',coalesce(p_from_date,current_month-interval '12 months'))::date first_month,
           date_trunc('month',coalesce(p_to_date,current_month-interval '1 day'))::date last_month,
           (p_from_date is not null and extract(day from p_from_date)<>1)
             or (p_to_date is not null and p_to_date<>(date_trunc('month',p_to_date)+interval '1 month - 1 day')::date) partial,
           current_month
    from (select date_trunc('month',now() at time zone 'Asia/Kolkata')::date current_month) f
  ), matching as materialized (
    select i.*,u.code uom,
           case i.category_code when 'RM' then 'rm' when 'PM' then 'plm'
             else case when i.group_code='fuel' then 'fuel' else 'consumable' end end source_kind,
           count(*) over () total_count
    from public.v_inv_stock_item_with_class i
    left join public.inv_uom u on u.id=i.default_uom_id
    where i.active and i.category_code in ('RM','PM','IND')
      and (p_item is null or i.stock_item_id=p_item)
      and (coalesce(p_category_code,'all')='all' or p_category_code=i.category_code)
      and (coalesce(p_subcategory_code,'all')='all' or p_subcategory_code=i.subcategory_code)
      and (coalesce(p_group_code,'all')='all' or p_group_code=i.group_code)
      and (coalesce(p_subgroup_code,'all')='all' or p_subgroup_code=i.subgroup_code)
      and (coalesce(p_source_kind,'all')='all' or p_source_kind=
          case i.category_code when 'RM' then 'rm' when 'PM' then 'plm'
            else case when i.group_code='fuel' then 'fuel' else 'consumable' end end)
      and (p_search is null or i.name ilike '%'||p_search||'%' or i.code ilike '%'||p_search||'%')
    order by i.name,i.stock_item_id
    limit greatest(1,least(coalesce(p_limit,30),100)) offset greatest(0,coalesce(p_offset,0))
  ), history as materialized (
    select m.inv_stock_item_id,m.month_start,
           case when m.month_valid then m.consumed_qty end qty,m.month_status,
           m.month_valid
    from app_private.inv_consumption_month_preview m
    join matching i on i.stock_item_id=m.inv_stock_item_id
    cross join bounds b
    where m.month_start between b.first_month and b.last_month
  ), summaries as (
    select h.inv_stock_item_id,min(h.month_start) first_month,max(h.month_start) last_month,
           sum(h.qty) qty,count(*) filter(where h.qty>0) months_with_usage,
           count(*) months,bool_and(h.month_valid) valid,
           min(h.month_status) filter(where not h.month_valid) held_status
    from history h group by h.inv_stock_item_id
  ), audited as (
    select i.*,s.first_month,s.last_month,s.months_with_usage,s.qty,
      case when b.partial then 'PARTIAL_MONTH_RANGE'
           when b.last_month>=b.current_month then 'INCOMPLETE_MONTH'
           when s.months is null or s.first_month<>b.first_month or s.last_month<>b.last_month
                or s.months<>1+12*extract(year from age(b.last_month,b.first_month))+extract(month from age(b.last_month,b.first_month))
             then 'INCOMPLETE_HISTORICAL_WINDOW'
           when not s.valid then s.held_status
           when s.qty=0 then 'VERIFIED_ZERO' else 'VALID' end consumption_status
    from matching i left join summaries s on s.inv_stock_item_id=i.stock_item_id cross join bounds b
  )
  select out.obj from (
    select i.name sort_name,i.stock_item_id item,null::date sort_month,
      jsonb_build_object('inv_stock_item_id',i.stock_item_id,'code',i.code,'name',i.name,'uom',i.uom,
        'category_code',i.category_code,'subcategory_code',i.subcategory_code,'group_code',i.group_code,
        'subgroup_code',i.subgroup_code,'source_kind',i.source_kind,
        'total_count',i.total_count,'consumption_status',i.consumption_status,
        'total_consumed_qty',v.qty,
        'rm_pm_issue_qty',case when i.category_code in ('RM','PM') then v.qty when v.qty is not null then 0 end,
        'consumable_out_qty',case when i.category_code='IND' then v.qty when v.qty is not null then 0 end,
        'months_with_usage',case when v.qty is not null then i.months_with_usage end,
        'first_month',i.first_month,'last_month',i.last_month) obj
    from audited i
    cross join lateral (select case when i.consumption_status in ('VALID','VERIFIED_ZERO') then i.qty end qty) v
    where p_item is null
    union all
    select i.name,i.stock_item_id,h.month_start,
      jsonb_build_object('month_start_date',h.month_start,'month_label',to_char(h.month_start,'YYYY-MM'),
        'month_status',case when b.partial then 'PARTIAL_MONTH_RANGE' else h.month_status end,
        'total_consumed_qty',v.qty,
        'rm_pm_issue_qty',case when i.category_code in ('RM','PM') then v.qty when v.qty is not null then 0 end,
        'consumable_out_qty',case when i.category_code='IND' then v.qty when v.qty is not null then 0 end)
    from matching i join history h on h.inv_stock_item_id=i.stock_item_id cross join bounds b
    cross join lateral (select case when not b.partial then h.qty end qty) v
    where p_item is not null
  ) out order by out.sort_name,out.item,out.sort_month;
end;
$function$;

CREATE OR REPLACE FUNCTION public.inv_material_rates_canonical_preview(p_module text, p_item bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET jit TO 'off'
 SET enable_nestloop TO 'off'
 SET statement_timeout TO '45s'
AS $function$
begin
  if auth.uid() is null or p_module is null or p_module not in ('stock-purchase-explorer','mrp-material-board') then
    raise exception 'Inventory preview access denied' using errcode='42501';
  end if;
  perform public.require_permission('module:'||p_module,false);
  return (
    select jsonb_build_object(
      'uom',u.code,'anchor_month',r.anchor_month,
      'avg_3m',r.replenishment_avg_3m,'avg_6m',r.replenishment_avg_6m,'avg_12m',r.replenishment_avg_12m,
      'status_3m',r.window_status_3m,'status_6m',r.window_status_6m,'status_12m',r.window_status_12m,
      'physical_stock_qty',null,'mos_months',null,'physical_stock_status','PHYSICAL_STOCK_UNVERIFIED')
    from app_private.inv_consumption_rate_preview r
    join public.inv_stock_item i on i.id=r.inv_stock_item_id and i.active
    left join public.inv_uom u on u.id=i.default_uom_id
    where r.inv_stock_item_id=p_item
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.proc_pec_ccf_pr_canonical_preview(p_pr_id bigint)
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET jit TO 'off'
 SET enable_nestloop TO 'off'
 SET statement_timeout TO '45s'
AS $function$
DECLARE
  v_anchor date;
  v_global boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authenticated session required' USING ERRCODE='42501';
  END IF;
  PERFORM public.require_permission('module:procurement-execution-console',false);
  IF NOT EXISTS (SELECT 1 FROM public.proc_pr_header WHERE pr_id=p_pr_id) THEN
    RAISE EXCEPTION 'PR not found' USING ERRCODE='P0002';
  END IF;
  SELECT horizon_start_month INTO v_anchor FROM public.proc_pr_header WHERE pr_id=p_pr_id;
  select exists (
            select 1 from public.inv_movement_line l
            where l.voucher_type='RM - Issue' and l.inv_stock_item_id is null
              and l.voucher_date >= (v_anchor-interval '12 months')::date
              and l.voucher_date < least(v_anchor,date_trunc('month',now() at time zone 'Asia/Kolkata')::date)
              and l.movement_class not in ('production_stub','order_no_stock_effect')
              and (l.consumption_sign<>0 or l.replenishment_sign<>0 or l.classification_status='UNCLASSIFIED')
              and exists (select 1 from public.v_inv_movement_month_coverage m
                          where m.expected_company=l.company
                            and m.month_start=date_trunc('month',l.voucher_date)::date
                            and m.is_elapsed)
              and not exists (select 1 from public.inv_movement_demand_scope d
                              where (d.company,d.voucher_guid,d.line_key)=(l.company,l.voucher_guid,l.line_key))
        ) INTO v_global;
  RETURN QUERY
  WITH h AS (
    SELECT pr_id,pr_number,status,material_class_id,horizon_start_month,horizon_end_month,created_at,
      (12*EXTRACT(YEAR FROM age(horizon_end_month,horizon_start_month))
        +EXTRACT(MONTH FROM age(horizon_end_month,horizon_start_month))+1)::integer coverage_months
    FROM public.proc_pr_header WHERE pr_id=p_pr_id
  ), l AS (
    SELECT h.*, pl.pr_line_id,pl.stock_item_id,pl.uom_id,
       pl.system_suggested_qty,pl.requested_qty,COALESCE(pl.manual_delta_qty,0)::numeric manual_delta_qty,
       GREATEST(0,pl.requested_qty+COALESCE(pl.manual_delta_qty,0)) AS effective_qty,
       si.name item_name,si.active item_active,si.default_uom_id,iu.code uom_code,iu.dimension_id
    FROM h JOIN public.proc_pr_line pl ON pl.pr_id=h.pr_id
    JOIN public.inv_stock_item si ON si.id=pl.stock_item_id
    LEFT JOIN public.inv_uom iu ON iu.id=pl.uom_id
  ), monthly AS MATERIALIZED (
    SELECT m.inv_stock_item_id,m.month_start,m.month_valid,m.consumed_qty,m.month_status
    FROM app_private.inv_consumption_month_preview m
    WHERE NOT v_global AND m.is_elapsed
      AND m.month_start >= (v_anchor-interval '12 months')::date AND m.month_start < v_anchor
      AND EXISTS(SELECT 1 FROM l WHERE l.stock_item_id=m.inv_stock_item_id)
  ), consumption AS (
    SELECT l.pr_line_id,
       CASE WHEN bool_and(c.month_valid) AND count(c.month_start)=12 AND f.fresh IS TRUE
                  AND l.default_uom_id=l.uom_id THEN sum(c.consumed_qty) END issue_qty_12m,
       CASE WHEN bool_and(c.month_valid) AND count(c.month_start)=12 AND f.fresh IS TRUE
                  AND l.default_uom_id=l.uom_id
            THEN count(*) FILTER (WHERE c.consumed_qty>0)::integer END usage_month_count,
       CASE WHEN bool_and(c.month_valid) AND count(c.month_start)=12 AND f.fresh IS TRUE
                  AND l.default_uom_id=l.uom_id THEN max(c.month_start) END latest_usage_month,
       CASE WHEN l.default_uom_id IS DISTINCT FROM l.uom_id THEN 'UOM_REVIEW'
            WHEN v_global THEN 'UNRESOLVED_IDENTITIES'
            WHEN count(c.month_start)<>12 THEN 'INCOMPLETE_HISTORICAL_WINDOW'
            WHEN NOT bool_and(c.month_valid) THEN min(c.month_status) FILTER (WHERE NOT c.month_valid)
            WHEN f.fresh IS DISTINCT FROM true THEN 'STALE_REPORTING_COVERAGE'
            WHEN sum(c.consumed_qty)=0 THEN 'VERIFIED_ZERO' ELSE 'VALID' END consumption_status
    FROM l
    LEFT JOIN monthly c
      ON c.inv_stock_item_id=l.stock_item_id
      AND c.month_start>= (l.horizon_start_month - interval '12 months')::date
      AND c.month_start< l.horizon_start_month
    CROSS JOIN (
       SELECT count(*)=8 AND count(b.extract_date)=8 AND coalesce(bool_and(b.last_attempt_status='SUCCESS'),false) fresh
       FROM generate_series(1,8) AS d(offset_days)
       CROSS JOIN LATERAL (SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date-d.offset_days as reporting_date) e
       LEFT JOIN public.inv_movement_company mc ON mc.active AND e.reporting_date BETWEEN mc.fy_from AND mc.fy_to
       LEFT JOIN public.v_inv_movement_receipted_day b ON b.company=mc.company AND b.extract_date=e.reporting_date
    ) f
    GROUP BY l.pr_line_id,l.default_uom_id,l.uom_id,f.fresh
  ), stock AS (
    SELECT s.inv_stock_item_id stock_item_id,COUNT(*)::integer source_rows,
       SUM(s.qty_value)::numeric on_hand_qty,
       MAX(s.source_kind) source_kind
    FROM public.v_stock_current_by_item s
    JOIN (SELECT DISTINCT stock_item_id FROM l) q ON q.stock_item_id=s.inv_stock_item_id
    GROUP BY s.inv_stock_item_id
  ), indents AS (
    SELECT ib.material_class_id,ib.stock_item_id,ib.uom_id,
       SUM(GREATEST(0,ib.remaining_qty))::numeric outstanding_indent_qty,
       COUNT(*) FILTER (WHERE ib.remaining_qty>0)::integer outstanding_indent_lines
    FROM public.v_proc_indent_line_balance ib
    JOIN (SELECT DISTINCT material_class_id,stock_item_id,uom_id FROM l) q
      ON q.material_class_id=ib.material_class_id AND q.stock_item_id=ib.stock_item_id AND q.uom_id=ib.uom_id
    GROUP BY ib.material_class_id,ib.stock_item_id,ib.uom_id
  ), moq AS (
    SELECT m.stock_item_id,m.uom_id,COUNT(*)::integer policy_count,MAX(m.moq_qty)::numeric moq_qty
    FROM public.inv_stock_item_moq_policy m JOIN (SELECT DISTINCT stock_item_id,uom_id FROM l) q
      ON q.stock_item_id=m.stock_item_id AND q.uom_id=m.uom_id
    CROSS JOIN h
    WHERE m.is_active AND (m.effective_from IS NULL OR m.effective_from<=h.horizon_start_month)
       AND (m.effective_to IS NULL OR m.effective_to>=h.horizon_start_month)
    GROUP BY m.stock_item_id,m.uom_id
  ), watermarks AS (
    SELECT (SELECT max(as_of_date) FROM public.tally_rm_stock_snapshot) rm_as_of,
           (SELECT max(as_of_date) FROM public.tally_plm_stock_snapshot) pm_as_of
  ), detail AS (
    SELECT l.*,c.issue_qty_12m,c.usage_month_count,c.latest_usage_month,c.consumption_status,
      s.on_hand_qty,s.source_kind,s.source_rows,
      COALESCE(i.outstanding_indent_qty,0) outstanding_indent_qty,
      COALESCE(i.outstanding_indent_lines,0) outstanding_indent_lines,
      COALESCE(m.policy_count,0) policy_count,m.moq_qty,
      (c.issue_qty_12m / 12) AS avg_calendar_12m,
      (c.issue_qty_12m / 12 * l.coverage_months) AS gross_consumption_coverage,
      NULL::numeric AS stock_netted_coverage,
      CASE WHEN s.source_kind='rm' THEN w.rm_as_of
           WHEN s.source_kind='plm' THEN w.pm_as_of END AS stock_watermark
    FROM l JOIN consumption c ON c.pr_line_id=l.pr_line_id
    LEFT JOIN stock s ON s.stock_item_id=l.stock_item_id
    LEFT JOIN indents i ON i.material_class_id=l.material_class_id
      AND i.stock_item_id=l.stock_item_id AND i.uom_id=l.uom_id
    LEFT JOIN moq m ON m.stock_item_id=l.stock_item_id AND m.uom_id=l.uom_id
    CROSS JOIN watermarks w
  ), computed AS (
    SELECT d.*,
      NULL::numeric AS net_coverage_after_indent,
      NULL::numeric AS rounded_ccf_candidate
    FROM detail d
  )
  SELECT jsonb_build_object(
    'pr_id',pr_id,'pr_number',pr_number,'pr_status',status,
    'pr_line_id',pr_line_id,'stock_item_id',stock_item_id,'stock_item_name',item_name,
    'material_class_id',material_class_id,'uom_id',uom_id,'uom_code',uom_code,
    'coverage_months',coverage_months,'usage_12m',issue_qty_12m,
    'months_with_usage',usage_month_count,'latest_usage_month',latest_usage_month,
    'calendar_monthly_average',avg_calendar_12m,
    'gross_coverage',gross_consumption_coverage,'stock_on_hand',NULL,
    'observed_stock_on_hand',on_hand_qty,'physical_stock_status','PHYSICAL_STOCK_UNVERIFIED',
    'consumption_status',consumption_status,
    'stock_source',source_kind,'stock_as_of',stock_watermark,
    'mrp_suggested_qty',system_suggested_qty,'pr_effective_qty',effective_qty,
    'manual_delta_qty',manual_delta_qty,'outstanding_indent_qty',outstanding_indent_qty,
    'outstanding_indent_lines',outstanding_indent_lines,
    'stock_netted_coverage',stock_netted_coverage,
    'net_coverage_after_indents',net_coverage_after_indent,
    'moq_policy_count',policy_count,'moq_qty',moq_qty,
    'illustrative_ccf_floor',rounded_ccf_candidate,
    'illustrative_increment',CASE WHEN rounded_ccf_candidate IS NOT NULL
      THEN GREATEST(0,rounded_ccf_candidate-effective_qty) ELSE NULL END,
    'review_state',CASE
      WHEN NOT item_active THEN 'INACTIVE_ITEM'
      WHEN manual_delta_qty<0 THEN 'MANUAL_OVERRIDE_REVIEW'
      WHEN consumption_status NOT IN ('VALID','VERIFIED_ZERO') THEN consumption_status
      WHEN stock_netted_coverage IS NULL THEN 'PHYSICAL_STOCK_UNVERIFIED'
      WHEN uom_code IS NULL OR policy_count>1 THEN 'UOM_OR_MOQ_POLICY_REVIEW'
      WHEN uom_code='Nos' AND moq_qty<>ceil(moq_qty) THEN 'COUNT_MOQ_REVIEW'
      WHEN usage_month_count=0 THEN 'NO_USAGE_HISTORY'
      WHEN outstanding_indent_lines>0 THEN 'OUTSTANDING_INDENTS_REVIEW'
      ELSE 'ANCHOR_AND_POLICY_REVIEW' END,
    'advisory_only',true,
    'approved_incremental_pr_qty',NULL
  )
  FROM computed
  ORDER BY pr_line_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.proc_pec_inventory_plan_preview(p_planner text, p_start date, p_end date, p_class integer, p_rm_scope text, p_method text, p_compare_history boolean)
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET jit TO 'off'
 SET enable_nestloop TO 'off'
 SET statement_timeout TO '45s'
AS $function$
begin
  if auth.uid() is null then
    raise exception 'Authenticated session required' using errcode='42501';
  end if;
  perform public.require_permission('module:procurement-execution-console',false);
  if p_planner is null or p_planner not in ('s4','s5') or p_method is null or p_method not in ('plan','hybrid') then
    raise exception 'Invalid planner or method';
  end if;
  return query
  with plan as materialized (
    select obj from public.proc_pec_s4_new_pr_plan(p_start,p_end,p_class,p_rm_scope) obj where p_planner='s4'
    union all
    select obj from public.proc_pec_s5_unified_plan(p_start,p_end,p_class,p_rm_scope,'plan',false) obj where p_planner='s5'
  ), rates as materialized (
    select r.* from app_private.inv_consumption_rate_preview r
    where p_planner='s4' or p_method='hybrid' or p_compare_history is true
  ), candidates as (
    select obj,(obj->>'stock_item_id')::bigint item_id,(obj->>'uom_id')::bigint uom_id
    from plan where p_planner='s5' or not coalesce((obj->>'consumption_only')::boolean,false)
    union all
    select jsonb_build_object('stock_item_id',i.stock_item_id,'stock_item_name',i.name,'uom_code',u.code,
      'coverage_months',12*extract(year from age(p_end,p_start))+extract(month from age(p_end,p_start))+1,
      'consumption_only',true),i.stock_item_id,i.default_uom_id
    from rates r
    join public.v_inv_stock_item_with_class i on i.stock_item_id=r.inv_stock_item_id and i.active
    join public.inv_stock_item si on si.id=i.stock_item_id
    left join public.inv_uom u on u.id=i.default_uom_id
    where (p_planner='s4' or p_method='hybrid') and r.replenishment_avg_12m>0 and i.category_id=p_class
      and (p_class<>1 or (
        i.subcategory_code not in ('finished_bulk_material','semifinished_goods') and
        (p_rm_scope='all' or (p_rm_scope='jit')=(si.rm_procurement_mode is not distinct from 'jit_procured'))
      ))
      and not exists (select 1 from plan p where (p.obj->>'stock_item_id')::bigint=i.stock_item_id
        and (p_planner='s5' or not coalesce((p.obj->>'consumption_only')::boolean,false)))
  )
  select jsonb_build_object(
    'stock_item_id',p.item_id,'stock_item_name',p.obj->'stock_item_name','uom_id',p.uom_id,'uom_code',p.obj->'uom_code',
    'mrp_net_qty',p.obj->'mrp_net_qty','planned_gross_qty',p.obj->'planned_gross_qty',
    'plan_months',p.obj->'plan_months','coverage_months',p.obj->'coverage_months',
    'outstanding_indent_qty',p.obj->'outstanding_indent_qty','consumption_only',p.obj->'consumption_only',
    'usage_12m',case when p.uom_id=i.default_uom_id then r.replenishment_avg_12m*12 end,
    'period_consumption',case when p.uom_id=i.default_uom_id
         then r.replenishment_avg_12m*(p.obj->>'coverage_months')::integer end,
    'consumption_status',case
      when p_planner='s5' and p_method='plan' and p_compare_history is not true then 'DISABLED'
      when p.uom_id is distinct from i.default_uom_id then 'UOM_REVIEW'
      else coalesce(r.window_status_12m,'NO_DATA') end,
    'stock_qty',null,'physical_stock_status','PHYSICAL_STOCK_UNVERIFIED',
    'gate','PHYSICAL_STOCK_UNVERIFIED','recommended_qty',null)
  from candidates p
  join public.inv_stock_item i on i.id=p.item_id
  left join rates r on r.inv_stock_item_id=p.item_id
  order by p.obj->>'stock_item_name',p.item_id,p.uom_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.proc_pec_jit_mrp_plan_canonical_preview(p_start date, p_end date, p_compare_consumption boolean DEFAULT true)
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET jit TO 'off'
 SET enable_nestloop TO 'off'
 SET statement_timeout TO '45s'
AS $function$
declare v_global boolean := false;
begin
    if auth.uid() is null then
        raise exception 'Authenticated session required' using errcode='42501';
    end if;
    perform public.require_permission('module:procurement-execution-console',false);
    -- An unreviewed unmapped RM issue cannot qualify for depot, sale,
    -- purchase or custody disposition. One such line blocks a 12-month rate.
    if p_compare_consumption is true then
        select exists (
            select 1 from public.inv_movement_line l
            where l.voucher_type='RM - Issue' and l.inv_stock_item_id is null
              and l.voucher_date >= (date_trunc('month',now() at time zone 'Asia/Kolkata')-interval '12 months')::date
              and l.voucher_date < date_trunc('month',now() at time zone 'Asia/Kolkata')::date
              and l.movement_class not in ('production_stub','order_no_stock_effect')
              and (l.consumption_sign<>0 or l.replenishment_sign<>0 or l.classification_status='UNCLASSIFIED')
              and exists (select 1 from public.v_inv_movement_month_coverage m
                          where m.expected_company=l.company
                            and m.month_start=date_trunc('month',l.voucher_date)::date
                            and m.is_elapsed)
              and not exists (select 1 from public.inv_movement_demand_scope d
                              where (d.company,d.voucher_guid,d.line_key)=(l.company,l.voucher_guid,l.line_key))
        ) into v_global;
    end if;
    return query
    with plan as materialized (
        select row_data, (row_data->>'stock_item_id')::bigint item_id
        from public.proc_pec_jit_mrp_plan(p_start,p_end,false) as p(row_data)
    ), reporting as (
        select count(*)=8 and count(b.extract_date)=8
           and coalesce(bool_and(b.last_attempt_status='SUCCESS'),false) fresh
        from generate_series(1,8) as d(offset_days)
        cross join lateral (select (now() at time zone 'Asia/Kolkata')::date-d.offset_days reporting_date) e
        left join public.inv_movement_company c on c.active and e.reporting_date between c.fy_from and c.fy_to
        left join public.v_inv_movement_receipted_day b on b.company=c.company and b.extract_date=e.reporting_date
    ), history as (
        select m.inv_stock_item_id, sum(m.consumed_qty) used,
               count(*) filter(where m.consumed_qty>0) positive_months,
               count(*) reported_months, bool_and(m.month_valid) all_valid,
               min(m.month_status) filter(where not m.month_valid) hold
        from app_private.inv_consumption_month_preview m
        where p_compare_consumption is true and not v_global and m.is_elapsed
          and m.month_start >= (date_trunc('month',now() at time zone 'Asia/Kolkata')-interval '12 months')::date
          and m.month_start < date_trunc('month',now() at time zone 'Asia/Kolkata')::date
          and exists(select 1 from plan p where p.item_id=m.inv_stock_item_id)
        group by 1
    ), eligible as (
        select h.inv_stock_item_id,
               case when h.reported_months<>12 then 'INCOMPLETE_HISTORICAL_WINDOW'
                    when not h.all_valid then h.hold
                    when not r.fresh then 'STALE_REPORTING_COVERAGE'
                    when h.used=0 then 'VERIFIED_ZERO' else 'VALID' end as window_status_12m,
               case when h.reported_months=12 and h.all_valid and r.fresh then h.used end used,
               case when h.reported_months=12 and h.all_valid and r.fresh then h.positive_months end positive_months
        from history h cross join reporting r
    )
    select p.row_data || jsonb_build_object(
        'consumption_comparison', p_compare_consumption is true,
        'usage_12m', case when i.default_uom_id=(p.row_data->>'uom_id')::bigint then e.used end,
        'positive_months', case when i.default_uom_id=(p.row_data->>'uom_id')::bigint then e.positive_months end,
        'period_consumption', case when i.default_uom_id=(p.row_data->>'uom_id')::bigint
              then e.used/12*(p.row_data->>'coverage_months')::integer end,
        'consumption_status', case
            when p_compare_consumption is not true then 'DISABLED'
            when i.default_uom_id is distinct from (p.row_data->>'uom_id')::bigint then 'UOM_REVIEW'
            when v_global then 'UNRESOLVED_IDENTITIES'
            else coalesce(e.window_status_12m,'NO_DATA') end,
        'physical_stock_status','PHYSICAL_STOCK_UNVERIFIED',
        'gate','PHYSICAL_STOCK_UNVERIFIED',
        'recommended_qty',null, 'increment_vs_mrp',null, 'consumption_gap_vs_mrp',null
    )
    from plan p
    join public.inv_stock_item i on i.id=p.item_id
    left join eligible e on e.inv_stock_item_id=p.item_id
    order by p.row_data->>'stock_item_name',p.item_id;
end;
$function$;
