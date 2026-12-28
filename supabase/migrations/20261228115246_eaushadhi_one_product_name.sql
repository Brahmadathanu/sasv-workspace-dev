do $mig$
declare
  r record; v_def text; v_new text;
begin
  if exists (
    select 1 from regulatory.product_dossier d
    left join public.products p on p.id = d.product_id
    where nullif(btrim(d.portal_product_name), '') is not null
      and btrim(d.portal_product_name) is distinct from btrim(p.item)
  ) then
    raise exception 'A stored portal name differs from the product name; review before removing the column';
  end if;
  for r in
    select * from (values
      ('public.rpc_eaushadhi_worker_payload_get_legacy_v1(integer,bigint)', 'd.portal_product_name', 'vpd.product_name'),
      ('public.rpc_eaushadhi_worklist_v1()', 'coalesce(nullif(btrim(pd.portal_product_name),''''), p.item)', 'p.item'),
      ('regulatory.eaushadhi_document_name_v1(text,integer,integer,integer)', 'coalesce(nullif(btrim(d.portal_product_name), ''''), p.item)', 'p.item')
    ) as t(fn, old_text, new_text)
  loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    if (length(v_def) - length(replace(v_def, r.old_text, ''))) / length(r.old_text) <> 1 then
      raise exception 'Expected exactly one occurrence in %', r.fn;
    end if;
    execute replace(v_def, r.old_text, r.new_text);
  end loop;
  v_def := pg_get_viewdef('regulatory.v_eaushadhi_server_readiness_v1'::regclass, true);
  if (length(v_def) - length(replace(v_def, 'd.portal_product_name,', ''))) / length('d.portal_product_name,') <> 1 then
    raise exception 'Expected exactly one column use in the readiness view';
  end if;
  v_new := replace(v_def, 'd.portal_product_name,', 'p.item::text AS portal_product_name,');
  execute 'create or replace view regulatory.v_eaushadhi_server_readiness_v1 as ' || v_new;
  alter table regulatory.product_dossier drop column portal_product_name;
end
$mig$;
