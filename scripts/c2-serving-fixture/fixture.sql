-- Disposable fixture standing in for the production objects the C2 serving layer reads. NEVER run against production.
CREATE SCHEMA IF NOT EXISTS app_private; CREATE SCHEMA IF NOT EXISTS auth;
DO $r$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
END $r$;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TABLE public.user_permissions_canonical(user_id uuid, target text, can_view boolean, can_edit boolean, PRIMARY KEY(user_id, target));
CREATE FUNCTION public.require_permission(p_target text, p_edit boolean) RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER AS $$
BEGIN IF NOT EXISTS (SELECT 1 FROM public.user_permissions_canonical WHERE user_id = auth.uid() AND target = p_target AND can_view) THEN
  RAISE EXCEPTION 'Permission denied for % (edit=%)', p_target, left(p_edit::text,1) USING errcode='42501'; END IF; END $$;
CREATE TABLE public.inv_stock_item(id bigint PRIMARY KEY, name text, active boolean DEFAULT true);
CREATE TABLE public.inv_c2_certified_closing(company text, inv_stock_item_id bigint, cutoff date, closing_qty numeric, certified_inward numeric, certified_outward numeric, certified_at timestamptz DEFAULT now(), PRIMARY KEY(company, inv_stock_item_id, cutoff));
CREATE TABLE public.inv_movement_extract_batch(company text, extract_date date, status text, last_success_at timestamptz, lines_stored int);
CREATE TABLE app_private.inv_consumption_rate_preview(inv_stock_item_id bigint PRIMARY KEY, anchor_month date, window_status_6m text, replenishment_avg_6m numeric, rate_authoritative_6m boolean, data_fresh boolean, last_success_at timestamptz);
-- Same output contract and MOS rule as public.v_inv_c2_stock_mos_shadow (columns and statuses), over the fixture tables.
CREATE VIEW public.v_inv_c2_stock_mos_shadow AS
SELECT 'FX'::text company, i.id stock_item_id, i.name item_name, 'RM'::text category_code,
  CASE WHEN c.inv_stock_item_id IS NULL THEN 'WITHHELD_NOT_CERTIFIED' WHEN c.closing_qty < 0 THEN 'NEGATIVE_BOOK_STOCK'
       WHEN c.closing_qty = 0 THEN 'VERIFIED_ZERO_STOCK' ELSE 'VERIFIED_BOOK_STOCK' END stock_status,
  CASE WHEN c.closing_qty IS NOT NULL THEN c.closing_qty END stock_qty, c.cutoff certified_cutoff, current_date stock_as_of_date,
  0::bigint unresolved_lines_after_cutoff, 0::bigint unmapped_held_lines,
  r.window_status_6m rate_status_6m, r.rate_authoritative_6m, r.replenishment_avg_6m avg_monthly_6m, r.replenishment_avg_6m operational_avg_monthly_6m,
  CASE WHEN c.closing_qty > 0 AND r.window_status_6m='VALID' AND r.rate_authoritative_6m AND r.data_fresh AND r.replenishment_avg_6m > 0 THEN c.closing_qty / r.replenishment_avg_6m END mos_months,
  CASE WHEN c.inv_stock_item_id IS NULL THEN 'UNAVAILABLE_STOCK_UNCERTIFIED' WHEN c.closing_qty < 0 THEN 'UNAVAILABLE_NEGATIVE_STOCK'
       WHEN r.inv_stock_item_id IS NULL OR NOT coalesce(r.rate_authoritative_6m,false) OR NOT coalesce(r.data_fresh,false) THEN 'UNAVAILABLE_RATE_UNQUALIFIED'
       WHEN r.window_status_6m='VALID' AND r.replenishment_avg_6m > 0 THEN 'AVAILABLE' ELSE 'UNAVAILABLE_RATE_UNQUALIFIED' END mos_status
FROM public.inv_stock_item i LEFT JOIN public.inv_c2_certified_closing c ON c.inv_stock_item_id = i.id
LEFT JOIN app_private.inv_consumption_rate_preview r ON r.inv_stock_item_id = i.id WHERE i.active;
INSERT INTO public.inv_stock_item SELECT g, 'item '||g FROM generate_series(1,50) g;
INSERT INTO public.inv_c2_certified_closing SELECT 'FX', g, date '2026-12-08', g*10, g*20, g*10 FROM generate_series(1,40) g;
INSERT INTO public.inv_movement_extract_batch SELECT 'FX', d::date, 'COMPLETE', now(), 10 FROM generate_series(date '2026-12-01', date '2026-12-10', '1 day') d;
INSERT INTO app_private.inv_consumption_rate_preview SELECT g, date '2026-11-01', 'VALID', 5, true, true, now() FROM generate_series(1,30) g;
INSERT INTO public.user_permissions_canonical VALUES
 ('00000000-0000-0000-0000-000000000001','module:stock-purchase-explorer',true,false),('00000000-0000-0000-0000-000000000001','module:inventory-c2-preview',true,false),
 ('00000000-0000-0000-0000-000000000002','module:stock-purchase-explorer',true,false);
