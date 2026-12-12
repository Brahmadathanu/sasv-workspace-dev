-- A refresh staged against a deliberately slow view must neither block a
-- dependency writer nor publish the old result as a current generation.
UPDATE app_private.inv_stock_publication_control SET enabled = true;
SELECT app_private.inv_c2_serving_refresh(true);
