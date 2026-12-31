-- The product status also says why the signed-in person cannot reopen it.
-- Read-only. The reopen rule itself (eaushadhi_reopen_authorize_v1) is unchanged.
create or replace function public.rpc_eaushadhi_portal_status_v1(p_product_id integer)
returns jsonb language plpgsql stable security definer set search_path to 'public', 'regulatory', 'pg_temp'
as $f$
begin
  perform public.rpc_eaushadhi_require_permission(false);
  return (select jsonb_build_object('product_id', p_product_id, 'entry_status', coalesce(w.entry_status, 'NOT_STARTED'), 'row_version', w.row_version,
            'submitted_at', w.submitted_at, 'update_required_at', w.portal_update_required_at,
            'closed', regulatory.eaushadhi_portal_closed_v1(w.entry_status, w.portal_update_required_at),
            'reopen_block', case
              when not coalesce(regulatory.eaushadhi_has_role_v1(auth.uid(), 'APPROVER'), false) then 'APPROVER_ROLE_REQUIRED'
              when w.verified_by = auth.uid() then 'REOPEN_SAME_PERSON' end)
          from (select p_product_id as id) x left join regulatory.eaushadhi_product_workflow w on w.product_id = x.id);
end $f$;
