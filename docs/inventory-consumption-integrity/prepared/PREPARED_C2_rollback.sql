-- PREPARED rollback for C2 v2 + C4 v2 (additive objects only; no legacy data touched).
begin;
drop view if exists public.v_inv_rm_pm_issue_parity, public.v_inv_movement_queue, public.v_inv_movement_job_diagnostics,
  public.v_inv_movement_etl_health, public.v_inv_movement_reconciliation, public.v_inv_snapshot_union,
  public.v_inv_consumption_rate_v2, public.v_inv_consumption_month_v2, public.v_inv_movement_unmapped_summary,
  public.v_inv_movement_normalisation_issues, public.v_inv_movement_unclassified, public.v_inv_movement_month_coverage,
  public.v_inv_movement_covered_day;
drop function if exists public.inv_movement_missing_days(text), public.enqueue_inv_movement_range(text,date,date,text,int,int,int,boolean,boolean),
  public.enqueue_inv_census(text,date[],text,boolean), public.enqueue_inv_company_probe(text,text,timestamptz), public.inv_company_probe_ok(text),
  public.inv_reclassify_movements(date,date), public.record_inv_movement_receipt(jsonb),
  public.record_inv_movement_batch_failure(text,date,text,text,text,text), public.ingest_inv_movement_day(text,date,text,jsonb,jsonb,boolean),
  public.inv_movement_evidence_only_class(text), public.inv_movement_resolve_line(text,text,text,text,text,text,text,text,numeric,text),
  public.inv_classify_movement_line(text,text,text,text,text,text,text,text,text), public.inv_movement_fy(date), public.inv_company_fy_bounds(text);
drop table if exists public.inv_movement_unmapped_evidence, public.inv_movement_line, public.inv_movement_receipt,
  public.inv_movement_extract_batch, public.inv_movement_class_rule, public.inv_item_tally_uom_map,
  public.inv_tally_uom_alias, public.inv_movement_company;
commit;
