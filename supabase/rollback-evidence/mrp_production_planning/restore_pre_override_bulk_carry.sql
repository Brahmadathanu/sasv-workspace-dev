BEGIN;
CREATE OR REPLACE VIEW public.v_product_bulk_consolidated AS
SELECT product_id,
    month_start,
    need_qty,
    preferred_batch_size,
    min_batch_size,
    max_batch_size,
    GREATEST(need_after_carry, 0::numeric) AS need_after_carry,
    adjusted_bulk_to_make,
    adjusted_bulk_to_make - GREATEST(need_after_carry, 0::numeric) AS carry_to_next,
    source_rule = 'no_ref'::text AS needs_batch_ref,
    source_rule
   FROM v_product_bulk_adjusted_to_base b
  ORDER BY product_id, month_start;
CREATE OR REPLACE VIEW public.v_product_bulk_adjusted_to_base AS
WITH RECURSIVE src AS (
         SELECT n.product_id,
            n.month_start,
            n.net_bulk_after_wip AS need_qty
           FROM v_product_bulk_net_to_make_after_wip n
        ), refs AS (
         SELECT r.product_id,
            max(
                CASE
                    WHEN r.is_active THEN NULLIF(r.preferred_batch_size, 0::numeric)
                    ELSE NULL::numeric
                END) AS preferred_batch_size,
            max(
                CASE
                    WHEN r.is_active THEN NULLIF(r.min_batch_size, 0::numeric)
                    ELSE NULL::numeric
                END) AS min_batch_size,
            max(
                CASE
                    WHEN r.is_active THEN NULLIF(r.max_batch_size, 0::numeric)
                    ELSE NULL::numeric
                END) AS max_batch_size
           FROM production_batch_size_ref r
          WHERE r.is_active
          GROUP BY r.product_id
        ), joined AS (
         SELECT s.product_id,
            s.month_start,
            s.need_qty,
            ref.preferred_batch_size,
            ref.min_batch_size,
            ref.max_batch_size
           FROM src s
             LEFT JOIN refs ref USING (product_id)
        ), bounds AS (
         SELECT j.product_id,
            min(j.month_start) AS start_m
           FROM joined j
          GROUP BY j.product_id
        ), seed AS (
         SELECT j.product_id,
            j.month_start,
            j.need_qty,
            j.preferred_batch_size,
            j.min_batch_size,
            j.max_batch_size,
            0::numeric AS carry_in
           FROM joined j
             JOIN bounds b USING (product_id)
          WHERE j.month_start = b.start_m
        ), remainder AS (
         SELECT j.product_id,
            j.month_start,
            j.need_qty,
            j.preferred_batch_size,
            j.min_batch_size,
            j.max_batch_size
           FROM joined j
             JOIN bounds b USING (product_id)
          WHERE j.month_start > b.start_m
        ), rec AS (
         SELECT s.product_id,
            s.month_start,
            s.need_qty,
            s.preferred_batch_size,
            s.min_batch_size,
            s.max_batch_size,
            s.carry_in,
            GREATEST(s.need_qty - s.carry_in, 0::numeric) AS need_after_carry,
                CASE
                    WHEN s.preferred_batch_size IS NULL AND s.min_batch_size IS NULL AND s.max_batch_size IS NULL THEN GREATEST(s.need_qty - s.carry_in, 0::numeric)
                    ELSE ( WITH params AS (
                             SELECT GREATEST(s.need_qty - s.carry_in, 0::numeric) AS n,
                                s.preferred_batch_size AS pref,
                                s.min_batch_size AS mn,
                                s.max_batch_size AS mx
                            ), cands AS (
                             SELECT
                                    CASE
WHEN params.pref IS NOT NULL THEN ceil(params.n / params.pref) * params.pref
ELSE NULL::numeric
                                    END AS cand_pref,
                                    CASE
WHEN params.mn IS NOT NULL THEN ceil(params.n / params.mn) * params.mn
ELSE NULL::numeric
                                    END AS cand_min,
                                    CASE
WHEN params.mx IS NOT NULL THEN ceil(params.n / params.mx) * params.mx
ELSE NULL::numeric
                                    END AS cand_max
                               FROM params
                            ), costs AS (
                             SELECT cands.cand_pref,
                                cands.cand_min,
                                cands.cand_max,
                                    CASE
WHEN cands.cand_pref IS NOT NULL THEN cands.cand_pref - params.n
ELSE NULL::numeric
                                    END AS cost_pref,
                                    CASE
WHEN cands.cand_min IS NOT NULL THEN cands.cand_min - params.n
ELSE NULL::numeric
                                    END AS cost_min,
                                    CASE
WHEN cands.cand_max IS NOT NULL THEN cands.cand_max - params.n
ELSE NULL::numeric
                                    END AS cost_max
                               FROM params,
                                cands
                            )
                     SELECT
                            CASE
                                WHEN costs.cost_pref IS NOT NULL AND costs.cost_pref <= COALESCE(costs.cost_min, '1000000000000000000000000000000'::numeric) AND costs.cost_pref <= COALESCE(costs.cost_max, '1000000000000000000000000000000'::numeric) THEN costs.cand_pref
                                WHEN costs.cost_min IS NOT NULL AND costs.cost_min <= COALESCE(costs.cost_max, '1000000000000000000000000000000'::numeric) THEN costs.cand_min
                                ELSE costs.cand_max
                            END AS cand_max
                       FROM costs)
                END AS adjusted_bulk_to_make,
                CASE
                    WHEN s.preferred_batch_size IS NULL AND s.min_batch_size IS NULL AND s.max_batch_size IS NULL THEN 'no_ref'::text
                    ELSE ( WITH params AS (
                             SELECT GREATEST(s.need_qty - s.carry_in, 0::numeric) AS n,
                                s.preferred_batch_size AS pref,
                                s.min_batch_size AS mn,
                                s.max_batch_size AS mx
                            ), cands AS (
                             SELECT
                                    CASE
WHEN params.pref IS NOT NULL THEN ceil(params.n / params.pref) * params.pref
ELSE NULL::numeric
                                    END AS cand_pref,
                                    CASE
WHEN params.mn IS NOT NULL THEN ceil(params.n / params.mn) * params.mn
ELSE NULL::numeric
                                    END AS cand_min,
                                    CASE
WHEN params.mx IS NOT NULL THEN ceil(params.n / params.mx) * params.mx
ELSE NULL::numeric
                                    END AS cand_max
                               FROM params
                            ), costs AS (
                             SELECT cands.cand_pref,
                                cands.cand_min,
                                cands.cand_max,
                                    CASE
WHEN cands.cand_pref IS NOT NULL THEN cands.cand_pref - params.n
ELSE NULL::numeric
                                    END AS cost_pref,
                                    CASE
WHEN cands.cand_min IS NOT NULL THEN cands.cand_min - params.n
ELSE NULL::numeric
                                    END AS cost_min,
                                    CASE
WHEN cands.cand_max IS NOT NULL THEN cands.cand_max - params.n
ELSE NULL::numeric
                                    END AS cost_max
                               FROM params,
                                cands
                            )
                     SELECT
                            CASE
                                WHEN costs.cost_pref IS NOT NULL AND costs.cost_pref <= COALESCE(costs.cost_min, '1000000000000000000000000000000'::numeric) AND costs.cost_pref <= COALESCE(costs.cost_max, '1000000000000000000000000000000'::numeric) THEN 'round_to_preferred'::text
                                WHEN costs.cost_min IS NOT NULL AND costs.cost_min <= COALESCE(costs.cost_max, '1000000000000000000000000000000'::numeric) THEN 'round_to_min'::text
                                ELSE 'round_to_max'::text
                            END AS "case"
                       FROM costs)
                END AS source_rule
           FROM seed s
        UNION ALL
         SELECT r.product_id,
            j.month_start,
            j.need_qty,
            j.preferred_batch_size,
            j.min_batch_size,
            j.max_batch_size,
            r.adjusted_bulk_to_make - GREATEST(r.need_after_carry, 0::numeric) AS carry_in,
            GREATEST(j.need_qty - (r.adjusted_bulk_to_make - GREATEST(r.need_after_carry, 0::numeric)), 0::numeric) AS need_after_carry,
                CASE
                    WHEN j.preferred_batch_size IS NULL AND j.min_batch_size IS NULL AND j.max_batch_size IS NULL THEN GREATEST(j.need_qty - (r.adjusted_bulk_to_make - GREATEST(r.need_after_carry, 0::numeric)), 0::numeric)
                    ELSE ( WITH params AS (
                             SELECT GREATEST(j.need_qty - (r.adjusted_bulk_to_make - GREATEST(r.need_after_carry, 0::numeric)), 0::numeric) AS n,
                                j.preferred_batch_size AS pref,
                                j.min_batch_size AS mn,
                                j.max_batch_size AS mx
                            ), cands AS (
                             SELECT
                                    CASE
WHEN params.pref IS NOT NULL THEN ceil(params.n / params.pref) * params.pref
ELSE NULL::numeric
                                    END AS cand_pref,
                                    CASE
WHEN params.mn IS NOT NULL THEN ceil(params.n / params.mn) * params.mn
ELSE NULL::numeric
                                    END AS cand_min,
                                    CASE
WHEN params.mx IS NOT NULL THEN ceil(params.n / params.mx) * params.mx
ELSE NULL::numeric
                                    END AS cand_max
                               FROM params
                            ), costs AS (
                             SELECT cands.cand_pref,
                                cands.cand_min,
                                cands.cand_max,
                                    CASE
WHEN cands.cand_pref IS NOT NULL THEN cands.cand_pref - params.n
ELSE NULL::numeric
                                    END AS cost_pref,
                                    CASE
WHEN cands.cand_min IS NOT NULL THEN cands.cand_min - params.n
ELSE NULL::numeric
                                    END AS cost_min,
                                    CASE
WHEN cands.cand_max IS NOT NULL THEN cands.cand_max - params.n
ELSE NULL::numeric
                                    END AS cost_max
                               FROM params,
                                cands
                            )
                     SELECT
                            CASE
                                WHEN costs.cost_pref IS NOT NULL AND costs.cost_pref <= COALESCE(costs.cost_min, '1000000000000000000000000000000'::numeric) AND costs.cost_pref <= COALESCE(costs.cost_max, '1000000000000000000000000000000'::numeric) THEN costs.cand_pref
                                WHEN costs.cost_min IS NOT NULL AND costs.cost_min <= COALESCE(costs.cost_max, '1000000000000000000000000000000'::numeric) THEN costs.cand_min
                                ELSE costs.cand_max
                            END AS cand_max
                       FROM costs)
                END AS adjusted_bulk_to_make,
                CASE
                    WHEN j.preferred_batch_size IS NULL AND j.min_batch_size IS NULL AND j.max_batch_size IS NULL THEN 'no_ref'::text
                    ELSE ( WITH params AS (
                             SELECT GREATEST(j.need_qty - (r.adjusted_bulk_to_make - GREATEST(r.need_after_carry, 0::numeric)), 0::numeric) AS n,
                                j.preferred_batch_size AS pref,
                                j.min_batch_size AS mn,
                                j.max_batch_size AS mx
                            ), cands AS (
                             SELECT
                                    CASE
WHEN params.pref IS NOT NULL THEN ceil(params.n / params.pref) * params.pref
ELSE NULL::numeric
                                    END AS cand_pref,
                                    CASE
WHEN params.mn IS NOT NULL THEN ceil(params.n / params.mn) * params.mn
ELSE NULL::numeric
                                    END AS cand_min,
                                    CASE
WHEN params.mx IS NOT NULL THEN ceil(params.n / params.mx) * params.mx
ELSE NULL::numeric
                                    END AS cand_max
                               FROM params
                            ), costs AS (
                             SELECT cands.cand_pref,
                                cands.cand_min,
                                cands.cand_max,
                                    CASE
WHEN cands.cand_pref IS NOT NULL THEN cands.cand_pref - params.n
ELSE NULL::numeric
                                    END AS cost_pref,
                                    CASE
WHEN cands.cand_min IS NOT NULL THEN cands.cand_min - params.n
ELSE NULL::numeric
                                    END AS cost_min,
                                    CASE
WHEN cands.cand_max IS NOT NULL THEN cands.cand_max - params.n
ELSE NULL::numeric
                                    END AS cost_max
                               FROM params,
                                cands
                            )
                     SELECT
                            CASE
                                WHEN costs.cost_pref IS NOT NULL AND costs.cost_pref <= COALESCE(costs.cost_min, '1000000000000000000000000000000'::numeric) AND costs.cost_pref <= COALESCE(costs.cost_max, '1000000000000000000000000000000'::numeric) THEN 'round_to_preferred'::text
                                WHEN costs.cost_min IS NOT NULL AND costs.cost_min <= COALESCE(costs.cost_max, '1000000000000000000000000000000'::numeric) THEN 'round_to_min'::text
                                ELSE 'round_to_max'::text
                            END AS "case"
                       FROM costs)
                END AS source_rule
           FROM rec r
             JOIN remainder j ON j.product_id = r.product_id AND j.month_start = (r.month_start + '1 mon'::interval)::date
        )
 SELECT product_id,
    month_start,
    need_qty,
    preferred_batch_size,
    min_batch_size,
    max_batch_size,
    need_after_carry,
    adjusted_bulk_to_make,
    source_rule
    , GREATEST(adjusted_bulk_to_make - GREATEST(need_after_carry, 0::numeric), 0::numeric)
        AS effective_carry_to_next
   FROM rec
  ORDER BY product_id, month_start;
COMMIT;
