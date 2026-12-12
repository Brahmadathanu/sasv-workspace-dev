SET application_name = 'inventory_fixture_slow_stage';
SET inventory_fixture.stage_delay = 'on';
SELECT app_private.inv_c2_serving_refresh(true)->>'result';
