-- Rollback companion for migration 20261202121040_ei_sales_analytical_fact_activate.
-- Step 1: run SALES_CACHED_ANALYTICS_PRE_DEPLOY_20261202.sql (exact pre-activation definitions, owners, ACLs and policy;
--         its md5 lines match the live definitions captured before activation: territory 545d99b3..., history 4e8c8a69...,
--         product_rows cbda6465..., verified_months ae492f7c...).
-- Step 2: run this file in a second short transaction to remove the objects only the new reader used.
BEGIN;
SET LOCAL lock_timeout='5s';
DROP VIEW app_private.ei_sales_sku_keys, app_private.ei_sales_godown_keys, app_private.ei_sales_scope_periods;
DROP TYPE app_private.ei_sales_measure;
COMMIT;
-- The staged fact (01_stage) may stay: it is maintained by its capture triggers and unused by the restored readers.
-- To remove it as well, run candidates/sales-analytical-fact/03_remove.sql in its own transaction.
-- To rebuild the earlier typed projection (retired by the stage migration) run, in order, the repository migration
-- 20261202023651_ei_sales_indexed_projection_stage.sql (after 03_remove.sql) and then
-- SELECT app_private.ei_sales_backfill_entries(10000) repeatedly until it returns true; verify with
-- candidates/sales-indexed-projection/verify_range.sql. Its pre-retirement state was 804,343 rows over 440,384 parents.
