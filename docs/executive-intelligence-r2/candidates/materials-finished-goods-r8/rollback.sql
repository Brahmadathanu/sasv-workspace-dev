-- ROLLBACK for candidate_migration.sql. NOT APPLIED. Restores the 4-argument installed signatures.
-- IMPORTANT: the bodies below must be replaced by the exact installed definitions captured by preflight.sql section 3 (pg_get_functiondef),
-- because the live definitions include the access-governance guard (app_private.ei_read_lens). Capture them BEFORE applying the candidate.
-- The repository copies are migrations 20261126102211 (functions) and 20261129104045 (guard); use those if the captured text is unavailable.
BEGIN;
DROP FUNCTION IF EXISTS public.get_mis_inventory_scope_analytics(text,text,text,bigint,bigint,bigint);
DROP FUNCTION IF EXISTS public.get_mis_finished_goods_scope_analytics(text,text,text);
DROP FUNCTION IF EXISTS public.get_mis_inventory_item_page(text,text,integer,integer,text,text,bigint,bigint,bigint,boolean);
DROP FUNCTION IF EXISTS public.get_mis_finished_goods_sku_page(text,text,integer,integer,text,text,boolean);
DROP FUNCTION IF EXISTS app_private.ei_inventory_scope(text,text,text,bigint,bigint,bigint);
DROP FUNCTION IF EXISTS app_private.ei_fg_scope(text,text,text);

-- >>> paste here, verbatim, the two CREATE FUNCTION statements captured from production by preflight.sql section 3 <<<
--   public.get_mis_inventory_item_page(p_source_kind text, p_search text, p_limit integer, p_offset integer)
--   public.get_mis_finished_goods_sku_page(p_mos_filter text, p_search text, p_limit integer, p_offset integer)

REVOKE ALL ON FUNCTION public.get_mis_inventory_item_page(text,text,integer,integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_mis_finished_goods_sku_page(text,text,integer,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_mis_inventory_item_page(text,text,integer,integer) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_mis_finished_goods_sku_page(text,text,integer,integer) TO authenticated, service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
