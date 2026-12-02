-- Execute in a transaction to abort staging before cutover. After cutover, run these
-- statements in the same corrective transaction as the captured definitions
-- and policy restoration, after restoring the reporting path and dropping the
-- candidate mapping views and measure type.
DROP TRIGGER ei_sales_fact_insert ON public.tally_sales_vreg_snapshot;
DROP TRIGGER ei_sales_fact_update ON public.tally_sales_vreg_snapshot;
DROP FUNCTION app_private.ei_sales_sync_fact();
DROP FUNCTION app_private.ei_sales_backfill_fact(integer);
DROP FUNCTION app_private.ei_sales_write_fact(public.tally_sales_vreg_snapshot[],boolean);
DROP FUNCTION app_private.ei_sales_fact_rows(public.tally_sales_vreg_snapshot[]);
DROP FUNCTION app_private.ei_sales_decode_entries(jsonb);
DROP TABLE app_private.ei_sales_fact,app_private.ei_sales_fact_progress,app_private.ei_sales_label;
