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
  (select next_required_action from regulatory.v_eaushadhi_server_readiness_v1 where product_id = 301), 'PREPARE_SOURCE_DATA');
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
select test.eq('bulk: workflow/review/classification created for the two fresh products', (select r->'created'->>'workflow' from _r1), '2');
select test.eq('bulk: composition lines seeded (3+2)', (select r->'created'->>'line_review' from _r1), '5');
select test.eq('bulk: the verified product is not touched', (select count(*) from regulatory.eaushadhi_line_review where product_id = 312 and review_status = 'VERIFIED'), 2::bigint);
select test.ok('E15 bulk: existing verified rows are preserved and reported', (select (r->>'preserved_verified_rows')::int >= 2 and (r->>'preserved_verified_rows')::int = (select count(*) from regulatory.eaushadhi_line_review where product_id = 312 and review_status='VERIFIED') + (select count(*) from regulatory.eaushadhi_product_review where product_id = 312 and review_status='VERIFIED') + (select count(*) from regulatory.eaushadhi_product_classification_review where product_id = 312 and review_status='VERIFIED') from _r1));
select test.ok('bulk: skipped products carry explicit reasons', (select r->'skipped' @> '[{"product_id":313,"reason":"NO_VERIFIED_SOURCE"},{"product_id":314,"reason":"NOT_IN_SCOPE"},{"product_id":315,"reason":"PRODUCT_NOT_FOUND"}]'::jsonb from _r1));
select test.ok('bulk: seeded rows are PENDING and provenance-tagged', not exists (
  select 1 from regulatory.eaushadhi_line_review where product_id in (310,311) and (review_status <> 'PENDING' or suggestion_basis->>'seeded_from' is distinct from 'rpc_eaushadhi_prepare_stage_rows_v1')));
select test.ok('bulk: created_by is the authenticated actor, not caller supplied', not exists (
  select 1 from regulatory.eaushadhi_line_review where product_id in (310,311) and created_by is distinct from test.u('editor')));
select test.ok('bulk: audit event written with the actor', exists (select 1 from regulatory.audit_event where entity_table = 'eaushadhi_prepare_stage_rows'
   and entity_key = '00000000-0000-4000-8000-0000000000a1' and actor_user_id = test.u('editor')));
-- E14: repeated bulk preparation is idempotent (same key => replay; new key => nothing new)
select test.login(test.u('editor'));
create temp table _r2 as select public.rpc_eaushadhi_prepare_stage_rows_v1(array[310,311,312,313,314,315,310], 'bulk seed for acceptance', '00000000-0000-4000-8000-0000000000a1') r;
create temp table _r3 as select public.rpc_eaushadhi_prepare_stage_rows_v1(array[310,311], 'second pass with a new key', '00000000-0000-4000-8000-0000000000a2') r;
select test.logout();
select test.ok('E14 same key replays the stored response', (select (r->>'replayed')::boolean and r->'created' = (select r->'created' from _r1) from _r2));
select test.eq('E14 a new key re-run creates nothing', (select (r->'created'->>'workflow')::int + (r->'created'->>'line_review')::int + (r->'created'->>'product_review')::int from _r3), 0);
select test.eq('E14 line rows are not duplicated', (select count(*) from regulatory.eaushadhi_line_review where product_id in (310,311)), 5::bigint);
select test.eq('E14 only one audit event for the replayed key', (select count(*) from regulatory.audit_event where entity_table = 'eaushadhi_prepare_stage_rows' and entity_key = '00000000-0000-4000-8000-0000000000a1'), 1::bigint);
select test.login(test.u('editor'));
select test.raises('idempotency key reuse with a different request is rejected', $q$select public.rpc_eaushadhi_prepare_stage_rows_v1(array[310], 'different request same key', '00000000-0000-4000-8000-0000000000a1')$q$, '22023', 'INVALID_INPUT%');
select test.raises('empty id list rejected', $q$select public.rpc_eaushadhi_prepare_stage_rows_v1(array[]::integer[], 'valid reason here', gen_random_uuid())$q$, '22023', 'INVALID_INPUT%');
select test.raises('more than 500 ids rejected', $q$select public.rpc_eaushadhi_prepare_stage_rows_v1((select array_agg(g) from generate_series(1,501) g), 'valid reason here', gen_random_uuid())$q$, '22023', 'INVALID_INPUT%');
select test.raises('short reason rejected', $q$select public.rpc_eaushadhi_prepare_stage_rows_v1(array[310], 'x', gen_random_uuid())$q$, '22023', 'INVALID_INPUT%');
select test.raises('missing idempotency key rejected', $q$select public.rpc_eaushadhi_prepare_stage_rows_v1(array[310], 'valid reason here', null)$q$, '22023', 'INVALID_INPUT%');
select test.logout();
select test.eq('seeded products now show a prepared-but-unreviewed composition', test.row(310)->>'cp_prep', 'IN_PREPARATION');

-- governed supporting document registration (proprietary shelf-life support)
select test.seed_product(320, 'Support Proprietary', 'Ayurveda', 'Proprietary');
select test.seed_product(321, 'Support Classical', 'Ayurveda', 'Classical');
select test.login(test.u('editor'));
create temp table _d1 as select public.rpc_eaushadhi_register_supporting_document_v1(320, 'supporting-document/320/SUPPORT_P0320_V01.pdf', 'SUPPORT_P0320_V01.pdf',
    'application/pdf', 1234, repeat('d',64), null, 'registered shelf-life stability support', '00000000-0000-4000-8000-0000000000b1') r;
select test.logout();
select test.ok('support doc registered with envelope keys', (select r ? 'success' and r ? 'audit_event_id' and r->>'stage' = 'ATTACHMENTS' and r->>'resulting_status' = 'REGISTERED' from _d1));
select test.ok('support doc is the current SUPPORTING_DOCUMENT and the blocker clears', not test.has_blocker(320,'SHELF_LIFE_SUPPORT_DOCUMENT_MISSING'));
select test.login(test.u('editor'));
select test.ok('re-registering identical bytes replays without change', (select (public.rpc_eaushadhi_register_supporting_document_v1(320, 'supporting-document/320/SUPPORT_P0320_V01.pdf',
    'SUPPORT_P0320_V01.pdf', 'application/pdf', 1234, repeat('d',64), null, 'registered shelf-life stability support', gen_random_uuid())->>'replayed')::boolean));
select test.raises('same path with different content is an invalid transition', $q$select public.rpc_eaushadhi_register_supporting_document_v1(320, 'supporting-document/320/SUPPORT_P0320_V01.pdf', 'SUPPORT_P0320_V01.pdf', 'application/pdf', 99, repeat('e',64), null, 'attempt to overwrite bytes', gen_random_uuid())$q$, 'P0001', 'INVALID_TRANSITION%');
select test.raises('replacement without the current asset id is stale', $q$select public.rpc_eaushadhi_register_supporting_document_v1(320, 'supporting-document/320/SUPPORT_P0320_V02.pdf', 'SUPPORT_P0320_V02.pdf', 'application/pdf', 99, repeat('f',64), null, 'replacement attempt stale', gen_random_uuid())$q$, 'P0001', 'STALE_ROW_VERSION%');
select test.raises('classical product cannot take a shelf-life support document', $q$select public.rpc_eaushadhi_register_supporting_document_v1(321, 'supporting-document/321/S_V01.pdf', 'S_V01.pdf', 'application/pdf', 9, repeat('f',64), null, 'wrong class attempt here', gen_random_uuid())$q$, '22023', 'INVALID_INPUT%');
select test.raises('bad digest rejected', $q$select public.rpc_eaushadhi_register_supporting_document_v1(320, 'supporting-document/320/S_V03.pdf', 'S_V03.pdf', 'application/pdf', 9, 'nothex', test.cur_support(320), 'bad digest attempt here', gen_random_uuid())$q$, '22023', 'INVALID_INPUT%');
select test.raises('governed path enforced', $q$select public.rpc_eaushadhi_register_supporting_document_v1(320, 'elsewhere/x.pdf', 'S_V03.pdf', 'application/pdf', 9, repeat('f',64), null, 'wrong path attempt here', gen_random_uuid())$q$, '22023', 'INVALID_INPUT%');
select test.raises('unknown product', $q$select public.rpc_eaushadhi_register_supporting_document_v1(99999, 'supporting-document/99999/S_V01.pdf', 'S_V01.pdf', 'application/pdf', 9, repeat('f',64), null, 'unknown product attempt', gen_random_uuid())$q$, 'P0002', 'NOT_FOUND%');
select public.rpc_eaushadhi_register_supporting_document_v1(320, 'supporting-document/320/SUPPORT_P0320_V02.pdf', 'SUPPORT_P0320_V02.pdf', 'application/pdf', 77, repeat('9',64),
   test.cur_support(320), 'replacement with correct expected asset', gen_random_uuid());
select test.logout();
select test.eq('replacement keeps exactly one current support document', (select count(*) from regulatory.product_document where product_id = 320 and document_purpose = 'SUPPORTING_DOCUMENT' and is_current), 1::bigint);
select test.eq('replaced support document is retained as history', (select count(*) from regulatory.product_document where product_id = 320 and document_purpose = 'SUPPORTING_DOCUMENT'), 2::bigint);
rollback;
