SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='60s';
LOCK TABLE retirement_recovery_20261207.industries_installed_capacity_product_group_map, retirement_recovery_20261207.industries_installed_capacity, retirement_recovery_20261207.industries_sku_rate_fallback, retirement_recovery_20261207.industries_monthly_sku_basis, retirement_recovery_20261207.object_recovery IN ACCESS EXCLUSIVE MODE;
DO $guard$ BEGIN
IF (SELECT count(*) FROM retirement_recovery_20261207.industries_monthly_sku_basis)<>23482 OR (SELECT count(*) FROM retirement_recovery_20261207.industries_installed_capacity)<>33 OR (SELECT count(*) FROM retirement_recovery_20261207.industries_installed_capacity_product_group_map)<>102 OR (SELECT count(*) FROM retirement_recovery_20261207.industries_sku_rate_fallback)<>51 OR (SELECT count(*) FROM retirement_recovery_20261207.object_recovery)<>9 THEN RAISE EXCEPTION 'Unexpected recovery contents'; END IF;
END $guard$;
DROP TABLE retirement_recovery_20261207.industries_installed_capacity_product_group_map RESTRICT;
DROP TABLE retirement_recovery_20261207.industries_installed_capacity RESTRICT;
DROP TABLE retirement_recovery_20261207.industries_sku_rate_fallback RESTRICT;
DROP TABLE retirement_recovery_20261207.industries_monthly_sku_basis RESTRICT;
DROP TABLE retirement_recovery_20261207.object_recovery RESTRICT;
DROP SCHEMA retirement_recovery_20261207 RESTRICT;
