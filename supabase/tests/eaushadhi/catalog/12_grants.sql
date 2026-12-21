-- 12_grants.sql — production table / view privilege profile, from read-only inspection of pg_class.relacl on 2026-12-20.
-- (PG17 adds the MAINTAIN privilege; it is only granted where the server supports it, i.e. on the PG17 acceptance run.)
do $g$
declare r record; v17 boolean := current_setting('server_version_num')::int >= 170000;
begin
  for r in select c.oid::regclass as rel from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'regulatory' and c.relkind in ('r','v','p') loop
    execute format('revoke all on %s from public, anon, authenticated, service_role', r.rel);
    execute format('grant select, insert, update, delete on %s to service_role', r.rel);
  end loop;
  -- no grant at all (owner only) on the QC report / preparation tables; the audit log is service_role read-only
  revoke all on regulatory.eaushadhi_qc_preparation, regulatory.eaushadhi_qc_report_event, regulatory.eaushadhi_qc_report_reservation from service_role;
  revoke insert, update, delete on regulatory.audit_event from service_role;
  revoke all on public.products, public.user_permissions_canonical, public.v_product_details from public, anon, authenticated, service_role;
  grant select on public.products to authenticated;
  grant select, insert, update, delete on public.user_permissions_canonical to authenticated;
  grant select on public.v_product_details to authenticated;
  grant all on public.products, public.user_permissions_canonical, public.v_product_details to service_role;
  if v17 then grant maintain on public.v_product_details to anon, authenticated; end if;
end $g$;

-- production function EXECUTE profile (pg_proc.proacl): every regulatory function is service_role-only except three pure helpers that
-- additionally carry PUBLIC; the live public.rpc_eaushadhi_require_permission is authenticated + service_role (never anon / PUBLIC).
revoke all on all functions in schema regulatory from public, anon, authenticated;
grant execute on all functions in schema regulatory to service_role;
do $f$
declare p text;
begin
  foreach p in array array['regulatory.eaushadhi_diseases_ascii_v1(text)','regulatory.eaushadhi_diseases_conditions_from_master(integer)','regulatory.eaushadhi_document_filename_slug(text)'] loop
    if to_regprocedure(p) is not null then execute format('grant execute on function %s to public', p); end if;
  end loop;
end $f$;
revoke all on function public.rpc_eaushadhi_require_permission(boolean) from public, anon;
grant execute on function public.rpc_eaushadhi_require_permission(boolean) to authenticated, service_role;

-- the two public stand-in tables carry RLS (enabled, not forced) in production; their client policies are out of scope for these tests
alter table public.products enable row level security;
alter table public.user_permissions_canonical enable row level security;
grant usage on schema storage to anon, authenticated, service_role;
