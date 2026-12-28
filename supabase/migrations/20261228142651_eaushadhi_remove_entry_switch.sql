do $mig$
declare r record; d text; n text;
begin
  for r in select p.oid, p.proname from pg_proc p where p.prosrc like '%eaushadhi_portal_entry_require_v1(v_run.product_id)%' loop
    d := pg_get_functiondef(r.oid);
    n := replace(d, '  perform regulatory.eaushadhi_portal_entry_require_v1(v_run.product_id);' || chr(10), '');
    if n = d then raise exception 'no change in %', r.proname; end if; execute n;
  end loop;
  for r in select p.oid, p.proname from pg_proc p where p.proname like 'rpc_eaushadhi_formulation_revision_%' and p.prosrc like '%eaushadhi_portal_entry_gate%' loop
    d := pg_get_functiondef(r.oid);
    n := regexp_replace(d, '  update regulatory\.eaushadhi_portal_entry_gate g[^;]*;\r?\n', '');
    if n = d or n like '%entry_gate%' then raise exception 'no clean change in %', r.proname; end if; execute n;
  end loop;
  d := pg_get_viewdef('regulatory.v_eaushadhi_server_readiness_v1'::regclass);
  n := regexp_replace(d, 'gate AS \(\s*SELECT eaushadhi_portal_entry_gate\.product_id,\s*eaushadhi_portal_entry_gate\.enabled\s*FROM regulatory\.eaushadhi_portal_entry_gate\s*\)',
     'gate AS (' || chr(10) || ' SELECT eaushadhi_product_workflow.product_id,' || chr(10) || ' (eaushadhi_product_workflow.review_status = ''VERIFIED''::text) AS enabled' || chr(10) || ' FROM regulatory.eaushadhi_product_workflow' || chr(10) || ' )');
  if n = d then raise exception 'view not changed'; end if;
  execute 'create or replace view regulatory.v_eaushadhi_server_readiness_v1 as ' || n;

  drop function regulatory.eaushadhi_portal_entry_require_v1(integer);
  drop function regulatory.eaushadhi_portal_entry_enabled_v1(integer);
  drop function public.rpc_eaushadhi_portal_entry_gate_get_v1(integer);
  drop function public.rpc_eaushadhi_portal_entry_gate_set_v1(integer, boolean, text);
  drop table regulatory.eaushadhi_portal_entry_gate;
end $mig$;
