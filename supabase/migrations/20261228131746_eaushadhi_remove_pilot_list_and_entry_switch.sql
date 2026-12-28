drop trigger eaushadhi_portal_pilot_details on regulatory.eaushadhi_worker_run;
drop trigger eaushadhi_portal_pilot_composition on regulatory.eaushadhi_composition_run;
drop trigger eaushadhi_portal_pilot_qc on regulatory.eaushadhi_qc_prep_run;
drop function regulatory.eaushadhi_portal_pilot_guard_v1();
drop table regulatory.eaushadhi_portal_pilot;

do $mig$
declare d text; gate constant text := '  perform regulatory.eaushadhi_portal_entry_require_v1(p_product_id);';
begin
  d := pg_get_functiondef('regulatory.eaushadhi_portal_save_authorize_v1'::regproc);
  if position(gate in d) = 0 then raise exception 'switch check not found'; end if;
  execute replace(d, gate || chr(10), '');
end $mig$;
