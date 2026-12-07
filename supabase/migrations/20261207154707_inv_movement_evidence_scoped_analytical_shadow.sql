-- Isolated analytical shadow. Existing readers retain v2.
create table public.inv_movement_demand_scope (
    company text not null,
    voucher_guid text not null,
    line_key text not null,
    voucher_date date not null,
    line_hash text not null,
    scope_kind text not null,
    affected_items bigint[] not null default '{}',
    category_code text,
    group_code text,
    master_hash text not null,
    evidence text not null check (length(btrim(evidence)) > 0),
    reviewed_at timestamptz not null default now(),
    primary key (company, voucher_guid, line_key),
    check (array_position(affected_items, null) is null),
    check (
        (scope_kind = 'ITEM' and cardinality(affected_items) = 1 and category_code is null and group_code is null)
        or (scope_kind = 'CANDIDATES' and cardinality(affected_items) >= 2 and category_code is null and group_code is null)
        or (scope_kind = 'CATEGORY' and cardinality(affected_items) = 0 and category_code in ('RM','PM','IND') and category_code is not null)
        or (scope_kind in ('FINISHED_GOODS','GLOBAL') and cardinality(affected_items) = 0 and category_code is null and group_code is null)
    )
);
alter table public.inv_movement_demand_scope enable row level security;
revoke all on public.inv_movement_demand_scope from public, anon, authenticated;
grant select, insert, update on public.inv_movement_demand_scope to service_role;

-- Bind review to exact source identity, matching aliases and the affected master set.
create function public.inv_movement_scope_master_hash(
    p_name text, p_items bigint[], p_category text, p_group text
) returns text language sql stable set search_path = pg_catalog, public as $$
    select encode(sha256(convert_to(jsonb_build_array(
        coalesce((select jsonb_agg(jsonb_build_array(i.stock_item_id,i.name,i.active,
            i.default_uom_id,i.category_code,i.group_code) order by i.stock_item_id)
          from public.v_inv_stock_item_with_class i
          where i.stock_item_id = any(p_items)
             or public.normalise_alias_key(i.name) = public.normalise_alias_key(p_name)
             or (i.category_code = p_category and (p_group is null or i.group_code = p_group))
             or exists (select 1 from public.inv_stock_item_alias a
                        where a.inv_stock_item_id = i.stock_item_id
                          and a.source_system = 'tally'
                          and a.alias_key = public.normalise_alias_key(p_name))), '[]'::jsonb),
        coalesce((select jsonb_agg(distinct jsonb_build_array(a.inv_stock_item_id,a.status)
                                 order by jsonb_build_array(a.inv_stock_item_id,a.status))
          from public.inv_stock_item_alias a where a.source_system = 'tally'
            and a.alias_key = public.normalise_alias_key(p_name)), '[]'::jsonb),
        coalesce((select jsonb_agg(distinct a.sku_id order by a.sku_id)
          from public.sku_aliases a where public.normalise_alias_key(a.alias_text)
                                     = public.normalise_alias_key(p_name)), '[]'::jsonb)
    )::text,'UTF8')), 'hex');
$$;
revoke all on function public.inv_movement_scope_master_hash(text,bigint[],text,text) from public,anon,authenticated;
grant execute on function public.inv_movement_scope_master_hash(text,bigint[],text,text) to service_role;

-- Line-grain counterpart of the existing FG evidence rollup. Match the exact
-- eligible context and date before excluding any particular source line.
create view public.v_inv_movement_fg_line_shadow with (security_invoker=true) as
 WITH pairs AS MATERIALIZED (
         SELECT inv_movement_line.company,
            inv_movement_line.voucher_guid,
            inv_movement_line.tally_item_name,
            inv_movement_line.uom_orig,
            inv_movement_line.qty_orig
           FROM inv_movement_line
          WHERE inv_movement_line.inv_stock_item_id IS NULL AND (inv_movement_line.voucher_type = ANY (ARRAY['Material In'::text, 'Material Out'::text])) AND inv_movement_line.voucher_shape = 'BOTH'::text AND inv_movement_line.qty_orig > 0::numeric AND inv_movement_line.godown ~* '^(Head Office Depot|Kozhikode Depot|Exhibition|FG Production Return|Santhigiri Fest Stall($| - (Flower Show|Amusement Park)$))'::text
          GROUP BY inv_movement_line.company, inv_movement_line.voucher_guid, inv_movement_line.tally_item_name, inv_movement_line.uom_orig, inv_movement_line.qty_orig
         HAVING count(*) = 2 AND count(DISTINCT inv_movement_line.direction) = 2 AND count(DISTINCT inv_movement_line.godown) = 2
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
         SELECT normalise_alias_key(l.tally_item_name) AS normalise_alias_key
           FROM inv_movement_line l
          WHERE l.consumption_sign <> 0 OR (l.voucher_type = ANY (ARRAY['Wastage'::text, 'Stock Journal : RMS'::text, 'Receipt Note - WH'::text]))
        ), sales AS MATERIALIZED (
         SELECT e.company,
            e.tally_item_name,
            e.uom_orig,
            min(e.voucher_date) AS first_posted_sale,
            max(e.voucher_date) AS last_posted_sale
           FROM inv_movement_unmapped_evidence e
          WHERE e.movement_class = 'sales'::text AND e.direction = 'OUT'::text
          GROUP BY e.company, e.tally_item_name, e.uom_orig
        ), historical_names AS MATERIALIZED (
         SELECT e.company,
            e.tally_item_name,
            e.uom_orig
           FROM inv_movement_unmapped_evidence e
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
          WHERE m.name_key = normalise_alias_key(c.tally_item_name))) AND (s.sku_id IS NOT NULL OR h.company IS NOT NULL AND NOT (EXISTS ( SELECT 1
           FROM sku_keys k
          WHERE k.name_key = normalise_alias_key(c.tally_item_name)))) AND (c.evidence <> 'SALE_CORROBORATED'::text OR x.company IS NOT NULL);

create view public.v_inv_movement_demand_scope_shadow with (security_invoker=true) as
select l.id, l.company, l.voucher_guid, l.line_key, l.voucher_date, l.line_hash,
       l.tally_item_name, l.voucher_type,
       case when f.id is not null then 'FINISHED_GOODS'
            else coalesce(s.scope_kind,'GLOBAL') end as scope_kind,
       s.affected_items, s.category_code, s.group_code, coalesce(f.evidence,s.evidence) evidence
from public.inv_movement_line l
left join public.v_inv_movement_fg_line_shadow f on f.id=l.id
left join public.inv_movement_demand_scope s
  on (s.company,s.voucher_guid,s.line_key,s.voucher_date,s.line_hash)
   = (l.company,l.voucher_guid,l.line_key,l.voucher_date,l.line_hash)
 and s.master_hash = public.inv_movement_scope_master_hash(
     l.tally_item_name,s.affected_items,s.category_code,s.group_code)
where l.inv_stock_item_id is null
  and l.movement_class not in ('production_stub','order_no_stock_effect')
  and (l.consumption_sign<>0 or l.replenishment_sign<>0 or l.classification_status='UNCLASSIFIED');

create view public.v_inv_consumption_month_scoped with (security_invoker=true) as
with scopes as materialized (
    select company, date_trunc('month', voucher_date)::date month_start,
           scope_kind, affected_items, category_code, group_code, count(*) lines
    from public.v_inv_movement_demand_scope_shadow
    where scope_kind <> 'FINISHED_GOODS'
    group by 1,2,3,4,5,6
), underlying as (
    select v.*, coalesce((
        select sum(s.lines)::bigint from scopes s
        where s.company=v.expected_company and s.month_start=v.month_start
          and (s.scope_kind='GLOBAL' or v.inv_stock_item_id=any(s.affected_items)
               or (s.scope_kind='CATEGORY' and exists (
                   select 1 from public.v_inv_stock_item_with_class i
                   where i.stock_item_id=v.inv_stock_item_id and i.category_code=s.category_code
                     and (s.group_code is null or i.group_code=s.group_code))))
    ),0) scoped_lines
    from public.v_inv_consumption_month_v2 v
)
select inv_stock_item_id, month_start, expected_company, is_elapsed, extraction_complete,
       consumed_qty, wastage_qty, replenishment_qty, adjustment_positive_qty, adjustment_negative_qty,
       unclassified_lines, unnormalised_lines, scoped_lines month_unmapped_relevant_lines,
       is_elapsed and extraction_complete and scoped_lines=0 and unclassified_lines=0
           and consumption_unnormalised_lines=0 month_valid,
       case when not is_elapsed then 'MONTH_IN_PROGRESS'
            when not extraction_complete then 'INCOMPLETE_EXTRACTION'
            when scoped_lines>0 then 'UNRESOLVED_IDENTITIES'
            when unclassified_lines>0 then 'CLASSIFICATION_INCOMPLETE'
            when consumption_unnormalised_lines>0 then 'UOM_INCOMPLETE'
            when consumed_qty=0 then 'VERIFIED_ZERO' else 'VALID' end month_status,
       consumption_unnormalised_lines, month_unmapped_non_demand_lines
from underlying;

create view public.v_inv_consumption_rate_scoped with (security_invoker=true) as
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
           FROM public.v_inv_consumption_month_scoped v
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

revoke all on public.v_inv_movement_fg_line_shadow, public.v_inv_movement_demand_scope_shadow,
    public.v_inv_consumption_month_scoped, public.v_inv_consumption_rate_scoped from public,anon,authenticated;
grant select on public.v_inv_movement_fg_line_shadow, public.v_inv_movement_demand_scope_shadow,
    public.v_inv_consumption_month_scoped, public.v_inv_consumption_rate_scoped to service_role;

-- Reviewed packaging specifications and retail SKU. Preserve historical identities.
with approved(hash, name, category_code, scope_kind, evidence) as (values
    ('2116784e9eb57e2067f5a46b5a79331a4e92c6b8a6720c8ad8b2e41f3fff4a75', 'Label - Prasarani Kuzhambu 100 ML', 'PM', 'CATEGORY', 'PM issue from ready-to-use warehouse, OUT in Nos; explicit packaging specification; no exact material master identified'),
    ('79e6adb1964b3ebe6372a6f9216a8fe4681a7ed16709f841d0405add3d757793', 'Label - Lakshadi Thailam 450 ML', 'PM', 'CATEGORY', 'PM issue from ready-to-use warehouse, OUT in Nos; explicit packaging specification; no exact material master identified'),
    ('a9c22816541ae286429744b087a86924bc35a69d78c03c4e1355a84e1d129d9d', 'Label - Prabhanjanavimardanam Thailam 100 ML', 'PM', 'CATEGORY', 'PM issue from ready-to-use warehouse, OUT in Nos; explicit packaging specification; no exact material master identified'),
    ('60ed94d3e2e1b334f6d6ee668ec0b6555995576ef6b79f7e7f84fee5e2aa14fa', 'Label - Kumkumadi Lepam 200 G', 'PM', 'CATEGORY', 'PM issue from ready-to-use warehouse, OUT in Nos; explicit packaging specification; no exact material master identified'),
    ('bc0279300b554b578e5ed5dd3da2eb3af4e0fce68a6fc061b97f81de33b8d763', 'Label - Karkkidaka Kanji (Carry Bag Sticker) 500 G', 'PM', 'CATEGORY', 'PM issue from ready-to-use warehouse, OUT in Nos; explicit packaging specification; no exact material master identified'),
    ('04ed333ece12a0e4716cf4832c245f0196b9ca46488b9893ca164a6990c60778', 'Label - Balasarvangam Mukkoottu (Sample) 10 ML', 'PM', 'CATEGORY', 'PM issue from ready-to-use warehouse, OUT in Nos; explicit packaging specification; no exact material master identified'),
    ('f791521000b29cdcbd287f4804da6f1878b5d328edb0e3189188b8d664a69505', 'Label - Karkkidaka Kanji (Carry Bag Sticker) 1000 G', 'PM', 'CATEGORY', 'PM issue from ready-to-use warehouse, OUT in Nos; explicit packaging specification; no exact material master identified'),
    ('742a59a036b4ebf4b053d9527d2298eaefd122bb78bc22804bad286167384994', 'Label - Bala Thailam 450 ML', 'PM', 'CATEGORY', 'PM issue from ready-to-use warehouse, OUT in Nos; explicit packaging specification; no exact material master identified'),
    ('151b4379ac09ffe759df3ec0df0edda2795c115583211e3a55ac7fad4058e1f6', 'Label - Prabhanjanavimardanam Thailam 450 ML', 'PM', 'CATEGORY', 'PM issue from ready-to-use warehouse, OUT in Nos; explicit packaging specification; no exact material master identified'),
    ('9a9e7acbeb67c876d74031702b40e803916407f220d2f4351f63e950ec88f785', 'Label - Eladi Enna 450 ML', 'PM', 'CATEGORY', 'PM issue from ready-to-use warehouse, OUT in Nos; explicit packaging specification; no exact material master identified'),
    ('4ecb44fe4743083af06d4fd9c660c4cc07054190a05be487fa9ae5e11ff234de', 'Label - Lakshadi Thailam 450 ML', 'PM', 'CATEGORY', 'PM issue from ready-to-use warehouse, OUT in Nos; explicit packaging specification; no exact material master identified'),
    ('d43b7d036d67ead03e914798532208ee6eb75dbf11a5cb9f4df5d10c3394183a', 'Label - Prasarani Kuzhambu 450 ML', 'PM', 'CATEGORY', 'PM issue from ready-to-use warehouse, OUT in Nos; explicit packaging specification; no exact material master identified'),
    ('606bfcc881cc8af2f96bc31d8884f512398762a74f699f0b13f78266b592fece', 'Label - Mahamashadi Thailam (Enna) 450 ML', 'PM', 'CATEGORY', 'PM issue from ready-to-use warehouse, OUT in Nos; explicit packaging specification; no exact material master identified'),
    ('50825486e0f39be20472c78df0de7b1f3fadc2ab8f9b2e95569298637d39aba5', 'Label - Manjishtadi Thailam 450 ML', 'PM', 'CATEGORY', 'PM issue from ready-to-use warehouse, OUT in Nos; explicit packaging specification; no exact material master identified'),
    ('e2a4afcf0c0dae5d4f1aa8be0eee7a9883796f13ec3d54706a66ee409e4ef129', 'Label - Prabhanjanavimardanam Thailam 450 ML', 'PM', 'CATEGORY', 'PM issue from ready-to-use warehouse, OUT in Nos; explicit packaging specification; no exact material master identified'),
    ('8e16a8ea72ccc2b7c1e7084381ac6cca648ee78b617294de0162671d835b436f', 'Label - Karingali 1000 G', 'PM', 'CATEGORY', 'PM issue from ready-to-use warehouse, OUT in Nos; explicit packaging specification; no exact material master identified'),
    ('778a1e332c232dcaa6090a1ac3666b32c5566e0d03398b4eebbf56b3299c9932', 'Hridayarenjini 30 G - Monocarton Metallic Finish', 'PM', 'CATEGORY', 'PM issue from ready-to-use warehouse, OUT in Nos; explicit packaging specification; no exact material master identified'),
    ('bc3c8be0a7403dcad1ab3b78c6c04897155cad1e6f3f537f031a101022f13525', 'LDPE Tube - Hridayarenjini Lepam 30 G (115 mm)', 'PM', 'CATEGORY', 'PM issue from ready-to-use warehouse, OUT in Nos; explicit packaging specification; no exact material master identified'),
    ('7f54b96c94cd778b99d64a0cd316e79afb4fc4428f306e1a693887dcba2db803', 'Carton - NL 1 Santhigiri Printed 5 Ply', 'PM', 'CATEGORY', 'PM issue from ready-to-use warehouse, OUT in Nos; explicit packaging specification; no exact material master identified'),
    ('c82bc84ae0674656b29ae1fa9146518ddb59822473a482a17aea65e348c15186', 'Cartons [Corrugated 450l 5 Ply]', 'PM', 'CATEGORY', 'PM issue from ready-to-use warehouse, OUT in Nos; explicit packaging specification; no exact material master identified'),
    ('3614f87e485dda7f8f9a0220434cfd977c8c20d65ba21424b14d5c34298a6baf', '20 Kg LDPE Cover - Natural', 'PM', 'CATEGORY', 'PM issue from ready-to-use warehouse, OUT in Kg.; explicit packaging specification; no exact material master identified'),
    ('596fecdbb22cb8d98bd394840ca23d0189c823c94483e9fb691610e2bd1a60ed', 'AMUKKURAM TABLET 100 NOS', null, 'FINISHED_GOODS', 'Exact unique retail SKU 925, bottled OUT-only Production Return PR/012 at Exhibition - TVM')
)
insert into public.inv_movement_demand_scope (
    company,voucher_guid,line_key,voucher_date,line_hash,scope_kind,category_code,master_hash,evidence
)
select l.company,l.voucher_guid,l.line_key,l.voucher_date,l.line_hash,a.scope_kind,a.category_code,
       public.inv_movement_scope_master_hash(l.tally_item_name,'{}',a.category_code,null),a.evidence
from approved a join public.inv_movement_line l on l.line_hash=a.hash and l.tally_item_name=a.name
where l.inv_stock_item_id is null and l.voucher_date >= date '2025-12-01'
 and l.voucher_date < date '2026-12-01'
 and ((a.scope_kind='CATEGORY' and l.voucher_type='PM - Issue' and l.direction='OUT'
        and l.godown='Warehouse No.2 (Ready to Use)')
      or (a.scope_kind='FINISHED_GOODS' and l.voucher_type='Production Return'
          and l.direction='OUT' and l.voucher_shape='OUT_ONLY' and l.godown='Exhibition - TVM'
          and (select array_agg(distinct s.sku_id::bigint) from public.sku_aliases s
               where public.normalise_alias_key(s.alias_text)=public.normalise_alias_key(l.tally_item_name))
                = array[925]::bigint[]));
