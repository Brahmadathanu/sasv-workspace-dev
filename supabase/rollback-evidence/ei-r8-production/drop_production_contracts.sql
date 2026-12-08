-- After restoring the pre-migration public function definitions in the same transaction.
DROP FUNCTION public.ei_production_performance(text,date,date,bigint,integer,integer,boolean);
DROP FUNCTION app_private.ei_production_issue_values(date,bigint,bigint[]);
DROP VIEW app_private.ei_production_sku_operation_source;
DROP FUNCTION app_private.ei_production_receipts(date);
DROP VIEW app_private.ei_production_bmr_identity;
DROP FUNCTION app_private.ei_production_bulk_rate(bigint);
DROP FUNCTION app_private.ei_production_cost_reference(date);
