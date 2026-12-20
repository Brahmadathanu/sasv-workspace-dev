-- 12 — A1 trusted verifier surface used by the Edge Function eaushadhi-support-doc-verify:
-- service-role-only target + recorder RPCs, product/current-document binding, actor audit, role-context denials,
-- and the end-to-end path claimed -> verified -> changed.
\set ON_ERROR_STOP on
set client_min_messages = notice;
begin;
select test.seed_users();
create or replace function test.cur_support(p_pid integer) returns bigint language sql security definer as $f$
  select document_asset_id from regulatory.product_document where product_id = p_pid and document_purpose = 'SUPPORTING_DOCUMENT' and is_current $f$;
grant execute on function test.cur_support(integer) to authenticated;
select test.seed_ready_product(1201, 'Verifier Proprietary', 'Proprietary');   -- starts with a verified current support doc
select test.seed_ready_product(1202, 'Verifier Other Proprietary', 'Proprietary');

-- replace 1201's support document with a freshly registered (unverified) one through the governed RPC
select test.put_object('supporting-document/1201/SUPPORT_P1201_V02.pdf', 70, 'v1');
select test.login(test.u('editor'));
select public.rpc_eaushadhi_register_supporting_document_v1(1201, 'supporting-document/1201/SUPPORT_P1201_V02.pdf', 'SUPPORT_P1201_V02.pdf', 'application/pdf', 70, repeat('7',64),
   test.cur_support(1201), 'replacement support document for verifier test', gen_random_uuid());
select test.logout();
create temp table _v as select pd.document_asset_id a, (da.metadata_json->>'storage_object_id')::uuid o, da.metadata_json->>'storage_object_version' ver
  from regulatory.product_document pd join regulatory.document_asset da on da.id = pd.document_asset_id
  where pd.product_id = 1201 and pd.document_purpose = 'SUPPORTING_DOCUMENT' and pd.is_current;
create temp table _old as select pd.document_asset_id a from regulatory.product_document pd
  where pd.product_id = 1201 and pd.document_purpose = 'SUPPORTING_DOCUMENT' and not pd.is_current;
grant select on _v, _old to service_role;
select test.ok('registered replacement is REGISTERED_UNVERIFIED and blocks completeness', test.has_blocker(1201, 'SHELF_LIFE_SUPPORT_DOCUMENT_BYTES_UNVERIFIED') and not (test.row(1201)->>'is_complete')::boolean);

-- role context: only service_role may resolve the target or record a result
select test.login(test.u('approver'));
select test.raises('authenticated approver cannot call the verifier target RPC', $q$select public.rpc_eaushadhi_support_doc_byte_check_target_v1(1201, 1)$q$, '42501', '%permission denied%');
select test.raises('authenticated approver cannot record a verifier result', $q$select public.rpc_eaushadhi_support_doc_record_byte_check_v1(1201, 1, null, gen_random_uuid(), 'v1', repeat('7',64), 70)$q$, '42501', '%permission denied%');
select test.logout();
select test.login_anon();
select test.raises('anon cannot call the verifier target RPC', $q$select public.rpc_eaushadhi_support_doc_byte_check_target_v1(1201, 1)$q$, '42501', '%permission denied%');
select test.raises('anon cannot record a verifier result', $q$select public.rpc_eaushadhi_support_doc_record_byte_check_v1(1201, 1, null, gen_random_uuid(), 'v1', repeat('7',64), 70)$q$, '42501', '%permission denied%');
select test.logout();
select test.ok('PUBLIC holds no EXECUTE on either verifier RPC',
  not has_function_privilege('public', 'public.rpc_eaushadhi_support_doc_byte_check_target_v1(integer,bigint)', 'execute')
  and not has_function_privilege('public', 'public.rpc_eaushadhi_support_doc_record_byte_check_v1(integer,bigint,uuid,uuid,text,text,bigint)', 'execute')
  and has_function_privilege('service_role', 'public.rpc_eaushadhi_support_doc_byte_check_target_v1(integer,bigint)', 'execute')
  and has_function_privilege('service_role', 'public.rpc_eaushadhi_support_doc_record_byte_check_v1(integer,bigint,uuid,uuid,text,text,bigint)', 'execute'));

-- target binding: exact product + exact current document
set local role service_role;
select test.eq('target resolves the current asset for its product', (select public.rpc_eaushadhi_support_doc_byte_check_target_v1(1201, a)->>'state' from _v), 'REGISTERED_UNVERIFIED');
select test.eq('target exposes bucket, path, object id and version for the server-side download', (select (public.rpc_eaushadhi_support_doc_byte_check_target_v1(1201, a)->>'path') || '|' || (public.rpc_eaushadhi_support_doc_byte_check_target_v1(1201, a)->>'bucket') from _v), 'supporting-document/1201/SUPPORT_P1201_V02.pdf|eaushadhi-evidence');
select test.ok('target is null for another product', (select public.rpc_eaushadhi_support_doc_byte_check_target_v1(1202, a) is null from _v));
select test.ok('target is null for a superseded (non-current) asset', (select public.rpc_eaushadhi_support_doc_byte_check_target_v1(1201, a) is null from _old));
reset role;

-- recorder binding refusals
set local role service_role;
select test.raises('recorder refuses a different product', format($q$select public.rpc_eaushadhi_support_doc_record_byte_check_v1(1202, %s, %L, %L, 'v1', repeat('7',64), 70)$q$, (select a from _v), gen_random_uuid(), gen_random_uuid()), 'P0001', 'INVALID_TRANSITION%');
select test.raises('recorder refuses a superseded asset', format($q$select public.rpc_eaushadhi_support_doc_record_byte_check_v1(1201, %s, %L, %L, 'v1', repeat('7',64), 70)$q$, (select a from _old), gen_random_uuid(), gen_random_uuid()), 'P0001', 'INVALID_TRANSITION%');
select test.raises('recorder refuses an unregistered object id', format($q$set local role service_role; select public.rpc_eaushadhi_support_doc_record_byte_check_v1(1201, %s, null, %L, 'v1', repeat('7',64), 70)$q$, (select a from _v), gen_random_uuid()), 'P0001', 'OBJECT_CHANGED%');
reset role;
select test.eq('refusals recorded nothing: still unverified', test.rj(1201)->'attachment_status'->>'shelf_life_support_document', 'REGISTERED_UNVERIFIED');

-- end to end: a wrong digest fails the document, a correct one verifies it; the actor and product are audited
create temp table _act as select test.u('editor') u;
grant select on _act to service_role;
set local role service_role;
select test.eq('trusted digest mismatch is recorded as BYTES_MISMATCH', (select public.rpc_eaushadhi_support_doc_record_byte_check_v1(1201, a, (select u from _act), o, ver, repeat('a',64), 70)->>'integrity_status' from _v), 'BYTES_MISMATCH');
reset role;
select test.ok('mismatch keeps the blocker and is never complete', test.has_blocker(1201, 'SHELF_LIFE_SUPPORT_DOCUMENT_INTEGRITY_FAILED') and not (test.row(1201)->>'is_complete')::boolean);
select test.ok('verifier audit row carries the actor and the product', exists (select 1 from regulatory.audit_event e where e.new_data->>'event' = 'SUPPORT_DOC_BYTES_MISMATCH' and e.actor_user_id = test.u('editor') and (e.new_data->>'product_id')::int = 1201));

-- a replacement that verifies correctly makes the product's attachments valid again
select test.put_object('supporting-document/1201/SUPPORT_P1201_V03.pdf', 71, 'v1');
select test.login(test.u('editor'));
select public.rpc_eaushadhi_register_supporting_document_v1(1201, 'supporting-document/1201/SUPPORT_P1201_V03.pdf', 'SUPPORT_P1201_V03.pdf', 'application/pdf', 71, repeat('8',64),
   test.cur_support(1201), 'replacement after failed verification', gen_random_uuid());
select test.logout();
create temp table _v3 as select pd.document_asset_id a, (da.metadata_json->>'storage_object_id')::uuid o, da.metadata_json->>'storage_object_version' ver
  from regulatory.product_document pd join regulatory.document_asset da on da.id = pd.document_asset_id
  where pd.product_id = 1201 and pd.document_purpose = 'SUPPORTING_DOCUMENT' and pd.is_current;
grant select on _v3, _act to service_role;
set local role service_role;
select test.eq('trusted matching digest verifies the bytes', (select public.rpc_eaushadhi_support_doc_record_byte_check_v1(1201, a, (select u from _act), o, ver, repeat('8',64), 71)->>'integrity_status' from _v3), 'VERIFIED_BYTES');
select test.eq('target now reports VERIFIED', (select public.rpc_eaushadhi_support_doc_byte_check_target_v1(1201, a)->>'state' from _v3), 'VERIFIED');
reset role;
select test.ok('verified current support document clears all support blockers', not test.has_blocker(1201,'SHELF_LIFE_SUPPORT_DOCUMENT_BYTES_UNVERIFIED') and not test.has_blocker(1201,'SHELF_LIFE_SUPPORT_DOCUMENT_INTEGRITY_FAILED') and not test.has_blocker(1201,'SHELF_LIFE_SUPPORT_DOCUMENT_MISSING'));
select test.ok('the failed earlier version is preserved as history', (select count(*) from regulatory.product_document where product_id = 1201 and document_purpose = 'SUPPORTING_DOCUMENT') = 3);

-- the stored object being replaced after verification invalidates the verification (replacement attack)
update storage.objects set version = 'v2', metadata = jsonb_set(metadata, '{size}', '71') where name = 'supporting-document/1201/SUPPORT_P1201_V03.pdf';
select test.ok('a replaced object after verification is OBJECT_CHANGED and blocks completion again', test.rj(1201)->'attachment_status'->>'shelf_life_support_document' = 'OBJECT_CHANGED' and test.has_blocker(1201,'SHELF_LIFE_SUPPORT_DOCUMENT_INTEGRITY_FAILED'));
rollback;
