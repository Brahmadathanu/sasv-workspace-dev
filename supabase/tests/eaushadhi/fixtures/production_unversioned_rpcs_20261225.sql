-- production_unversioned_rpcs_20261225.sql — TEST INFRASTRUCTURE ONLY (disposable databases; never production, never a migration).
-- Production holds three e-Aushadhi read functions whose creating migration versions are in the production ledger history but have NO file in this repository
-- (the known gap of historical ledger versions without repository files). They are not changed by the canonical-documents migration, and an applied migration
-- is never rewritten and no second active definition is introduced: the disposable databases get ONE verbatim copy from this fixture.
-- Source: read-only pg_get_functiondef on production project qhmoqtxpeasamtlxaoak, 2026-12-25. The md5 values below are asserted after loading, so a
-- transcription error, or a later production change, is detected instead of silently tested against.
--   public.rpc_eaushadhi_qc_protocol_options_v1        7b32f142e019ceb822443a6bb19520c7
--   public.rpc_eaushadhi_qc_preparation_read_v1        47b8faace4c463f1e0059edd7cc3a977
--   regulatory.eaushadhi_qc_preparation_read_v1        11c906347cc493ea5d79d772788a19ae
-- Reproducibility rule: if production changes one of them, re-capture here (new md5) in the same change that depends on it. A repository migration would be
-- required only to change the behaviour of one of these functions; capturing them as a migration now would duplicate applied history.
\set ON_ERROR_STOP on
set client_min_messages = warning;

CREATE OR REPLACE FUNCTION public.rpc_eaushadhi_qc_protocol_options_v1()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'regulatory', 'pg_temp'
AS $function$
begin
  perform public.rpc_eaushadhi_require_permission(false);
  return (
    select coalesce(
      jsonb_agg(jsonb_build_object('term_id',t.id,'code',t.code,'label',t.label)
        order by t.id), '[]'::jsonb)
    from regulatory.controlled_term t
    where t.domain_code='QC_PROTOCOL' and t.is_active=true
  );
end;
$function$;

CREATE OR REPLACE FUNCTION regulatory.eaushadhi_qc_preparation_read_v1(p_product_id integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'regulatory', 'extensions', 'pg_temp'
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object(
    'preparation_id',p.preparation_id,'product_id',p.product_id,'source_key',p.source_key,
    'draft_payload',p.draft_payload,'preparation_status',p.preparation_status,
    'row_version',p.row_version,'verified_at',p.verified_at,
    'review',regulatory.eaushadhi_qc_preparation_review_v1(p.draft_payload)
  ) order by p.created_at,p.preparation_id),'[]'::jsonb)
  from regulatory.eaushadhi_qc_preparation p where p.product_id=p_product_id
$function$;

CREATE OR REPLACE FUNCTION public.rpc_eaushadhi_qc_preparation_read_v1(p_product_id integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'regulatory', 'pg_temp'
AS $function$
declare v_actor uuid;
begin
  v_actor:=public.rpc_eaushadhi_require_permission(false);
  return regulatory.eaushadhi_qc_preparation_read_v1(p_product_id);
end $function$;

revoke all on function public.rpc_eaushadhi_qc_protocol_options_v1() from public, anon;
grant execute on function public.rpc_eaushadhi_qc_protocol_options_v1() to authenticated;
revoke all on function public.rpc_eaushadhi_qc_preparation_read_v1(integer) from public, anon;
grant execute on function public.rpc_eaushadhi_qc_preparation_read_v1(integer) to authenticated;

do $assert$
declare r record;
begin
  for r in select * from (values
    ('public.rpc_eaushadhi_qc_protocol_options_v1()', '7b32f142e019ceb822443a6bb19520c7'),
    ('public.rpc_eaushadhi_qc_preparation_read_v1(integer)', '47b8faace4c463f1e0059edd7cc3a977'),
    ('regulatory.eaushadhi_qc_preparation_read_v1(integer)', '11c906347cc493ea5d79d772788a19ae')) t(f, expected) loop
    if md5(pg_get_functiondef(r.f::regprocedure)) <> r.expected then
      raise exception 'production fixture transcription differs for %: %', r.f, md5(pg_get_functiondef(r.f::regprocedure)); end if;
  end loop;
end $assert$;
