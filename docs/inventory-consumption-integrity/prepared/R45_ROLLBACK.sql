-- Rollback of 20261211095115_inv_journal_outward_evidenced_reconciliation (R45). NOT EXECUTED.
-- Restores the 284 reclassified Journal lines to UNCLASSIFIED, removes the two R45 rules and the admission policy,
-- removes the resolver guard (exact reverse of the inserted text) and deletes the registry row.
-- Raw source rows, line hashes, quantities, demand signs, C2, planner and opening evidence are never touched.
-- Pre-R45 state of the 284 lines (from the R45 target filter): UNCLASSIFIED / unclassified / rule_id null / signs 0 / equation false.
-- Prerequisite: no job queued or running, cron 77 inactive. Preview by running inside a transaction and raising at the end.
DO $r45rb$
DECLARE
  n integer;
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
  IF EXISTS (SELECT 1 FROM public.etl_jobs WHERE status::text IN ('queued','running','in_progress'))
    OR EXISTS (SELECT 1 FROM cron.job WHERE jobid=77 AND active)
  THEN RAISE EXCEPTION 'R45 rollback precondition failed: queue not idle or cron 77 active'; END IF;
  IF (SELECT count(*) FROM public.inv_movement_class_rule WHERE note LIKE 'R45:%')<>2 THEN
    RAISE EXCEPTION 'R45 rollback: expected exactly two R45 rules'; END IF;

  UPDATE public.inv_movement_line l
  SET movement_class='unclassified', classification_status='UNCLASSIFIED', rule_id=NULL
  WHERE l.rule_id IN (SELECT id FROM public.inv_movement_class_rule WHERE note LIKE 'R45:%')
    AND l.voucher_type='Journal' AND l.consumption_sign=0 AND l.replenishment_sign=0 AND l.wastage_sign=0 AND NOT l.in_stock_equation;
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n<>284 THEN RAISE EXCEPTION 'R45 rollback: expected 284 lines, found %',n; END IF;
  IF EXISTS (SELECT 1 FROM public.inv_movement_line WHERE rule_id IN (SELECT id FROM public.inv_movement_class_rule WHERE note LIKE 'R45:%'))
  THEN RAISE EXCEPTION 'R45 rollback: rules still referenced'; END IF;

  DELETE FROM public.inv_stock_posting_admission_policy WHERE policy_code='JOURNAL_LEDGER_STOCK_OUT_ONLY_ADJ';
  DELETE FROM public.inv_movement_class_rule WHERE note LIKE 'R45:%';

  SELECT pg_get_functiondef('public.inv_movement_resolve_line(text,text,text,text,text,text,text,text,numeric,text)'::regprocedure) INTO old_def;
  IF strpos(old_def,guard||anchor)=0 THEN RAISE EXCEPTION 'R45 rollback: resolver guard not found'; END IF;
  new_def := replace(old_def,guard||anchor,anchor);
  IF strpos(new_def,'-- R45:')<>0 THEN RAISE EXCEPTION 'R45 rollback: resolver still carries R45 text'; END IF;
  EXECUTE new_def;

  DELETE FROM supabase_migrations.schema_migrations WHERE version='20261211095115';
END
$r45rb$;
