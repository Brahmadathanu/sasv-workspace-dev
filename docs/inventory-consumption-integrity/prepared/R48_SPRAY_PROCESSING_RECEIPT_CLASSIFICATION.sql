-- PREPARED, TESTED, NOT APPLIED. Dry-run in production (self-aborting) classified 6 release and 6 output legs with signs 0/0/0 and unchanged quantities.
-- Needs explicit go-ahead because it replaces the classifier, the day-ingest function and the reclassify function. Not in supabase/migrations.
-- Spray-drying processing receipts: classify the release and output legs of a Wastage voucher as processing, not wastage.
-- A Wastage voucher whose OUT line is booked from the external processor godown 'Haridev, Moovattupuzha' releases custody stock (class
-- processing_release); the IN line of the same voucher and item is the weighed processed output (processing_output). The difference is the
-- processing mass reduction. Signs are 0/0/0 (never consumption, replenishment or wastage); every physical quantity stays in the stock equation.
-- Other Wastage vouchers (all in Warehouse godowns) keep rules 14 and 15. Structure applies to every database; the data step only runs when
-- the matching lines exist and then requires the exact evidenced population (6 release lines, each equal to an earlier custody dispatch).
DO $spray$
DECLARE
  def text; new_def text; rel_rule bigint; out_rule bigint; n integer; rel_n integer;
BEGIN
  PERFORM pg_advisory_xact_lock(60120261205::bigint);
  IF EXISTS (SELECT 1 FROM public.etl_jobs WHERE status::text IN ('queued','running','in_progress'))
    OR EXISTS (SELECT 1 FROM cron.job WHERE jobid=77 AND active)
  THEN RAISE EXCEPTION 'spray precondition failed: queue not idle or cron 77 active'; END IF;

  -- 1. godown criterion for class rules
  ALTER TABLE public.inv_movement_class_rule ADD COLUMN IF NOT EXISTS godown_regex text;
  def := pg_get_functiondef('public.inv_classify_movement_line(text,text,text,text,text,text,text,text,text)'::regprocedure);
  IF strpos(def,'godown_regex')=0 THEN
    IF (length(def)-length(replace(def,'and (r.narration_regex is null or coalesce(p_narration,'''') ~* r.narration_regex)','')))
       <> length('and (r.narration_regex is null or coalesce(p_narration,'''') ~* r.narration_regex)')
    THEN RAISE EXCEPTION 'classifier anchor not unique'; END IF;
    new_def := replace(def,'and (r.narration_regex is null or coalesce(p_narration,'''') ~* r.narration_regex)',
      'and (r.narration_regex is null or coalesce(p_narration,'''') ~* r.narration_regex)'||chr(10)||
      '      and (r.godown_regex is null or coalesce(p_godown,'''') ~* r.godown_regex)');
    EXECUTE new_def;
  END IF;

  -- 2. rules: OUT leg by godown (active); IN leg is voucher-level only (inactive reference row)
  SELECT id INTO rel_rule FROM public.inv_movement_class_rule WHERE note LIKE 'SPRAY1:release%';
  IF rel_rule IS NULL THEN
    INSERT INTO public.inv_movement_class_rule(rule_priority,voucher_type_like,direction,godown_regex,movement_class,
      consumption_sign,replenishment_sign,wastage_sign,in_stock_equation,active,note)
    VALUES (49,'Wastage','OUT','^Haridev, Moovattupuzha$','processing_release',0,0,0,true,true,
      'SPRAY1:release of spray-drying custody stock from the external processor godown; not wastage') RETURNING id INTO rel_rule;
  END IF;
  SELECT id INTO out_rule FROM public.inv_movement_class_rule WHERE note LIKE 'SPRAY1:output%';
  IF out_rule IS NULL THEN
    INSERT INTO public.inv_movement_class_rule(rule_priority,voucher_type_like,direction,movement_class,
      consumption_sign,replenishment_sign,wastage_sign,in_stock_equation,active,note)
    VALUES (48,'Wastage','IN','processing_output',0,0,0,true,false,
      'SPRAY1:output weighed processed output; assigned only by inv_movement_apply_processing_receipts, never by line rules') RETURNING id INTO out_rule;
  END IF;

  -- 3. voucher-level assignment of the output leg
  EXECUTE $f$
  CREATE OR REPLACE FUNCTION public.inv_movement_apply_processing_receipts(p_company text, p_from date, p_to date)
  RETURNS integer LANGUAGE plpgsql SET search_path TO 'pg_catalog','public' AS $b$
  DECLARE v_n integer; v_rule bigint;
  BEGIN
    SELECT id INTO v_rule FROM public.inv_movement_class_rule WHERE note LIKE 'SPRAY1:output%';
    IF v_rule IS NULL THEN RETURN 0; END IF;
    UPDATE public.inv_movement_line o SET movement_class='processing_output', consumption_sign=0, replenishment_sign=0, wastage_sign=0,
      in_stock_equation=true, rule_id=v_rule, classification_status='CLASSIFIED'
    WHERE o.company=p_company AND o.voucher_date BETWEEN p_from AND p_to
      AND o.voucher_type='Wastage' AND o.direction='IN' AND o.movement_class='wastage_recovery'
      AND EXISTS (SELECT 1 FROM public.inv_movement_line r
                  WHERE r.company=o.company AND r.voucher_guid=o.voucher_guid AND r.direction='OUT'
                    AND r.movement_class='processing_release' AND r.inv_stock_item_id IS NOT DISTINCT FROM o.inv_stock_item_id
                    AND r.norm_status='OK' AND o.norm_status='OK' AND -r.qty_norm_signed >= o.qty_norm_signed);
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RETURN v_n;
  END $b$
  $f$;

  -- 4. keep the assignment through day re-ingest and reclassification
  def := pg_get_functiondef('public.ingest_inv_movement_day(text,date,text,jsonb,jsonb,boolean)'::regprocedure);
  IF strpos(def,'inv_movement_apply_processing_receipts')=0 THEN
    IF (length(def)-length(replace(def,'drop table _inv_res;','')))<>length('drop table _inv_res;')
    THEN RAISE EXCEPTION 'ingest anchor not unique'; END IF;
    EXECUTE replace(def,'drop table _inv_res;','drop table _inv_res;'||chr(10)||'  perform public.inv_movement_apply_processing_receipts(p_company, p_date, p_date);');
  END IF;
  def := pg_get_functiondef('public.inv_reclassify_movements(date,date)'::regprocedure);
  IF strpos(def,'inv_movement_apply_processing_receipts')=0 THEN
    IF (length(def)-length(replace(def,'get diagnostics v_n = row_count;','')))<>length('get diagnostics v_n = row_count;')
    THEN RAISE EXCEPTION 'reclassify anchor not unique'; END IF;
    EXECUTE replace(def,'get diagnostics v_n = row_count;','get diagnostics v_n = row_count;'||chr(10)||
      '  perform public.inv_movement_apply_processing_receipts(c.company, p_from, p_to) from (select distinct company from inv_movement_line where voucher_date between p_from and p_to) c;');
  END IF;

  -- 5. evidenced data step
  SELECT count(*) INTO rel_n FROM public.inv_movement_line WHERE voucher_type='Wastage' AND direction='OUT' AND godown='Haridev, Moovattupuzha';
  IF rel_n>0 THEN
    IF rel_n<>6 THEN RAISE EXCEPTION 'spray release population changed: %',rel_n; END IF;
    IF (SELECT count(*) FROM public.inv_movement_line r
         WHERE r.voucher_type='Wastage' AND r.direction='OUT' AND r.godown='Haridev, Moovattupuzha' AND r.norm_status='OK'
           AND EXISTS (SELECT 1 FROM public.inv_movement_line d WHERE d.movement_class='transfer_custody'
                         AND d.direction='IN' AND d.godown ilike '%haridev%' AND d.inv_stock_item_id=r.inv_stock_item_id
                         AND d.qty_orig=r.qty_orig AND d.voucher_date<=r.voucher_date)
           AND EXISTS (SELECT 1 FROM public.inv_movement_line o WHERE o.company=r.company AND o.voucher_guid=r.voucher_guid AND o.direction='IN'
                         AND o.inv_stock_item_id=r.inv_stock_item_id AND o.qty_norm_signed < -r.qty_norm_signed))<>6
    THEN RAISE EXCEPTION 'spray release lines are not each matched to a custody dispatch and an output leg'; END IF;
    CREATE TEMP TABLE _spray_before ON COMMIT DROP AS
      SELECT l.company,l.inv_stock_item_id,sum(l.qty_norm_signed) q,
             sum(l.consumption_sign*abs(l.qty_norm_signed)) c, sum(l.replenishment_sign*abs(l.qty_norm_signed)) rp
      FROM public.inv_movement_line l WHERE l.voucher_guid IN (SELECT voucher_guid FROM public.inv_movement_line WHERE voucher_type='Wastage' AND godown='Haridev, Moovattupuzha')
      GROUP BY 1,2;
    UPDATE public.inv_movement_line l SET rule_id=x.rule_id, movement_class=x.movement_class, consumption_sign=x.consumption_sign,
      replenishment_sign=x.replenishment_sign, wastage_sign=x.wastage_sign, in_stock_equation=x.in_stock_equation,
      classification_status=x.classification_status
    FROM public.inv_movement_line s CROSS JOIN LATERAL public.inv_movement_resolve_line(s.tally_item_name,s.voucher_type,s.entry_mode,
         s.direction,s.voucher_shape,s.narration,s.godown,s.dest_godown,s.qty_orig,s.uom_orig) x
    WHERE s.voucher_type='Wastage' AND s.direction='OUT' AND s.godown='Haridev, Moovattupuzha' AND l.id=s.id;
    GET DIAGNOSTICS n=ROW_COUNT;
    IF n<>6 THEN RAISE EXCEPTION 'release re-resolve count %',n; END IF;
    n := public.inv_movement_apply_processing_receipts('SASV 2024-2025','2024-04-01','2025-03-31')
       + public.inv_movement_apply_processing_receipts('SASV 2025-2026','2025-04-01','2026-03-31')
       + public.inv_movement_apply_processing_receipts('SASV 2026-2027','2026-04-01','2027-03-31');
    IF n<>6 THEN RAISE EXCEPTION 'output assignment count %',n; END IF;
    IF (SELECT count(*) FROM public.inv_movement_line WHERE movement_class IN ('processing_release','processing_output'))<>12
      OR EXISTS (SELECT 1 FROM public.inv_movement_line WHERE movement_class IN ('processing_release','processing_output')
                 AND (consumption_sign<>0 OR replenishment_sign<>0 OR wastage_sign<>0 OR NOT in_stock_equation OR classification_status<>'CLASSIFIED'))
    THEN RAISE EXCEPTION 'spray classification result unexpected'; END IF;
    IF EXISTS (SELECT 1 FROM _spray_before b JOIN (
         SELECT l.company,l.inv_stock_item_id,sum(l.qty_norm_signed) q FROM public.inv_movement_line l
         WHERE l.voucher_guid IN (SELECT voucher_guid FROM public.inv_movement_line WHERE movement_class='processing_release') GROUP BY 1,2) a
       USING (company,inv_stock_item_id) WHERE a.q<>b.q OR b.c<>0 OR b.rp<>0)
    THEN RAISE EXCEPTION 'spray physical quantity changed'; END IF;
  END IF;
END
$spray$;

CREATE OR REPLACE VIEW public.v_inv_spray_processing_reconciliation WITH (security_invoker=true) AS
SELECT r.company, r.voucher_date AS released_on, r.voucher_number AS wastage_voucher, r.tally_item_name AS item,
       -r.qty_norm_signed AS dispatched_qty, o.qty_norm_signed AS processed_output_qty,
       -r.qty_norm_signed - o.qty_norm_signed AS processing_mass_reduction_qty,
       round(100*o.qty_norm_signed/nullif(-r.qty_norm_signed,0),1) AS output_pct
FROM public.inv_movement_line r
JOIN public.inv_movement_line o ON o.company=r.company AND o.voucher_guid=r.voucher_guid AND o.direction='IN'
     AND o.movement_class='processing_output' AND o.inv_stock_item_id=r.inv_stock_item_id
WHERE r.movement_class='processing_release';
