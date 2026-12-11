CREATE FUNCTION pg_temp.check_stock(ok boolean, expected text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'Failed: %', expected; END IF;
  RAISE NOTICE 'PASS: %', expected;
END;
$$;

CREATE FUNCTION pg_temp.operational() RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE result jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', true);
  SET LOCAL ROLE authenticated;
  result := public.inv_operational_stock('stock-purchase-explorer', ARRAY[5, 45]::bigint[]);
  RESET ROLE;
  RETURN result;
END;
$$;

SELECT pg_temp.check_stock(pg_temp.operational()->>'enabled' = 'false', 'publication defaults off');
SELECT pg_temp.check_stock(NOT has_function_privilege('anon', 'public.inv_operational_stock(text,bigint[])', 'EXECUTE'), 'anon has no execute');
DO $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', true);
  SET LOCAL ROLE authenticated;
  PERFORM public.inv_operational_stock('mrp-material-board', ARRAY[5]::bigint[]);
  RAISE EXCEPTION 'Unauthorized module permitted';
EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'PASS: wrong module denied';
END;
$$;
DO $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', true);
  SET LOCAL ROLE authenticated;
  PERFORM public.inv_operational_stock('executive-mis-dashboard', ARRAY[5]::bigint[]);
  RAISE EXCEPTION 'Unauthorized materials lens permitted';
EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'PASS: Executive Intelligence materials lens required';
END;
$$;
UPDATE app_private.inv_stock_publication_control SET enabled = true;
SELECT pg_temp.check_stock(pg_temp.operational()->'rows' = '[]'::jsonb, 'invalidated snapshot unavailable');
SELECT pg_temp.check_stock(app_private.inv_c2_serving_refresh(false)->>'result' = 'REFRESHED', 'refresh publishes atomically');
SELECT pg_temp.check_stock(pg_temp.operational()->'rows' @> '[{"stock_item_id":5,"stock_qty":50},{"stock_item_id":45,"stock_qty":null}]', 'ordinary module user receives verified and withheld rows');
SELECT pg_temp.check_stock(
  NOT EXISTS(SELECT FROM app_private.inv_stock_dependency_revision WHERE relation_id = 'public.inv_stock_item'::regclass)
  AND EXISTS(SELECT FROM app_private.inv_stock_dependency_revision WHERE relation_id = 'public.fixture_invoice_relationship'::regclass),
  'existing tracking reused and nested dependency discovered'
);

BEGIN;
UPDATE public.inv_stock_item SET name = 'revised' WHERE id = 5;
SELECT pg_temp.check_stock(pg_temp.operational()->'rows' = '[]'::jsonb, 'canonical dependency invalidates inside source transaction');
ROLLBACK;
SELECT pg_temp.check_stock(jsonb_array_length(pg_temp.operational()->'rows') = 2, 'source rollback preserves current generation');

UPDATE public.fixture_invoice_relationship SET adjustment = 99 WHERE item_id = 42;
SELECT pg_temp.check_stock(jsonb_array_length(pg_temp.operational()->'rows') = 2, 'empty statement avoids invalidation');
INSERT INTO public.fixture_invoice_relationship VALUES (5, 7);
SELECT pg_temp.check_stock(pg_temp.operational()->'rows' = '[]'::jsonb, 'relationship insert withholds old stock');
SELECT app_private.inv_c2_serving_refresh(false);
SELECT pg_temp.check_stock(pg_temp.operational()->'rows' @> '[{"stock_item_id":5,"stock_qty":57}]', 'refresh makes committed relationship visible');
UPDATE public.fixture_invoice_relationship SET adjustment = 8;
SELECT pg_temp.check_stock(pg_temp.operational()->'rows' = '[]'::jsonb, 'relationship update withholds old stock');
SELECT app_private.inv_c2_serving_refresh(false);
DELETE FROM public.fixture_invoice_relationship;
SELECT pg_temp.check_stock(pg_temp.operational()->'rows' = '[]'::jsonb, 'relationship delete withholds old stock');
SELECT app_private.inv_c2_serving_refresh(false);
TRUNCATE public.fixture_invoice_relationship;
SELECT pg_temp.check_stock(pg_temp.operational()->'rows' = '[]'::jsonb, 'truncate invalidates');
SELECT app_private.inv_c2_serving_refresh(false);
UPDATE app_private.inv_consumption_rate_preview SET data_fresh = false WHERE inv_stock_item_id = 5;
SELECT pg_temp.check_stock(pg_temp.operational()->'rows' = '[]'::jsonb, 'rate quality change invalidates');
SELECT app_private.inv_c2_serving_refresh(false);
SELECT pg_temp.check_stock(pg_temp.operational()->'rows' @> '[{"stock_item_id":5,"mos_months":null}]', 'unqualified MOS stays null');
BEGIN;
CREATE OR REPLACE VIEW public.fixture_relationship AS
SELECT item_id, adjustment + 100 AS adjustment FROM public.fixture_invoice_relationship;
SELECT pg_temp.check_stock(pg_temp.operational()->'rows' = '[]'::jsonb, 'view definition change invalidates immediately');
SELECT pg_temp.check_stock(app_private.inv_c2_serving_refresh(true)->>'result' = 'DEPENDENCY_DEFINITION_CHANGED', 'refresh refuses unreviewed dependency definitions');
ROLLBACK;
SELECT pg_temp.check_stock(jsonb_array_length(pg_temp.operational()->'rows') = 2, 'view definition rollback restores the current generation');
UPDATE app_private.inv_c2_serving_state SET materialised_at = now() - interval '7 hours';
SELECT pg_temp.check_stock(pg_temp.operational()->'rows' = '[]'::jsonb, 'expired generation unavailable');
UPDATE app_private.inv_stock_publication_control SET enabled = false;
SELECT pg_temp.check_stock(pg_temp.operational()->>'enabled' = 'false', 'operator can disable publication');
