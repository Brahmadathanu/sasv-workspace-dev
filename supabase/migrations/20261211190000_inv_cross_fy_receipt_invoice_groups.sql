-- Cross-financial-year warehouse receipt / purchase invoice relationships.
-- Contract: a group is anchored to the company of its invoice line(s) (group.company, used for the FY of any dated correction). A receipt member
-- may belong to the same company or to an EARLIER financial-year company; invoice members must belong to the group company. Every member keeps
-- its own source company, voucher date, line hash, unit and quantity (the views already join members on the member's own company), the physical
-- receipt stays posted in the ledger and year that received it, and the invoice becomes financial-only (physical 0). Allocation uniqueness is the
-- member primary key (company, voucher_guid, line_key). Same-company groups are unaffected.
-- Data step: exact cross-year settlements only (invoice quantity = receipt quantity for one item, unit and tracking number, receipts dated on or
-- before the first invoice and within 150 days, no other purchase line with that tracking number within 150 days, no receipt outside the window,
-- no receipt already grouped, all invoice lines in one company). Everything else stays an exception.
DO $xfy$
DECLARE n_g int; n_i int; n_r int; v_gid bigint; rec record; bad int;
BEGIN
  PERFORM pg_advisory_xact_lock(60120261205::bigint);
  IF EXISTS (SELECT 1 FROM public.etl_jobs WHERE status::text IN ('queued','running','in_progress'))
    OR EXISTS (SELECT 1 FROM cron.job WHERE jobid=77 AND active)
  THEN RAISE EXCEPTION 'cross-FY precondition failed: queue not idle or cron 77 active'; END IF;

  -- structure
  ALTER TABLE public.inv_warehouse_receipt_invoice_member DROP CONSTRAINT IF EXISTS inv_warehouse_receipt_invoice_member_group_id_company_fkey;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='inv_warehouse_receipt_invoice_member_group_id_fkey') THEN
    ALTER TABLE public.inv_warehouse_receipt_invoice_member ADD CONSTRAINT inv_warehouse_receipt_invoice_member_group_id_fkey
      FOREIGN KEY (group_id) REFERENCES public.inv_warehouse_receipt_invoice_group(id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='inv_warehouse_receipt_invoice_member_company_fkey') THEN
    ALTER TABLE public.inv_warehouse_receipt_invoice_member ADD CONSTRAINT inv_warehouse_receipt_invoice_member_company_fkey
      FOREIGN KEY (company) REFERENCES public.inv_movement_company(company);
  END IF;
  CREATE OR REPLACE FUNCTION public.inv_warehouse_receipt_invoice_member_company_guard() RETURNS trigger
  LANGUAGE plpgsql SET search_path TO 'pg_catalog','public' AS $f$
  DECLARE g_company text; g_from date; m_to date;
  BEGIN
    SELECT g.company INTO g_company FROM public.inv_warehouse_receipt_invoice_group g WHERE g.id=NEW.group_id;
    IF g_company IS NULL THEN RAISE EXCEPTION 'receipt-invoice member has no group %', NEW.group_id; END IF;
    IF NEW.company = g_company THEN RETURN NEW; END IF;
    SELECT c.fy_from INTO g_from FROM public.inv_movement_company c WHERE c.company=g_company;
    SELECT c.fy_to INTO m_to FROM public.inv_movement_company c WHERE c.company=NEW.company;
    IF NEW.line_role='receipt' AND m_to IS NOT NULL AND g_from IS NOT NULL AND m_to < g_from THEN RETURN NEW; END IF;
    RAISE EXCEPTION 'cross-company member must be a receipt in an earlier financial-year company than the group company (member %, group %)', NEW.company, g_company;
  END $f$;
  DROP TRIGGER IF EXISTS trg_inv_wrim_company_guard ON public.inv_warehouse_receipt_invoice_member;
  CREATE TRIGGER trg_inv_wrim_company_guard BEFORE INSERT OR UPDATE ON public.inv_warehouse_receipt_invoice_member
    FOR EACH ROW EXECUTE FUNCTION public.inv_warehouse_receipt_invoice_member_company_guard();

  -- data
  CREATE TEMP TABLE _inv ON COMMIT DROP AS
    SELECT l.id,l.company,l.voucher_guid,l.line_key,l.line_hash,l.voucher_date,l.inv_stock_item_id item,l.tracking_no t,l.uom_norm_id uom,l.qty_norm_signed q
    FROM public.inv_movement_line l
    WHERE l.tracking_no IS NOT NULL AND l.movement_class='purchase' AND l.direction='IN' AND l.norm_status='OK' AND l.qty_norm_signed>0
      AND NOT EXISTS (SELECT 1 FROM public.inv_warehouse_receipt_invoice_member m WHERE m.company=l.company AND m.voucher_guid=l.voucher_guid AND m.line_key=l.line_key);
  CREATE INDEX ON _inv(item,t);
  CREATE TEMP TABLE _keys ON COMMIT DROP AS
    SELECT item,t,uom,count(*) n_inv,sum(q) inv_qty,min(voucher_date) d0,min(company) co,count(DISTINCT company) n_co FROM _inv GROUP BY 1,2,3;
  CREATE TEMP TABLE _rc ON COMMIT DROP AS
    SELECT k.item,k.t,k.uom kuom,k.d0,k.co,r.company,r.voucher_guid,r.line_key,r.line_hash,r.voucher_date,r.qty_norm_signed q,r.uom_norm_id ruom,(k.d0-r.voucher_date) gap
    FROM _keys k JOIN public.inv_movement_line r ON r.inv_stock_item_id=k.item AND r.tracking_no=k.t AND r.movement_class='receipt_note'
      AND r.direction='IN' AND r.norm_status='OK' AND r.voucher_type='Receipt Note - WH' AND r.voucher_date<=(SELECT max(voucher_date) FROM _inv i WHERE i.item=k.item AND i.t=k.t);
  CREATE TEMP TABLE _oinv ON COMMIT DROP AS
    SELECT k.item,k.t,count(*) n FROM _keys k JOIN public.inv_movement_line x ON x.inv_stock_item_id=k.item AND x.tracking_no=k.t
      AND x.movement_class='purchase' AND x.direction='IN' AND x.voucher_date BETWEEN k.d0-150 AND k.d0+150
      AND NOT EXISTS (SELECT 1 FROM _inv i WHERE i.id=x.id) GROUP BY 1,2;
  CREATE TEMP TABLE _sel ON COMMIT DROP AS
    SELECT k.*, row_number() OVER (ORDER BY k.item,k.t) rn,
      (SELECT count(*) FROM _rc r WHERE r.item=k.item AND r.t=k.t) rc_all,
      (SELECT count(*) FROM _rc r WHERE r.item=k.item AND r.t=k.t AND r.gap BETWEEN 0 AND 150 AND r.ruom=k.uom) rc_n,
      (SELECT coalesce(sum(q),0) FROM _rc r WHERE r.item=k.item AND r.t=k.t AND r.gap BETWEEN 0 AND 150 AND r.ruom=k.uom) rc_qty,
      (SELECT count(*) FROM _rc r WHERE r.item=k.item AND r.t=k.t AND r.gap BETWEEN 0 AND 150 AND r.ruom=k.uom AND r.company<>k.co) rc_cross,
      (SELECT count(*) FROM _rc r JOIN public.inv_movement_company c1 ON c1.company=r.company JOIN public.inv_movement_company c2 ON c2.company=k.co
        WHERE r.item=k.item AND r.t=k.t AND r.company<>k.co AND c1.fy_to>=c2.fy_from) rc_not_earlier,
      (SELECT count(*) FROM _rc r WHERE r.item=k.item AND r.t=k.t AND EXISTS (SELECT 1 FROM public.inv_warehouse_receipt_invoice_member m
        WHERE m.company=r.company AND m.voucher_guid=r.voucher_guid AND m.line_key=r.line_key)) rc_grouped,
      coalesce((SELECT n FROM _oinv o WHERE o.item=k.item AND o.t=k.t),0) oinv
    FROM _keys k;
  DELETE FROM _sel WHERE n_co<>1 OR rc_n=0 OR rc_n<>rc_all OR rc_grouped>0 OR oinv>0 OR rc_qty<>inv_qty OR rc_cross=0 OR rc_not_earlier>0;
  SELECT count(*), coalesce(sum(n_inv),0), coalesce(sum(rc_n),0) INTO n_g,n_i,n_r FROM _sel;
  IF n_g=0 THEN RETURN; END IF;
  IF n_g<>33 OR n_i<>34 OR n_r<>34 THEN RAISE EXCEPTION 'cross-FY population changed: groups %, invoice lines %, receipt lines %',n_g,n_i,n_r; END IF;

  CREATE TEMP TABLE _map(rn bigint, gid bigint) ON COMMIT DROP;
  FOR rec IN SELECT * FROM _sel ORDER BY rn LOOP
    INSERT INTO public.inv_warehouse_receipt_invoice_group(company,inv_stock_item_id,uom_id,basis,evidence)
    VALUES (rec.co, rec.item, rec.uom, 'settled_receipt',
      'CROSS_FY_EXACT_SETTLEMENT 2026-12-11 run=crossfy-exact-20261211: tracking '||rec.t||' links '||rec.n_inv||' invoice line(s) in '||rec.co||
      ' to '||rec.rc_n||' warehouse receipt line(s) in an earlier financial-year company; same item and unit; quantity '||rec.inv_qty||' equals receipt quantity; receipts dated on or before the first invoice and within 150 days; no other purchase line with this tracking number within 150 days')
    RETURNING id INTO v_gid;
    INSERT INTO _map VALUES (rec.rn, v_gid);
  END LOOP;
  INSERT INTO public.inv_warehouse_receipt_invoice_member(group_id,company,voucher_guid,line_key,voucher_date,line_hash,line_role)
    SELECT mp.gid,i.company,i.voucher_guid,i.line_key,i.voucher_date,i.line_hash,'invoice' FROM _sel s JOIN _map mp ON mp.rn=s.rn JOIN _inv i ON i.item=s.item AND i.t=s.t AND i.uom=s.uom
    UNION ALL
    SELECT mp.gid,r.company,r.voucher_guid,r.line_key,r.voucher_date,r.line_hash,'receipt' FROM _sel s JOIN _map mp ON mp.rn=s.rn JOIN _rc r ON r.item=s.item AND r.t=s.t AND r.gap BETWEEN 0 AND 150 AND r.ruom=s.uom;

  SELECT count(*) INTO bad FROM public.v_inv_warehouse_receipt_invoice_group_state g
   WHERE g.id IN (SELECT gid FROM _map) AND g.reconciliation_status<>'EXACT_SETTLEMENT';
  IF bad<>0 THEN RAISE EXCEPTION 'cross-FY groups not all EXACT_SETTLEMENT: %',bad; END IF;
  IF (SELECT count(*) FROM public.v_inv_warehouse_receipt_invoice_group_state WHERE id IN (SELECT gid FROM _map))<>33 THEN RAISE EXCEPTION 'cross-FY group count mismatch'; END IF;
END
$xfy$;
