-- EI final closure (#641): READ-ONLY production probes (SELECT only; safe to replay). Used for the baseline and post-seed read-backs.
-- 1. Stock: raw Tally vs unmapped diagnostic vs published snapshot (latest stock date)
WITH d AS (SELECT max(as_of_date) dt FROM public.tally_stock_by_name)
SELECT 'stock_raw' k, d.dt, count(*) n, round(sum(t.stock_value),2) value, sum(t.qty_units) qty FROM public.tally_stock_by_name t, d WHERE t.as_of_date=d.dt GROUP BY d.dt
UNION ALL SELECT 'stock_unmapped', as_of_date, count(*), round(sum(stock_value),2), sum(qty_units) FROM public.v_unmapped_stock_today GROUP BY as_of_date
UNION ALL SELECT 'snapshot', as_of_date, count(*), round(sum(stock_value),2), sum(qty_units) FROM public.sku_stock_snapshot WHERE as_of_date=(SELECT dt FROM d) GROUP BY as_of_date;
-- 2. Sales attribution chain on the fact (party -> debtor alias -> effective classification), by status, 1-21 Dec 2026 and 21 Dec
WITH f AS (SELECT voucher_date d, party_id, billed_amount amt FROM app_private.ei_sales_fact WHERE voucher_date BETWEEN '2026-12-01' AND '2026-12-21'),
j AS (SELECT f.*, l.key pkey, a.debtor_id, a.is_active alias_active, e.debtor_id edeb, e.is_valid FROM f
  LEFT JOIN app_private.ei_sales_label l ON l.kind='P' AND l.id=f.party_id LEFT JOIN public.ei_debtor_alias a ON a.party_key=l.key
  LEFT JOIN app_private.ei_debtor_classification_effective e ON e.debtor_id=a.debtor_id)
SELECT CASE WHEN pkey IS NULL THEN 'IDENTITY_MISSING' WHEN debtor_id IS NULL THEN 'IDENTITY_UNMAPPED' WHEN alias_active IS NOT TRUE THEN 'ALIAS_INACTIVE'
            WHEN edeb IS NULL THEN 'CLASSIFICATION_MISSING' WHEN is_valid IS NOT TRUE THEN 'CLASSIFICATION_INVALID' ELSE 'CLASSIFIED' END status,
       count(*) lines, round(sum(amt),2) amt, round(sum(amt) FILTER (WHERE d='2026-12-21'),2) amt_21dec FROM j GROUP BY 1 ORDER BY 3 DESC;
-- 3. Material readiness freshness (state machine read-back)
SELECT app_private.material_readiness_status_v1() ->> 'freshness_state' freshness, app_private.material_readiness_status_v1() ->> 'age_seconds' age_s,
       app_private.material_readiness_status_v1() ->> 'last_attempt_reason' last_reason, app_private.material_readiness_status_v1() ->> 'source_changed_at' source_changed_at;
-- 4. Indirect-material (IND) evidence inputs
SELECT 'consumption_by_kind' k, source_kind, min(month_start_date) first_m, max(month_start_date) last_m, count(DISTINCT inv_stock_item_id) items FROM public.v_item_consumption_consumables_monthly GROUP BY source_kind;
SELECT 'lead_time_policy_rows' k, count(*) FROM public.proc_item_lead_time_policy;
SELECT 'consumables_stock_latest' k, max(as_of_date), count(*) FILTER (WHERE as_of_date=(SELECT max(as_of_date) FROM public.tally_consumables_stock_snapshot)) FROM public.tally_consumables_stock_snapshot;
SELECT 'fuel_stock_latest' k, max(as_of_date) FROM public.tally_fuel_stock_snapshot;
-- 5. Traded identities (must be empty before the seed; 8 products / 10 SKUs / 14 aliases after)
SELECT 'traded_products' k, count(*) FROM public.products WHERE is_traded_product;  -- column exists only after the migration
