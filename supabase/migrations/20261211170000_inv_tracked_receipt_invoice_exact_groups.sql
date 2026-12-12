-- Tracked receipt-invoice relationships. Creates settled_receipt groups only where, for one item and unit, an invoice line (or lines)
-- not yet in any group shares its tracking number with warehouse receipt line(s) and ALL of the following hold:
--   * summed invoice quantity equals summed receipt quantity (exact settlement);
--   * every receipt is dated on or before the first invoice and within 150 days of it;
--   * no receipt of that tracking number is outside that window or in another unit, none is already grouped, and no other
--     purchase line with the same item and tracking number lies within 150 days (allocation uniqueness);
--   * all invoice and receipt lines belong to one company (a group is single-company by its foreign key; cross-year pairs stay exceptions).
-- Excess, short, missing and ambiguous cases are left as exceptions. Physical receipts are unchanged; the invoice lines stop
-- being withheld (physical_line_qty 0 because the receipt already carries the stock).
DO $trk$
DECLARE n_g int; n_i int; n_r int; v_gid bigint; rec record; bad int;
BEGIN
  PERFORM pg_advisory_xact_lock(60120261205::bigint);
  IF EXISTS (SELECT 1 FROM public.etl_jobs WHERE status::text IN ('queued','running','in_progress'))
    OR EXISTS (SELECT 1 FROM cron.job WHERE jobid=77 AND active)
  THEN RAISE EXCEPTION 'tracked groups precondition failed: queue not idle or cron 77 active'; END IF;

  CREATE TEMP TABLE _inv ON COMMIT DROP AS
    SELECT l.id,l.company,l.voucher_guid,l.line_key,l.line_hash,l.voucher_date,l.voucher_number,l.inv_stock_item_id item,l.tracking_no t,l.uom_norm_id uom,l.qty_norm_signed q
    FROM public.inv_movement_line l
    WHERE l.tracking_no IS NOT NULL AND l.movement_class='purchase' AND l.direction='IN' AND l.norm_status='OK' AND l.qty_norm_signed>0
      AND NOT EXISTS (SELECT 1 FROM public.inv_warehouse_receipt_invoice_member m WHERE m.company=l.company AND m.voucher_guid=l.voucher_guid AND m.line_key=l.line_key);
  CREATE INDEX ON _inv(item,t);
  CREATE TEMP TABLE _keys ON COMMIT DROP AS
    SELECT item,t,uom,count(*) n_inv,sum(q) inv_qty,min(voucher_date) d0,max(voucher_date) d1,min(company) co,count(DISTINCT company) n_co FROM _inv GROUP BY 1,2,3;
  CREATE TEMP TABLE _rc ON COMMIT DROP AS
    SELECT k.item,k.t,k.uom kuom,k.d0,r.company,r.voucher_guid,r.line_key,r.line_hash,r.voucher_date,r.qty_norm_signed q,r.uom_norm_id ruom,(k.d0-r.voucher_date) gap
    FROM _keys k JOIN public.inv_movement_line r ON r.inv_stock_item_id=k.item AND r.tracking_no=k.t AND r.movement_class='receipt_note'
      AND r.direction='IN' AND r.norm_status='OK' AND r.voucher_type='Receipt Note - WH' AND r.voucher_date<=(SELECT max(voucher_date) FROM _inv i WHERE i.item=k.item AND i.t=k.t);
  CREATE TEMP TABLE _oinv ON COMMIT DROP AS
    SELECT k.item,k.t,count(*) n FROM _keys k JOIN public.inv_movement_line x ON x.inv_stock_item_id=k.item AND x.tracking_no=k.t
      AND x.movement_class='purchase' AND x.direction='IN' AND x.voucher_date BETWEEN k.d0-150 AND k.d0+150
      AND NOT EXISTS (SELECT 1 FROM _inv i WHERE i.id=x.id) GROUP BY 1,2;
  CREATE TEMP TABLE _sel ON COMMIT DROP AS
    SELECT k.*, row_number() OVER (ORDER BY k.item,k.t) rn,
           (SELECT count(*) FROM _rc r WHERE r.item=k.item AND r.t=k.t) rc_n_all,
           (SELECT count(*) FROM _rc r WHERE r.item=k.item AND r.t=k.t AND r.gap BETWEEN 0 AND 150 AND r.company=k.co AND r.ruom=k.uom) rc_n,
           (SELECT coalesce(sum(q),0) FROM _rc r WHERE r.item=k.item AND r.t=k.t AND r.gap BETWEEN 0 AND 150 AND r.company=k.co AND r.ruom=k.uom) rc_qty,
           (SELECT count(*) FROM _rc r WHERE r.item=k.item AND r.t=k.t AND EXISTS (SELECT 1 FROM public.inv_warehouse_receipt_invoice_member m
              WHERE m.company=r.company AND m.voucher_guid=r.voucher_guid AND m.line_key=r.line_key)) rc_grouped,
           coalesce((SELECT n FROM _oinv o WHERE o.item=k.item AND o.t=k.t),0) oinv
    FROM _keys k;
  DELETE FROM _sel WHERE n_co<>1 OR rc_n=0 OR rc_n<>rc_n_all OR rc_grouped>0 OR oinv>0 OR rc_qty<>inv_qty;

  SELECT count(*), coalesce(sum(n_inv),0), coalesce(sum(rc_n),0) INTO n_g,n_i,n_r FROM _sel;
  IF n_g<>21 OR n_i<>24 OR n_r<>28 THEN RAISE EXCEPTION 'tracked group population changed: groups %, invoice lines %, receipt lines %',n_g,n_i,n_r; END IF;

  CREATE TEMP TABLE _map(rn bigint, gid bigint) ON COMMIT DROP;
  FOR rec IN SELECT * FROM _sel ORDER BY rn LOOP
    INSERT INTO public.inv_warehouse_receipt_invoice_group(company,inv_stock_item_id,uom_id,basis,evidence)
    VALUES (rec.co, rec.item, rec.uom, 'settled_receipt',
      'TRACKED_EXACT_SETTLEMENT 2026-12-11 run=tracked-exact-20261211: tracking '||rec.t||' links '||rec.n_inv||' invoice line(s) to '||rec.rc_n||' warehouse receipt line(s) for the same item and unit; invoice quantity '||rec.inv_qty||' equals receipt quantity '||rec.rc_qty||'; receipts dated on or before the first invoice and within 150 days; no other receipt, unit or purchase line shares the tracking number in the window')
    RETURNING id INTO v_gid;
    INSERT INTO _map VALUES (rec.rn, v_gid);
  END LOOP;
  INSERT INTO public.inv_warehouse_receipt_invoice_member(group_id,company,voucher_guid,line_key,voucher_date,line_hash,line_role)
    SELECT mp.gid, i.company,i.voucher_guid,i.line_key,i.voucher_date,i.line_hash,'invoice' FROM _sel s JOIN _map mp ON mp.rn=s.rn JOIN _inv i ON i.item=s.item AND i.t=s.t AND i.uom=s.uom
    UNION ALL
    SELECT mp.gid, r.company,r.voucher_guid,r.line_key,r.voucher_date,r.line_hash,'receipt' FROM _sel s JOIN _map mp ON mp.rn=s.rn JOIN _rc r ON r.item=s.item AND r.t=s.t AND r.gap BETWEEN 0 AND 150 AND r.company=s.co AND r.ruom=s.uom;

  SELECT count(*) INTO bad FROM public.v_inv_warehouse_receipt_invoice_group_state g
   WHERE g.id IN (SELECT gid FROM _map) AND g.reconciliation_status<>'EXACT_SETTLEMENT';
  IF bad<>0 THEN RAISE EXCEPTION 'tracked groups not all EXACT_SETTLEMENT: %',bad; END IF;
  IF (SELECT count(*) FROM public.v_inv_warehouse_receipt_invoice_group_state WHERE id IN (SELECT gid FROM _map))<>21 THEN RAISE EXCEPTION 'tracked group count mismatch'; END IF;
END
$trk$;
