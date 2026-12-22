-- Fixture-only: remove the fixture's traded products and their dependents so the exact rollback can run (production uses a compensating plan instead).
DELETE FROM public.sku_stock_snapshot WHERE sku_id IN (SELECT id FROM public.product_skus WHERE product_id IN (SELECT id FROM public.products WHERE is_traded_product));
DELETE FROM public.sku_aliases WHERE sku_id IN (SELECT id FROM public.product_skus WHERE product_id IN (SELECT id FROM public.products WHERE is_traded_product));
DELETE FROM public.fixture_activation_ready WHERE sku_id IN (SELECT id FROM public.product_skus WHERE product_id IN (SELECT id FROM public.products WHERE is_traded_product));
DELETE FROM public.product_skus WHERE product_id IN (SELECT id FROM public.products WHERE is_traded_product);
DELETE FROM public.product_master_audit WHERE product_id IN (SELECT id FROM public.products WHERE is_traded_product) AND false;
UPDATE public.products SET is_traded_product = false WHERE is_traded_product;
