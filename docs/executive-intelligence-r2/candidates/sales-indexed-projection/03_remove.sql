-- Execute in a transaction to abort staging before cutover. After cutover, run these
-- statements in the same corrective transaction as the captured definitions
-- and policy restoration, after restoring the reporting path.
DROP TRIGGER ei_sales_entry_insert ON public.tally_sales_vreg_snapshot;
DROP TRIGGER ei_sales_entry_update ON public.tally_sales_vreg_snapshot;
DROP FUNCTION app_private.ei_sales_sync_customer_entries();
DROP FUNCTION app_private.ei_sales_backfill_entries(integer);
DROP FUNCTION app_private.ei_sales_decode_entries(jsonb);
DROP TABLE app_private.ei_sales_customer_entry,app_private.ei_sales_projection_progress;
