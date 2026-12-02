-- Restore exact pre-candidate writer guard, after stopping retention.
BEGIN;
SET LOCAL lock_timeout='5s';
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
