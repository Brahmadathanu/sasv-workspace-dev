-- e-Aushadhi Documents rail tab: one read-only list of every licensed product with the standing of its two portal files.
-- Reads only. No table, data, policy or storage change. The mapping product -> file is regulatory.product_document, so a file
-- shared by several classical products will appear here without any change to this function.

create or replace function public.rpc_eaushadhi_document_register_v1()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'regulatory', 'pg_temp'
as $function$
declare v_items jsonb;
begin
  perform public.rpc_eaushadhi_require_permission(false);

  with products as (
    select l.product_id,
           min(l.product_name) as product_name,
           min(l.category_name) as system_name,
           case when count(distinct lower(btrim(coalesce(l.subcategory_name, '')))) > 1 then null
                else regulatory.eaushadhi_class_code_v1(min(l.subcategory_name)) end as class_code,
           min(l.group_name) as group_name
      from regulatory.licensed_product_scope l
     group by l.product_id
  ), approved as (
    select d.product_id, a.original_file_name,
           case when r.integrity_status = 'VERIFIED_BYTES' then 'VERIFIED_BYTES'
                when r.integrity_status = 'BYTES_MISMATCH' then 'BYTES_MISMATCH'
                else 'REGISTERED_UNVERIFIED' end as state
      from regulatory.product_document d
      join regulatory.document_asset a on a.id = d.document_asset_id and a.is_active
      left join regulatory.eaushadhi_qc_report_reservation r on r.document_asset_id = a.id
     where d.document_purpose = 'APPROVED_PRODUCT_COPY' and d.is_current
  ), report as (
    select distinct on (h.product_id) h.product_id,
           case when r.integrity_status = 'VERIFIED_BYTES' then 'VERIFIED_BYTES'
                when r.integrity_status = 'BYTES_MISMATCH' then 'BYTES_MISMATCH'
                else 'REGISTERED_UNVERIFIED' end as state
      from regulatory.eaushadhi_qc_entry_head h
      join regulatory.eaushadhi_qc_report_reservation r
        on r.preparation_id = h.preparation_id and r.document_kind = 'STABILITY_REPORT' and r.status = 'REGISTERED'
     order by h.product_id, r.version_no desc
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'product_id', p.product_id,
           'product_name', p.product_name,
           'system', p.system_name,
           'product_class', p.class_code,
           'group_name', p.group_name,
           'approved_state', coalesce(a.state, 'MISSING'),
           'approved_file_name', a.original_file_name,
           'report_state', case when p.class_code = 'CLASSICAL' then 'NOT_REQUIRED' else coalesce(s.state, 'MISSING') end
         ) order by p.product_id), '[]'::jsonb)
    into v_items
    from products p
    left join approved a on a.product_id = p.product_id
    left join report s on s.product_id = p.product_id;

  return jsonb_build_object('as_of', now(), 'items', v_items);
end
$function$;

revoke all on function public.rpc_eaushadhi_document_register_v1() from public, anon;
grant execute on function public.rpc_eaushadhi_document_register_v1() to authenticated, service_role;
