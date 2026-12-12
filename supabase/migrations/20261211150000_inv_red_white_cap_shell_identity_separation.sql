-- Separate "Red / White - 0 Size HG Cap Shell Regas" (inv_stock_item 1289) from "Dark Maroon / White - 0 Size HG Cap Shell Regas" (2694).
-- Evidence (local, not in Git): Tally lists both as separate stock items with separate quantities in all three years; removing the four
-- Red/White movement lines from 2694 reproduces Tally's Dark Maroon inward, outward and closing exactly (FY24-25 300,000 / 184,000 / 141,000;
-- FY25-26 107,200 / 175,200 / 73,000). Procurement, BOM, indent and PR lines stay on 2694 (preferred shell); item 1289 keeps active=false.
DO $rw$
DECLARE
  gid bigint;
  n integer;
  before_sig text;
  after_sig text;
BEGIN
  PERFORM pg_advisory_xact_lock(60120261205::bigint);
  IF EXISTS (SELECT 1 FROM public.etl_jobs WHERE status::text IN ('queued','running','in_progress'))
    OR EXISTS (SELECT 1 FROM cron.job WHERE jobid=77 AND active)
  THEN RAISE EXCEPTION 'Red/White precondition failed: queue not idle or cron 77 active'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.inv_stock_item WHERE id=1289 AND name='Red / White - 0 Size HG Cap Shell Regas' AND default_uom_id=5)
    OR NOT EXISTS (SELECT 1 FROM public.inv_stock_item WHERE id=2694 AND name='Dark Maroon / White - 0 Size HG Cap Shell Regas' AND default_uom_id=5)
  THEN RAISE EXCEPTION 'Red/White item identities changed'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.inv_stock_item_alias WHERE id=988 AND tally_item_name='Red / White - 0 Size HG Cap Shell Regas'
                 AND inv_stock_item_id=2694 AND status='mapped')
  THEN RAISE EXCEPTION 'Red/White alias state changed'; END IF;
  IF (SELECT count(*) FROM public.inv_movement_line WHERE tally_item_name='Red / White - 0 Size HG Cap Shell Regas')<>4
    OR (SELECT count(*) FROM public.inv_movement_line WHERE tally_item_name='Red / White - 0 Size HG Cap Shell Regas' AND inv_stock_item_id=2694
        AND id IN (56992,78070,154155,128758))<>4
  THEN RAISE EXCEPTION 'Red/White line population changed'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.inv_warehouse_receipt_invoice_member m JOIN public.inv_movement_line l
        ON l.company=m.company AND l.voucher_guid=m.voucher_guid AND l.line_key=m.line_key
        WHERE l.id=56992 AND m.group_id=976 AND m.line_role='invoice')
    OR EXISTS (SELECT 1 FROM public.inv_warehouse_receipt_invoice_group WHERE inv_stock_item_id=1289)
  THEN RAISE EXCEPTION 'Red/White invoice-only membership changed'; END IF;

  SELECT md5(string_agg(l.id||':'||l.movement_class||':'||l.classification_status||':'||l.qty_norm_signed||':'||coalesce(l.rule_id::text,''),',' ORDER BY l.id))
    INTO before_sig FROM public.inv_movement_line l WHERE l.id IN (56992,78070,154155,128758);

  INSERT INTO public.inv_warehouse_receipt_invoice_group(company,inv_stock_item_id,uom_id,basis,evidence,reviewed_at)
  VALUES ('SASV 2024-2025',1289,5,'invoice_only',
    'INVOICE_ONLY_BOOK_RULE 2026-12-11 run=red-white-separation: Red / White purchase AFA/24-25/067 moved from item 2694 with its own item identity; no receipt note exists for the item; recorded book-stock inward only',
    now())
  RETURNING id INTO gid;
  UPDATE public.inv_warehouse_receipt_invoice_member m SET group_id=gid
   FROM public.inv_movement_line l
   WHERE l.id=56992 AND l.company=m.company AND l.voucher_guid=m.voucher_guid AND l.line_key=m.line_key AND m.group_id=976;
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n<>1 THEN RAISE EXCEPTION 'member move count %',n; END IF;

  UPDATE public.inv_movement_line SET inv_stock_item_id=1289 WHERE id IN (56992,78070,154155,128758) AND inv_stock_item_id=2694;
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n<>4 THEN RAISE EXCEPTION 'line relink count %',n; END IF;

  UPDATE public.inv_stock_item_alias SET inv_stock_item_id=1289,
    note='Separated 2026-12-11: Red / White is its own physical stock item 1289. Procurement fallback to Dark Maroon / White (2694) is a planning rule on 2694, not a stock identity.'
   WHERE id=988 AND inv_stock_item_id=2694;
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n<>1 THEN RAISE EXCEPTION 'alias update count %',n; END IF;

  UPDATE public.inv_stock_item SET notes='Own physical stock identity (alias 988 maps here since 2026-12-11). Procurement and BOM continue on 2694; inactive for planning. Owner decision 2026-11-11 retained for planning.'
   WHERE id=1289;

  SELECT md5(string_agg(l.id||':'||l.movement_class||':'||l.classification_status||':'||l.qty_norm_signed||':'||coalesce(l.rule_id::text,''),',' ORDER BY l.id))
    INTO after_sig FROM public.inv_movement_line l WHERE l.id IN (56992,78070,154155,128758);
  IF before_sig IS DISTINCT FROM after_sig THEN RAISE EXCEPTION 'Red/White line classification changed'; END IF;

  IF EXISTS (SELECT 1 FROM public.v_inv_warehouse_receipt_invoice_group_state WHERE id IN (976,gid) AND reconciliation_status<>'INVOICE_ONLY')
    OR (SELECT financial_purchase_qty FROM public.v_inv_warehouse_receipt_invoice_group_state WHERE id=976)<>300000
    OR (SELECT financial_purchase_qty FROM public.v_inv_warehouse_receipt_invoice_group_state WHERE id=gid)<>121000
  THEN RAISE EXCEPTION 'Red/White group state unexpected'; END IF;
  IF EXISTS (SELECT 1 FROM public.v_inv_movement_stock_posting p JOIN public.inv_movement_line l ON l.voucher_guid=p.voucher_guid AND l.line_key=p.line_key
             WHERE l.id IN (56992,78070,154155,128758) AND (p.physical_withheld OR p.inv_stock_item_id<>1289))
  THEN RAISE EXCEPTION 'Red/White posting unexpected'; END IF;
END
$rw$;
