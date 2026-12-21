-- EA-SERVER-CLOSURE (2026-12-21): supporting-document identity for the existing canonical product read.
-- Authority: docs/eaushadhi/SUPPORT_DOCUMENT_READ_SERVER_CLOSURE_PACKAGE_20261221.md (single canonical source of truth).
-- Candidate migration, NOT applied to production.
--
-- The ONLY change: public.rpc_eaushadhi_product_readiness_v1(integer) is replaced in place (same name, signature, owner,
-- LANGUAGE/volatility, SECURITY DEFINER, search_path and ACL; permission check first; same 22023 / P0002 / 42501 behaviour)
-- and its response gains exactly one nested object: attachment_status.supporting_document_detail. Every pre-existing
-- key and value is produced by the unchanged regulatory.eaushadhi_readiness_json_v1 and is not touched. There is no new
-- function, view, table, status, cache, index, grant, storage call or write; no overload; no second read path.
--
-- Canonical sources only: regulatory.product_document (unique current SUPPORTING_DOCUMENT mapping), regulatory.document_asset,
-- regulatory.audit_event (registration and trusted-verification events) and regulatory.eaushadhi_support_doc_state_v1 (through
-- the unchanged readiness view). The current STATE stays attachment_status.shelf_life_support_document; this object carries
-- identity and provenance only, and fails closed (available=false) rather than contradict that state.
--
-- Detail contract (all keys always present):
--   applies            true (Proprietary) | false (Classical) | null (classification unknown)
--   available          false => document actions must be disabled; current=null, history=[]
--   unavailable_reason null | SCOPE_UNCONFIRMED | CLASSIFICATION_UNCONFIRMED | CURRENT_MAPPING_CONFLICT | ASSET_UNAVAILABLE | INTEGRITY_UNAVAILABLE
--   current            null | {asset_id, original_file_name, file_size_bytes, claimed_sha256, registered_at, registered_by_user_id,
--                              verified_at, verified_by_user_id, verified_sha256, verified_size_bytes}
--   history            [] | up to 20 {asset_id, original_file_name, registered_at, superseded_at, last_state}; HISTORICAL, nullable,
--                      never usable for readiness, verification or replacement.
-- registered_* come only from the latest REGISTER_SUPPORTING_DOCUMENT audit event of this product and asset; verified_* only
-- from the exact SUPPORT_DOC_BYTES_VERIFIED event that matches the stored metadata (digest, size, object id and version) while the
-- canonical state is VERIFIED. Absent evidence yields null, never an invented value. No path, bucket, URL, object id/version,
-- idempotency key, reason or raw metadata is returned.
create or replace function public.rpc_eaushadhi_product_readiness_v1(p_product_id integer) returns jsonb
language plpgsql stable security definer set search_path to 'public','regulatory','extensions','pg_temp' as $f$
declare v jsonb;
begin
  perform public.rpc_eaushadhi_require_permission(false);
  if p_product_id is null or p_product_id <= 0 then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: p_product_id must be a positive integer';
  end if;
  -- one statement = one snapshot for readiness and document identity
  with
  r as materialized (
    select r0.product_id, r0.in_dossier_scope, r0.support_present, r0.support_state,
           regulatory.eaushadhi_readiness_json_v1(r0) as j,
           -- more than one readiness row for the product means the licensed classification is ambiguous: applicability stays unknown (fail closed)
           case when count(*) over () > 1 then null else
             case lower(btrim(coalesce(r0.classification, ''))) when 'proprietary' then true when 'classical' then false end end as applies
      from regulatory.v_eaushadhi_server_readiness_v1 r0
     where r0.product_id = p_product_id),
  -- document actions exist only for an in-scope (registration-eligible) Proprietary product
  maps as materialized (
    select pd.document_asset_id as asset_id, pd.is_current
      from r join regulatory.product_document pd on pd.product_id = r.product_id and pd.document_purpose = 'SUPPORTING_DOCUMENT'
     where r.in_dossier_scope and r.applies is true),
  cur as materialized (
    select m.asset_id, a.id as aid, a.original_file_name, a.file_size_bytes, a.content_sha256, a.metadata_json,
           regulatory.eaushadhi_support_doc_state_v1(m.asset_id) as live_state
      from maps m left join regulatory.document_asset a on a.id = m.asset_id
     where m.is_current),
  reg as materialized (
    select e.id, e.occurred_at, e.actor_user_id, e.new_data->>'document_asset_id' as asset_txt, e.new_data->>'replaced_asset_id' as replaced_txt
      from r join regulatory.audit_event e
        on e.entity_schema = 'public' and e.entity_table = 'eaushadhi_supporting_document' and e.entity_key = r.product_id::text
     where r.in_dossier_scope and r.applies is true and e.new_data->>'event' = 'REGISTER_SUPPORTING_DOCUMENT'),
  hist_all as (
    select m.asset_id, a.original_file_name, lr.occurred_at as registered_at,
           (select min(x.occurred_at) from reg x
             where lr.id is not null and x.replaced_txt = m.asset_id::text and (x.occurred_at, x.id) > (lr.occurred_at, lr.id)) as superseded_at
      from maps m
      join regulatory.document_asset a on a.id = m.asset_id
      left join lateral (select g.id, g.occurred_at from reg g where g.asset_txt = m.asset_id::text
                          order by g.occurred_at desc, g.id desc limit 1) lr on true
     where not m.is_current),
  hist as materialized (
    select * from hist_all order by superseded_at desc nulls last, registered_at desc nulls last, asset_id desc limit 20),
  ver as materialized (
    select e.id, e.occurred_at, e.actor_user_id, e.entity_key, e.new_data
      from regulatory.audit_event e
     where e.entity_schema = 'public' and e.entity_table = 'eaushadhi_supporting_document'
       and e.entity_key = any (array(select asset_id::text from hist union all select asset_id::text from cur))
       and e.new_data->>'event' in ('SUPPORT_DOC_BYTES_VERIFIED', 'SUPPORT_DOC_BYTES_MISMATCH')
       and e.new_data->>'asset_id' = e.entity_key and e.new_data->>'product_id' = p_product_id::text),
  rs as (
    select r.*,
      case
        when not r.in_dossier_scope then 'SCOPE_UNCONFIRMED'
        when r.applies is null then 'CLASSIFICATION_UNCONFIRMED'
        when r.applies is false then null
        when (select count(*) from cur) > 1 then 'CURRENT_MAPPING_CONFLICT'
        when exists (select 1 from cur where aid is null) then 'ASSET_UNAVAILABLE'
        when (select count(*) from cur) = 0 and r.support_present then 'CURRENT_MAPPING_CONFLICT'
        when (select count(*) from cur) = 1 and not r.support_present then 'CURRENT_MAPPING_CONFLICT'
        when exists (select 1 from cur c where c.live_state is distinct from r.support_state
                       or (c.content_sha256 is not null and c.content_sha256 !~* '^[0-9a-f]{64}$')
                       or c.file_size_bytes < 0 or jsonb_typeof(c.metadata_json) is distinct from 'object') then 'INTEGRITY_UNAVAILABLE'
      end as reason
      from r)
  select jsonb_set(rs.j, '{attachment_status,supporting_document_detail}', jsonb_build_object(
           'applies', rs.applies,
           'available', rs.reason is null,
           'unavailable_reason', rs.reason,
           'current', case when rs.reason is null and rs.applies is true then
             (select jsonb_build_object(
                'asset_id', c.aid, 'original_file_name', c.original_file_name, 'file_size_bytes', c.file_size_bytes,
                'claimed_sha256', c.content_sha256,
                'registered_at', lr.occurred_at, 'registered_by_user_id', lr.actor_user_id,
                'verified_at', vv.occurred_at, 'verified_by_user_id', vv.actor_user_id,
                'verified_sha256', case when vv.id is not null then c.content_sha256 end,
                'verified_size_bytes', case when vv.id is not null then c.file_size_bytes end)
                from cur c
                left join lateral (select g.occurred_at, g.actor_user_id from reg g where g.asset_txt = c.aid::text
                                    order by g.occurred_at desc, g.id desc limit 1) lr on true
                left join lateral (select e.id, e.occurred_at, e.actor_user_id from ver e
                                    where rs.support_state = 'VERIFIED' and e.entity_key = c.aid::text
                                      and e.new_data->>'event' = 'SUPPORT_DOC_BYTES_VERIFIED'
                                      and c.metadata_json->>'bytes_checked_at' is not null
                                      and c.metadata_json->>'verified_sha256' = c.content_sha256
                                      and e.new_data->>'computed_sha256' = c.content_sha256
                                      and c.metadata_json->>'verified_size_bytes' = c.file_size_bytes::text
                                      and e.new_data->>'size_bytes' = c.file_size_bytes::text
                                      and e.new_data->>'object_id' = c.metadata_json->>'verified_object_id'
                                      and e.new_data->>'object_version' = c.metadata_json->>'verified_object_version'
                                    order by e.occurred_at desc, e.id desc limit 1) vv on true
                limit 1) end,
           'history', case when rs.reason is null and rs.applies is true then
             coalesce((select jsonb_agg(jsonb_build_object(
                  'asset_id', h.asset_id, 'original_file_name', h.original_file_name,
                  'registered_at', h.registered_at, 'superseded_at', h.superseded_at,
                  'last_state', coalesce(
                     (select case e.new_data->>'event' when 'SUPPORT_DOC_BYTES_VERIFIED' then 'VERIFIED' when 'SUPPORT_DOC_BYTES_MISMATCH' then 'BYTES_MISMATCH' end
                        from ver e where e.entity_key = h.asset_id::text order by e.occurred_at desc, e.id desc limit 1),
                     case when h.registered_at is not null then 'REGISTERED_UNVERIFIED' end))
                  order by h.superseded_at desc nulls last, h.registered_at desc nulls last, h.asset_id desc) from hist h), '[]'::jsonb)
             else '[]'::jsonb end))
         || jsonb_build_object('as_of', now())
    into v from rs;
  if v is null then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND: product is not part of the licensed product population';
  end if;
  return v;
end
$f$;

-- re-assert the deployed ACL (CREATE OR REPLACE already keeps it): authenticated only, never anon / PUBLIC
revoke all on function public.rpc_eaushadhi_product_readiness_v1(integer) from public, anon;
grant execute on function public.rpc_eaushadhi_product_readiness_v1(integer) to authenticated;
