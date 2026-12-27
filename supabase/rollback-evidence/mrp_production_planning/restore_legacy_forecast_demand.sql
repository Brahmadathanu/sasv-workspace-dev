CREATE OR REPLACE VIEW public.v_forecast_baseline_effective WITH (security_invoker = true) AS
WITH base AS (
         SELECT b.sku_id,
            b.region_id,
            b.godown_id,
            b.month_start,
            b.y_hat AS demand_baseline,
            COALESCE(o.delta_units, 0::numeric) AS override_delta,
            GREATEST(0::numeric, b.y_hat + COALESCE(o.delta_units, 0::numeric)) AS demand_effective
           FROM sku_forecast_monthly_base b
             LEFT JOIN forecast_demand_overrides o ON o.sku_id = b.sku_id AND o.region_id = b.region_id AND o.godown_id = b.godown_id AND o.month_start = b.month_start AND o.is_active = true
        ), override_only AS (
         SELECT o.sku_id,
            o.region_id,
            o.godown_id,
            o.month_start,
            0::numeric AS demand_baseline,
            o.delta_units AS override_delta,
            GREATEST(0::numeric, o.delta_units) AS demand_effective
           FROM forecast_demand_overrides o
             LEFT JOIN sku_forecast_monthly_base b ON b.sku_id = o.sku_id AND b.region_id = o.region_id AND b.godown_id = o.godown_id AND b.month_start = o.month_start
          WHERE o.is_active = true AND b.sku_id IS NULL
        ), all_rows AS (
         SELECT base.sku_id,
            base.region_id,
            base.godown_id,
            base.month_start,
            base.demand_baseline,
            base.override_delta,
            base.demand_effective
           FROM base
        UNION ALL
         SELECT override_only.sku_id,
            override_only.region_id,
            override_only.godown_id,
            override_only.month_start,
            override_only.demand_baseline,
            override_only.override_delta,
            override_only.demand_effective
           FROM override_only
        )
 SELECT r.sku_id,
    r.region_id,
    r.godown_id,
    r.month_start,
    r.demand_baseline,
    r.override_delta,
    r.demand_effective,
    ps.product_id,
    COALESCE(NULLIF(btrim(p.item), ''::text), NULLIF(btrim(p.malayalam_name), ''::text), 'Product #'::text || ps.product_id::text) AS item,
    ps.pack_size,
    ps.uom,
    TRIM(BOTH FROM (((COALESCE(NULLIF(btrim(p.item), ''::text), NULLIF(btrim(p.malayalam_name), ''::text), 'Product #'::text || ps.product_id::text) || ' '::text) || ps.pack_size::text) || ' '::text) || ps.uom) AS sku_label
   FROM all_rows r
     JOIN product_skus ps ON ps.id = r.sku_id
     JOIN products p ON p.id = ps.product_id;
