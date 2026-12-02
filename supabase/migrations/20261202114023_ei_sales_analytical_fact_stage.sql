-- Stage the integer-keyed Sales analytical fact and start capturing writes.
-- Supersedes the typed customer-entry projection: that table, its progress row,
-- both capture triggers and its functions are retired in the same transaction,
-- so exactly one derived structure and one maintenance path exist afterwards.
-- No reader uses the earlier projection until 02_activate.sql is applied.
BEGIN;
SET LOCAL lock_timeout = '2s';
-- Serialize against source writes while triggers and the high-water mark change.
LOCK TABLE public.tally_sales_vreg_snapshot IN SHARE ROW EXCLUSIVE MODE;

DROP TRIGGER IF EXISTS ei_sales_entry_insert ON public.tally_sales_vreg_snapshot;
DROP TRIGGER IF EXISTS ei_sales_entry_update ON public.tally_sales_vreg_snapshot;
DROP FUNCTION IF EXISTS app_private.ei_sales_sync_customer_entries();
DROP FUNCTION IF EXISTS app_private.ei_sales_backfill_entries(integer);
DROP TABLE IF EXISTS app_private.ei_sales_customer_entry, app_private.ei_sales_projection_progress;

-- Exact-key dictionary. Item and depot keys are the canonical normalized labels
-- used by alias resolution; party keys are the trimmed lower-case ledger names.
-- Rows are append-only, so a key keeps its identifier for the life of the fact.
CREATE TABLE app_private.ei_sales_label (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind "char" NOT NULL CHECK (kind IN ('I','D','P')),
  key text NOT NULL,
  UNIQUE (kind,key)
);

-- One row per parent and customer entry; ordinality 0 is the parent-measure
-- fallback for a voucher without decodable entries. Only source-intrinsic values
-- are stored. SKU, product hierarchy, scope, depot region and KYC are resolved at
-- read time, so master-data changes never require re-deriving this table.
-- Parent measures are carried by the first row (ordinality 0 or 1) of a parent.
CREATE TABLE app_private.ei_sales_fact (
  parent_id bigint NOT NULL REFERENCES public.tally_sales_vreg_snapshot(id) ON DELETE CASCADE ON UPDATE CASCADE,
  ordinality integer NOT NULL CHECK (ordinality>=0),
  voucher_date date NOT NULL,
  item_id integer NOT NULL REFERENCES app_private.ei_sales_label(id),
  depot_id integer NOT NULL REFERENCES app_private.ei_sales_label(id),
  party_id integer REFERENCES app_private.ei_sales_label(id),
  actual_qty numeric,
  billed_qty numeric,
  billed_amount numeric,
  billed_amount_abs numeric,
  parent_inserted_at timestamptz,
  parent_actual_qty numeric,
  parent_billed_qty numeric,
  parent_billed_amount numeric,
  parent_billed_amount_abs numeric,
  PRIMARY KEY (parent_id, ordinality)
);
CREATE INDEX ei_sales_fact_voucher_date ON app_private.ei_sales_fact (voucher_date);
ALTER TABLE app_private.ei_sales_fact SET (autovacuum_vacuum_scale_factor=0.02, autovacuum_analyze_scale_factor=0.02);

CREATE TABLE app_private.ei_sales_fact_progress (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  high_water bigint,
  last_date date,
  populated boolean NOT NULL DEFAULT false
);
REVOKE ALL ON app_private.ei_sales_label, app_private.ei_sales_fact, app_private.ei_sales_fact_progress
  FROM PUBLIC, anon, authenticated, service_role;
ALTER TABLE app_private.ei_sales_label ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_private.ei_sales_fact ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_private.ei_sales_fact_progress ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION app_private.ei_sales_decode_entries(p_breakdown jsonb)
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

-- Pure derivation of the fact rows of the given parents. Labels must exist.
CREATE FUNCTION app_private.ei_sales_fact_rows(p_rows public.tally_sales_vreg_snapshot[])
RETURNS SETOF app_private.ei_sales_fact LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  WITH src AS MATERIALIZED (
    SELECT r.* FROM unnest(p_rows) AS r
    WHERE r.voucher_date IS NOT NULL AND r.tally_item_name IS NOT NULL AND r.godown_label IS NOT NULL
  ), entries AS MATERIALIZED (
    SELECT s.id,e.ordinality,e.party_key,e.actual_qty,e.billed_qty,e.billed_amount,e.billed_amount_abs
    FROM src s CROSS JOIN LATERAL app_private.ei_sales_decode_entries(s.customer_breakdown) e
  ), rows AS (
    SELECT s.id AS parent_id,e.ordinality,s.voucher_date,s.tally_item_name,s.godown_label,e.party_key,
      e.actual_qty,e.billed_qty,e.billed_amount,e.billed_amount_abs,
      e.ordinality=1 AS carries,s.inserted_at,s.act_qty_value,s.bill_qty_value,s.billed_amount_value,s.billed_amount_abs AS parent_abs
    FROM src s JOIN entries e ON e.id=s.id
    UNION ALL
    SELECT s.id,0,s.voucher_date,s.tally_item_name,s.godown_label,NULL,
      s.act_qty_value,s.bill_qty_value,s.billed_amount_value,s.billed_amount_abs,
      true,s.inserted_at,s.act_qty_value,s.bill_qty_value,s.billed_amount_value,s.billed_amount_abs
    FROM src s WHERE NOT EXISTS (SELECT 1 FROM entries e WHERE e.id=s.id)
  )
  SELECT x.parent_id,x.ordinality,x.voucher_date,li.id,ld.id,lp.id,
    x.actual_qty,x.billed_qty,x.billed_amount,x.billed_amount_abs,
    CASE WHEN x.carries THEN x.inserted_at END,CASE WHEN x.carries THEN x.act_qty_value END,
    CASE WHEN x.carries THEN x.bill_qty_value END,CASE WHEN x.carries THEN x.billed_amount_value END,
    CASE WHEN x.carries THEN x.parent_abs END
  FROM rows x
  JOIN app_private.ei_sales_label li ON li.kind='I' AND li.key=public.normalize_key(x.tally_item_name)
  JOIN app_private.ei_sales_label ld ON ld.kind='D' AND ld.key=public.normalize_key(x.godown_label)
  LEFT JOIN app_private.ei_sales_label lp ON lp.kind='P' AND lp.key=x.party_key
  ORDER BY x.voucher_date,x.parent_id,x.ordinality
$$;

-- Register missing keys, then write the derived rows. Keys are inserted in a
-- fixed order so concurrent writers cannot deadlock on each other's new keys.
CREATE FUNCTION app_private.ei_sales_write_fact(p_rows public.tally_sales_vreg_snapshot[], p_skip_existing boolean)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  IF p_rows IS NULL OR cardinality(p_rows)=0 THEN RETURN; END IF;
  INSERT INTO app_private.ei_sales_label(kind,key)
  SELECT k.kind,k.key FROM (
    SELECT 'I'::"char" AS kind,public.normalize_key(r.tally_item_name) AS key FROM unnest(p_rows) AS r
      WHERE r.voucher_date IS NOT NULL AND r.tally_item_name IS NOT NULL AND r.godown_label IS NOT NULL
    UNION
    SELECT 'D',public.normalize_key(r.godown_label) FROM unnest(p_rows) AS r
      WHERE r.voucher_date IS NOT NULL AND r.tally_item_name IS NOT NULL AND r.godown_label IS NOT NULL
    UNION
    SELECT 'P',e.party_key FROM unnest(p_rows) AS r
      CROSS JOIN LATERAL app_private.ei_sales_decode_entries(r.customer_breakdown) e
      WHERE r.voucher_date IS NOT NULL AND r.tally_item_name IS NOT NULL AND r.godown_label IS NOT NULL
        AND e.party_key IS NOT NULL
  ) k ORDER BY k.kind,k.key
  ON CONFLICT (kind,key) DO NOTHING;
  IF p_skip_existing THEN
    INSERT INTO app_private.ei_sales_fact SELECT * FROM app_private.ei_sales_fact_rows(p_rows)
    ON CONFLICT (parent_id,ordinality) DO NOTHING;
  ELSE
    INSERT INTO app_private.ei_sales_fact SELECT * FROM app_private.ei_sales_fact_rows(p_rows);
  END IF;
END $$;

CREATE FUNCTION app_private.ei_sales_sync_fact()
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

-- Owner-run, resumable backfill in voucher-date order (physical locality for
-- date-range scans). Each call locks and derives the source rows of at most
-- p_days days up to the stored high-water ID; captured rows are left intact.
CREATE FUNCTION app_private.ei_sales_backfill_fact(p_days integer)
RETURNS boolean LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  progress app_private.ei_sales_fact_progress%ROWTYPE;
  first_day date; max_day date; batch_end date; batch public.tally_sales_vreg_snapshot[];
BEGIN
  IF p_days IS NULL OR p_days NOT BETWEEN 1 AND 366 THEN
    RAISE EXCEPTION 'Invalid Sales backfill day count' USING ERRCODE='22023';
  END IF;
  SELECT * INTO STRICT progress FROM app_private.ei_sales_fact_progress FOR UPDATE;
  IF progress.populated THEN RETURN true; END IF;
  SELECT coalesce(progress.last_date+1,min(voucher_date)),max(voucher_date) INTO first_day,max_day
  FROM public.tally_sales_vreg_snapshot WHERE id<=progress.high_water;
  IF first_day IS NULL OR first_day>max_day THEN
    UPDATE app_private.ei_sales_fact_progress SET populated=true;
    RETURN true;
  END IF;
  batch_end := least(max_day,first_day+(p_days-1));
  -- Lock source rows and read the locked versions. Capture triggers serialize
  -- behind these locks, and rows they already derived are skipped by conflict.
  WITH locked AS MATERIALIZED (
    SELECT s.* FROM public.tally_sales_vreg_snapshot s
    WHERE s.id<=progress.high_water AND s.voucher_date BETWEEN first_day AND batch_end
    ORDER BY s.voucher_date,s.id FOR UPDATE
  )
  SELECT array_agg(ROW(l.*)::public.tally_sales_vreg_snapshot ORDER BY l.voucher_date,l.id) INTO batch FROM locked l;
  PERFORM app_private.ei_sales_write_fact(batch,true);
  UPDATE app_private.ei_sales_fact_progress SET last_date=batch_end,populated=batch_end>=max_day
  RETURNING populated INTO progress.populated;
  RETURN progress.populated;
END $$;

REVOKE ALL ON FUNCTION app_private.ei_sales_decode_entries(jsonb),app_private.ei_sales_fact_rows(public.tally_sales_vreg_snapshot[]),
  app_private.ei_sales_write_fact(public.tally_sales_vreg_snapshot[],boolean),app_private.ei_sales_sync_fact(),
  app_private.ei_sales_backfill_fact(integer) FROM PUBLIC, anon, authenticated, service_role;

INSERT INTO app_private.ei_sales_fact_progress(high_water)
SELECT max(id) FROM public.tally_sales_vreg_snapshot;
CREATE TRIGGER ei_sales_fact_insert AFTER INSERT ON public.tally_sales_vreg_snapshot
REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION app_private.ei_sales_sync_fact();
CREATE TRIGGER ei_sales_fact_update AFTER UPDATE ON public.tally_sales_vreg_snapshot
REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION app_private.ei_sales_sync_fact();
COMMIT;
