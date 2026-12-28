do $patch$
declare
  v_def text := pg_get_functiondef('public.rpc_eaushadhi_link_same_name_v1(bigint,bigint,boolean)'::regprocedure);
  v_old constant text := 't.line_id, p_ingredient_identity_id, t.row_version,';
begin
  if position(v_old in v_def) = 0 then raise exception 'function text differs; nothing changed'; end if;
  execute replace(v_def, v_old, 't.line_id, t.row_version, p_ingredient_identity_id,');
end;
$patch$;
