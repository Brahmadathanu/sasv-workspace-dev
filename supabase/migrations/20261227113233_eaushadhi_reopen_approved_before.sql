-- Applied to production 27 December 2026 with the owner's approval. A read only change: also report what was approved at the moment of reopening.
create or replace function public.rpc_eaushadhi_product_changes_v1(p_product_id integer)
returns jsonb language plpgsql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare o regulatory.eaushadhi_product_reopen%rowtype; s jsonb;
begin
  perform public.rpc_eaushadhi_require_permission(false);
  select * into o from regulatory.eaushadhi_product_reopen where product_id = p_product_id and closed_at is null;
  if not found then return jsonb_build_object('open', false); end if;
  s := o.snapshot;
  return jsonb_build_object('open', true, 'opened_at', o.opened_at,
    'changed', regulatory.eaushadhi_product_changes_v1(s, regulatory.eaushadhi_product_snapshot_v1(p_product_id)),
    'approved_before', jsonb_build_object(
      'qc', coalesce((select bool_and(x->>'preparation_status' = 'VERIFIED') from jsonb_array_elements(s->'studies') x), false)));
end $f$;

notify pgrst, 'reload schema';
