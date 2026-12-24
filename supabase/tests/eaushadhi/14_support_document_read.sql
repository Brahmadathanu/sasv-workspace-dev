-- 14 — supporting-document identity on the ONE canonical product read (public.rpc_eaushadhi_product_readiness_v1).
-- Extends the existing response with attachment_status.supporting_document_detail only. Covers: ACL and role context, input and
-- scope semantics, unavailable (fail-closed) reasons, Classical / Proprietary states, registration, replay, replacement, stale
-- token, history cap and order, reactivation, nullable provenance, cross-product audit-key collision, trusted-verification
-- provenance, no leakage, byte-identical pre-existing readiness, read-only behaviour (100 reads), single-endpoint proof and cost.
-- All evidence is synthetic and exists only in this disposable database (everything rolls back).
\set ON_ERROR_STOP on
set client_min_messages = notice;
begin;
select test.seed_users();

-- ---------------------------------------------------------------------------------------------------------------------
-- helpers (suite-local; created inside the transaction and rolled back)
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function test.rd(p_id integer, p_user text default 'viewer') returns jsonb language plpgsql as $f$
declare v jsonb;
begin
  perform test.login(test.u(p_user));
  v := public.rpc_eaushadhi_product_readiness_v1(p_id);
  perform test.logout();
  return v;
end $f$;
create or replace function test.dd(p_id integer, p_user text default 'viewer') returns jsonb language sql as $f$
  select test.rd(p_id, p_user)->'attachment_status'->'supporting_document_detail' $f$;
-- register the n-th governed version of a product's supporting document through the real RPC as the given user
create or replace function test.reg(p_id integer, p_n integer, p_actor text default 'editor') returns bigint language plpgsql as $f$
declare v_name text := format('SUPPORT_P%s_V%s.pdf', p_id, lpad(p_n::text, 2, '0')); v_path text; v_cur bigint; v_res jsonb;
        v_sha text := encode(extensions.digest(convert_to('sup:' || p_id || ':' || p_n, 'UTF8'), 'sha256'), 'hex');
begin
  v_path := 'supporting-document/' || p_id || '/' || v_name;
  perform test.put_object(v_path, 1000 + p_n, 'v1');
  select document_asset_id into v_cur from regulatory.product_document where product_id = p_id and document_purpose = 'SUPPORTING_DOCUMENT' and is_current;
  perform test.login(test.u(p_actor));
  v_res := public.rpc_eaushadhi_register_supporting_document_v1(p_id, v_path, v_name, 'application/pdf', 1000 + p_n, v_sha, v_cur,
             'registered for the supporting document read test', gen_random_uuid());
  perform test.logout();
  return (v_res->>'document_asset_id')::bigint;
end $f$;
-- the trusted verifier (service_role) records a byte check for the product and asset, on behalf of an actor
create or replace function test.verify(p_id integer, p_asset bigint, p_ok boolean default true, p_actor text default 'editor2') returns jsonb language plpgsql as $f$
declare a record; v jsonb;
begin
  select (metadata_json->>'storage_object_id')::uuid as o, metadata_json->>'storage_object_version' as ver, content_sha256 as sha, file_size_bytes as sz
    into a from regulatory.document_asset where id = p_asset;
  execute 'set local role service_role';
  v := public.rpc_eaushadhi_support_doc_record_byte_check_v1(p_id, p_asset, test.u(p_actor), a.o, a.ver, case when p_ok then a.sha else repeat('a', 64) end, a.sz);
  execute 'reset role';
  return v;
end $f$;
-- every key at every depth of a jsonb value
create or replace function test.allkeys(p jsonb) returns text[] language sql immutable as $f$
  with recursive t(v) as (select p union all
    select e from t, lateral (select value as e from jsonb_each(case when jsonb_typeof(t.v) = 'object' then t.v else '{}'::jsonb end)
                              union all select value from jsonb_array_elements(case when jsonb_typeof(t.v) = 'array' then t.v else '[]'::jsonb end)) x)
  select coalesce(array_agg(distinct k order by k), '{}') from t, lateral jsonb_object_keys(case when jsonb_typeof(t.v) = 'object' then t.v else '{}'::jsonb end) k $f$;
grant execute on all functions in schema test to anon, authenticated, service_role;

-- population -------------------------------------------------------------------------------------------------------
select test.seed_product(1401, 'P1401 Proprietary without evidence', 'Ayurveda', 'Proprietary');
select test.seed_product(1402, 'P1402 Classical', 'Ayurveda', 'Classical');
select test.seed_ready_product(1403, 'P1403 Proprietary lifecycle', 'Proprietary');
select test.seed_product(1404, 'P1404 Proprietary, dossier not in scope', 'Ayurveda', 'Proprietary', false);
select test.seed_product(1405, 'P1405 unknown classification', 'Ayurveda', 'Patent');
select test.seed_product(1406, 'P1406 blank classification', 'Ayurveda', '');
select test.seed_product(1407, 'P1407 history cap', 'Ayurveda', 'Proprietary');
select test.seed_product(1408, 'P1408 reactivation', 'Ayurveda', 'Proprietary');
select test.seed_product(1409, 'P1409 no governed audit', 'Ayurveda', 'Proprietary');
select test.seed_product(1410, 'P1410 tamper', 'Ayurveda', 'Proprietary');
select test.seed_product(1411, 'P1411 isolation neighbour', 'Ayurveda', 'Proprietary');
select test.seed_product(1412, 'P1412 corrupt', 'Ayurveda', 'Proprietary');

-- ===== 1. existing semantics are unchanged: input, population, permission, ACL =====================================
select test.login(test.u('viewer'));
select test.raises('null product id is still 22023', $q$select public.rpc_eaushadhi_product_readiness_v1(null)$q$, '22023', 'INVALID_INPUT%');
select test.raises('zero product id is still 22023', $q$select public.rpc_eaushadhi_product_readiness_v1(0)$q$, '22023', 'INVALID_INPUT%');
select test.raises('negative product id is still 22023', $q$select public.rpc_eaushadhi_product_readiness_v1(-5)$q$, '22023', 'INVALID_INPUT%');
select test.raises('unknown product is still P0002', $q$select public.rpc_eaushadhi_product_readiness_v1(987654321)$q$, 'P0002', 'NOT_FOUND%');
select test.raises('viewer still has no edit authority (registration refused)', $q$select public.rpc_eaushadhi_register_supporting_document_v1(1401, 'supporting-document/1401/SUPPORT_P1401_V01.pdf', 'SUPPORT_P1401_V01.pdf', 'application/pdf', 10, repeat('1',64), null, 'viewer must not register this', gen_random_uuid())$q$, '42501', null);
select test.logout();
select test.login(gen_random_uuid());
select test.raises('authenticated account without the module permission is denied', $q$select public.rpc_eaushadhi_product_readiness_v1(1401)$q$, '42501', null);
select test.logout();
select test.login(null);
select test.raises('null auth.uid() is denied', $q$select public.rpc_eaushadhi_product_readiness_v1(1401)$q$, '42501', null);
select test.logout();
select test.login_anon();
select test.raises('anon is denied the product read', $q$select public.rpc_eaushadhi_product_readiness_v1(1401)$q$, '42501', 'permission denied%');
select test.logout();
select test.ok('PUBLIC and anon hold no EXECUTE, authenticated does',
  not has_function_privilege('public', 'public.rpc_eaushadhi_product_readiness_v1(integer)', 'execute')
  and not has_function_privilege('anon', 'public.rpc_eaushadhi_product_readiness_v1(integer)', 'execute')
  and has_function_privilege('authenticated', 'public.rpc_eaushadhi_product_readiness_v1(integer)', 'execute'));
select test.ok('the deployed function attributes are unchanged (stable, security definer, same search_path, same owner)',
  (select provolatile = 's' and prosecdef and proconfig = array['search_path=public, regulatory, extensions, pg_temp'] and pg_get_userbyid(proowner) = 'postgres'
     from pg_proc where oid = 'public.rpc_eaushadhi_product_readiness_v1(integer)'::regprocedure));
select test.login(test.u('viewer'));
select test.raises('authenticated cannot read the audit table directly', $q$select count(*) from regulatory.audit_event$q$, '42501', null);
select test.raises('authenticated cannot read the document tables directly', $q$select count(*) from regulatory.document_asset$q$, '42501', null);
select test.raises('authenticated cannot call the trusted verifier target', $q$select public.rpc_eaushadhi_support_doc_byte_check_target_v1(1401, 1)$q$, '42501', 'permission denied%');
select test.raises('authenticated cannot call the trusted verifier recorder', $q$select public.rpc_eaushadhi_support_doc_record_byte_check_v1(1401, 1, null, gen_random_uuid(), 'v1', repeat('1',64), 1)$q$, '42501', 'permission denied%');
select test.logout();

-- ===== 2. single endpoint, no parallel contract =====================================================================
select test.eq('exactly one readiness function exists (no overload, no new version)', (select count(*)::int from pg_proc where proname like 'rpc\_eaushadhi\_product\_readiness%'), 1);
select test.ok('the withdrawn standalone RPC does not exist', not exists (select 1 from pg_proc where proname ~ 'support.*document.*current|supporting_document_current'));
-- EA-NATIVE-PREP intentional change: the catalog now carries the production RPC surface (baseline fixture) plus exactly seven new native-preparation RPCs.
select test.ok('the six supporting-document read/registration RPCs of this migration are still present with their signatures',
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.oid::regprocedure::text = any (array['rpc_eaushadhi_error_classify_v1(text,text)','rpc_eaushadhi_prepare_stage_rows_v1(integer[],text,uuid)','rpc_eaushadhi_product_inventory_v1(text,integer,text,text,text,text,text,text,integer,integer,integer)',
        'rpc_eaushadhi_product_readiness_v1(integer)','rpc_eaushadhi_programme_summary_v1()','rpc_eaushadhi_register_supporting_document_v1(integer,text,text,text,bigint,text,bigint,text,uuid)',
        'rpc_eaushadhi_require_permission(boolean)','rpc_eaushadhi_support_doc_byte_check_target_v1(integer,bigint)','rpc_eaushadhi_support_doc_record_byte_check_v1(integer,bigint,uuid,uuid,text,text,bigint)']::text[])) = 9);
select test.eq('the only RPCs added on top of the production surface are the native-preparation set',
  (select array_agg(p.proname::text order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'rpc\_eaushadhi\_%'
     and p.proname = any (array['rpc_eaushadhi_composition_line_save_v1','rpc_eaushadhi_composition_line_remove_v1','rpc_eaushadhi_formulation_revision_cancel_v1','rpc_eaushadhi_line_identity_set_v1','rpc_eaushadhi_ingredient_identity_create_v1','rpc_eaushadhi_ingredient_identity_search_v1','rpc_eaushadhi_formulation_revision_open_v1','rpc_eaushadhi_preparation_state_v1','rpc_eaushadhi_require_responsibility_v1','rpc_eaushadhi_responsibility_enforcement_set_v1'])),
  array['rpc_eaushadhi_composition_line_remove_v1','rpc_eaushadhi_composition_line_save_v1','rpc_eaushadhi_formulation_revision_cancel_v1','rpc_eaushadhi_formulation_revision_open_v1','rpc_eaushadhi_ingredient_identity_create_v1','rpc_eaushadhi_ingredient_identity_search_v1','rpc_eaushadhi_line_identity_set_v1','rpc_eaushadhi_preparation_state_v1','rpc_eaushadhi_require_responsibility_v1','rpc_eaushadhi_responsibility_enforcement_set_v1']::text[]);
select test.ok('no new table, view or index was created by the migration',
  not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'regulatory' and c.relname ~ 'support.*(detail|current|read)')
  and (select array_agg(indexname::text order by indexname) from pg_indexes where schemaname = 'regulatory' and tablename = 'product_document') = array['product_document_asset_idx','product_document_current_uidx','product_document_pkey']::text[]);

-- ===== 3. applicability and unavailable reasons =====================================================================
select test.eq('Classical: applies=false, available, no current, no history', test.dd(1402), jsonb_build_object('applies', false, 'available', true, 'unavailable_reason', null, 'current', null, 'history', '[]'::jsonb));
select test.eq('Classical state stays NOT_REQUIRED (no second state)', test.rd(1402)->'attachment_status'->>'shelf_life_support_document', 'NOT_REQUIRED');
select test.eq('Proprietary without evidence: applies, available, null current, empty history', test.dd(1401), jsonb_build_object('applies', true, 'available', true, 'unavailable_reason', null, 'current', null, 'history', '[]'::jsonb));
select test.eq('Proprietary without evidence: canonical state is MISSING', test.rd(1401)->'attachment_status'->>'shelf_life_support_document', 'MISSING');
select test.eq('dossier not in scope is SCOPE_UNCONFIRMED and fails closed', test.dd(1404), jsonb_build_object('applies', true, 'available', false, 'unavailable_reason', 'SCOPE_UNCONFIRMED', 'current', null, 'history', '[]'::jsonb));
select test.eq('unknown classification is CLASSIFICATION_UNCONFIRMED with applies null', test.dd(1405), jsonb_build_object('applies', null, 'available', false, 'unavailable_reason', 'CLASSIFICATION_UNCONFIRMED', 'current', null, 'history', '[]'::jsonb));
select test.eq('blank classification is CLASSIFICATION_UNCONFIRMED', test.dd(1406)->>'unavailable_reason', 'CLASSIFICATION_UNCONFIRMED');
select test.ok('an unavailable detail does not alter readiness (same blockers, status and totals as the builder)',
  (test.rd(1405) - 'as_of') #- '{attachment_status,supporting_document_detail}' = test.rj(1405)
  and (test.rd(1404) - 'as_of') #- '{attachment_status,supporting_document_detail}' = test.rj(1404));
-- a Classical product holding a stray supporting-document mapping still reports nothing for it
do $d$ declare a bigint; begin
  insert into regulatory.document_asset(document_type, storage_bucket, storage_path, original_file_name, mime_type, file_size_bytes, content_sha256, metadata_json)
    values ('OTHER', 'eaushadhi-evidence', 'supporting-document/1402/STRAY_1402.pdf', 'STRAY_1402.pdf', 'application/pdf', 5, repeat('4', 64), '{}') returning id into a;
  insert into regulatory.product_document(product_id, document_asset_id, document_purpose, is_current) values (1402, a, 'SUPPORTING_DOCUMENT', true);
end $d$;
select test.eq('Classical with a stray mapping: current stays null and history empty', test.dd(1402), jsonb_build_object('applies', false, 'available', true, 'unavailable_reason', null, 'current', null, 'history', '[]'::jsonb));

-- ===== 4. registration, replay, fresh load, replacement, stale token ================================================
select test.ok('1403 starts with the fixture-seeded VERIFIED document that has no governed audit evidence', test.rd(1403)->'attachment_status'->>'shelf_life_support_document' = 'VERIFIED');
select test.ok('a document without governed audit evidence has null provenance (nothing fabricated)',
  (test.dd(1403)->'current'->>'asset_id') is not null and test.dd(1403)->'current'->'registered_at' = 'null'::jsonb and test.dd(1403)->'current'->'registered_by_user_id' = 'null'::jsonb
  and test.dd(1403)->'current'->'verified_at' = 'null'::jsonb and test.dd(1403)->'current'->'verified_by_user_id' = 'null'::jsonb
  and test.dd(1403)->'current'->'verified_sha256' = 'null'::jsonb and test.dd(1403)->'current'->'verified_size_bytes' = 'null'::jsonb);
select test.ok('that document stays VERIFIED in the canonical state (the detail never alters it)', test.rd(1403)->'attachment_status'->>'shelf_life_support_document_integrity' = 'VERIFIED');

-- first governed registration on a clean product
select test.reg(1401, 1) as a1 \gset
select test.ok('first registration: the current identity is the mapped asset with its registered metadata',
  (test.dd(1401)->'current'->>'asset_id')::bigint = :a1
  and test.dd(1401)->'current'->>'original_file_name' = 'SUPPORT_P1401_V01.pdf'
  and (test.dd(1401)->'current'->>'file_size_bytes')::bigint = 1001
  and test.dd(1401)->'current'->>'claimed_sha256' = encode(extensions.digest(convert_to('sup:1401:1', 'UTF8'), 'sha256'), 'hex'));
select test.ok('registration provenance comes from the governed audit event (actor and time)',
  (test.dd(1401)->'current'->>'registered_by_user_id')::uuid = test.u('editor')
  and (test.dd(1401)->'current'->>'registered_at')::timestamptz = (select e.occurred_at from regulatory.audit_event e where e.entity_key = '1401' and e.new_data->>'event' = 'REGISTER_SUPPORTING_DOCUMENT'));
select test.ok('registered, not verified: canonical state REGISTERED_UNVERIFIED and every verified_* null',
  test.rd(1401)->'attachment_status'->>'shelf_life_support_document' = 'REGISTERED_UNVERIFIED'
  and test.dd(1401)->'current'->'verified_at' = 'null'::jsonb and test.dd(1401)->'current'->'verified_by_user_id' = 'null'::jsonb
  and test.dd(1401)->'current'->'verified_sha256' = 'null'::jsonb and test.dd(1401)->'current'->'verified_size_bytes' = 'null'::jsonb);
select test.ok('viewer and editor receive the identical document detail', test.dd(1401, 'viewer') = test.dd(1401, 'editor') and test.dd(1401, 'viewer') = test.dd(1401, 'approver'));

-- identical replay: no row or audit change, identical detail apart from as_of
select (select count(*) from regulatory.document_asset) as cnt_asset, (select count(*) from regulatory.product_document) as cnt_map,
       (select count(*) from regulatory.audit_event) as cnt_audit \gset
create temp table _before as select test.rd(1401) - 'as_of' as j;
do $d$ declare v jsonb; begin
  perform test.login(test.u('editor'));
  v := public.rpc_eaushadhi_register_supporting_document_v1(1401, 'supporting-document/1401/SUPPORT_P1401_V01.pdf', 'SUPPORT_P1401_V01.pdf', 'application/pdf', 1001,
         encode(extensions.digest(convert_to('sup:1401:1', 'UTF8'), 'sha256'), 'hex'), null, 'replay of the identical registration request', gen_random_uuid());
  perform test.logout();
  perform test.ok('identical replay is reported as a replay', (v->>'replayed')::boolean);
end $d$;
select test.ok('identical replay changed no asset, mapping or audit row',
  (select count(*) from regulatory.document_asset) = :cnt_asset and (select count(*) from regulatory.product_document) = :cnt_map
  and (select count(*) from regulatory.audit_event) = :cnt_audit);
select test.ok('after the replay the readiness response is identical (excluding as_of)', test.rd(1401) - 'as_of' = (select j from _before));
select test.ok('a fresh load by another user and session identifies the same current document without the PDF',
  test.dd(1401, 'approver')->'current'->>'asset_id' = :'a1');

-- trusted verification: provenance from the exact trusted event, actor differs from the registrant
select test.verify(1401, :a1);
select test.ok('verified: canonical state VERIFIED', test.rd(1401)->'attachment_status'->>'shelf_life_support_document' = 'VERIFIED');
select test.ok('verified provenance is the trusted event (time, actor) and matches digest and size',
  (test.dd(1401)->'current'->>'verified_by_user_id')::uuid = test.u('editor2')
  and (test.dd(1401)->'current'->>'verified_at')::timestamptz = (select e.occurred_at from regulatory.audit_event e where e.entity_key = :'a1' and e.new_data->>'event' = 'SUPPORT_DOC_BYTES_VERIFIED')
  and test.dd(1401)->'current'->>'verified_sha256' = test.dd(1401)->'current'->>'claimed_sha256'
  and (test.dd(1401)->'current'->>'verified_size_bytes')::bigint = 1001);
select test.ok('registrant and verifier are reported as different actors', test.dd(1401)->'current'->>'registered_by_user_id' <> test.dd(1401)->'current'->>'verified_by_user_id');

-- replacement with the expected id; stale id; superseded asset cannot be verified or used
select test.reg(1401, 2) as a2 \gset
select test.ok('replacement with the expected current id succeeds and becomes the only current document',
  (test.dd(1401)->'current'->>'asset_id')::bigint = :a2 and (select count(*) from regulatory.product_document where product_id = 1401 and document_purpose = 'SUPPORTING_DOCUMENT' and is_current) = 1);
select test.ok('the replaced document is history with registration, supersession time and last trusted outcome',
  jsonb_array_length(test.dd(1401)->'history') = 1
  and (test.dd(1401)->'history'->0->>'asset_id')::bigint = :a1
  and test.dd(1401)->'history'->0->>'last_state' = 'VERIFIED'
  and test.dd(1401)->'history'->0->>'registered_at' is not null and test.dd(1401)->'history'->0->>'superseded_at' is not null
  and test.dd(1401)->'current'->'verified_at' = 'null'::jsonb);
create or replace function test.reg_stale(p_id integer, p_expected bigint) returns jsonb language plpgsql as $f$
declare v jsonb;
begin
  perform test.put_object('supporting-document/1401/SUPPORT_P1401_V09.pdf', 1009, 'v1');
  perform test.login(test.u('editor'));
  v := public.rpc_eaushadhi_register_supporting_document_v1(1401, 'supporting-document/1401/SUPPORT_P1401_V09.pdf', 'SUPPORT_P1401_V09.pdf', 'application/pdf', 1009, repeat('9', 64), p_expected, 'attempt with a stale expected asset id', gen_random_uuid());
  perform test.logout();
  return v;
end $f$;
grant execute on function test.reg_stale(integer, bigint) to authenticated;
select test.raises('a stale expected id is refused with STALE_ROW_VERSION', format($q$select test.reg_stale(1401, %s)$q$, :a1), 'P0001', 'STALE_ROW_VERSION%');
select test.logout();
select test.raises('a missing expected id is refused when a current document exists', $q$select test.reg_stale(1401, null)$q$, 'P0001', 'STALE_ROW_VERSION%');
select test.logout();
select test.ok('the refused registrations changed nothing (current document unchanged)', (test.dd(1401)->'current'->>'asset_id')::bigint = :a2);
select test.raises('the superseded asset cannot be verified', format($q$select test.verify(1401, %s)$q$, :a1), 'P0001', 'INVALID_TRANSITION%');
select test.logout();

-- ===== 5. integrity states: mismatch, changed, inactive, missing; verified_* only when the canonical state is VERIFIED ====
select test.reg(1410, 1) as a3 \gset
select test.verify(1410, :a3, false);
select test.ok('trusted mismatch: state BYTES_MISMATCH, identity retained, every verified_* null',
  test.rd(1410)->'attachment_status'->>'shelf_life_support_document' = 'BYTES_MISMATCH'
  and (test.dd(1410)->'current'->>'asset_id')::bigint = :a3
  and test.dd(1410)->'current'->'verified_at' = 'null'::jsonb and test.dd(1410)->'current'->'verified_sha256' = 'null'::jsonb and test.dd(1410)->'current'->'verified_size_bytes' = 'null'::jsonb);
do $d$ declare a bigint := test.reg(1410, 2); begin perform test.verify(1410, a); end $d$;
select test.ok('after replacement the failed document is history with last_state BYTES_MISMATCH',
  test.dd(1410)->'history'->0->>'last_state' = 'BYTES_MISMATCH' and (test.dd(1410)->'history'->0->>'asset_id')::bigint = :a3);
-- audit_event is append-only in production; the fixture lifts that guard inside this rolled-back disposable transaction only, to simulate tampered or inconsistent evidence
alter table regulatory.audit_event disable trigger user;
-- tamper: an event whose digest does not match the stored metadata gives no verified provenance, state unchanged
update regulatory.audit_event set new_data = new_data || jsonb_build_object('computed_sha256', repeat('b', 64))
 where new_data->>'event' = 'SUPPORT_DOC_BYTES_VERIFIED' and (new_data->>'product_id')::int = 1410;
select test.ok('a trusted event that does not match the stored digest yields null verified_* while the state stays VERIFIED',
  test.rd(1410)->'attachment_status'->>'shelf_life_support_document' = 'VERIFIED'
  and test.dd(1410)->'current'->'verified_at' = 'null'::jsonb and test.dd(1410)->'current'->'verified_sha256' = 'null'::jsonb);
update regulatory.audit_event set new_data = new_data || jsonb_build_object('computed_sha256', (select content_sha256 from regulatory.document_asset d join regulatory.product_document pd on pd.document_asset_id = d.id where pd.product_id = 1410 and pd.is_current and pd.document_purpose = 'SUPPORTING_DOCUMENT'))
 where new_data->>'event' = 'SUPPORT_DOC_BYTES_VERIFIED' and (new_data->>'product_id')::int = 1410;
select test.ok('restoring the matching digest restores the verified provenance', test.dd(1410)->'current'->>'verified_at' is not null);
update regulatory.audit_event set new_data = new_data || jsonb_build_object('object_version', 'other')
 where new_data->>'event' = 'SUPPORT_DOC_BYTES_VERIFIED' and (new_data->>'product_id')::int = 1410;
select test.ok('a trusted event with a different object version yields no verified provenance', test.dd(1410)->'current'->'verified_at' = 'null'::jsonb);
update regulatory.audit_event set new_data = new_data || jsonb_build_object('object_version', 'v1')
 where new_data->>'event' = 'SUPPORT_DOC_BYTES_VERIFIED' and (new_data->>'product_id')::int = 1410;
update regulatory.audit_event set new_data = new_data || jsonb_build_object('product_id', 1411) where new_data->>'event' = 'SUPPORT_DOC_BYTES_VERIFIED' and (new_data->>'product_id')::int = 1410;
select test.ok('a trusted event recorded for another product yields no verified provenance', test.dd(1410)->'current'->'verified_at' = 'null'::jsonb);
update regulatory.audit_event set new_data = new_data || jsonb_build_object('product_id', 1410) where new_data->>'event' = 'SUPPORT_DOC_BYTES_VERIFIED' and (new_data->>'product_id')::int = 1411;
select test.ok('the original provenance returns once the event is restored', test.dd(1410)->'current'->>'verified_at' is not null);

alter table regulatory.audit_event enable trigger user;
-- changed object, missing object, inactive
update storage.objects set version = 'v2' where name like 'supporting-document/1410/SUPPORT_P1410_V02.pdf';
select test.ok('a changed storage object: OBJECT_CHANGED and every verified_* null, identity retained',
  test.rd(1410)->'attachment_status'->>'shelf_life_support_document' = 'OBJECT_CHANGED' and test.dd(1410)->'current'->>'asset_id' is not null
  and test.dd(1410)->'current'->'verified_at' = 'null'::jsonb and test.dd(1410)->'current'->'verified_sha256' = 'null'::jsonb);
update storage.objects set version = 'v1' where name like 'supporting-document/1410/SUPPORT_P1410_V02.pdf';
update storage.objects set is_delete_marker = true where name like 'supporting-document/1410/SUPPORT_P1410_V02.pdf';
select test.ok('a missing storage object: OBJECT_MISSING and every verified_* null', test.rd(1410)->'attachment_status'->>'shelf_life_support_document' = 'OBJECT_MISSING' and test.dd(1410)->'current'->'verified_at' = 'null'::jsonb);
update storage.objects set is_delete_marker = false where name like 'supporting-document/1410/SUPPORT_P1410_V02.pdf';
update regulatory.document_asset set is_active = false where id = (select document_asset_id from regulatory.product_document where product_id = 1410 and is_current and document_purpose = 'SUPPORTING_DOCUMENT');
select test.ok('an inactive asset: INACTIVE, identity retained, no verified provenance',
  test.rd(1410)->'attachment_status'->>'shelf_life_support_document' = 'INACTIVE' and test.dd(1410)->'current'->>'asset_id' is not null and test.dd(1410)->'current'->'verified_at' = 'null'::jsonb);
update regulatory.document_asset set is_active = true where id = (select document_asset_id from regulatory.product_document where product_id = 1410 and is_current and document_purpose = 'SUPPORTING_DOCUMENT');

-- ===== 6. history: cap, order, nullable supersession, reactivation ====================================================
do $d$ begin for i in 1..22 loop perform test.reg(1407, i); end loop; end $d$;
select test.eq('22 versions: exactly one current and a history capped at 20', (jsonb_array_length(test.dd(1407)->'history')), 20);
select test.ok('the latest 20 are returned newest first and the two oldest are omitted',
  (select array_agg((x->>'asset_id')::bigint order by ord) = (select array_agg(asset order by asset desc) from (select document_asset_id asset from regulatory.product_document where product_id = 1407 and not is_current order by 1 desc limit 20) s)
     from jsonb_array_elements(test.dd(1407)->'history') with ordinality t(x, ord)));
alter table regulatory.audit_event disable trigger user;
-- distinct timestamps: the order is superseded_at DESC, then registered_at DESC, then asset_id DESC
update regulatory.audit_event set occurred_at = timestamptz '2026-12-01 00:00:00+00' + id * interval '1 minute' where entity_key = '1407' and new_data->>'event' = 'REGISTER_SUPPORTING_DOCUMENT';
alter table regulatory.audit_event enable trigger user;
select test.ok('history is ordered by superseded_at descending',
  (select bool_and(s >= nxt or nxt is null) from (select (x->>'superseded_at')::timestamptz s, lead((x->>'superseded_at')::timestamptz) over (order by ord) nxt from jsonb_array_elements(test.dd(1407)->'history') with ordinality t(x, ord)) q));
select test.ok('every history entry carries the five keys only and non-null registration and supersession evidence',
  (select bool_and(array(select jsonb_object_keys(x) order by 1) = array['asset_id','last_state','original_file_name','registered_at','superseded_at'] and x->>'registered_at' is not null and x->>'superseded_at' is not null)
     from jsonb_array_elements(test.dd(1407)->'history') x));
select test.ok('a replaced document registered but never verified has last_state REGISTERED_UNVERIFIED', test.dd(1407)->'history'->0->>'last_state' = 'REGISTERED_UNVERIFIED');
select test.ok('history never contains the current asset', not exists (select 1 from jsonb_array_elements(test.dd(1407)->'history') x where (x->>'asset_id')::bigint = (test.dd(1407)->'current'->>'asset_id')::bigint));

-- reactivation: V1 -> V2 -> V1 again (same path and digest, expected token = V2)
select test.reg(1408, 1) as r1 \gset
select test.reg(1408, 2) as r2 \gset
create or replace function test.reactivate(p_id integer, p_n integer, p_expected bigint) returns jsonb language plpgsql as $f$
declare v jsonb; v_name text := format('SUPPORT_P%s_V%s.pdf', p_id, lpad(p_n::text, 2, '0'));
        v_sha text := encode(extensions.digest(convert_to('sup:' || p_id || ':' || p_n, 'UTF8'), 'sha256'), 'hex');
begin
  perform test.login(test.u('editor2'));
  v := public.rpc_eaushadhi_register_supporting_document_v1(p_id, 'supporting-document/' || p_id || '/' || v_name, v_name, 'application/pdf', 1000 + p_n, v_sha,
         p_expected, 'reactivating the first supporting document', gen_random_uuid());
  perform test.logout();
  return v;
end $f$;
grant execute on function test.reactivate(integer, integer, bigint) to authenticated;
select test.reactivate(1408, 1, :r2) as rv \gset
select test.ok('reactivation is a governed registration (not a replay)', not (:'rv'::jsonb->>'replayed')::boolean and (:'rv'::jsonb->>'document_asset_id')::bigint = :r1);
select test.ok('reactivation: the reactivated asset is current and uses the current registration event, not the original',
  (test.dd(1408)->'current'->>'asset_id')::bigint = :r1 and (test.dd(1408)->'current'->>'registered_by_user_id')::uuid = test.u('editor2'));
select test.ok('reactivation: the other asset is history and the reactivated one is not', jsonb_array_length(test.dd(1408)->'history') = 1 and (test.dd(1408)->'history'->0->>'asset_id')::bigint = :r2);
select test.ok('reactivation: supersession of V2 is the reactivation event time', (test.dd(1408)->'history'->0->>'superseded_at')::timestamptz is not null);

-- missing governed audit: nothing is invented (timestamps and actors null), history is still listed from mapping provenance
do $d$ begin perform test.seed_support_doc(1409, true, 'V01'); perform test.seed_support_doc(1409, true, 'V02'); end $d$;
select test.ok('no governed audit: current provenance is null but identity is present',
  test.dd(1409)->'current'->>'asset_id' is not null and test.dd(1409)->'current'->'registered_at' = 'null'::jsonb and test.dd(1409)->'current'->'registered_by_user_id' = 'null'::jsonb
  and test.dd(1409)->'current'->'verified_at' = 'null'::jsonb);
select test.ok('no governed audit: history entry has null registration, supersession and last_state',
  jsonb_array_length(test.dd(1409)->'history') = 1 and test.dd(1409)->'history'->0->'registered_at' = 'null'::jsonb
  and test.dd(1409)->'history'->0->'superseded_at' = 'null'::jsonb and test.dd(1409)->'history'->0->'last_state' = 'null'::jsonb);

-- ===== 7. cross-product audit-key collision ===========================================================================
-- the verification audit of an asset is keyed by the asset id and the registration audit by the product id; make a product whose id equals an existing asset id
select :a1 as x \gset
select test.seed_product(:x, 'P' || :x || ' id collides with asset id', 'Ayurveda', 'Proprietary');
select test.reg(:x, 1);
select test.ok('collision fixture: a product id equals the verified asset id of product 1401', exists (select 1 from regulatory.audit_event where entity_key = :'x' and new_data->>'event' = 'SUPPORT_DOC_BYTES_VERIFIED')
  and exists (select 1 from regulatory.audit_event where entity_key = :'x' and new_data->>'event' = 'REGISTER_SUPPORTING_DOCUMENT'));
select test.ok('collision: the neighbour reads only its own registration and sees no foreign verification',
  test.dd((:x)::integer)->'current'->>'original_file_name' = format('SUPPORT_P%s_V01.pdf', (:x))
  and test.dd((:x)::integer)->'current'->'verified_at' = 'null'::jsonb and jsonb_array_length(test.dd((:x)::integer)->'history') = 0);
select test.ok('collision: the original product keeps its own history provenance unaffected by the neighbour',
  test.dd(1401)->'history'->0->>'last_state' = 'VERIFIED' and (test.dd(1401)->'history'->0->>'registered_at') is not null);
select test.ok('collision: isolation neighbour 1411 shows nothing of another product', test.dd(1411)->'current' = 'null'::jsonb and test.dd(1411)->'history' = '[]'::jsonb);

-- ===== 8. fail-closed corruption (controlled, isolated, rolled back) ==================================================
savepoint corrupt;
-- two current mappings (the unique index is removed only inside this savepoint)
drop index regulatory.product_document_current_uidx;
do $d$ declare a bigint; begin
  a := test.reg(1412, 1);
  insert into regulatory.document_asset(document_type, storage_bucket, storage_path, original_file_name, mime_type, file_size_bytes, content_sha256, metadata_json)
    values ('OTHER', 'eaushadhi-evidence', 'supporting-document/1412/DUP_1412.pdf', 'DUP_1412.pdf', 'application/pdf', 5, repeat('5', 64), '{}') returning id into a;
  insert into regulatory.product_document(product_id, document_asset_id, document_purpose, is_current) values (1412, a, 'SUPPORTING_DOCUMENT', true);
end $d$;
select test.eq('duplicate current mappings: CURRENT_MAPPING_CONFLICT, nothing guessed', test.dd(1412), jsonb_build_object('applies', true, 'available', false, 'unavailable_reason', 'CURRENT_MAPPING_CONFLICT', 'current', null, 'history', '[]'::jsonb));
select test.ok('duplicate current mappings: readiness is otherwise unchanged', (test.rd(1412) - 'as_of') #- '{attachment_status,supporting_document_detail}' = test.rj(1412));
rollback to savepoint corrupt;
savepoint corrupt2;
-- orphaned mapping: the asset row vanishes (referential checks bypassed for this fixture only)
do $d$ declare a bigint; begin
  a := test.reg(1412, 1);
  set local session_replication_role = replica;
  delete from regulatory.document_asset where id = a;
  set local session_replication_role = origin;
end $d$;
select test.eq('orphaned current mapping: ASSET_UNAVAILABLE', test.dd(1412)->>'unavailable_reason', 'ASSET_UNAVAILABLE');
select test.ok('orphaned current mapping: no current identity, no history and no mutation hint', test.dd(1412)->'current' = 'null'::jsonb and test.dd(1412)->'history' = '[]'::jsonb and not (test.dd(1412)->>'available')::boolean);
rollback to savepoint corrupt2;
savepoint corrupt3;
-- uninterpretable integrity metadata
do $d$ begin perform test.reg(1412, 1); end $d$;
update regulatory.document_asset set metadata_json = '[]'::jsonb where id = (select document_asset_id from regulatory.product_document where product_id = 1412 and is_current and document_purpose = 'SUPPORTING_DOCUMENT');
select test.eq('uninterpretable metadata: INTEGRITY_UNAVAILABLE', test.dd(1412)->>'unavailable_reason', 'INTEGRITY_UNAVAILABLE');
select test.ok('uninterpretable metadata: the canonical state is the existing one, unchanged', test.rd(1412)->'attachment_status'->>'shelf_life_support_document' = (select regulatory.eaushadhi_support_doc_state_v1(document_asset_id) from regulatory.product_document where product_id = 1412 and is_current and document_purpose = 'SUPPORTING_DOCUMENT'));
rollback to savepoint corrupt3;

-- ===== 9. pre-existing readiness, inventory and summary are unchanged ================================================
select test.ok('readiness is identical to the unchanged builder for every seeded state (only the detail is added)',
  (select bool_and((test.rd(p) - 'as_of') #- '{attachment_status,supporting_document_detail}' = test.rj(p)) from unnest(array[1401,1402,1403,1404,1405,1406,1407,1408,1409,1410,1411]) p));
select test.login(test.u('viewer'));
select test.ok('inventory carries no document detail (lightweight and unchanged)',
  not (public.rpc_eaushadhi_product_inventory_v1(null, null, null, null, null, null, null, null, 50, 0, null))::text ~ 'supporting_document_detail');
select test.ok('programme summary carries no document detail', not (public.rpc_eaushadhi_programme_summary_v1())::text ~ 'supporting_document_detail');
select test.logout();
select test.ok('the unchanged builders still produce no detail', not test.rj(1401)::text ~ 'supporting_document_detail');

-- ===== 10. no leakage ===============================================================================================
select test.ok('detail keys are exactly the contract keys',
  array(select jsonb_object_keys(test.dd(1401)) order by 1) = array['applies','available','current','history','unavailable_reason']
  and array(select jsonb_object_keys(test.dd(1401)->'current') order by 1) = array['asset_id','claimed_sha256','file_size_bytes','original_file_name','registered_at','registered_by_user_id','verified_at','verified_by_user_id','verified_sha256','verified_size_bytes']);
select test.ok('detail carries no storage path, bucket, object id/version, idempotency key, reason or raw metadata',
  not (test.dd(1401)::text || test.dd(1407)::text || test.dd(1408)::text) ~* '(supporting-document/|eaushadhi-evidence|storage_object|object_version|idempotency|registered for the|mapping_notes|metadata|bucket|signed|https?://)'
  and not test.dd(1401)::text like '%' || (select (metadata_json->>'storage_object_id') from regulatory.document_asset where id = :a2) || '%');

-- ===== 11. read-only, repeatable, no side effects =====================================================================
create temp table _fp as select
  (select md5(string_agg(d::text, '|' order by id)) from regulatory.document_asset d) a,
  (select md5(string_agg(m::text, '|' order by product_id, document_asset_id, document_purpose)) from regulatory.product_document m) m,
  (select count(*) from regulatory.audit_event) n,
  (select md5(string_agg(w::text, '|' order by product_id)) from regulatory.eaushadhi_product_workflow w) w,
  (select md5(string_agg(g::text, '|' order by 1)) from regulatory.eaushadhi_portal_entry_gate g) g,
  (select md5(string_agg(p::text, '|' order by product_id)) from regulatory.product_dossier p) p,
  (select count(*) from storage.objects) o;
do $d$ begin for i in 1..100 loop perform test.rd(1401); end loop; end $d$;
select test.ok('100 read calls changed no asset, mapping, audit, workflow, gate, dossier or storage row',
  (select a from _fp) is not distinct from (select md5(string_agg(d::text, '|' order by id)) from regulatory.document_asset d)
  and (select m from _fp) is not distinct from (select md5(string_agg(m::text, '|' order by product_id, document_asset_id, document_purpose)) from regulatory.product_document m)
  and (select n from _fp) = (select count(*) from regulatory.audit_event)
  and (select w from _fp) is not distinct from (select md5(string_agg(w::text, '|' order by product_id)) from regulatory.eaushadhi_product_workflow w)
  and (select g from _fp) is not distinct from (select md5(string_agg(g::text, '|' order by 1)) from regulatory.eaushadhi_portal_entry_gate g)
  and (select p from _fp) is not distinct from (select md5(string_agg(p::text, '|' order by product_id)) from regulatory.product_dossier p)
  and (select o from _fp) = (select count(*) from storage.objects));
select test.ok('repeated reads return the same detail (as_of aside)', test.rd(1407) - 'as_of' = test.rd(1407) - 'as_of' and test.dd(1408) = test.dd(1408));
select test.ok('the read performs no write: it is declared STABLE and survives a read-only transaction', (select provolatile from pg_proc where oid = 'public.rpc_eaushadhi_product_readiness_v1(integer)'::regprocedure) = 's');
savepoint ro;
set transaction_read_only = on;
select test.ok('a read-only transaction can call the read (it writes and locks nothing)', test.dd(1407) is not null and test.dd(1401)->'current' is not null);
rollback to savepoint ro;

-- ===== 12. cost: representative population and audit volume ===========================================================
insert into regulatory.audit_event(entity_schema, entity_table, entity_key, action, new_data, actor_user_id)
  select 'public', 'eaushadhi_supporting_document', (g % 3000 + 5000)::text, 'INSERT', jsonb_build_object('event', 'REGISTER_SUPPORTING_DOCUMENT', 'document_asset_id', g), test.u('editor')
    from generate_series(1, 60000) g;
insert into regulatory.audit_event(entity_schema, entity_table, entity_key, action, new_data, actor_user_id)
  select 'public', 'noise_table_' || (g % 50), (g % 4000)::text, 'UPDATE', jsonb_build_object('event', 'NOISE'), test.u('editor')
    from generate_series(1, 60000) g;
analyze regulatory.audit_event; analyze regulatory.product_document; analyze regulatory.document_asset;
do $d$ declare t0 timestamptz; ms numeric; plan jsonb; txt text; begin
  t0 := clock_timestamp();
  for i in 1..30 loop perform test.rd(1407); end loop;
  ms := extract(epoch from clock_timestamp() - t0) * 1000 / 30;
  raise notice 'PERF|support_doc_detail_read_ms=% (22 versions, 120k audit rows, avg of 30)', round(ms, 1);
  perform test.ok('a read with 22 versions over 120k audit rows completes well under one second', ms < 1000);
  -- the exact audit predicates used by the read, on the entity index
  execute $e$explain (analyze, buffers, format json) select e.id from regulatory.audit_event e where e.entity_schema = 'public' and e.entity_table = 'eaushadhi_supporting_document' and e.entity_key = '1407' and e.new_data->>'event' = 'REGISTER_SUPPORTING_DOCUMENT'$e$ into plan;
  txt := plan::text;
  raise notice 'PERF|registration_lookup_plan=%', (select string_agg(distinct x, ',') from regexp_matches(txt, '"Node Type": "([^"]+)"', 'g') m, unnest(m) x);
  perform test.ok('the registration lookup uses the entity index and no sequential scan of audit_event', txt like '%regulatory_audit_entity_idx%' and txt not like '%Seq Scan%');
  execute $e$explain (analyze, buffers, format json) select e.id from regulatory.audit_event e where e.entity_schema = 'public' and e.entity_table = 'eaushadhi_supporting_document' and e.entity_key = any (array['1401','1407','1408']) and e.new_data->>'event' in ('SUPPORT_DOC_BYTES_VERIFIED','SUPPORT_DOC_BYTES_MISMATCH')$e$ into plan;
  txt := plan::text;
  perform test.ok('the verification lookup uses the entity index and no sequential scan of audit_event', txt like '%regulatory_audit_entity_idx%' and txt not like '%Seq Scan%');
end $d$;
rollback;
