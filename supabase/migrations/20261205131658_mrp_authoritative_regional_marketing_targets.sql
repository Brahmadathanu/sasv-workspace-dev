CREATE TABLE public.forecast_marketing_monthly_target (
  sku_id bigint NOT NULL REFERENCES public.product_skus(id),
  region_id integer NOT NULL,
  month_start date NOT NULL CHECK (extract(day FROM month_start) = 1),
  fallback_godown_id integer NOT NULL REFERENCES public.godowns(id),
  target_units numeric NOT NULL CHECK (target_units >= 0),
  source_md5 text NOT NULL CHECK (source_md5 ~ '^[0-9a-f]{32}$'),
  PRIMARY KEY (sku_id, region_id, month_start)
);

ALTER TABLE public.forecast_marketing_monthly_target ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.forecast_marketing_monthly_target FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.forecast_marketing_monthly_target TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.forecast_marketing_monthly_target TO service_role;
CREATE POLICY forecast_marketing_target_read
ON public.forecast_marketing_monthly_target FOR SELECT TO authenticated
USING (public.app_has_permission_core((SELECT auth.uid()), 'module:forecast-console', 'view'));

CREATE OR REPLACE VIEW public.v_forecast_baseline_effective WITH (security_invoker = true) AS
WITH active_override AS (
  SELECT o.*
  FROM public.forecast_demand_overrides o
  WHERE o.is_active
    AND NOT (
      o.source IS NOT DISTINCT FROM 'MARKETING'
      AND EXISTS (
        SELECT 1 FROM public.forecast_marketing_monthly_target m
        WHERE (m.sku_id,m.region_id,m.month_start) = (o.sku_id,o.region_id,o.month_start)
      )
    )
), regional_baseline AS (
  SELECT m.sku_id, m.region_id, m.month_start, m.fallback_godown_id, m.target_units,
         b.godown_id, b.y_hat,
         coalesce(sum(greatest(b.y_hat,0)) OVER (PARTITION BY m.sku_id,m.region_id,m.month_start),0) AS regional_total
  FROM public.forecast_marketing_monthly_target m
  JOIN public.product_skus s ON s.id=m.sku_id AND s.is_active
  JOIN public.products p ON p.id=s.product_id AND p.status='Active'
  LEFT JOIN public.sku_forecast_monthly_base b ON
    (b.sku_id,b.region_id,b.month_start)=(m.sku_id,m.region_id,m.month_start)
), proportional_uplift AS (
  SELECT r.*,
         CASE WHEN r.regional_total > 0
           THEN floor(greatest(r.target_units-r.regional_total,0) * greatest(r.y_hat,0) / r.regional_total)
           ELSE 0::numeric END AS rounded_uplift,
         row_number() OVER (
           PARTITION BY r.sku_id,r.region_id,r.month_start
           ORDER BY (r.godown_id=r.fallback_godown_id) DESC NULLS LAST, r.y_hat DESC NULLS LAST, r.godown_id
         ) AS remainder_rank
  FROM regional_baseline r
  WHERE r.target_units > r.regional_total
), marketing_uplift AS (
  SELECT sku_id, region_id, month_start,
         CASE WHEN regional_total > 0 THEN godown_id ELSE fallback_godown_id END AS godown_id,
         sum(rounded_uplift + CASE WHEN remainder_rank = 1 THEN
           greatest(target_units-regional_total,0)-distributed ELSE 0::numeric END) AS uplift
  FROM (
    SELECT p.*, sum(rounded_uplift) OVER (PARTITION BY sku_id,region_id,month_start) AS distributed
    FROM proportional_uplift p
  ) p
  GROUP BY 1,2,3,4
), base AS (
         SELECT b.sku_id,
            b.region_id,
            b.godown_id,
            b.month_start,
            b.y_hat AS demand_baseline,
            COALESCE(o.delta_units, 0::numeric) AS override_delta,
            GREATEST(0::numeric, b.y_hat + COALESCE(o.delta_units, 0::numeric)) AS demand_effective
           FROM sku_forecast_monthly_base b
             LEFT JOIN active_override o ON o.sku_id = b.sku_id AND o.region_id = b.region_id AND o.godown_id = b.godown_id AND o.month_start = b.month_start AND o.is_active = true
        ), override_only AS (
         SELECT o.sku_id,
            o.region_id,
            o.godown_id,
            o.month_start,
            0::numeric AS demand_baseline,
            o.delta_units AS override_delta,
            GREATEST(0::numeric, o.delta_units) AS demand_effective
           FROM public.forecast_demand_overrides o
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
        ), demand AS (
  SELECT coalesce(r.sku_id,m.sku_id) AS sku_id, coalesce(r.region_id,m.region_id) AS region_id,
         coalesce(r.godown_id,m.godown_id) AS godown_id, coalesce(r.month_start,m.month_start) AS month_start,
         coalesce(r.demand_baseline,0::numeric) AS demand_baseline,
         coalesce(r.override_delta,0::numeric)+coalesce(m.uplift,0::numeric) AS override_delta,
         greatest(0::numeric,coalesce(r.demand_baseline,0::numeric)+coalesce(r.override_delta,0::numeric)+coalesce(m.uplift,0::numeric)) AS demand_effective
  FROM all_rows r FULL JOIN marketing_uplift m USING (sku_id,region_id,godown_id,month_start)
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
   FROM demand r
     JOIN product_skus ps ON ps.id = r.sku_id
     JOIN products p ON p.id = ps.product_id;
