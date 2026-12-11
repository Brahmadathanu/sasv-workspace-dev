-- C2 stock and MOS SHADOW contract (additive, service_role only). No existing reader is reassigned and nothing is published.
-- Certified closing evidence (inv_c2_certified_closing) is point-in-time; live stock = certified closing + canonical postings after the cutoff,
-- and is withheld (NULL, never zero) whenever extraction, mapping, unit, classification or invoice/return relationship evidence makes it uncertain.
CREATE TABLE IF NOT EXISTS public.inv_c2_certified_closing (
  company text NOT NULL REFERENCES public.inv_movement_company(company),
  inv_stock_item_id bigint NOT NULL REFERENCES public.inv_stock_item(id),
  cutoff date NOT NULL,
  opening_as_of date NOT NULL,
  uom_id bigint NOT NULL REFERENCES public.inv_uom(id),
  tally_item_name text NOT NULL,
  closing_qty numeric NOT NULL,
  certified_inward numeric NOT NULL,
  certified_outward numeric NOT NULL,
  summary_sha256 text NOT NULL,
  summary_row integer NOT NULL,
  evidence text NOT NULL CHECK (length(trim(evidence)) > 0),
  certified_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company, inv_stock_item_id, cutoff));
ALTER TABLE public.inv_c2_certified_closing ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.inv_c2_certified_closing FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.inv_c2_certified_closing TO service_role;

CREATE OR REPLACE VIEW public.v_inv_c2_stock_mos_shadow WITH (security_invoker = true) AS
WITH cur AS (
  SELECT company FROM public.inv_movement_company
  WHERE (now() AT TIME ZONE 'Asia/Kolkata')::date BETWEEN fy_from AND fy_to
), cert AS (
  SELECT DISTINCT ON (c.company, c.inv_stock_item_id) c.*
  FROM public.inv_c2_certified_closing c JOIN cur USING (company)
  ORDER BY c.company, c.inv_stock_item_id, c.cutoff DESC
), cov AS (
  SELECT k.company, k.cutoff,
    (SELECT max(b.extract_date) FROM public.inv_movement_extract_batch b WHERE b.company = k.company AND b.status = 'COMPLETE') last_complete,
    (SELECT min(g::date) FROM generate_series(k.cutoff + 1,
        (SELECT max(b.extract_date) FROM public.inv_movement_extract_batch b WHERE b.company = k.company AND b.status = 'COMPLETE'), interval '1 day') g
      WHERE NOT EXISTS (SELECT 1 FROM public.inv_movement_extract_batch b WHERE b.company = k.company AND b.status = 'COMPLETE' AND b.extract_date = g::date)) first_gap
  FROM (SELECT DISTINCT company, cutoff FROM cert) k
), cov2 AS (
  SELECT company, cutoff, (first_gap IS NOT NULL) has_gap,
    CASE WHEN first_gap IS NOT NULL THEN first_gap - 1 ELSE greatest(coalesce(last_complete, cutoff), cutoff) END fresh_through
  FROM cov
), mv AS (
  SELECT c.company, c.inv_stock_item_id,
    coalesce(sum(p.physical_qty) FILTER (WHERE p.voucher_date <= c.cutoff AND p.physical_qty > 0 AND p.uom_norm_id = c.uom_id), 0) live_in,
    coalesce(-sum(p.physical_qty) FILTER (WHERE p.voucher_date <= c.cutoff AND p.physical_qty < 0 AND p.uom_norm_id = c.uom_id), 0) live_out,
    count(*) FILTER (WHERE p.voucher_date <= c.cutoff AND (p.physical_withheld OR (p.physical_qty IS NOT NULL AND p.uom_norm_id IS DISTINCT FROM c.uom_id))) held_to_cutoff,
    coalesce(sum(p.physical_qty) FILTER (WHERE p.voucher_date > c.cutoff AND p.uom_norm_id = c.uom_id), 0) net_after,
    count(*) FILTER (WHERE p.voucher_date > c.cutoff AND (p.physical_withheld OR (p.physical_qty IS NOT NULL AND p.uom_norm_id IS DISTINCT FROM c.uom_id))) held_after
  FROM cert c LEFT JOIN public.v_inv_movement_stock_posting p
    ON p.company = c.company AND p.inv_stock_item_id = c.inv_stock_item_id AND p.voucher_date >= c.opening_as_of
  GROUP BY c.company, c.inv_stock_item_id
), unm AS (
  SELECT c.company, c.inv_stock_item_id, count(*) n
  FROM cert c JOIN public.v_inv_movement_stock_posting p
    ON p.company = c.company AND p.inv_stock_item_id IS NULL AND p.tally_item_name = c.tally_item_name
   AND (p.physical_withheld OR p.physical_qty IS NOT NULL) AND p.voucher_date >= c.opening_as_of
  GROUP BY c.company, c.inv_stock_item_id
), base AS (
  SELECT i.id item_id, i.name item_name, i.default_uom_id, cl.category_code, (SELECT company FROM cur LIMIT 1) company
  FROM public.inv_stock_item i JOIN public.v_inv_stock_item_with_class cl ON cl.stock_item_id = i.id
  WHERE i.active AND cl.category_code IN ('RM', 'PM', 'IND')
), stock AS (
  SELECT b.item_id, b.item_name, b.category_code, b.company, c.cutoff, c.closing_qty, z.fresh_through,
    ((now() AT TIME ZONE 'Asia/Kolkata')::date - 1) - z.fresh_through days_behind,
    c.closing_qty + m.net_after computed_qty,
    CASE
      WHEN c.inv_stock_item_id IS NULL THEN 'WITHHELD_NOT_CERTIFIED'
      WHEN b.default_uom_id IS DISTINCT FROM c.uom_id THEN 'WITHHELD_CERTIFICATION_STALE'
      WHEN m.live_in <> c.certified_inward OR m.live_out <> c.certified_outward OR m.held_to_cutoff > 0 THEN 'WITHHELD_CERTIFICATION_STALE'
      WHEN z.has_gap THEN 'WITHHELD_EXTRACTION_GAP'
      WHEN ((now() AT TIME ZONE 'Asia/Kolkata')::date - 1) - z.fresh_through > 1 THEN 'WITHHELD_STALE_EXTRACTION'
      WHEN m.held_after > 0 OR coalesce(u.n, 0) > 0 THEN 'WITHHELD_UNRESOLVED_MOVEMENT'
      WHEN c.closing_qty + m.net_after < 0 THEN 'NEGATIVE_BOOK_STOCK'
      WHEN c.closing_qty + m.net_after = 0 THEN 'VERIFIED_ZERO_STOCK'
      ELSE 'VERIFIED_BOOK_STOCK' END stock_status,
    m.held_after, coalesce(u.n, 0) unmapped_held
  FROM base b
  LEFT JOIN cert c ON c.inv_stock_item_id = b.item_id
  LEFT JOIN cov2 z ON z.company = c.company AND z.cutoff = c.cutoff
  LEFT JOIN mv m ON m.company = c.company AND m.inv_stock_item_id = c.inv_stock_item_id
  LEFT JOIN unm u ON u.company = c.company AND u.inv_stock_item_id = c.inv_stock_item_id
)
SELECT s.company, s.item_id stock_item_id, s.item_name, s.category_code, s.stock_status,
  CASE WHEN s.stock_status IN ('VERIFIED_BOOK_STOCK', 'VERIFIED_ZERO_STOCK', 'NEGATIVE_BOOK_STOCK') THEN s.computed_qty END stock_qty,
  s.cutoff certified_cutoff, s.fresh_through stock_as_of_date, s.held_after unresolved_lines_after_cutoff, s.unmapped_held unmapped_held_lines,
  r.window_status_6m rate_status_6m, r.rate_authoritative_6m, r.replenishment_avg_6m avg_monthly_6m, r.operational_consumption_avg_6m operational_avg_monthly_6m,
  CASE WHEN s.stock_status IN ('VERIFIED_BOOK_STOCK', 'VERIFIED_ZERO_STOCK') AND r.window_status_6m = 'VALID' AND r.rate_authoritative_6m AND r.data_fresh
         AND r.replenishment_avg_6m > 0 THEN s.computed_qty / r.replenishment_avg_6m END mos_months,
  CASE WHEN s.stock_status NOT IN ('VERIFIED_BOOK_STOCK', 'VERIFIED_ZERO_STOCK') THEN
         CASE WHEN s.stock_status = 'NEGATIVE_BOOK_STOCK' THEN 'UNAVAILABLE_NEGATIVE_STOCK' ELSE 'UNAVAILABLE_STOCK_UNCERTIFIED' END
       WHEN r.inv_stock_item_id IS NULL OR NOT coalesce(r.rate_authoritative_6m, false) OR NOT coalesce(r.data_fresh, false) THEN 'UNAVAILABLE_RATE_UNQUALIFIED'
       WHEN r.window_status_6m = 'VERIFIED_ZERO' THEN 'NO_DEMAND_VERIFIED_ZERO'
       WHEN r.window_status_6m = 'VALID' AND r.replenishment_avg_6m > 0 THEN 'AVAILABLE'
       ELSE 'UNAVAILABLE_RATE_UNQUALIFIED' END mos_status
FROM stock s LEFT JOIN public.v_inv_consumption_rate_scoped r ON r.inv_stock_item_id = s.item_id;
REVOKE ALL ON public.v_inv_c2_stock_mos_shadow FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.v_inv_c2_stock_mos_shadow TO service_role;
