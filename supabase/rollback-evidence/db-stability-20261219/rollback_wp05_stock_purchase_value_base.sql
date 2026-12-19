-- Rollback for 20261219092854_stock_purchase_value_base_canonical_item_grain.sql
-- Valid while app_private.mv_stock_purchase_value_base_pre_20261219 still exists (kept for the 72 h observation period).
-- It restores the exact pre-change object: same definition, same (stale) data, same indexes, pre-change ACL.
-- WARNING: the restored definition reproduces the known job 48 failure (duplicate key, rm_receiving / item 1122) for as long
-- as Tally reports two aliases of one stock item. Roll back only if the corrected MV is shown to be wrong.
BEGIN;
DROP VIEW IF EXISTS public.mv_stock_purchase_value_base;
DROP MATERIALIZED VIEW app_private.mv_stock_purchase_value_base;   -- the corrected MV (fails loudly if something new depends on it)
ALTER MATERIALIZED VIEW app_private.mv_stock_purchase_value_base_pre_20261219 RENAME TO mv_stock_purchase_value_base;
ALTER INDEX app_private.uq_mv_stock_purchase_value_base_section_item_pre_20261219 RENAME TO uq_mv_stock_purchase_value_base_section_item;
ALTER INDEX app_private.idx_mv_stock_purchase_value_base_source_pre_20261219 RENAME TO idx_mv_stock_purchase_value_base_source;
ALTER INDEX app_private.idx_mv_stock_purchase_value_base_class_pre_20261219 RENAME TO idx_mv_stock_purchase_value_base_class;
ALTER INDEX app_private.idx_mv_stock_purchase_value_base_search_pre_20261219 RENAME TO idx_mv_stock_purchase_value_base_search;
-- Pre-change ACL captured 2026-12-19: authenticated and service_role held arwdDxtm (incl. MAINTAIN)
REVOKE ALL ON TABLE app_private.mv_stock_purchase_value_base FROM PUBLIC, anon;
GRANT ALL ON TABLE app_private.mv_stock_purchase_value_base TO authenticated, service_role;
CREATE VIEW public.mv_stock_purchase_value_base WITH (security_invoker = true) AS
 SELECT section_key, section_label, source_kind, stock_stage, inv_stock_item_id, code, name,
        category_code, subcategory_code, group_code, subgroup_code, stock_value
   FROM app_private.mv_stock_purchase_value_base;
REVOKE ALL ON TABLE public.mv_stock_purchase_value_base FROM PUBLIC, anon;
GRANT ALL ON TABLE public.mv_stock_purchase_value_base TO authenticated, service_role;
COMMIT;
-- After the 72 h observation period a separate cleanup migration drops app_private.mv_stock_purchase_value_base_pre_20261219,
-- at which point this rollback is no longer available and the pre-change definition in git history is the reference.
