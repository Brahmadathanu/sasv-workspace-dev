-- A refresh staged against a deliberately slow view must neither block a
-- dependency writer nor publish the old result as a current generation.
CREATE FUNCTION public.fixture_stage_delay(id bigint) RETURNS boolean
LANGUAGE plpgsql VOLATILE AS $$
BEGIN
  IF id = 5 AND current_setting('inventory_fixture.stage_delay', true) = 'on' THEN
    PERFORM pg_sleep(3);
  END IF;
  RETURN true;
END;
$$;
ALTER VIEW public.v_inv_c2_stock_mos_shadow RENAME TO fixture_without_delay;
CREATE VIEW public.v_inv_c2_stock_mos_shadow AS
SELECT * FROM public.fixture_without_delay WHERE public.fixture_stage_delay(stock_item_id);
UPDATE app_private.inv_stock_publication_control SET enabled = true;
SELECT app_private.inv_c2_serving_refresh(true);
