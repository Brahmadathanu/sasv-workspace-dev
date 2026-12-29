-- Undo 20261229133933_eaushadhi_classical_qc_not_required: take the four additions out of the view, then drop the function.
do $$
declare
  d text;
begin
  perform set_config('search_path', '', true);
  d := pg_get_viewdef('regulatory.v_eaushadhi_server_readiness_v1'::regclass, true);
  d := regexp_replace(d, '\(z\.qc_pv OR regulatory\.eaushadhi_qc_portal_not_required_v1\(z\.product_id, z\.classification\)\)', 'z.qc_pv', 'g');
  d := regexp_replace(d, '\s+AND NOT regulatory\.eaushadhi_qc_portal_not_required_v1\((y2\.)?product_id, (y2\.)?classification\)', '', 'g');
  d := regexp_replace(d, 'WHEN regulatory\.eaushadhi_qc_portal_not_required_v1\(product_id, classification\) THEN ''NONE''::text\s+', '', 'g');
  if d like '%eaushadhi_qc_portal_not_required_v1%' then
    raise exception 'ROLLBACK_INCOMPLETE: a use of the function is still in the view';
  end if;
  execute 'create or replace view regulatory.v_eaushadhi_server_readiness_v1 as ' || d;
end
$$;
drop function regulatory.eaushadhi_qc_portal_not_required_v1(integer, text);
