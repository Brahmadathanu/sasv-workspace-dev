-- A "q.s." ingredient goes to the e-Aushadhi portal as unit QS with quantity 0.
-- Record of a change applied to the database on 2 January 2027.
-- Patches the two live functions in place; grants and owner are kept. Stops if the live text is not as expected.

do $migration$
declare
  v_def text;
  v_old text;
  v_new text;
begin
  -- 1. A q.s. recipe line with a part and a unit goes to review like any other line (before this it stayed Pending).
  v_def := pg_get_functiondef('regulatory.eaushadhi_recipe_sync_v1(integer,uuid)'::regprocedure);
  v_old := 'when v_part is not null and v_unit is not null and not r.is_qs then ''IN_REVIEW''';
  v_new := 'when v_part is not null and v_unit is not null then ''IN_REVIEW''';
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 2 then
    raise exception 'eaushadhi_recipe_sync_v1 is not as expected';
  end if;
  execute replace(v_def, v_old, v_new);

  -- 2. The value used for portal entry is 0 when the line is q.s. and its portal unit is QS (option 11).
  v_def := pg_get_functiondef('public.rpc_eaushadhi_worker_payload_get_legacy_v1(integer,bigint)'::regprocedure);
  v_old := '''quantity_value'', scl.raw_quantity_value,';
  v_new := '''quantity_value'', case when scl.raw_quantity_value is null and meas_opt.external_id = ''11'''
        || ' and lower(btrim(coalesce(scl.raw_quantity_text, ''''))) in (''q.s.'', ''q.s'', ''qs'')'
        || ' then 0 else scl.raw_quantity_value end,';
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'rpc_eaushadhi_worker_payload_get_legacy_v1 is not as expected';
  end if;
  execute replace(v_def, v_old, v_new);
end
$migration$;
