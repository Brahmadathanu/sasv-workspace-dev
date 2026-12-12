\set ON_ERROR_STOP on
BEGIN;
UPDATE app_private.inv_stock_publication_control SET enabled = false WHERE singleton
RETURNING enabled;
COMMIT;
