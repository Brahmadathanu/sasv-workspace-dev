-- 05 — row versions, server-side hashes, approval invalidation, append-only audit (edge cases 9, 11, 24)
\set ON_ERROR_STOP on
set client_min_messages = notice;
begin;
select test.seed_users();

-- E9: verified source changed after approval => approval is invalidated and the product leaves the ready set
select test.seed_ready_product(501);
select test.ok('E9 baseline: approved product is portal ready', (test.row(501)->>'portal_ready')::boolean);
update regulatory.eaushadhi_line_review set updated_at = now() where product_id = 501;
select test.ok('E9 composition source change after approval raises STALE', test.has_blocker(501, 'COMPOSITION_APPROVAL_STALE'));
select test.ok('E9 stale approval is not portal ready', not (test.row(501)->>'portal_ready')::boolean);
select test.eq('E9 stale approval drops to PENDING_VERIFICATION', test.row(501)->>'overall_status', 'PENDING_VERIFICATION');
select test.seed_ready_product(502);
update regulatory.eaushadhi_product_review set updated_at = now() where product_id = 502;
select test.ok('E9 product-details source change after approval raises STALE', test.has_blocker(502, 'PRODUCT_DETAILS_APPROVAL_STALE') and not (test.row(502)->>'portal_ready')::boolean);
select test.seed_ready_product(503);
update regulatory.eaushadhi_qc_preparation set draft_payload = draft_payload || '{"shelf_life_months": 12}' where product_id = 503;
select test.ok('E9/E24 QC payload edited after verification is detected by hash drift', test.has_blocker(503, 'QC_PAYLOAD_CHANGED_AFTER_VERIFICATION'));
select test.ok('E24 QC payload drift blocks readiness', not (test.row(503)->>'portal_ready')::boolean);
-- the verified hash is the server-computed sha256 of the frozen payload, never a caller value
select test.eq('QC verified hash equals server sha256 of the frozen payload',
  (select verified_payload_hash from regulatory.eaushadhi_qc_preparation where product_id = 501),
  (select encode(extensions.digest(convert_to(draft_payload::text, 'UTF8'), 'sha256'), 'hex') from regulatory.eaushadhi_qc_preparation where product_id = 501));
select test.eq('QC stage content_hash exposed by the projection is that hash', test.row(501)->>'qc_content_hash',
  (select encode(extensions.digest(convert_to(draft_payload::text, 'UTF8'), 'sha256'), 'hex') from regulatory.eaushadhi_qc_preparation where product_id = 501));
-- E24: source changed after portal verification of a frozen stage
select test.seed_ready_product(504);
select test.mark_pd_portal_verified(504); select test.mark_cp_portal_verified(504);
select test.ok('E24 portal-verified composition with unchanged source has no stale blocker', not test.has_blocker(504, 'SOURCE_CHANGED_AFTER_PORTAL_VERIFICATION'));
update regulatory.eaushadhi_line_review set updated_at = now() where product_id = 504;
select test.ok('E24 source changed after portal verification is flagged', test.has_blocker(504, 'SOURCE_CHANGED_AFTER_PORTAL_VERIFICATION'));
select test.eq('E24 flagged product is EXECUTION_BLOCKED, not complete', test.row(504)->>'overall_status', 'EXECUTION_BLOCKED');

-- server-side hashing is deterministic, ignores review-only fields and is sensitive to content
select test.eq('worker content hash is deterministic', regulatory.eaushadhi_worker_content_hash('{"product":{"a":1},"actions":[{"t":"x"}]}'),
                                                       regulatory.eaushadhi_worker_content_hash('{"product":{"a":1},"actions":[{"t":"x"}]}'));
select test.eq('worker content hash ignores review state fields', regulatory.eaushadhi_worker_content_hash('{"product":{"a":1},"actions":[{"t":"x"}]}'),
                                                       regulatory.eaushadhi_worker_content_hash('{"product":{"a":1},"actions":[{"t":"x","review_status":"VERIFIED","row_version":9}]}'));
select test.ok('worker content hash changes with content', regulatory.eaushadhi_worker_content_hash('{"product":{"a":1}}') <> regulatory.eaushadhi_worker_content_hash('{"product":{"a":2}}'));
select test.eq('worker content hash is 64 hex', length(regulatory.eaushadhi_worker_content_hash('{"product":{}}')), 64);

-- E11: stale row version. Projection reports the live workflow row_version; mutation RPCs compare it.
-- the live trg_set_updated_at trigger owns row_version (+1 per UPDATE); six updates take it 1 -> 7
do $d$ begin for i in 1..6 loop update regulatory.eaushadhi_product_workflow set updated_at = now() where product_id = 501; end loop; end $d$;
select test.eq('E11 row_version in the projection follows the workflow row', (select (regulatory.eaushadhi_readiness_json_v1(v)->>'row_version')::int from regulatory.v_eaushadhi_server_readiness_v1 v where product_id = 501), 7);
select test.seed_product(510, 'Support Stale', 'Ayurveda', 'Proprietary');
select test.put_object('supporting-document/510/S_V01.pdf', 1); select test.put_object('supporting-document/510/S_V02.pdf', 1);
select test.login(test.u('editor'));
select public.rpc_eaushadhi_register_supporting_document_v1(510, 'supporting-document/510/S_V01.pdf', 'S_V01.pdf', 'application/pdf', 1, repeat('1',64), null, 'first registration here', gen_random_uuid());
select test.raises('E11 stale expected asset id is rejected as STALE_ROW_VERSION', $q$select public.rpc_eaushadhi_register_supporting_document_v1(510, 'supporting-document/510/S_V02.pdf', 'S_V02.pdf', 'application/pdf', 1, repeat('2',64), 123456, 'stale replace attempt', gen_random_uuid())$q$, 'P0001', 'STALE_ROW_VERSION%');
select test.logout();

-- audit: append-only for API roles, actor is server derived, failed calls leave no audit row
select test.ok('audit event recorded the server-derived actor for document registration', exists (
  select 1 from regulatory.audit_event where entity_table = 'eaushadhi_product_document' and action = 'REGISTER_SUPPORTING_DOCUMENT' and actor_user_id = test.u('editor')) or
  exists (select 1 from regulatory.audit_event where entity_key like '%510%' and actor_user_id = test.u('editor')) or
  exists (select 1 from regulatory.audit_event where new_data::text like '%510%' and actor_user_id = test.u('editor')));
select test.login(test.u('editor'));
select test.raises('audit rows cannot be updated by API roles', $q$update regulatory.audit_event set action = 'X'$q$, '42501', '%permission denied%');
select test.raises('audit rows cannot be deleted by API roles', $q$delete from regulatory.audit_event$q$, '42501', '%permission denied%');
select test.raises('audit rows cannot be inserted directly by API roles', $q$insert into regulatory.audit_event(entity_schema,entity_table,action) values ('a','b','c')$q$, '42501', '%permission denied%');
select test.logout();
create temp table _cnt as select count(*) n from regulatory.audit_event;
grant select on _cnt to authenticated;
select test.login(test.u('editor'));
do $x$ begin perform public.rpc_eaushadhi_prepare_stage_rows_v1(array[510], 'x', gen_random_uuid()); exception when others then null; end $x$;
select test.logout();
select test.eq('a rejected call writes no audit row', (select count(*) from regulatory.audit_event), (select n from _cnt));
rollback;
