-- PREPARED rollback for PREPARED_C2_inv_movement_canonical_contract.sql (additive objects only).
-- Safe order: views, functions, tables. Destroys only objects introduced by C2.
begin;
drop view if exists public.v_inv_movement_reconciliation, public.v_inv_snapshot_union,
  public.v_inv_consumption_rate_v2, public.v_inv_consumption_month_v2, public.v_inv_movement_month_coverage,
  public.v_inv_movement_normalisation_issues, public.v_inv_movement_unclassified, public.v_inv_movement_covered_day;
drop function if exists public.inv_reclassify_movements(date,date);
drop function if exists public.record_inv_movement_batch_failure(text,date,text,text,text,text);
drop function if exists public.ingest_inv_movement_day(text,date,text,jsonb,jsonb,boolean);
drop function if exists public.inv_movement_resolve_line(text,text,text,text,text,text,text,numeric,text);
drop function if exists public.inv_classify_movement_line(text,text,text,text,text,text,text,text);
drop table if exists public.inv_movement_line, public.inv_movement_extract_batch,
  public.inv_movement_class_rule, public.inv_tally_uom_alias;
commit;
