CREATE TABLE app_private.inv_month_projection_control(singleton boolean PRIMARY KEY, revision bigint NOT NULL);
INSERT INTO app_private.inv_month_projection_control VALUES (true, 0);
CREATE FUNCTION app_private.capture_inv_month_dependencies() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE app_private.inv_month_projection_control SET revision = revision + 1;
  RETURN NULL;
END;
$$;
DO $$
DECLARE event text;
BEGIN
  FOREACH event IN ARRAY ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'] LOOP
    EXECUTE format('CREATE TRIGGER test_%I AFTER %s ON public.inv_stock_item FOR EACH STATEMENT EXECUTE FUNCTION app_private.capture_inv_month_dependencies()', lower(event), event);
  END LOOP;
END;
$$;
-- Each view level must be traversed even when it adds a second dependency.
CREATE TABLE public.fixture_invoice_relationship(item_id bigint PRIMARY KEY, adjustment numeric NOT NULL);
CREATE VIEW public.fixture_relationship AS SELECT * FROM public.fixture_invoice_relationship;
ALTER VIEW public.v_inv_c2_stock_mos_shadow RENAME TO fixture_base;
CREATE VIEW public.v_inv_c2_stock_mos_shadow AS
SELECT b.company, b.stock_item_id, b.item_name, b.category_code, b.stock_status,
       b.stock_qty + coalesce(r.adjustment, 0) AS stock_qty, b.certified_cutoff,
       b.stock_as_of_date, b.unresolved_lines_after_cutoff, b.unmapped_held_lines,
       b.rate_status_6m, b.rate_authoritative_6m, b.avg_monthly_6m, b.operational_avg_monthly_6m,
       b.mos_months, b.mos_status
FROM public.fixture_base b LEFT JOIN public.fixture_relationship r ON r.item_id = b.stock_item_id;

CREATE FUNCTION app_private.ei_read_lens(lens text) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT lens = 'materials' AND auth.uid() = '00000000-0000-0000-0000-000000000001'::uuid;
$$;
INSERT INTO public.user_permissions_canonical
SELECT user_id, 'module:executive-mis-dashboard', true, false
FROM public.user_permissions_canonical WHERE target = 'module:stock-purchase-explorer';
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
