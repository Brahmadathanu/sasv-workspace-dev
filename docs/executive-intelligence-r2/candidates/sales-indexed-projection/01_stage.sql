-- Stage an empty projection and start capturing writes before backfill.
BEGIN;
SET LOCAL lock_timeout = '2s';

CREATE TABLE app_private.ei_sales_customer_entry (
  parent_id bigint NOT NULL REFERENCES public.tally_sales_vreg_snapshot(id) ON DELETE CASCADE ON UPDATE CASCADE,
  ordinality integer NOT NULL,
  party_key text,
  actual_qty numeric,
  billed_qty numeric,
  billed_amount numeric,
  billed_amount_abs numeric,
  PRIMARY KEY (parent_id, ordinality)
);
CREATE TABLE app_private.ei_sales_projection_progress (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  high_water bigint,
  last_parent bigint,
  populated boolean NOT NULL DEFAULT false
);
REVOKE ALL ON app_private.ei_sales_customer_entry, app_private.ei_sales_projection_progress
  FROM PUBLIC, anon, authenticated, service_role;
ALTER TABLE app_private.ei_sales_customer_entry ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_private.ei_sales_projection_progress ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION app_private.ei_sales_decode_entries(p_breakdown jsonb)
RETURNS TABLE(ordinality integer,party_key text,actual_qty numeric,billed_qty numeric,billed_amount numeric,billed_amount_abs numeric)
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT j.ordinality::integer,nullif(pg_catalog.lower(pg_catalog.btrim(j.party)),''),
    j.actual_qty,j.billed_qty,j.billed_amount,j.billed_amount_abs
  FROM ROWS FROM (
    pg_catalog.jsonb_to_recordset(p_breakdown) AS (
      party text, actual_qty numeric, billed_qty numeric, billed_amount numeric, billed_amount_abs numeric
    )
  ) WITH ORDINALITY AS j
$$;

CREATE FUNCTION app_private.ei_sales_sync_customer_entries()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    INSERT INTO app_private.ei_sales_customer_entry
    SELECT n.id,e.* FROM new_rows n
    CROSS JOIN LATERAL app_private.ei_sales_decode_entries(n.customer_breakdown) e;
  ELSE
    DELETE FROM app_private.ei_sales_customer_entry e
    USING new_rows n LEFT JOIN old_rows o ON o.id=n.id
    WHERE e.parent_id=n.id AND (o.id IS NULL OR n.customer_breakdown IS DISTINCT FROM o.customer_breakdown);

    INSERT INTO app_private.ei_sales_customer_entry
    SELECT n.id,e.* FROM new_rows n LEFT JOIN old_rows o ON o.id=n.id
    CROSS JOIN LATERAL app_private.ei_sales_decode_entries(n.customer_breakdown) e
    WHERE o.id IS NULL OR n.customer_breakdown IS DISTINCT FROM o.customer_breakdown;
  END IF;
  RETURN NULL;
END $$;

CREATE FUNCTION app_private.ei_sales_backfill_entries(p_batch integer)
RETURNS boolean LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  progress app_private.ei_sales_projection_progress%ROWTYPE;
  batch_end bigint;
BEGIN
  IF p_batch IS NULL OR p_batch NOT BETWEEN 1 AND 10000 THEN
    RAISE EXCEPTION 'Invalid Sales backfill batch size' USING ERRCODE='22023';
  END IF;

  SELECT * INTO STRICT progress FROM app_private.ei_sales_projection_progress FOR UPDATE;
  IF progress.populated THEN RETURN true; END IF;

  -- Lock source rows before reading their payload. Capture triggers serialize
  -- behind these locks, and any already captured rows have current contents.
  WITH batch AS MATERIALIZED (
    SELECT id,customer_breakdown FROM public.tally_sales_vreg_snapshot
    WHERE id BETWEEN coalesce(progress.last_parent + 1,'-9223372036854775808'::bigint) AND progress.high_water
    ORDER BY id LIMIT p_batch FOR UPDATE
  ), written AS (
    INSERT INTO app_private.ei_sales_customer_entry
    SELECT b.id,e.* FROM batch b
    CROSS JOIN LATERAL app_private.ei_sales_decode_entries(b.customer_breakdown) e
    ON CONFLICT (parent_id,ordinality) DO NOTHING
  )
  SELECT max(id) INTO batch_end FROM batch;

  UPDATE app_private.ei_sales_projection_progress
  SET last_parent=coalesce(batch_end,last_parent),populated=batch_end IS NULL OR batch_end=high_water
  RETURNING populated INTO progress.populated;
  RETURN progress.populated;
END $$;

REVOKE ALL ON FUNCTION app_private.ei_sales_decode_entries(jsonb),
  app_private.ei_sales_sync_customer_entries(),app_private.ei_sales_backfill_entries(integer)
  FROM PUBLIC, anon, authenticated, service_role;

-- Serialize the high-water mark with trigger installation. Existing readers
-- may continue. New source writes resume after this short transaction commits.
LOCK TABLE public.tally_sales_vreg_snapshot IN SHARE ROW EXCLUSIVE MODE;
INSERT INTO app_private.ei_sales_projection_progress(high_water)
SELECT max(id) FROM public.tally_sales_vreg_snapshot;
CREATE TRIGGER ei_sales_entry_insert AFTER INSERT ON public.tally_sales_vreg_snapshot
REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION app_private.ei_sales_sync_customer_entries();
CREATE TRIGGER ei_sales_entry_update AFTER UPDATE ON public.tally_sales_vreg_snapshot
REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION app_private.ei_sales_sync_customer_entries();
COMMIT;
