do $patch$
declare
  v_def text := pg_get_functiondef('public.rpc_eaushadhi_portal_entry_gate_set_v1(integer,boolean,text)'::regprocedure);
  v_anchor constant text := '  if not p_enabled and exists (';
  v_guard constant text := $g$  if p_enabled and not exists (select 1 from regulatory.eaushadhi_product_workflow where product_id = p_product_id and review_status = 'VERIFIED') then
    raise exception using errcode='55000', message='GATE_PRODUCT_NOT_VERIFIED', hint='Portal entry can be turned on only after the product is verified.'; end if;
$g$;
begin
  if position(v_anchor in v_def) = 0 then raise exception 'function text differs; nothing changed'; end if;
  execute replace(v_def, v_anchor, v_guard || v_anchor);
end;
$patch$;
