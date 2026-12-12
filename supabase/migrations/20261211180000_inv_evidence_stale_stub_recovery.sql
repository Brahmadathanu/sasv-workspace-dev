-- Recover production-journal output lines that were held only as aggregate extraction evidence.
-- Defect: manufacturing-journal output lines (class production_stub, direction IN) of semi-finished RM items were written to
-- inv_movement_unmapped_evidence (date/item/voucher type/quantity only) by the v1.1 recovery ingests, and were never stored as movement lines.
-- Stored stubs of the same items are admitted to physical stock by policy PRODUCTION_RECEIPT_SEMI, so physical inward was short by exactly the
-- evidence quantity. inv_reclassify_movements cannot restore them because the evidence table keeps no voucher identity.
-- Fix: (1) structure: audit table, exception table, detection view v_inv_stale_evidence_for_mapped_items; (2) data: one line per evidence row,
-- synthetic voucher identity EVIDENCE-RECOVERY:<company>:<date>:<item>:<type>, provenance flag RECOVERED_FROM_EVIDENCE; the evidence row moves to
-- the audit table. A later authoritative re-ingest of the day deletes the day's lines and replaces them, so no duplicate stock effect is possible.
-- Cross-check against eight owner-exported Stock Item Registers (files in D:\tally-reports, exported 2026-12-11):
--   register-2024-2025-artiban.xlsx sha256 4a4658a64007a092d77cc3d9eefd574eac2cb4e302624647203b6e2dd95a4ec7
--   register-2024-2025-balavardhini.xlsx sha256 5f24ae4b94d36aac8a424e53f1a5e77d19e808fdf71f3909885963ea53530f4b
--   register-2024-2025-pramehakalpam.xlsx sha256 7afa08a27770fdeb0a5333c0db4c314477e169b8ee817433f20bb324556cbd57
--   register-2025-2026-thriphala.xlsx sha256 5fe4f9da496bf54362e9f246cd8f34dd1a1210460cd7acbcf4b1390aa9687d10
--   register-2026-2027-artiban.xlsx sha256 1ac38768abfe4f4bf1d26aadef234c8f10d1e758b75bb0f407826100f27a6fda
--   register-2026-2027-jumbolene.xlsx sha256 77e6145c1fcb746e139cf7a51f1d22d356c10ca68fe404fb3d70e8215a8802de
--   register-2026-2027-regas.xlsx sha256 f394327491fc3632a14c3c6c61edc01e0bddfdd752598f0e560b66f71a531129
--   register-2026-2027-thriphala.xlsx sha256 86046994c27ba18a4cbbc5e27675381ba836fa2bfed97d3aee71ccd012281d57
-- Fresh databases: no evidence rows exist, the data step is skipped. Production: exactly 118 evidence rows over 10 items are recovered; the
-- 10,000-tablet outsourced custody line (item 2845) is registered as an exception and is not recovered.
DO $stub$
DECLARE n_rows integer; n_ins integer; n_bad integer; q_ev numeric; q_ins numeric;
BEGIN
  PERFORM pg_advisory_xact_lock(60120261205::bigint);
  IF EXISTS (SELECT 1 FROM public.etl_jobs WHERE status::text IN ('queued','running','in_progress'))
    OR EXISTS (SELECT 1 FROM cron.job WHERE jobid=77 AND active)
  THEN RAISE EXCEPTION 'stub recovery precondition failed: queue not idle or cron 77 active'; END IF;

  CREATE TABLE IF NOT EXISTS public.inv_movement_evidence_recovery (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company text NOT NULL, voucher_date date NOT NULL, tally_item_name text NOT NULL, voucher_type text NOT NULL,
    direction text NOT NULL, uom_orig text NOT NULL, movement_class text NOT NULL, evidence_lines integer NOT NULL, evidence_qty_sum numeric,
    recovered_voucher_guid text NOT NULL, recovered_line_key text NOT NULL, voucher_numbers text, recovery_key text NOT NULL,
    recovered_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (company, voucher_date, tally_item_name, voucher_type, direction, uom_orig, movement_class));
  CREATE TABLE IF NOT EXISTS public.inv_movement_evidence_recovery_exception (
    company text NOT NULL, voucher_date date NOT NULL, tally_item_name text NOT NULL, reason text NOT NULL,
    PRIMARY KEY (company, voucher_date, tally_item_name));
  ALTER TABLE public.inv_movement_evidence_recovery ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.inv_movement_evidence_recovery_exception ENABLE ROW LEVEL SECURITY;
  INSERT INTO public.inv_movement_evidence_recovery_exception(company, voucher_date, tally_item_name, reason)
  SELECT e.company, e.voucher_date, e.tally_item_name, 'Outsourced custody dispatch (10,000 tablets) awaiting disposition evidence; not a stock receipt'
  FROM public.inv_movement_unmapped_evidence e
  WHERE e.tally_item_name = 'RM - Sudhipathram Kashyam Tablet' AND e.movement_class='production_stub' AND e.direction='IN'
  ON CONFLICT DO NOTHING;

  INSERT INTO public.inv_stock_posting_admission_policy(policy_code, voucher_type, voucher_shape, direction, movement_class, item_subcategory_code, posted_status, active, note)
  VALUES ('PRODUCTION_RECEIPT_SEMI_PM','PM - Issue','BOTH','IN','production_stub','semifinished_goods','PRODUCTION_RECEIPT',true,
          'Internally manufactured receipt of a semi-finished item booked on a PM - Issue manufacturing journal (Tally counts it as inward); stock only, never procurement demand.')
  ON CONFLICT (policy_code) DO NOTHING;

  CREATE OR REPLACE VIEW public.v_inv_stale_evidence_for_mapped_items AS
  SELECT e.company, e.voucher_date, e.tally_item_name, a.inv_stock_item_id, e.voucher_type, e.direction, e.uom_orig, e.movement_class, e.lines, e.qty_sum
  FROM public.inv_movement_unmapped_evidence e
  JOIN public.inv_stock_item_alias a ON a.source_system='tally' AND a.tally_item_name=e.tally_item_name
       AND a.inv_stock_item_id IS NOT NULL AND coalesce(a.status,'unmapped')<>'ignored'
  JOIN public.v_inv_stock_item_with_class c ON c.stock_item_id=a.inv_stock_item_id AND c.category_code IN ('RM','PM','IND')
  WHERE e.movement_class='production_stub' AND e.direction='IN'
    AND NOT EXISTS (SELECT 1 FROM public.inv_movement_evidence_recovery_exception x
                    WHERE x.company=e.company AND x.voucher_date=e.voucher_date AND x.tally_item_name=e.tally_item_name);

  CREATE TEMP TABLE _st ON COMMIT DROP AS
  SELECT v.*, c.subcategory_code
  FROM public.v_inv_stale_evidence_for_mapped_items v
  JOIN public.v_inv_stock_item_with_class c ON c.stock_item_id=v.inv_stock_item_id
  WHERE c.subcategory_code='semifinished_goods'
    AND NOT EXISTS (SELECT 1 FROM public.inv_movement_evidence_recovery r
                    WHERE (r.company,r.voucher_date,r.tally_item_name,r.voucher_type,r.direction,r.uom_orig,r.movement_class)
                        = (v.company,v.voucher_date,v.tally_item_name,v.voucher_type,v.direction,v.uom_orig,v.movement_class));
  SELECT count(*), coalesce(sum(qty_sum),0) INTO n_rows, q_ev FROM _st;
  IF n_rows = 0 THEN RETURN; END IF;
  IF n_rows <> 118 THEN RAISE EXCEPTION 'unexpected stale evidence population: % rows (expected 118)', n_rows; END IF;

  -- cross-check with the eight exported registers: register inward = stored stub inward + evidence inward for every register key
  CREATE TEMP TABLE _reg(company text, item text, d date, vt text, vn text, q numeric) ON COMMIT DROP;
  INSERT INTO _reg VALUES
    ('SASV 2024-2025','RM - Artiban Podimarunnu','2024-07-31','RM - Issue','1324',24.324),
    ('SASV 2024-2025','RM - Artiban Podimarunnu','2024-08-05','RM - Issue','1371',24.324),
    ('SASV 2024-2025','RM - Artiban Podimarunnu','2024-08-07','PM - Issue','700',24.324),
    ('SASV 2024-2025','RM - Artiban Podimarunnu','2024-08-15','RM - Issue','1539',24.324),
    ('SASV 2024-2025','RM - Artiban Podimarunnu','2024-08-23','RM - Issue','1679',19.2),
    ('SASV 2024-2025','RM - Artiban Podimarunnu','2024-08-23','RM - Issue','1680',19.2),
    ('SASV 2024-2025','RM - Artiban Podimarunnu','2024-09-10','RM - Issue','1899',19.2),
    ('SASV 2024-2025','RM - Artiban Podimarunnu','2024-09-11','RM - Issue','1907',19.2),
    ('SASV 2024-2025','RM - Artiban Podimarunnu','2024-09-21','RM - Issue','1961',24.324),
    ('SASV 2024-2025','RM - Artiban Podimarunnu','2024-12-20','RM - Issue','3024',8.108),
    ('SASV 2024-2025','RM - Artiban Podimarunnu','2024-12-31','RM - Issue','3094',16.216),
    ('SASV 2024-2025','RM - Artiban Podimarunnu','2025-02-17','RM - Issue','3405',19.1),
    ('SASV 2024-2025','RM - Artiban Podimarunnu','2025-02-19','RM - Issue','3417',24.324),
    ('SASV 2024-2025','RM - Balavardhini Capsule Podimarunnu','2025-03-25','RM - Issue','3795',12.225),
    ('SASV 2024-2025','RM - Pramehakalpam Podimarunnu','2024-08-23','RM - Issue','1675',5.665),
    ('SASV 2024-2025','RM - Pramehakalpam Podimarunnu','2024-08-24','RM - Issue','1685',5.665),
    ('SASV 2024-2025','RM - Pramehakalpam Podimarunnu','2024-08-30','RM - Issue','1816',5.665),
    ('SASV 2024-2025','RM - Pramehakalpam Podimarunnu','2024-11-27','RM - Issue','2786',5.665),
    ('SASV 2024-2025','RM - Pramehakalpam Podimarunnu','2025-02-12','RM - Issue','3368',5.665),
    ('SASV 2024-2025','RM - Pramehakalpam Podimarunnu','2025-02-26','RM - Issue','3465',8.896),
    ('SASV 2025-2026','RM - Thriphala Choornam Tablet Podimarunnu','2025-05-15','RM - Issue','319',20.0),
    ('SASV 2025-2026','RM - Thriphala Choornam Tablet Podimarunnu','2025-07-09','RM - Issue','816',20.0),
    ('SASV 2025-2026','RM - Thriphala Choornam Tablet Podimarunnu','2025-09-25','RM - Issue','1635',40.0),
    ('SASV 2025-2026','RM - Thriphala Choornam Tablet Podimarunnu','2025-10-22','RM - Issue','2009',40.0),
    ('SASV 2025-2026','RM - Thriphala Choornam Tablet Podimarunnu','2025-11-21','RM - Issue','2361',20.0),
    ('SASV 2026-2027','RM - Artiban Podimarunnu','2026-04-10','RM - Issue','78',8.108),
    ('SASV 2026-2027','RM - Artiban Podimarunnu','2026-06-09','RM - Issue','746',8.108),
    ('SASV 2026-2027','RM - Artiban Podimarunnu','2026-06-10','RM - Issue','774',8.108),
    ('SASV 2026-2027','RM - Artiban Podimarunnu','2026-08-01','RM - Issue','1353',8.1),
    ('SASV 2026-2027','RM - Artiban Podimarunnu','2026-08-11','RM - Issue','1496',8.1),
    ('SASV 2026-2027','RM - Artiban Podimarunnu','2026-08-13','RM - Issue','1541',16.2),
    ('SASV 2026-2027','RM - Artiban Podimarunnu','2026-10-05','RM - Issue','1927',8.1),
    ('SASV 2026-2027','RM - Artiban Podimarunnu','2026-10-16','RM - Issue','2086',8.1),
    ('SASV 2026-2027','RM - Artiban Podimarunnu','2026-10-17','RM - Issue','2113',8.1),
    ('SASV 2026-2027','RM - Artiban Podimarunnu','2026-11-16','RM - Issue','2377',8.108),
    ('SASV 2026-2027','RM - Jumbolene Podimarunnu','2026-05-16','RM - Issue','443',21.2),
    ('SASV 2026-2027','RM - Jumbolene Podimarunnu','2026-05-22','RM - Issue','505',21.2),
    ('SASV 2026-2027','RM - Jumbolene Podimarunnu','2026-07-24','RM - Issue','1256',21.2),
    ('SASV 2026-2027','RM - Jumbolene Podimarunnu','2026-08-13','RM - Issue','1554',21.2),
    ('SASV 2026-2027','RM - Jumbolene Podimarunnu','2026-10-05','RM - Issue','1924',21.2),
    ('SASV 2026-2027','RM - Jumbolene Podimarunnu','2026-10-16','RM - Issue','2101',21.2),
    ('SASV 2026-2027','RM - Regas Podimarunnu','2026-05-12','RM - Issue','375',33.45),
    ('SASV 2026-2027','RM - Regas Podimarunnu','2026-07-16','RM - Issue','1155',33.45),
    ('SASV 2026-2027','RM - Regas Podimarunnu','2026-08-06','RM - Issue','1413',33.45),
    ('SASV 2026-2027','RM - Thriphala Choornam Tablet Podimarunnu','2026-04-10','RM - Issue','80',20.0),
    ('SASV 2026-2027','RM - Thriphala Choornam Tablet Podimarunnu','2026-05-09','RM - Issue','353',40.0),
    ('SASV 2026-2027','RM - Thriphala Choornam Tablet Podimarunnu','2026-06-03','RM - Issue','659',40.0),
    ('SASV 2026-2027','RM - Thriphala Choornam Tablet Podimarunnu','2026-10-05','RM - Issue','1928',40.0),
    ('SASV 2026-2027','RM - Thriphala Choornam Tablet Podimarunnu','2026-10-23','RM - Issue','2191',40.0);
  SELECT count(*) INTO n_bad FROM (
    SELECT k.company,k.item,k.d,k.vt, k.q AS reg_q,
           coalesce((SELECT sum(l.qty_orig) FROM public.inv_movement_line l WHERE l.company=k.company AND l.tally_item_name=k.item
                      AND l.voucher_date=k.d AND l.voucher_type=k.vt AND l.direction='IN' AND l.movement_class='production_stub'),0)
         + coalesce((SELECT sum(e.qty_sum) FROM public.inv_movement_unmapped_evidence e WHERE e.company=k.company AND e.tally_item_name=k.item
                      AND e.voucher_date=k.d AND e.voucher_type=k.vt AND e.direction='IN' AND e.movement_class='production_stub'),0) AS held_q
    FROM (SELECT company,item,d,vt,sum(q) q FROM _reg GROUP BY 1,2,3,4) k) z
  WHERE z.reg_q <> z.held_q;
  IF n_bad <> 0 THEN RAISE EXCEPTION 'register cross-check failed for % keys', n_bad; END IF;

  INSERT INTO public.inv_movement_line(company, fy_start_date, voucher_guid, line_key, voucher_date, voucher_type, voucher_number,
     entry_mode, voucher_shape, narration, tally_item_name, inv_stock_item_id, item_category_code, item_group_code, godown, direction,
     qty_raw, qty_orig, uom_orig, qty_signed_orig, qty_norm_signed, uom_norm_id, uom_factor, norm_status, movement_class,
     consumption_sign, replenishment_sign, wastage_sign, in_stock_equation, rule_id, classification_status, parse_flags, line_hash,
     batch_run_key, parser_version)
  SELECT s.company, (SELECT b.fy_from FROM public.inv_company_fy_bounds(s.company) b), g.guid, g.guid||'#1.0', s.voucher_date, s.voucher_type,
     (SELECT string_agg(r.vn, ',' ORDER BY r.vn) FROM _reg r WHERE r.company=s.company AND r.item=s.tally_item_name AND r.d=s.voucher_date AND r.vt=s.voucher_type),
     'Use for Manufacturing Journal', 'BOTH', 'Recovered from aggregate extraction evidence; voucher identity not stored',
     s.tally_item_name, r.inv_stock_item_id, r.item_category_code, r.item_group_code,
     coalesce((SELECT l.godown FROM public.inv_movement_line l WHERE l.inv_stock_item_id=s.inv_stock_item_id AND l.godown IS NOT NULL
               GROUP BY l.godown ORDER BY count(*) DESC, l.godown LIMIT 1), 'Warehouse No.2 (Ready to Use)'),
     'IN', s.qty_sum::text, s.qty_sum, s.uom_orig, s.qty_sum, r.qty_norm_signed, r.uom_norm_id, r.uom_factor, r.norm_status,
     r.movement_class, r.consumption_sign, r.replenishment_sign, r.wastage_sign, r.in_stock_equation, r.rule_id, r.classification_status,
     ARRAY['RECOVERED_FROM_EVIDENCE'] || CASE WHEN s.lines>1 THEN ARRAY['EVIDENCE_AGGREGATE_'||s.lines] ELSE ARRAY[]::text[] END,
     encode(sha256(convert_to(g.guid||'|'||s.qty_sum::text,'UTF8')),'hex'), 'evidence-recovery-20261211', 'evidence-recovery-1'
  FROM _st s
  CROSS JOIN LATERAL (SELECT 'EVIDENCE-RECOVERY:'||s.company||':'||s.voucher_date||':'||s.inv_stock_item_id||':'||s.voucher_type AS guid) g
  CROSS JOIN LATERAL public.inv_movement_resolve_line(s.tally_item_name, s.voucher_type, 'Use for Manufacturing Journal', 'IN', 'BOTH', NULL,
        NULL, NULL, s.qty_sum, s.uom_orig) r;
  GET DIAGNOSTICS n_ins = ROW_COUNT;
  IF n_ins <> 118 THEN RAISE EXCEPTION 'inserted % lines (expected 118)', n_ins; END IF;
  SELECT count(*), coalesce(sum(qty_orig),0) INTO n_bad, q_ins FROM public.inv_movement_line
   WHERE batch_run_key='evidence-recovery-20261211' AND (movement_class<>'production_stub' OR norm_status<>'OK' OR in_stock_equation
         OR consumption_sign<>0 OR replenishment_sign<>0 OR wastage_sign<>0 OR classification_status<>'CLASSIFIED' OR inv_stock_item_id IS NULL);
  IF n_bad <> 0 THEN RAISE EXCEPTION '% recovered lines not classified as unitless production stubs', n_bad; END IF;
  SELECT coalesce(sum(qty_orig),0) INTO q_ins FROM public.inv_movement_line WHERE batch_run_key='evidence-recovery-20261211';
  IF q_ins <> q_ev THEN RAISE EXCEPTION 'quantity mismatch recovered % vs evidence %', q_ins, q_ev; END IF;

  INSERT INTO public.inv_movement_evidence_recovery(company, voucher_date, tally_item_name, voucher_type, direction, uom_orig, movement_class,
     evidence_lines, evidence_qty_sum, recovered_voucher_guid, recovered_line_key, voucher_numbers, recovery_key)
  SELECT l.company, l.voucher_date, l.tally_item_name, l.voucher_type, 'IN', l.uom_orig, 'production_stub',
     coalesce((regexp_match(array_to_string(l.parse_flags,','),'EVIDENCE_AGGREGATE_(\d+)'))[1]::int,1), l.qty_orig,
     l.voucher_guid, l.line_key, l.voucher_number, 'evidence-recovery-20261211'
  FROM public.inv_movement_line l WHERE l.batch_run_key='evidence-recovery-20261211';
  DELETE FROM public.inv_movement_unmapped_evidence e USING _st s
   WHERE (e.company,e.voucher_date,e.tally_item_name,e.voucher_type,e.direction,e.uom_orig,e.movement_class)
       = (s.company,s.voucher_date,s.tally_item_name,s.voucher_type,s.direction,s.uom_orig,s.movement_class);
  IF EXISTS (SELECT 1 FROM public.v_inv_stale_evidence_for_mapped_items v JOIN public.v_inv_stock_item_with_class c ON c.stock_item_id=v.inv_stock_item_id
             WHERE c.subcategory_code='semifinished_goods') THEN RAISE EXCEPTION 'stale evidence remains after recovery'; END IF;
END $stub$;
