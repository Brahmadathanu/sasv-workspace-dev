-- e-Aushadhi: a classical product on the regular shelf life needs no QC Register entry on the government portal.
--
-- Source: the portal's own manual for existing licence holders (Q.C. Register Management): the QC Register is mandatory for
-- proprietary products, and for classical products only when "Apply for access of shelf life" is chosen.
--
-- Effect: such a product can count as complete without a portal QC step, is no longer offered as ready for QC entry, and is
-- not asked for one next. The QC Register approval inside this app is still required. No table or row is changed.
--
-- The view is edited in place (four exact replacements on its current text) instead of repeating its 1,400 lines; the
-- migration stops if the view is not the one this was written against.

set local lock_timeout = '3s';

create function regulatory.eaushadhi_qc_portal_not_required_v1(p_product_id integer, p_classification text)
returns boolean
language sql
stable
security definer
set search_path to 'regulatory', 'pg_temp'
as $$
  select coalesce(regulatory.eaushadhi_class_code_v1(p_classification) = 'CLASSICAL', false)
     and not exists (select 1 from regulatory.product_dossier d
                      where d.product_id = p_product_id and d.portal_shelfmonth_route = 'Applyforaccessofshelflife')
$$;

revoke all on function regulatory.eaushadhi_qc_portal_not_required_v1(integer, text) from public, anon, authenticated;
grant execute on function regulatory.eaushadhi_qc_portal_not_required_v1(integer, text) to service_role;

do $$
declare
  d text;
  r record;
begin
  perform set_config('search_path', '', true);
  d := pg_get_viewdef('regulatory.v_eaushadhi_server_readiness_v1'::regclass, true);
  if md5(d) <> '140296a742596c274492d5d4d439b7bf' then
    raise exception 'READINESS_VIEW_CHANGED: it is not the definition this migration was written against';
  end if;
  for r in select * from (values
    ('AND z.cp_pv AND z.qc_pv AND',
     'AND z.cp_pv AND (z.qc_pv OR regulatory.eaushadhi_qc_portal_not_required_v1(z.product_id, z.classification)) AND'),
    ('AND q_ready = q_n AND NOT qc_pv AND',
     'AND q_ready = q_n AND NOT qc_pv AND NOT regulatory.eaushadhi_qc_portal_not_required_v1(product_id, classification) AND'),
    ('AND y2.q_unbound = 0 AND NOT y2.qc_pv',
     'AND y2.q_unbound = 0 AND NOT y2.qc_pv AND NOT regulatory.eaushadhi_qc_portal_not_required_v1(y2.product_id, y2.classification)'),
    ('WHEN qc_portal_status = ''NOT_STARTED''::text THEN ''ENTER_PORTAL_QC_REGISTER''::text',
     'WHEN regulatory.eaushadhi_qc_portal_not_required_v1(product_id, classification) THEN ''NONE''::text
                WHEN qc_portal_status = ''NOT_STARTED''::text THEN ''ENTER_PORTAL_QC_REGISTER''::text')
  ) as x(find, put)
  loop
    if (length(d) - length(replace(d, r.find, ''))) <> length(r.find) then
      raise exception 'READINESS_VIEW_CHANGED: expected exactly one "%"', r.find;
    end if;
    d := replace(d, r.find, r.put);
  end loop;
  execute 'create or replace view regulatory.v_eaushadhi_server_readiness_v1 as ' || d;
end
$$;
