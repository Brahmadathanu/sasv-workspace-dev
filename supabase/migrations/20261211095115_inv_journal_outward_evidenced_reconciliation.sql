-- R45: exact source-evidenced OUT_ONLY Journal stock adjustments.
-- No change to raw source, demand signs, C2 publication, planner or opening evidence.
DO $r45$
DECLARE
  n integer;
  rm_rule bigint;
  ind_rule bigint;
  old_def text;
  new_def text;
  anchor text := '  return query select v_item, v_cat, v_grp, v_norm,';
  guard text := $guard$  -- R45: keep evidenced stock adjustments with unresolved UOM withheld.
  if v_status is distinct from 'OK' and exists (
    select 1 from public.inv_movement_class_rule r
    where r.id=c.rule_id and r.note in ('R45:21-Mar-2026 stock-verification shortage','R45:Fire Wood bill 246 purchase return')
  ) then
    select null::bigint as rule_id, 'unclassified'::text as movement_class,
      0::smallint as consumption_sign, 0::smallint as replenishment_sign,
      0::smallint as wastage_sign, false as in_stock_equation into c;
  end if;
$guard$;
BEGIN
  PERFORM pg_advisory_xact_lock(60120261205::bigint);
  IF NOT EXISTS (SELECT 1 FROM app_private.inv_journal_recovery_control_20261210
    WHERE singleton AND NOT enabled AND state='READY_FOR_RECONCILIATION')
    OR NOT EXISTS (SELECT 1 FROM cron.job WHERE jobid=77 AND NOT active)
    OR (SELECT count(*) FROM app_private.v_inv_journal_recovery_20261210_status WHERE verified) <> 34
    OR EXISTS (SELECT 1 FROM public.etl_jobs WHERE status::text IN ('queued','running','in_progress'))
  THEN RAISE EXCEPTION 'R45 recovery/idle precondition failed'; END IF;
  IF EXISTS (SELECT 1 FROM public.inv_movement_class_rule WHERE note LIKE 'R45:%')
    OR EXISTS (SELECT 1 FROM public.inv_stock_posting_admission_policy WHERE policy_code='JOURNAL_LEDGER_STOCK_OUT_ONLY_ADJ')
  THEN RAISE EXCEPTION 'R45 already present'; END IF;

  CREATE TEMP TABLE _r45_target ON COMMIT DROP AS
  SELECT id, company, voucher_guid, line_key, line_hash, qty_norm_signed, norm_status, item_category_code
  FROM public.inv_movement_line
  WHERE voucher_type='Journal' AND direction='OUT' AND voucher_shape='OUT_ONLY'
    AND entry_mode='As Voucher' AND parser_version='inv-movement-v1.2'
    AND parse_flags @> ARRAY['LEDGER_ALLOCATION_STOCK']
    AND classification_status='UNCLASSIFIED' AND movement_class='unclassified' AND rule_id IS NULL
    AND NOT in_stock_equation AND consumption_sign=0 AND replenishment_sign=0 AND wastage_sign=0
    AND inv_stock_item_id IS NOT NULL
    AND (
      (company='SASV 2025-2026' AND voucher_date='2026-03-21' AND batch_run_key='redo-journal-20261210-j2603'
       AND item_category_code='RM' AND narration='Stock Verification in Raw Materials store Short stock as on 21-03-2026')
      OR
      (company='SASV 2024-2025' AND voucher_date='2024-04-06' AND batch_run_key='redo-journal-20261209-hist'
       AND item_category_code='IND' AND item_group_code='fuel' AND tally_item_name='Fire Wood'
       AND narration='Being Fire wood 190 kg purchase return as per the bill no 246 dt 2/4/24'
       AND qty_norm_signed=-190)
    );
  IF (SELECT count(*) FROM _r45_target)<>285
     OR (SELECT count(*) FROM _r45_target WHERE norm_status='OK' AND qty_norm_signed<0)<>284
     OR (SELECT count(*) FROM _r45_target WHERE norm_status='NO_CONVERSION' AND qty_norm_signed IS NULL)<>1
     OR (SELECT count(*) FROM _r45_target WHERE item_category_code='RM')<>284
     OR (SELECT count(*) FROM _r45_target WHERE item_category_code='IND')<>1
  THEN RAISE EXCEPTION 'R45 exact evidence population changed'; END IF;

  INSERT INTO public.inv_movement_class_rule
    (rule_priority,voucher_type_like,entry_mode_like,direction,voucher_shape,item_category_code,narration_regex,
     movement_class,consumption_sign,replenishment_sign,wastage_sign,in_stock_equation,active,note)
  VALUES (74,'Journal','As Voucher','OUT','OUT_ONLY','RM',
    '^Stock Verification in Raw Materials store Short stock as on 21-03-2026$',
    'adjustment_negative',0,0,0,false,true,'R45:21-Mar-2026 stock-verification shortage')
  RETURNING id INTO rm_rule;
  INSERT INTO public.inv_movement_class_rule
    (rule_priority,voucher_type_like,entry_mode_like,direction,voucher_shape,item_category_code,item_group_code,narration_regex,
     movement_class,consumption_sign,replenishment_sign,wastage_sign,in_stock_equation,active,note)
  VALUES (74,'Journal','As Voucher','OUT','OUT_ONLY','IND','fuel',
    '^Being Fire wood 190 kg purchase return as per the bill no 246 dt 2/4/24$',
    'adjustment_negative',0,0,0,false,true,'R45:Fire Wood bill 246 purchase return')
  RETURNING id INTO ind_rule;

  INSERT INTO public.inv_stock_posting_admission_policy
    (policy_code,voucher_type,voucher_shape,direction,movement_class,posted_status,active,note,required_parse_flag)
  VALUES ('JOURNAL_LEDGER_STOCK_OUT_ONLY_ADJ','Journal','OUT_ONLY','OUT','adjustment_negative',
    'STOCK_POSTED_JOURNAL_BOOK',true,
    'R45: source-evidenced stock shortage or purchase return; book stock only; never consumption or replenishment',
    'LEDGER_ALLOCATION_STOCK');

  -- Keep the same resolution behaviour for all other rules. The new evidence rules
  -- must not accidentally clear an unresolved quantity on subsequent reclassification.
  SELECT pg_get_functiondef('public.inv_movement_resolve_line(text,text,text,text,text,text,text,text,numeric,text)'::regprocedure) INTO old_def;
  IF strpos(old_def,anchor)=0 OR strpos(old_def,'-- R45:')<>0
    OR (length(old_def)-length(replace(old_def,anchor,'')))/length(anchor)<>1
  THEN RAISE EXCEPTION 'R45 resolver source anchor changed'; END IF;
  new_def := replace(old_def,anchor,guard||anchor);
  EXECUTE new_def;

  -- The rule engine may only select these two rules for the evidenced population.
  IF EXISTS (
    SELECT 1 FROM public.inv_movement_line l
    CROSS JOIN LATERAL public.inv_classify_movement_line(l.voucher_type,l.entry_mode,l.direction,l.voucher_shape,l.item_category_code,l.item_group_code,l.narration,l.godown,l.dest_godown) x
    WHERE l.voucher_type='Journal' AND l.direction='OUT' AND l.voucher_shape='OUT_ONLY'
      AND x.rule_id IN (rm_rule,ind_rule) AND NOT EXISTS(SELECT 1 FROM _r45_target t WHERE t.id=l.id)
  ) THEN RAISE EXCEPTION 'R45 rule matched outside evidence'; END IF;
  IF EXISTS (
    SELECT 1 FROM _r45_target t JOIN public.inv_movement_line l USING(id)
    CROSS JOIN LATERAL public.inv_movement_resolve_line(l.tally_item_name,l.voucher_type,l.entry_mode,l.direction,l.voucher_shape,l.narration,l.godown,l.dest_godown,l.qty_orig,l.uom_orig) x
    WHERE (t.norm_status='OK' AND (
      x.rule_id IS DISTINCT FROM CASE WHEN t.item_category_code='RM' THEN rm_rule ELSE ind_rule END
      OR x.movement_class<>'adjustment_negative' OR x.classification_status<>'CLASSIFIED'
      OR x.norm_status<>'OK' OR x.qty_norm_signed IS DISTINCT FROM t.qty_norm_signed
      OR x.consumption_sign<>0 OR x.replenishment_sign<>0 OR x.wastage_sign<>0 OR x.in_stock_equation))
    OR (t.norm_status<>'OK' AND (x.norm_status<>'NO_CONVERSION' OR x.classification_status<>'UNCLASSIFIED'
      OR x.rule_id IS NOT NULL OR x.qty_norm_signed IS NOT NULL))
  ) THEN RAISE EXCEPTION 'R45 resolver fixture failed'; END IF;

  UPDATE public.inv_movement_line l
  SET movement_class='adjustment_negative', classification_status='CLASSIFIED',
      rule_id=CASE WHEN t.item_category_code='RM' THEN rm_rule ELSE ind_rule END
  FROM _r45_target t WHERE l.id=t.id AND t.norm_status='OK';
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n<>284 THEN RAISE EXCEPTION 'R45 unexpected update count %',n; END IF;

  IF EXISTS (
    SELECT 1 FROM _r45_target t JOIN public.inv_movement_line l USING(id)
    WHERE l.line_hash IS DISTINCT FROM t.line_hash OR l.qty_norm_signed IS DISTINCT FROM t.qty_norm_signed
      OR l.consumption_sign<>0 OR l.replenishment_sign<>0 OR l.wastage_sign<>0 OR l.in_stock_equation
  ) THEN RAISE EXCEPTION 'R45 protected source/demand changed'; END IF;
  IF EXISTS (
    SELECT 1 FROM _r45_target t LEFT JOIN public.v_inv_movement_stock_posting p
      ON p.company=t.company AND p.voucher_guid=t.voucher_guid AND p.line_key=t.line_key
    GROUP BY t.id,t.norm_status,t.qty_norm_signed
    HAVING count(p.line_key)<>1 OR
      (t.norm_status='OK' AND (count(*) FILTER (WHERE p.stock_status='STOCK_POSTED_JOURNAL_BOOK'
        AND NOT p.physical_withheld AND p.physical_qty=t.qty_norm_signed)<>1))
      OR (t.norm_status<>'OK' AND (count(*) FILTER (WHERE p.physical_withheld AND p.physical_qty IS NULL)<>1))
  ) THEN RAISE EXCEPTION 'R45 physical posting fixture failed'; END IF;
END
$r45$;
