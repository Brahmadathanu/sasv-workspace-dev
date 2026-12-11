\set ON_ERROR_STOP on
SELECT app_private.inv_c2_serving_refresh(true)->>'result' AS concurrent_refresh_result;
