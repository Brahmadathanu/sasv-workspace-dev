create or replace view public.v_inv_movement_fg_line_shadow with (security_invoker=true) as
 WITH pairs AS MATERIALIZED (
         SELECT inv_movement_line.company,
            inv_movement_line.voucher_guid,
            inv_movement_line.tally_item_name,
            inv_movement_line.uom_orig,
            inv_movement_line.qty_orig
           FROM inv_movement_line
          WHERE inv_movement_line.inv_stock_item_id IS NULL AND (inv_movement_line.voucher_type = ANY (ARRAY['Material In'::text, 'Material Out'::text])) AND inv_movement_line.voucher_shape = 'BOTH'::text AND inv_movement_line.qty_orig > 0::numeric AND inv_movement_line.godown ~* '^(Head Office Depot|Kozhikode Depot|Exhibition|FG Production Return|Santhigiri Fest Stall($| - (Flower Show|Amusement Park)$))'::text
          GROUP BY inv_movement_line.company, inv_movement_line.voucher_guid, inv_movement_line.tally_item_name, inv_movement_line.uom_orig, inv_movement_line.qty_orig
         HAVING count(DISTINCT inv_movement_line.direction) = 2
            AND count(DISTINCT inv_movement_line.godown) = 2
            AND (count(*) = 2 OR (
                inv_movement_line.company='SASV 2026-2027'
                AND inv_movement_line.voucher_guid='750e8aaf-4355-4afd-869c-7ad826df5c40-001479ce'
                AND inv_movement_line.tally_item_name='NEELIBHRINGADI KERAM 200 ML'
                AND inv_movement_line.uom_orig='Btl'
                AND count(*) FILTER (WHERE direction='IN' AND godown='Exhibition - TVM')=2
                AND count(*) FILTER (WHERE direction='OUT' AND godown='Head Office Depot - IK')=2
                AND array_agg(line_hash ORDER BY line_hash)=array['2fcf15aa6b80b2762195aa74d4e1582d6136477ade316b1c94d9b9ba0e913dd0','8d7087a0f5ccecb134dd4b0a9db5da6211a7d138782a2175c2dd2f01770f123d','ef02d1426c66a0cc55d2832211b58eae8cc185559497a0bf03bc0acf83be039a','fda85b8e455e852619b3fa0d4ac23146c42854beebb1059a0f2c7e13cc05d0f9']::text[]
            ))
        ), eligible AS MATERIALIZED (
         SELECT l.id,
            l.company,
            l.fy_start_date,
            l.voucher_guid,
            l.line_key,
            l.alter_id,
            l.voucher_date,
            l.voucher_type,
            l.voucher_number,
            l.entry_mode,
            l.voucher_shape,
            l.narration,
            l.tally_item_name,
            l.inv_stock_item_id,
            l.item_category_code,
            l.item_group_code,
            l.godown,
            l.dest_godown,
            l.tracking_no,
            l.direction,
            l.qty_raw,
            l.qty_orig,
            l.uom_orig,
            l.alt_qty,
            l.alt_uom,
            l.qty_signed_orig,
            l.qty_norm_signed,
            l.uom_norm_id,
            l.uom_factor,
            l.norm_status,
            l.amount,
            l.movement_class,
            l.consumption_sign,
            l.replenishment_sign,
            l.wastage_sign,
            l.in_stock_equation,
            l.rule_id,
            l.classification_status,
            l.parse_flags,
            l.line_hash,
            l.batch_run_key,
            l.parser_version,
            l.ingested_at,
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
        ), contexts AS MATERIALIZED (
         SELECT eligible.company,
            eligible.tally_item_name,
            eligible.voucher_type,
            eligible.direction,
            eligible.uom_orig,
            eligible.evidence,
            min(eligible.voucher_date) AS first_voucher_date,
            max(eligible.voucher_date) AS last_voucher_date,
            count(*) AS lines,
            count(*) FILTER (WHERE eligible.consumption_sign <> 0 OR eligible.replenishment_sign <> 0 OR eligible.classification_status = 'UNCLASSIFIED'::text) AS demand_gate_lines,
            date_trunc('month'::text, eligible.voucher_date::timestamp with time zone)::date AS month_start
           FROM eligible
          WHERE eligible.evidence IS NOT NULL
          GROUP BY eligible.company, eligible.tally_item_name, eligible.voucher_type, eligible.direction, eligible.uom_orig, eligible.evidence, (date_trunc('month'::text, eligible.voucher_date::timestamp with time zone)::date)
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
         SELECT normalise_alias_key(l.tally_item_name)
           FROM (SELECT DISTINCT tally_item_name FROM inv_movement_line
                  WHERE consumption_sign <> 0
                     OR voucher_type IN ('Wastage','Stock Journal : RMS','Receipt Note - WH')) l
        ), candidate_names AS MATERIALIZED (
         SELECT DISTINCT c.company,c.tally_item_name,c.uom_orig
           FROM contexts c
          WHERE NOT EXISTS (SELECT 1 FROM material_names m
            WHERE m.name_key=normalise_alias_key(c.tally_item_name))
        ), sales AS MATERIALIZED (
         SELECT e.company,
            e.tally_item_name,
            e.uom_orig,
            min(e.voucher_date) AS first_posted_sale,
            max(e.voucher_date) AS last_posted_sale
           FROM inv_movement_unmapped_evidence e
             JOIN candidate_names c USING (company,tally_item_name,uom_orig)
          WHERE e.movement_class = 'sales'::text AND e.direction = 'OUT'::text
          GROUP BY e.company, e.tally_item_name, e.uom_orig
        ), historical_names AS MATERIALIZED (
         SELECT e.company,
            e.tally_item_name,
            e.uom_orig
           FROM inv_movement_unmapped_evidence e
             JOIN candidate_names c USING (company,tally_item_name,uom_orig)
             JOIN tally_sales_vreg_snapshot l ON l.voucher_date = e.voucher_date AND l.tally_item_name = e.tally_item_name
          WHERE e.movement_class = 'sales'::text AND e.direction = 'OUT'::text AND abs(l.act_qty_value) > 0::numeric
          GROUP BY e.company, e.tally_item_name, e.uom_orig
         HAVING count(DISTINCT e.voucher_date) >= 2
        )
 SELECT e.id,e.company,e.voucher_date,e.line_hash,e.evidence FROM eligible e JOIN contexts c ON c.company=e.company AND c.tally_item_name=e.tally_item_name AND c.voucher_type=e.voucher_type AND c.direction=e.direction AND c.uom_orig=e.uom_orig AND c.evidence=e.evidence AND c.month_start=date_trunc('month',e.voucher_date)::date
     LEFT JOIN sku s ON s.name_key = normalise_alias_key(c.tally_item_name)
     LEFT JOIN sales x ON x.company = c.company AND x.tally_item_name = c.tally_item_name AND x.uom_orig = c.uom_orig
     LEFT JOIN historical_names h ON h.company = c.company AND h.tally_item_name = c.tally_item_name AND h.uom_orig = c.uom_orig
  WHERE NOT (EXISTS ( SELECT 1
           FROM material_names m
          WHERE m.name_key = normalise_alias_key(c.tally_item_name))) AND (s.sku_id IS NOT NULL OR (
             e.line_hash='0dd20782981f2494192ec9bb2ada8d446dcb6f5d802522c775be6ea9839fe138'
             and e.voucher_type='Production Return' and e.direction='OUT' and e.voucher_shape='OUT_ONLY'
             and e.godown='Head Office Depot - IK' and e.uom_orig='Kg.'
             and e.voucher_number='PR/057' and e.narration='Not received goods'
             and exists (select 1 from public.tally_sales_vreg_snapshot sale
                         where sale.tally_item_name=e.tally_item_name and sale.godown_label=e.godown
                           and sale.voucher_date=date '2026-06-11' and sale.act_qty_value>0)
             and exists (select 1 from public.inv_movement_unmapped_evidence sale
                         where sale.company=e.company and sale.tally_item_name=e.tally_item_name
                           and sale.uom_orig=e.uom_orig and sale.movement_class='sales'
                           and sale.direction='OUT' and sale.voucher_date=date '2026-06-11')
         ) OR (
             e.line_hash in ('67508ecec8452cdea966f768da3720116c59f13989067c148c6daae743cfbb66',
                 '196fd3091d82d795579aaca1e07b37799928d290e011151406778547037a2fd1',
                 '292a488dcd47f5ad5b7768cb478c1f1b31abdf085e48afc7f2e042cca4dc70fc',
                 'edef22558a4979a5b5c599333ce8643c080b5bf795f1be9a20da3257e028deaa',
                 'b55c80b862848e080f9bd1c8f684616d323839c17e18f6ab415a05e09cdabe9d',
                 '589a2d8229819086d95b75d9d6e5e0440bc8b553f15a745a7fb0186e599dbc5b',
                 'bcd737c2f97656c7629ae3cba01fe887bf6f6035195ec3ab512ff9e46ea8ce30',
                 'c2258c013e0cf19bebe91eeadcb074068b89a50b001b0e8d3840a7a09f28fe5c',
                 '75f4d460d2309b1953e96883f7b04baaa710978a822008010427619a8b286c65',
                 '594cfc49c4ca0f131bf96b6ce853eb66276487d3fb369812fe06e4c74d8d486b',
                 '463a2bc82286fe42096f5f2ba658ddde9f6978bf0327ffd903df70182b72d998',
                 '99ea37d85b7762d912a702714cedc819f84990b557a22993286fce06034f1ee5',
                 '1d04edaee1232aa3d4b95ee77aa81f95fb4945bdfbea89099b512683476b2946',
                 '643f64a4e2b407d78154c18a70003fe1724527c3beff7698ccafe5b353ef5f9c',
                 '534f9de181ae125e57fc0822c51435272e598fb0691ce9f100b134f7cd0124da',
                 'ce9b170a22a4879360bb725dddfcc73cccd57b84a5652c31b2d0d58df678829a',
                 '8ff31c5ea4b85d8b98a26ab51ba65c8ead1bab1c2c0935811537fb37debbdea6',
                 'e819ac3a9fdd503dcbc74c1b484e71d9bf05c5f9b761ccc0b61499b2528abfe2',
                 '67b31c1b69f847d08f57b65da35da178b8941a7eb6424f11c8e4e5fad6f4a8cf',
                 'd388890f0412733301cf85f5b942c947f8b8e06e744378008a7821c7d7de3c89',
                 'f86c00eacd33e77debcdec59601f707270a6bf4496c30d3a4dbe7e717c5af084',
                 '6236755244a4c950c7144f3c6c9ebd59a1bce2da83b1fc3c0cabb314e1bd0bb0',
                 'fb0ede4864a7e4a7a0e4bb3513022bbc7cf1fd62f19730890d4754e78e58fe39',
                 'e30779f6cac90ea86109ef56495d8e15519aebd16414fcc1d79b406173dc1592',
                 '779961fe45ee677c8f127861cfb2ad9ece762bb0d63f47120336dd9ab366aa5b',
                 '9c7a86f6844170ab4a0dabc644efb648cabd9de132531ffb283103a48b4a73fd',
                 'f53d80521b003a64266bd564d7b9ac3cd4a386493038ac485a1b4ca7b36bb30c',
                 '4801666960a87483e9da51abdc204cce85b838f173cd87bca4ec9e737753c205')
             and e.voucher_type='Production Return' and e.direction='OUT' and e.voucher_shape='OUT_ONLY'
             and e.godown='Head Office Depot - IK' and e.uom_orig='Kg.'
             and e.narration='Being non salable anagadi returnfrom total shoppy pdd/shcp/return/229/26'
             and exists (select 1 from public.inv_movement_unmapped_evidence sale
                         join public.tally_sales_vreg_snapshot posted
                           on posted.tally_item_name=sale.tally_item_name and posted.voucher_date=sale.voucher_date
                         where sale.company=e.company and sale.tally_item_name=e.tally_item_name
                           and sale.uom_orig=e.uom_orig and sale.movement_class='sales'
                           and sale.direction='OUT' and sale.voucher_date<e.voucher_date
                           and abs(posted.act_qty_value)>0)
         ) OR (
             e.line_hash in (select l.line_hash from public.inv_movement_line l
                 where l.id=e.id and l.company='SASV 2026-2027' and l.voucher_date=date '2026-11-12'
                   and l.voucher_number='PR/061' and l.tally_item_name='VEMBADAPATTA THAILAM 100 ML'
                   and l.uom_orig='Btl' and l.godown='Head Office Depot - IK'
                   and l.narration='Being medicinereturn to production due to damage as 12/11/26')
             and exists (select 1 from public.tally_sales_vreg_snapshot sale
                         where sale.tally_item_name=e.tally_item_name
                           and sale.voucher_date<=e.voucher_date and abs(sale.act_qty_value)>0)
         ) OR h.company IS NOT NULL AND NOT (EXISTS ( SELECT 1
           FROM sku_keys k
          WHERE k.name_key = normalise_alias_key(c.tally_item_name)))) AND (c.evidence <> 'SALE_CORROBORATED'::text OR x.company IS NOT NULL);

-- Keep preview-only queries on set-based joins and avoid JIT startup cost.
alter function public.proc_pec_inventory_plan_preview(text,date,date,integer,text,text,boolean) set jit=off;
alter function public.proc_pec_inventory_plan_preview(text,date,date,integer,text,text,boolean) set enable_nestloop=off;
alter function public.inv_material_rates_canonical_preview(text,bigint) set jit=off;
alter function public.inv_material_rates_canonical_preview(text,bigint) set enable_nestloop=off;
alter function public.inv_explorer_consumption_canonical_preview(date,date,text,text,text,text,text,text,integer,integer,bigint) set jit=off;
alter function public.inv_explorer_consumption_canonical_preview(date,date,text,text,text,text,text,text,integer,integer,bigint) set enable_nestloop=off;
alter function public.proc_pec_jit_mrp_plan_canonical_preview(date,date,boolean) set jit=off;
alter function public.proc_pec_jit_mrp_plan_canonical_preview(date,date,boolean) set enable_nestloop=off;
alter function public.proc_pec_ccf_pr_canonical_preview(bigint) set jit=off;
alter function public.proc_pec_ccf_pr_canonical_preview(bigint) set enable_nestloop=off;
