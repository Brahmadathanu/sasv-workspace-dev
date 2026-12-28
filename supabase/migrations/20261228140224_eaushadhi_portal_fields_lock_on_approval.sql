do $mig$
declare d text; anchor constant text := '  if regulatory.eaushadhi_portal_closed_v1(';
begin
  d := pg_get_functiondef('public.rpc_eaushadhi_product_dossier_portal_fields_save'::regproc);
  if position(anchor in d) = 0 then raise exception 'anchor not found'; end if;
  execute replace(d, anchor,
    '  if exists (select 1 from regulatory.eaushadhi_product_review pr where pr.product_id = p_product_id and pr.review_status = ''VERIFIED'') then' || chr(10) ||
    '    raise exception using errcode = ''55000'', message = ''APPROVED_RECORD_LOCKED'', hint = ''Product Details is approved. Reopen it before changing the portal entry fields.'';' || chr(10) ||
    '  end if;' || chr(10) || chr(10) || anchor);
end $mig$;
