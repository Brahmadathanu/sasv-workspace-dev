-- Remove the month state after 03_rollback.sql (or before 02_activate.sql). The fact and its capture triggers stay.
BEGIN;
SET LOCAL lock_timeout='5s';
DROP TRIGGER ei_sales_fact_delete ON public.tally_sales_vreg_snapshot;
DROP TRIGGER ei_sales_state_scope ON public.sales_item_scope;
DROP TRIGGER ei_sales_state_sku_alias ON public.sku_aliases;
DROP TRIGGER ei_sales_state_godown_alias ON public.godown_aliases;
DROP TRIGGER ei_sales_state_sku_row ON public.product_skus;
DROP TRIGGER ei_sales_state_godown_row ON public.godowns;
-- The fact capture function returns to its pre-state form (no month refresh).
CREATE OR REPLACE FUNCTION app_private.ei_sales_sync_fact()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE changed public.tally_sales_vreg_snapshot[];
BEGIN
  IF TG_OP='INSERT' THEN
    PERFORM app_private.ei_sales_write_fact((SELECT array_agg(ROW(n.*)::public.tally_sales_vreg_snapshot) FROM new_rows n),false);
  ELSE
    SELECT array_agg(ROW(n.*)::public.tally_sales_vreg_snapshot) INTO changed FROM new_rows n LEFT JOIN old_rows o ON o.id=n.id
    WHERE o.id IS NULL OR
      (n.voucher_date,n.tally_item_name,n.godown_label,n.customer_breakdown,n.act_qty_value,n.bill_qty_value,
       n.billed_amount_value,n.billed_amount_abs,n.inserted_at) IS DISTINCT FROM
      (o.voucher_date,o.tally_item_name,o.godown_label,o.customer_breakdown,o.act_qty_value,o.bill_qty_value,
       o.billed_amount_value,o.billed_amount_abs,o.inserted_at);
    IF changed IS NOT NULL THEN
      DELETE FROM app_private.ei_sales_fact f USING unnest(changed) AS c WHERE f.parent_id=c.id;
      PERFORM app_private.ei_sales_write_fact(changed,false);
    END IF;
  END IF;
  RETURN NULL;
END $$;
DROP FUNCTION app_private.ei_sales_territory_fast(date,date,text,text,jsonb,text,integer,integer,boolean,boolean,text);
DROP FUNCTION app_private.ei_sales_sync_fact_delete();
DROP FUNCTION app_private.ei_sales_refresh_all_months();
DROP FUNCTION app_private.ei_sales_month_backfill(integer);
DROP FUNCTION app_private.ei_sales_refresh_months(date[]);
DROP FUNCTION app_private.ei_sales_party_cells(date,date);
DROP FUNCTION app_private.ei_sales_cells(date,date);
DROP TABLE app_private.ei_sales_month_cell,app_private.ei_sales_month_party,app_private.ei_sales_month_state;
DROP TYPE app_private.ei_sales_measure;
DROP VIEW app_private.ei_sales_sku_keys,app_private.ei_sales_godown_keys,app_private.ei_sales_scope_periods;
COMMIT;
