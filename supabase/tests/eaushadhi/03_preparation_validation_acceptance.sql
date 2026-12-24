-- 03 — preparation, validation, terminology, attachments, bulk preparation (edge cases 5,6,7,8,14,15)
\set ON_ERROR_STOP on
set client_min_messages = notice;
begin;
select test.seed_users();
create or replace function test.cur_support(p_pid integer) returns bigint language sql security definer as $f$
  select document_asset_id from regulatory.product_document where product_id = p_pid and document_purpose = 'SUPPORTING_DOCUMENT' and is_current $f$;
grant execute on function test.cur_support(integer) to authenticated;
-- E5: missing required attachment
select test.seed_product(301, 'No Copy Product');
select test.seed_dossier_complete(301, false);
select test.ok('E5 missing approved copy is a named blocker', test.has_blocker(301,'APPROVED_PRODUCT_COPY_MISSING'));
select test.eq('E5 attachment counts 0/1 for classical', (test.row(301)->>'att_complete')||'/'||(test.row(301)->>'att_required'), '0/1');
select test.eq('E5 next action is document registration once source is otherwise prepared',
  (select next_required_action from regulatory.v_eaushadhi_server_readiness_v1 where product_id = 301), 'ENTER_PRODUCT_INFORMATION');  -- EA-NATIVE-PREP: was PREPARE_SOURCE_DATA
-- proprietary requires the shelf-life support document as well (assumption A1)
select test.seed_product(302, 'Proprietary No Support', 'Siddha', 'Proprietary');
select test.seed_dossier_complete(302, true);
select test.ok('A1 proprietary without support doc is blocked', test.has_blocker(302,'SHELF_LIFE_SUPPORT_DOCUMENT_MISSING'));
select test.eq('A1 proprietary attachment counts 1/2', (test.row(302)->>'att_complete')||'/'||(test.row(302)->>'att_required'), '1/2');
-- E6: invalid / mismatched document bytes -> asset without a digest is not accepted as complete
select test.seed_product(303, 'Bad Digest Product');
select test.seed_dossier_complete(303, false);
insert into regulatory.document_asset(document_type, storage_bucket, storage_path, original_file_name, mime_type, content_sha256)
  values ('APPROVED_PRODUCT_COPY','eaushadhi-evidence','approved-product-copy/303/x.pdf','x.pdf','application/pdf', null);
insert into regulatory.product_document(product_id, document_asset_id, document_purpose) values (303, currval('regulatory.document_asset_id_seq'), 'APPROVED_PRODUCT_COPY');
select test.ok('E6 asset without digest is INTEGRITY_UNVERIFIED not complete', test.has_blocker(303,'ATTACHMENT_INTEGRITY_UNVERIFIED') and (test.row(303)->>'att_complete')::int = 0);
select test.raises('E6 malformed digest cannot even be stored', $q$update regulatory.document_asset set content_sha256 = 'zz' where storage_path = 'approved-product-copy/303/x.pdf'$q$, '23514', null);
update regulatory.document_asset set is_active = false, content_sha256 = repeat('c',64) where storage_path = 'approved-product-copy/303/x.pdf';
select test.ok('E6 inactive asset is not complete', test.has_blocker(303,'ATTACHMENT_INTEGRITY_UNVERIFIED'));
-- E7/E8: terminology
select test.seed_product(304, 'No Mapping Product');
select test.seed_resolution(304);
select test.seed_composition(304, 3, 'PENDING', 'NONE');
select test.eq('E7 no reference => terminology MISSING_MAPPING', test.row(304)->>'terminology_status', 'MISSING_MAPPING');
select test.ok('E7 missing mapping blocker, lines counted', test.has_blocker(304,'TERMINOLOGY_MAPPING_MISSING') and (test.row(304)->>'terminology_missing_lines')::int = 3);
select test.seed_product(305, 'Candidate Mapping Product');
select test.seed_resolution(305);
select test.seed_composition(305, 2, 'PENDING', 'CANDIDATE');
select test.eq('E8 draft mapping => CANDIDATE_ONLY (never VERIFIED)', test.row(305)->>'terminology_status', 'CANDIDATE_ONLY');
select test.ok('E8 candidate is pending verification, not missing data', test.has_blocker(305,'PENDING_VERIFICATION:TERMINOLOGY_MAPPING_CANDIDATE_ONLY') and not test.has_blocker(305,'TERMINOLOGY_MAPPING_MISSING'));
select test.ok('E8 candidate lines are not counted complete', (test.row(305)->>'cp_complete')::int = 0);
select test.eq('E8 the candidate mapping stays DRAFT after every projection and bulk call',
  (select mapping_status from regulatory.term_portal_mapping where controlled_term_id = test.ref_term('CANDIDATE')), 'DRAFT');
-- alias path: raw reference text resolved through a VERIFIED alias + VERIFIED mapping
select test.seed_product(306, 'Alias Path Product');
select test.seed_resolution(306);
insert into regulatory.source_composition_line(source_import_id, source_row_no, source_product_name, matched_product_id, match_status, raw_reference_text) values (306, 1, 'P306', 306, 'AUTO_MATCHED', '  Sahasrayogam  ');
insert into regulatory.controlled_term_alias(domain_code, controlled_term_id, alias_text, mapping_status, verified_by, verified_at)
  values ('REFERENCE_WORK', test.ref_term('VERIFIED'), 'Sahasrayogam', 'VERIFIED', test.u('approver'), now());
insert into regulatory.eaushadhi_line_review(source_composition_line_id, product_id, selected_ingredient_type_option_id, selected_ingredient_form_option_id,
   selected_part_used_option_id, selected_measurement_option_id)
  select id, 306, test.opt('INGREDIENT_TYPE'), test.opt('INGREDIENT_FORM'), test.opt('PART_USED'), test.opt('MEASUREMENT_UNIT') from regulatory.source_composition_line where matched_product_id = 306;
select test.eq('alias path: verified alias + mapping => VERIFIED', test.row(306)->>'terminology_status', 'VERIFIED');
update regulatory.controlled_term_alias set mapping_status = 'DRAFT', verified_by = null, verified_at = null where alias_key = 'sahasrayogam';
select test.eq('alias path: draft alias => CANDIDATE_ONLY', test.row(306)->>'terminology_status', 'CANDIDATE_ONLY');

-- bulk preparation (E14 repeated, E15 preserves verified data)
select test.seed_product(310, 'Bulk A'); select test.seed_resolution(310); select test.seed_composition(310, 3, 'PENDING', 'NONE', false);
select test.seed_product(311, 'Bulk B'); select test.seed_resolution(311); select test.seed_composition(311, 2, 'PENDING', 'NONE', false);
select test.seed_product(312, 'Bulk Verified'); select test.seed_resolution(312); select test.seed_pd(312, 'VERIFIED'); select test.seed_composition(312, 2, 'VERIFIED');
select test.seed_product(313, 'Bulk No Source');
select test.seed_product(314, 'Bulk Held', 'Ayurveda', 'Classical', false); select test.seed_resolution(314);
select test.login(test.u('editor'));
create temp table _r1 as select public.rpc_eaushadhi_prepare_stage_rows_v1(array[310,311,312,313,314,315,310], 'bulk seed for acceptance', '00000000-0000-4000-8000-0000000000a1') r;
select test.logout();
select test.eq('bulk: workflow/review/classification created for the three fresh in-scope products (the sourceless 313 is now preparable)', (select r->'created'->>'workflow' from _r1), '3');
-- EA-NATIVE-PREP intentional changes (legacy bulk preparation): it no longer needs a verified source resolution and never promotes imported lines
-- into the working composition (membership is an explicit act, never inferred from an import).
select test.eq('bulk: no composition line is seeded from imports', (select r->'created'->>'line_review' from _r1), '0');
select test.eq('bulk: the verified product is not touched', (select count(*) from regulatory.eaushadhi_line_review where product_id = 312 and review_status = 'VERIFIED'), 2::bigint);
select test.ok('E15 bulk: existing verified rows are preserved and reported', (select (r->>'preserved_verified_rows')::int >= 2 and (r->>'preserved_verified_rows')::int = (select count(*) from regulatory.eaushadhi_line_review where product_id = 312 and review_status='VERIFIED') + (select count(*) from regulatory.eaushadhi_product_review where product_id = 312 and review_status='VERIFIED') + (select count(*) from regulatory.eaushadhi_product_classification_review where product_id = 312 and review_status='VERIFIED') from _r1));
select test.ok('bulk: skipped products carry explicit reasons (a licensed product without a source is now preparable)', (select r->'skipped' @> '[{"product_id":314,"reason":"NOT_IN_SCOPE"},{"product_id":315,"reason":"PRODUCT_NOT_FOUND"}]'::jsonb and not (r->'skipped' @> '[{"product_id":313}]'::jsonb) from _r1));
select test.ok('bulk: imported lines were not turned into working-composition members', not exists (select 1 from regulatory.eaushadhi_line_review where product_id in (310,311)));
select test.ok('bulk: created_by is the authenticated actor, not caller supplied', not exists (
  select 1 from regulatory.eaushadhi_product_workflow where product_id in (310,311) and created_by is distinct from test.u('editor')));
select test.ok('bulk: audit event written with the actor', exists (select 1 from regulatory.audit_event where entity_table = 'eaushadhi_prepare_stage_rows'
   and entity_key = '00000000-0000-4000-8000-0000000000a1' and actor_user_id = test.u('editor')));
-- E14: repeated bulk preparation is idempotent (same key => replay; new key => nothing new)
select test.login(test.u('editor'));
create temp table _r2 as select public.rpc_eaushadhi_prepare_stage_rows_v1(array[310,311,312,313,314,315,310], 'bulk seed for acceptance', '00000000-0000-4000-8000-0000000000a1') r;
create temp table _r3 as select public.rpc_eaushadhi_prepare_stage_rows_v1(array[310,311], 'second pass with a new key', '00000000-0000-4000-8000-0000000000a2') r;
select test.logout();
select test.ok('E14 same key replays the stored response', (select (r->>'replayed')::boolean and r->'created' = (select r->'created' from _r1) from _r2));
select test.eq('E14 a new key re-run creates nothing', (select (r->'created'->>'workflow')::int + (r->'created'->>'line_review')::int + (r->'created'->>'product_review')::int from _r3), 0);
select test.eq('E14 no line rows are created by repeated bulk preparation (membership is never inferred from imports)', (select count(*) from regulatory.eaushadhi_line_review where product_id in (310,311)), 0::bigint);
select test.eq('E14 only one audit event for the replayed key', (select count(*) from regulatory.audit_event where entity_table = 'eaushadhi_prepare_stage_rows' and entity_key = '00000000-0000-4000-8000-0000000000a1'), 1::bigint);
select test.login(test.u('editor'));
select test.raises('idempotency key reuse with a different request is rejected', $q$select public.rpc_eaushadhi_prepare_stage_rows_v1(array[310], 'different request same key', '00000000-0000-4000-8000-0000000000a1')$q$, '22023', 'INVALID_INPUT%');
select test.raises('empty id list rejected', $q$select public.rpc_eaushadhi_prepare_stage_rows_v1(array[]::integer[], 'valid reason here', gen_random_uuid())$q$, '22023', 'INVALID_INPUT%');
select test.raises('more than 500 ids rejected', $q$select public.rpc_eaushadhi_prepare_stage_rows_v1((select array_agg(g) from generate_series(1,501) g), 'valid reason here', gen_random_uuid())$q$, '22023', 'INVALID_INPUT%');
select test.raises('short reason rejected', $q$select public.rpc_eaushadhi_prepare_stage_rows_v1(array[310], 'x', gen_random_uuid())$q$, '22023', 'INVALID_INPUT%');
select test.raises('missing idempotency key rejected', $q$select public.rpc_eaushadhi_prepare_stage_rows_v1(array[310], 'valid reason here', null)$q$, '22023', 'INVALID_INPUT%');
select test.logout();
select test.eq('prepared products with imported lines but no working composition show the composition as not started', test.row(310)->>'cp_prep', 'NOT_STARTED');

-- governed supporting document registration (A1: proprietary shelf-life support; bytes must be trusted-verified)
select test.seed_product(320, 'Support Proprietary', 'Ayurveda', 'Proprietary');
select test.seed_product(321, 'Support Classical', 'Ayurveda', 'Classical');
select test.login(test.u('editor'));
select test.raises('A1 registration without an uploaded object is refused', $q$select public.rpc_eaushadhi_register_supporting_document_v1(320, 'supporting-document/320/SUPPORT_P0320_V01.pdf', 'SUPPORT_P0320_V01.pdf', 'application/pdf', 1234, repeat('d',64), null, 'registered shelf-life stability support', gen_random_uuid())$q$, 'P0002', 'MISSING_EVIDENCE%');
select test.logout();
select test.put_object('supporting-document/320/SUPPORT_P0320_V01.pdf', 1234, 'v1');
select test.login(test.u('editor'));
select test.raises('A1 stated size must equal the stored object size', $q$select public.rpc_eaushadhi_register_supporting_document_v1(320, 'supporting-document/320/SUPPORT_P0320_V01.pdf', 'SUPPORT_P0320_V01.pdf', 'application/pdf', 1235, repeat('d',64), null, 'registered shelf-life stability support', gen_random_uuid())$q$, '22023', 'INVALID_INPUT%');
create temp table _d1 as select public.rpc_eaushadhi_register_supporting_document_v1(320, 'supporting-document/320/SUPPORT_P0320_V01.pdf', 'SUPPORT_P0320_V01.pdf',
    'application/pdf', 1234, repeat('d',64), null, 'registered shelf-life stability support', '00000000-0000-4000-8000-0000000000b1') r;
select test.logout();
select test.ok('support doc registered with envelope keys', (select r ? 'success' and r ? 'audit_event_id' and r->>'stage' = 'ATTACHMENTS' and r->>'resulting_status' = 'REGISTERED_UNVERIFIED' and r->>'integrity_state' = 'REGISTERED_UNVERIFIED' from _d1));
select test.ok('A1 registration clears MISSING but a registered document is NOT yet verified evidence', not test.has_blocker(320,'SHELF_LIFE_SUPPORT_DOCUMENT_MISSING') and test.has_blocker(320,'SHELF_LIFE_SUPPORT_DOCUMENT_BYTES_UNVERIFIED'));
select test.eq('A1 registered-but-unverified is reported as such, never as complete', test.rj(320)->'attachment_status'->>'shelf_life_support_document', 'REGISTERED_UNVERIFIED');
select test.ok('A1 registered-but-unverified is not counted toward attachment completeness', (select (r->'attachment_status'->>'complete_count')::int from (select regulatory.eaushadhi_readiness_json_v1(v) r from regulatory.v_eaushadhi_server_readiness_v1 v where product_id = 320) q) < 2);
select test.login(test.u('editor'));
select test.ok('re-registering identical bytes replays without change', (select (public.rpc_eaushadhi_register_supporting_document_v1(320, 'supporting-document/320/SUPPORT_P0320_V01.pdf',
    'SUPPORT_P0320_V01.pdf', 'application/pdf', 1234, repeat('d',64), null, 'registered shelf-life stability support', gen_random_uuid())->>'replayed')::boolean));
select test.raises('same path with different content is an invalid transition', $q$select public.rpc_eaushadhi_register_supporting_document_v1(320, 'supporting-document/320/SUPPORT_P0320_V01.pdf', 'SUPPORT_P0320_V01.pdf', 'application/pdf', 1234, repeat('e',64), null, 'attempt to overwrite bytes', gen_random_uuid())$q$, 'P0001', 'INVALID_TRANSITION%');
select test.raises('replacement without the current asset id is stale', $q$select public.rpc_eaushadhi_register_supporting_document_v1(320, 'supporting-document/320/SUPPORT_P0320_V02.pdf', 'SUPPORT_P0320_V02.pdf', 'application/pdf', 99, repeat('f',64), null, 'replacement attempt stale', gen_random_uuid())$q$, 'P0002', 'MISSING_EVIDENCE%');
select test.logout();
select test.put_object('supporting-document/320/SUPPORT_P0320_V02.pdf', 99, 'v1');
select test.put_object('supporting-document/321/S_V01.pdf', 9, 'v1');
select test.put_object('supporting-document/320/NOTPDF_V01.pdf', 9, 'v1', 'image/png');
select test.login(test.u('editor'));
select test.raises('replacement without the current asset id is stale (object present)', $q$select public.rpc_eaushadhi_register_supporting_document_v1(320, 'supporting-document/320/SUPPORT_P0320_V02.pdf', 'SUPPORT_P0320_V02.pdf', 'application/pdf', 99, repeat('f',64), null, 'replacement attempt stale', gen_random_uuid())$q$, 'P0001', 'STALE_ROW_VERSION%');
select test.raises('classical product cannot take a shelf-life support document', $q$select public.rpc_eaushadhi_register_supporting_document_v1(321, 'supporting-document/321/S_V01.pdf', 'S_V01.pdf', 'application/pdf', 9, repeat('f',64), null, 'wrong class attempt here', gen_random_uuid())$q$, '22023', 'INVALID_INPUT%');
select test.raises('bad digest rejected', $q$select public.rpc_eaushadhi_register_supporting_document_v1(320, 'supporting-document/320/S_V03.pdf', 'S_V03.pdf', 'application/pdf', 9, 'nothex', test.cur_support(320), 'bad digest attempt here', gen_random_uuid())$q$, '22023', 'INVALID_INPUT%');
select test.raises('governed path enforced', $q$select public.rpc_eaushadhi_register_supporting_document_v1(320, 'elsewhere/x.pdf', 'S_V03.pdf', 'application/pdf', 9, repeat('f',64), null, 'wrong path attempt here', gen_random_uuid())$q$, '22023', 'INVALID_INPUT%');
select test.raises('A1 a stored object that is not a PDF is refused', $q$select public.rpc_eaushadhi_register_supporting_document_v1(320, 'supporting-document/320/NOTPDF_V01.pdf', 'NOTPDF_V01.pdf', 'application/pdf', 9, repeat('f',64), test.cur_support(320), 'non pdf object attempt', gen_random_uuid())$q$, '22023', 'INVALID_INPUT%');
select test.raises('unknown product', $q$select public.rpc_eaushadhi_register_supporting_document_v1(99999, 'supporting-document/99999/S_V01.pdf', 'S_V01.pdf', 'application/pdf', 9, repeat('f',64), null, 'unknown product attempt', gen_random_uuid())$q$, 'P0002', 'NOT_FOUND%');
select public.rpc_eaushadhi_register_supporting_document_v1(320, 'supporting-document/320/SUPPORT_P0320_V02.pdf', 'SUPPORT_P0320_V02.pdf', 'application/pdf', 99, repeat('9',64),
   test.cur_support(320), 'replacement with correct expected asset', gen_random_uuid());
select test.logout();
select test.eq('replacement keeps exactly one current support document', (select count(*) from regulatory.product_document where product_id = 320 and document_purpose = 'SUPPORTING_DOCUMENT' and is_current), 1::bigint);
select test.eq('replaced support document is retained as history', (select count(*) from regulatory.product_document where product_id = 320 and document_purpose = 'SUPPORTING_DOCUMENT'), 2::bigint);

-- A1 trusted byte verification: only the service-role recorder can turn a claim into verified evidence
select test.login(test.u('editor'));
select test.raises('A1 an authenticated user cannot record a byte check', $q$select regulatory.eaushadhi_support_doc_record_byte_check_v1(1, gen_random_uuid(), 'v1', repeat('9',64), 99)$q$, '42501', '%permission denied%');
select test.logout();
select test.login_anon();
select test.raises('A1 anon cannot record a byte check', $q$select regulatory.eaushadhi_support_doc_record_byte_check_v1(1, gen_random_uuid(), 'v1', repeat('9',64), 99)$q$, '42501', '%permission denied%');
select test.logout();
create temp table _a2 as select document_asset_id a, (metadata_json->>'storage_object_id')::uuid o from regulatory.product_document pd join regulatory.document_asset da on da.id = pd.document_asset_id where pd.product_id = 320 and pd.is_current and pd.document_purpose = 'SUPPORTING_DOCUMENT';
select test.eq('A1 digest mismatch is recorded as BYTES_MISMATCH and keeps the blocker', (select regulatory.eaushadhi_support_doc_record_byte_check_v1(a, o, 'v1', repeat('a',64), 99)->>'integrity_status' from _a2), 'BYTES_MISMATCH');
select test.ok('A1 actual integrity failure is an explicit blocker, never complete', test.has_blocker(320,'SHELF_LIFE_SUPPORT_DOCUMENT_INTEGRITY_FAILED') and test.rj(320)->'attachment_status'->>'shelf_life_support_document' = 'BYTES_MISMATCH');
select test.raises('A1 a recorded result cannot be flipped', format($q$select regulatory.eaushadhi_support_doc_record_byte_check_v1(%s, %L, 'v1', repeat('9',64), 99)$q$, (select a from _a2), (select o from _a2)), 'P0001', 'INVALID_TRANSITION%');
select test.raises('A1 a byte check against a changed object version is refused', format($q$select regulatory.eaushadhi_support_doc_record_byte_check_v1(%s, %L, 'v2', repeat('9',64), 99)$q$, (select a from _a2), (select o from _a2)), 'P0001', 'OBJECT_CHANGED%');
-- a fresh replacement verified correctly clears the blocker
select test.put_object('supporting-document/320/SUPPORT_P0320_V03.pdf', 55, 'v1');
select test.login(test.u('editor'));
select public.rpc_eaushadhi_register_supporting_document_v1(320, 'supporting-document/320/SUPPORT_P0320_V03.pdf', 'SUPPORT_P0320_V03.pdf', 'application/pdf', 55, repeat('3',64), test.cur_support(320), 'replace after failed verification', gen_random_uuid());
select test.logout();
create temp table _a3 as select document_asset_id a, (metadata_json->>'storage_object_id')::uuid o from regulatory.product_document pd join regulatory.document_asset da on da.id = pd.document_asset_id where pd.product_id = 320 and pd.is_current and pd.document_purpose = 'SUPPORTING_DOCUMENT';
select test.eq('A1 matching trusted digest verifies the bytes', (select regulatory.eaushadhi_support_doc_record_byte_check_v1(a, o, 'v1', repeat('3',64), 55)->>'integrity_status' from _a3), 'VERIFIED_BYTES');
select test.eq('A1 the same result recorded again is an idempotent replay', (select (regulatory.eaushadhi_support_doc_record_byte_check_v1(a, o, 'v1', repeat('3',64), 55)->>'replayed')::boolean from _a3), true);
select test.ok('A1 verified support document clears every support blocker', not test.has_blocker(320,'SHELF_LIFE_SUPPORT_DOCUMENT_BYTES_UNVERIFIED') and not test.has_blocker(320,'SHELF_LIFE_SUPPORT_DOCUMENT_INTEGRITY_FAILED') and not test.has_blocker(320,'SHELF_LIFE_SUPPORT_DOCUMENT_MISSING') and test.rj(320)->'attachment_status'->>'shelf_life_support_document' = 'VERIFIED');
select test.eq('A1 byte-check audit trail exists (verified + mismatch)', (select count(*) from regulatory.audit_event where entity_table = 'eaushadhi_supporting_document' and new_data->>'event' like 'SUPPORT_DOC_BYTES_%'), 2::bigint);
-- the object changing after verification invalidates it
update storage.objects set version = 'v2' where bucket_id = 'eaushadhi-evidence' and name = 'supporting-document/320/SUPPORT_P0320_V03.pdf';
select test.ok('A1 verified document whose object changed afterwards is flagged OBJECT_CHANGED', test.has_blocker(320,'SHELF_LIFE_SUPPORT_DOCUMENT_INTEGRITY_FAILED') and test.rj(320)->'attachment_status'->>'shelf_life_support_document' = 'OBJECT_CHANGED');
update storage.objects set version = 'v1' where bucket_id = 'eaushadhi-evidence' and name = 'supporting-document/320/SUPPORT_P0320_V03.pdf';
select test.eq('A1 restoring the identical object restores VERIFIED', test.rj(320)->'attachment_status'->>'shelf_life_support_document', 'VERIFIED');
delete from storage.objects where bucket_id = 'eaushadhi-evidence' and name = 'supporting-document/320/SUPPORT_P0320_V03.pdf';
select test.ok('A1 verified document whose object disappeared is flagged OBJECT_MISSING', test.has_blocker(320,'SHELF_LIFE_SUPPORT_DOCUMENT_INTEGRITY_FAILED') and test.rj(320)->'attachment_status'->>'shelf_life_support_document' = 'OBJECT_MISSING');

-- A1 scope: Classical products are never blocked by the supporting-document requirement
select test.seed_product(322, 'Classical Needs No Support', 'Ayurveda', 'Classical'); select test.seed_dossier_complete(322, true);
select test.ok('A1 classical product with only the approved copy has no attachment blocker', cardinality((select att_blockers from regulatory.v_eaushadhi_server_readiness_v1 where product_id = 322)) = 0
   and test.rj(322)->'attachment_status'->>'shelf_life_support_document' = 'NOT_REQUIRED' and (test.rj(322)->'attachment_status'->>'required_count')::int = 1);
select test.seed_product(323, 'Proprietary Needs Two', 'Ayurveda', 'Proprietary'); select test.seed_dossier_complete(323, true);
select test.ok('A1 proprietary product needs two attachments and lacks the second', (test.rj(323)->'attachment_status'->>'required_count')::int = 2 and test.has_blocker(323,'SHELF_LIFE_SUPPORT_DOCUMENT_MISSING'));
select test.seed_product(324, 'Proprietary Missing Copy', 'Ayurveda', 'Proprietary');
rollback;
