-- Candidate only; production deployment requires owner authorization and tests.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $pin$
BEGIN
 IF md5(pg_get_functiondef('costing.fn_guard_stage05_exact_snapshot_write()'::regprocedure)) <> '85fa749bf86ff7f56c4849332f199908' THEN
   RAISE EXCEPTION 'Stage-05 guard drift; re-review required';
 END IF;
 IF (SELECT count(*) FROM costing_retention.purge_allowlist WHERE table_schema='costing' AND classification='SNAPSHOT_PURGEABLE' AND run_column='refresh_run_id' AND table_name IN ('costing_review_action_item_drilldown_snapshot','costing_review_top_action_item_snapshot','material_costing_action_drilldown_snapshot','material_costing_action_queue_snapshot','sku_costing_control_status_snapshot'))<>5 OR
    (SELECT count(*) FROM costing_retention.purge_allowlist WHERE table_schema='costing' AND classification='SUMMARY_KEEP' AND table_name IN ('costing_control_dashboard_snapshot','costing_control_integrity_audit_snapshot','costing_review_workbench_summary_snapshot'))<>3
 THEN RAISE EXCEPTION 'Stage-05 reviewed classifications drifted'; END IF;
 IF NOT EXISTS(SELECT 1 FROM costing_retention.retention_policy WHERE NOT purge_enabled AND pilot_run_id IS NULL)
 THEN RAISE EXCEPTION 'Retention must be paused'; END IF;
 IF EXISTS(SELECT 1 FROM costing.costing_refresh_run WHERE overall_status IN ('QUEUED','RUNNING')) THEN
   RAISE EXCEPTION 'Costing refresh active'; END IF;
END $pin$;
CREATE OR REPLACE FUNCTION costing.fn_guard_stage05_exact_snapshot_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'costing', 'public', 'pg_temp'
AS $function$
declare
  v_run_id bigint;
  v_valuation_date date;
  v_period_start date;
  v_validated text;
begin
  -- R4: only a matching transaction-scoped purge context may delete these five
  -- reviewed detail relations. Summary relations and every normal write retain
  -- the original Stage-05 writer-validation requirements.
  if tg_op='DELETE' and tg_table_schema='costing'
     and tg_table_name in (
       'costing_review_action_item_drilldown_snapshot',
       'costing_review_top_action_item_snapshot',
       'material_costing_action_drilldown_snapshot',
       'material_costing_action_queue_snapshot',
       'sku_costing_control_status_snapshot'
     ) then
    if costing_retention.is_authorized_purge_delete(old.refresh_run_id,tg_table_name) then
      return old;
    end if;
  end if;

  begin
    v_run_id := nullif(current_setting('costing.control_snapshot_refresh_run_id',true),'')::bigint;
    v_valuation_date := nullif(current_setting('costing.control_snapshot_valuation_date',true),'')::date;
    v_period_start := nullif(current_setting('costing.control_snapshot_period_start',true),'')::date;
    v_validated := nullif(current_setting('costing.control_snapshot_stage05_validated',true),'');
  exception when others then
    v_run_id := null;
    v_valuation_date := null;
    v_period_start := null;
    v_validated := null;
  end;

  if v_validated is distinct from '1'
     or v_run_id is null
     or v_valuation_date is null
     or v_period_start is null then
    raise exception 'Stage-05 exact snapshot write requires writer-validated refresh context';
  end if;

  if tg_op='DELETE' then
    if old.refresh_run_id is distinct from v_run_id
       or old.valuation_date is distinct from v_valuation_date
       or old.period_start is distinct from v_period_start then
      return null;
    end if;
    return old;
  end if;

  if new.refresh_run_id is distinct from v_run_id
     or new.valuation_date is distinct from v_valuation_date
     or new.period_start is distinct from v_period_start then
    raise exception 'Stage-05 exact snapshot row identity does not match writer-validated refresh context for run %',v_run_id;
  end if;

  if tg_op='UPDATE' and (
       old.refresh_run_id is distinct from new.refresh_run_id
    or old.valuation_date is distinct from new.valuation_date
    or old.period_start is distinct from new.period_start
  ) then
    raise exception 'Stage-05 exact-run identity is immutable';
  end if;

  return new;
end;
$function$;
COMMIT;
