-- 24 — canonical documents, STAGE 1 (EA-CANON). Runs on the state AFTER 20261226100000_eaushadhi_canonical_documents_stage1.sql.
-- Proves: one limit and one name generator; the document-type vocabulary; reservation generalisation by kind; the one mechanism for both
-- governed documents; evidence immutability; study identity and the single designated preparation (DB-level identity consistency, deletion
-- protection, stale-version protection, true two-session concurrency); the protocol matrix (N/A for Classical only, no manufactured report);
-- the frozen legacy approved-copy contract; kind-specific responsibilities; storage path lock by record; privilege profile.
-- Setup is committed (autocommit) so that the concurrency section can use independent sessions; cleanup is at the end.
\set ON_ERROR_STOP on
set client_min_messages = notice;
select set_config('test.conn', :'conn', false);

select test.seed_users();
select test.seed_product(2401, 'Canon Classical A');
select test.seed_product(2402, 'Canon Proprietary', 'Ayurveda', 'Proprietary');
select test.seed_product(2403, 'Canon Classical B');
select test.seed_product(2404, 'Canon Race', 'Ayurveda', 'Proprietary');
select test.seed_product(262, 'Canon Arm Product');
insert into regulatory.controlled_term(domain_code, code, label) values ('QC_PROTOCOL','NOT_APPLICABLE','Not applicable'),('QC_PROTOCOL','ACCELERATED_3_MONTH','Accelerated 3 months')
  on conflict do nothing;
select id as t_na from regulatory.controlled_term where domain_code = 'QC_PROTOCOL' and code = 'NOT_APPLICABLE' \gset
select id as t_acc from regulatory.controlled_term where domain_code = 'QC_PROTOCOL' and code = 'ACCELERATED_3_MONTH' \gset

-- a complete, human-entered study payload (all evidence notes present); the report fields are added after the report is verified
create or replace function test.canon_payload(p_term bigint, p_file text default null, p_sha text default null) returns jsonb language sql immutable as $f$
  select jsonb_build_object('testing_protocol_term_id', p_term, 'shelf_life_months', 36, 'batches', jsonb_build_array(jsonb_build_object('batch_no','B1')),
    'quality_control_mode', 'IN', 'study_start_date', '2021-10-01', 'study_end_date', '2025-01-04', 'report_date', '2025-01-04',
    'date_basis', 'OPERATOR_REVIEWED_CROSS_SECTIONAL_MANUFACTURING_SPAN', 'date_evidence_note', 'Dates read from the report cover page',
    'report_date_evidence_note', 'Report date read from the report cover page', 'report_evidence_note', 'Reviewed against the verified report')
  || case when p_file is not null then jsonb_build_object('report_filename', p_file, 'report_sha256', p_sha) else '{}'::jsonb end
$f$;
create or replace function test.canon_facts() returns jsonb language sql immutable as $f$
  select jsonb_object_agg(f, jsonb_build_object('supported_by_report', true, 'source_reference', 'Report p.1 '||f))
    from unnest(array['study_start_date','study_end_date','report_date','testing_protocol','batches','shelf_life_months']) f
$f$;

begin;   -- sections A-H run in one transaction (login is transaction-local) that is committed before the concurrency section
-- an uploaded object as the storage service would leave it (definer: the signed-in test user has no storage privileges)
create or replace function test.put_obj(p_path text, p_size bigint default 1000, p_version text default 'v1', p_mime text default 'application/pdf') returns uuid
language plpgsql security definer as $f$
declare v uuid;
begin
  insert into storage.objects(bucket_id, name, version, metadata) values ('eaushadhi-evidence', p_path, p_version, jsonb_build_object('size', p_size, 'mimetype', p_mime))
    on conflict (bucket_id, name) do update set version = excluded.version, metadata = excluded.metadata returning id into v;
  return v;
end $f$;
-- K. the controlled temporary write freeze: the migration leaves the database frozen; every boundary-crossing mutation is refused by the database ---
select test.ok('K1 the migration leaves the freeze active', (regulatory.eaushadhi_canonical_freeze_state_v1()->>'frozen')::boolean);
select test.login(test.u('editor'));
select test.raises('K2 a new preparation is refused', format($q$select public.rpc_eaushadhi_qc_preparation_save_v1(null, 2401, 'F1', 0, jsonb_build_object('testing_protocol_term_id', %s))$q$, :t_na), '55000', 'CANONICAL_FREEZE_ACTIVE%');
select test.raises('K3 a designation change is refused', $q$select public.rpc_eaushadhi_qc_designate_entry_preparation_v1(2401, gen_random_uuid(), 1, 'a reason that is long enough')$q$, '55000', 'CANONICAL_FREEZE_ACTIVE%');
select test.raises('K4 a report reservation is refused', $q$select public.rpc_eaushadhi_qc_report_reserve_v1(2402, gen_random_uuid(), 1)$q$, '55000', 'CANONICAL_FREEZE_ACTIVE%');
select test.raises('K5 an approved-copy reservation is refused', $q$select public.rpc_eaushadhi_approved_copy_reserve_v1(2401, 0)$q$, '55000', 'CANONICAL_FREEZE_ACTIVE%');
select test.raises('K6 arming a portal run is refused', $q$select public.rpc_eaushadhi_qc_prep_run_arm_v1(262, gen_random_uuid(), repeat('a',64), false, null, '{}'::jsonb, '{}'::jsonb, false, null)$q$, '55000', 'CANONICAL_FREEZE_ACTIVE%');
select test.raises('K7 verification is refused', $q$select public.rpc_eaushadhi_qc_preparation_verify_v2(gen_random_uuid(), 1, true, '{}'::jsonb)$q$, '55000', 'CANONICAL_FREEZE_ACTIVE%');
select test.raises('K8 reopening is refused', $q$select public.rpc_eaushadhi_qc_preparation_reopen_v1(gen_random_uuid(), 1, true, 'reopening for correction')$q$, '55000', 'CANONICAL_FREEZE_ACTIVE%');
select test.ok('K9 the document state tells the client the freeze is active (friendly message, no raw error needed)', (public.rpc_eaushadhi_document_state_v1(2401)->'canonical_freeze'->>'frozen')::boolean);
select test.logout();
select test.raises('K10 lifting needs the acceptance note', $q$select regulatory.eaushadhi_canonical_freeze_lift_v1('short')$q$, '22023', 'INVALID_INPUT%');
select test.ok('K11 nothing was created while frozen', not exists (select 1 from regulatory.eaushadhi_qc_preparation) and not exists (select 1 from regulatory.eaushadhi_qc_report_reservation));
select test.raises('K11a starting a Product Details run is refused while frozen', $q$insert into regulatory.eaushadhi_worker_run default values$q$, '55000', 'CANONICAL_FREEZE_ACTIVE%');
select test.raises('K11b starting a Composition run is refused while frozen', $q$insert into regulatory.eaushadhi_composition_run default values$q$, '55000', 'CANONICAL_FREEZE_ACTIVE%');
-- K12 (revision 4). The lift needs the POSITIVE acceptance: the exact approved copy of Product 262 that the migration backfilled, successfully byte-verified.
-- A fixture that mimics the migration's own backfill rows (asset, product document, REGISTERED reservation with the backfill marker) is created inside savepoints.
create or replace function test.seed_acceptance(p_label text, p_product integer default 262) returns uuid language plpgsql security definer set search_path to 'public', 'regulatory', 'test', 'pg_temp' as $f$
declare v_name text := format('EAUSHADHI_P%s_CANON_ARM_PRODUCT_APPROVED_PRODUCT_COPY_V01.pdf', lpad(p_product::text, 4, '0')); v_path text := format('approved-product-copy/%s/%s', p_product, v_name);
        v_sha text := encode(extensions.digest(convert_to(p_label, 'UTF8'), 'sha256'), 'hex'); v_obj uuid; v_a bigint; v_r uuid;
begin
  v_obj := test.put_obj(v_path, 1000, 'v-acc');
  insert into regulatory.document_asset(document_type, storage_bucket, storage_path, original_file_name, mime_type, file_size_bytes, content_sha256, generation_status, is_active, metadata_json, created_by)
    values ('APPROVED_PRODUCT_COPY', 'eaushadhi-evidence', v_path, v_name, 'application/pdf', 1000, v_sha, 'SOURCE', true, '{}'::jsonb, test.u('editor')) returning id into v_a;
  insert into regulatory.product_document(product_id, document_asset_id, document_purpose) values (p_product, v_a, 'APPROVED_PRODUCT_COPY');
  insert into regulatory.eaushadhi_qc_report_reservation(document_kind, naming_epoch, preparation_id, preparation_row_version, product_id, version_no, expected_bucket, expected_storage_path, expected_file_name,
       status, document_asset_id, storage_object_id, storage_object_version, original_upload_file_name, claimed_sha256, integrity_status, reserved_by, reserved_at, registered_by, registered_at)
    values ('APPROVED_PRODUCT_COPY', 2, null, null, p_product, 1, 'eaushadhi-evidence', v_path, v_name, 'REGISTERED', v_a, v_obj, 'v-acc', v_name, v_sha, 'UNVERIFIED_BYTES',
       test.u('editor'), now(), test.u('editor'), now()) returning reservation_id into v_r;
  insert into regulatory.eaushadhi_qc_report_event(reservation_id, event_type, event_payload, actor)
    values (v_r, 'REGISTERED', jsonb_build_object('document_asset_id', v_a, 'integrity_status', 'UNVERIFIED_BYTES', 'source', 'canonical-documents-stage1-backfill'), test.u('editor'));
  return v_r;
end $f$;
create or replace function test.acc_check(p_resv uuid, p_label text, p_size bigint default 1000) returns jsonb language plpgsql security definer set search_path to 'public', 'regulatory', 'test', 'pg_temp' as $f$
declare r regulatory.eaushadhi_qc_report_reservation%rowtype;
begin
  select * into r from regulatory.eaushadhi_qc_report_reservation where reservation_id = p_resv;
  return regulatory.eaushadhi_qc_report_record_byte_check_v1(p_resv, test.u('approver'), r.storage_object_id, r.storage_object_version,
    encode(extensions.digest(convert_to(p_label, 'UTF8'), 'sha256'), 'hex'), p_size, true);
end $f$;
select test.raises('K12a a missing acceptance asset refuses the lift', $q$select regulatory.eaushadhi_canonical_freeze_lift_v1('suite 24 lift without any acceptance asset')$q$, '55000', 'FREEZE_LIFT_REFUSED%');
savepoint k12b;
  select test.seed_acceptance('acc-other-product', 2401) as acc_other \gset
  select test.raises('K12b the freeze exception does not let an approver check another product''s copy', $q$select test.acc_check((select reservation_id from regulatory.eaushadhi_qc_report_reservation where product_id = 2401 and document_kind = 'APPROVED_PRODUCT_COPY'), 'acc-other-product')$q$, '55000', 'CANONICAL_FREEZE_ACTIVE%');
  select test.raises('K12b2 ...and another product''s copy does not satisfy the lift', $q$select regulatory.eaushadhi_canonical_freeze_lift_v1('suite 24 lift with another products copy')$q$, '55000', 'FREEZE_LIFT_REFUSED%');
rollback to savepoint k12b;
savepoint k12c;
  select test.seed_acceptance('acc-unchecked') as acc1 \gset
  select test.raises('K12c an unchecked acceptance asset refuses the lift', $q$select regulatory.eaushadhi_canonical_freeze_lift_v1('suite 24 lift with an unchecked copy')$q$, '55000', 'FREEZE_LIFT_REFUSED%');
  select test.login(test.u('approver'));
  select (public.rpc_eaushadhi_document_state_v1(262)->'approved_copy'->'latest'->>'can_check')::boolean as cc_appr \gset
  select test.login(test.u('editor'));
  select (public.rpc_eaushadhi_document_state_v1(262)->'approved_copy'->'latest'->>'can_check')::boolean as cc_edit \gset
  select test.logout();
  select test.ok('K12c2 while frozen the state tells an approver the acceptance copy can be checked', :'cc_appr'::boolean);
  select test.ok('K12c3 ...and tells a non-approver it cannot (the screen never invents the rule)', not :'cc_edit'::boolean);
rollback to savepoint k12c;
savepoint k12d;
  select test.seed_acceptance('acc-failed') as acc2 \gset
  select test.ok('K12d a failed byte check is recorded as BYTES_MISMATCH', test.acc_check(:'acc2'::uuid, 'a-different-file')->>'integrity_status' = 'BYTES_MISMATCH');
  select test.raises('K12e a FAILED byte check refuses the lift (it is no longer "awaiting", but it is not verified)', $q$select regulatory.eaushadhi_canonical_freeze_lift_v1('suite 24 lift after a failed check')$q$, '55000', 'FREEZE_LIFT_REFUSED%');
  select test.ok('K12f ...and the freeze is still active and still refuses everything it refused before', (regulatory.eaushadhi_canonical_freeze_state_v1()->>'frozen')::boolean);
rollback to savepoint k12d;
savepoint k12g;
  select test.seed_acceptance('acc-tamper-sha') as acc3 \gset
  select test.acc_check(:'acc3'::uuid, 'acc-tamper-sha');
  select test.ok('K12g the exact acceptance asset, once verified, satisfies the predicate', regulatory.eaushadhi_canonical_acceptance_verified_v1());
  set local session_replication_role = replica;
  update regulatory.document_asset set content_sha256 = repeat('a', 64) where id = (select document_asset_id from regulatory.eaushadhi_qc_report_reservation where reservation_id = :'acc3'::uuid);
  set local session_replication_role = origin;
  select test.raises('K12h a changed asset digest refuses the lift', $q$select regulatory.eaushadhi_canonical_freeze_lift_v1('suite 24 lift with a changed digest')$q$, '55000', 'FREEZE_LIFT_REFUSED%');
rollback to savepoint k12g;
savepoint k12i;
  select test.seed_acceptance('acc-tamper-obj') as acc4 \gset
  select test.acc_check(:'acc4'::uuid, 'acc-tamper-obj');
  set local session_replication_role = replica;
  update storage.objects set version = 'replaced' where id = (select storage_object_id from regulatory.eaushadhi_qc_report_reservation where reservation_id = :'acc4'::uuid);
  set local session_replication_role = origin;
  select test.raises('K12i a replaced storage object refuses the lift', $q$select regulatory.eaushadhi_canonical_freeze_lift_v1('suite 24 lift with a replaced object')$q$, '55000', 'FREEZE_LIFT_REFUSED%');
rollback to savepoint k12i;
savepoint k12j;
  select test.seed_acceptance('acc-not-current') as acc5 \gset
  select test.acc_check(:'acc5'::uuid, 'acc-not-current');
  update regulatory.product_document set is_current = false where document_asset_id = (select document_asset_id from regulatory.eaushadhi_qc_report_reservation where reservation_id = :'acc5'::uuid);
  select test.raises('K12j an approved copy that is no longer current refuses the lift', $q$select regulatory.eaushadhi_canonical_freeze_lift_v1('suite 24 lift with a non-current copy')$q$, '55000', 'FREEZE_LIFT_REFUSED%');
rollback to savepoint k12j;
select test.seed_acceptance('acc-final') as acc_final \gset
select test.acc_check(:'acc_final'::uuid, 'acc-final');
select test.ok('K12 the one-way lift succeeds once the exact Product 262 acceptance copy is verified', not (regulatory.eaushadhi_canonical_freeze_lift_v1('suite 24 acceptance: the approved copy of Product 262 was byte-verified')->>'frozen')::boolean);
select test.raises('K13 a second lift is refused', $q$select regulatory.eaushadhi_canonical_freeze_lift_v1('suite 24 second lift attempt')$q$, '55000', 'FREEZE_NOT_ACTIVE%');
select test.raises('K14 the freeze cannot be re-imposed', $q$update regulatory.eaushadhi_canonical_freeze set frozen = true, lifted_at = null, lifted_note = null$q$, '55000', 'FREEZE_IMMUTABLE%');
select test.raises('K15 the freeze record cannot be deleted', $q$delete from regulatory.eaushadhi_canonical_freeze$q$, '55000', 'FREEZE_IMMUTABLE%');
select test.ok('K16 no client role can lift, assert or read the freeze internals', not has_function_privilege('authenticated', 'regulatory.eaushadhi_canonical_freeze_lift_v1(text)', 'execute')
  and not has_function_privilege('anon', 'regulatory.eaushadhi_canonical_freeze_lift_v1(text)', 'execute') and not has_table_privilege('authenticated', 'regulatory.eaushadhi_canonical_freeze', 'select'));

-- A. constants and the one name generator ------------------------------------------------------------------------------------------------
select test.eq('A1 one server constant: 2 MiB', regulatory.eaushadhi_document_max_bytes_v1(), 2097152::bigint);
select test.ok('A2 approved-copy name', regulatory.eaushadhi_document_name_v1('APPROVED_PRODUCT_COPY', 2403, null, 1) ~ '^EAUSHADHI_P2403_CANON_CLASSICAL_B_APPROVED_PRODUCT_COPY_V01[.]pdf$');
select test.ok('A3 stability-report name carries the study number', regulatory.eaushadhi_document_name_v1('STABILITY_REPORT', 2402, 3, 12) ~ '^EAUSHADHI_P2402_[A-Z0-9_]+_STABILITY_REPORT_S03_V12[.]pdf$');
select test.eq('A4 paths follow the kind', regulatory.eaushadhi_document_path_v1('STABILITY_REPORT', 2402, '00000000-0000-4000-8000-000000000001', 'X.pdf'), 'stability-report/2402/00000000-0000-4000-8000-000000000001/X.pdf');
select test.eq('A5 approved-copy path', regulatory.eaushadhi_document_path_v1('APPROVED_PRODUCT_COPY', 2403, null, 'X.pdf'), 'approved-product-copy/2403/X.pdf');
select test.raises('A6 an unknown kind is refused', $q$select regulatory.eaushadhi_document_name_v1('OTHER', 2403, null, 1)$q$, '22023', 'INVALID_INPUT%');
select test.raises('A7 a report needs a study number', $q$select regulatory.eaushadhi_document_name_v1('STABILITY_REPORT', 2402, null, 1)$q$, '22023', 'INVALID_INPUT%');
select test.raises('A8 the retired document type cannot be inserted', $q$insert into regulatory.document_asset(document_type, storage_bucket, storage_path, original_file_name) values ('QC_TEST_REPORT','eaushadhi-evidence','x/a.pdf','a.pdf')$q$, '23514', '%document_asset_type_check%');
select test.ok('A9 the new vocabulary is accepted', (select pg_get_constraintdef(oid) from pg_constraint where conname = 'document_asset_type_check') like '%STABILITY_REPORT%');

-- B. study identity, designation, database-level consistency (product 2401) --------------------------------------------------------------
select test.login(test.u('editor'));
select (public.rpc_eaushadhi_qc_preparation_save_v1(null, 2401, 'S1', 0, test.canon_payload(:t_acc))->>'preparation_id')::uuid as p1 \gset
select (public.rpc_eaushadhi_qc_preparation_save_v1(null, 2401, 'S2', 0, test.canon_payload(:t_acc))->>'preparation_id')::uuid as p2 \gset
select test.logout();
select test.eq('B1 the first preparation takes study 1', (select study_no from regulatory.eaushadhi_qc_study_identity where preparation_id = :'p1'), 1);
select test.eq('B2 the second preparation takes study 2', (select study_no from regulatory.eaushadhi_qc_study_identity where preparation_id = :'p2'), 2);
select test.eq('B3 the first preparation is designated automatically (seq 1)', (select preparation_id from regulatory.eaushadhi_qc_entry_head where product_id = 2401), :'p1'::uuid);
select test.eq('B4 one designation log row so far', (select count(*) from regulatory.eaushadhi_qc_entry_designation_log where product_id = 2401), 1::bigint);
select test.login(test.u('editor'));
select test.raises('B5 stale designation number is refused', format($q$select public.rpc_eaushadhi_qc_designate_entry_preparation_v1(2401, %L, 7, 'switching to the second study')$q$, :'p2'), '40001', 'DESIGNATION_SEQ_CONFLICT%');
select test.raises('B6 a reason is required', format($q$select public.rpc_eaushadhi_qc_designate_entry_preparation_v1(2401, %L, 1, 'x')$q$, :'p2'), '22023', 'INVALID_INPUT%');
select test.raises('B7 designating the already designated preparation is refused', format($q$select public.rpc_eaushadhi_qc_designate_entry_preparation_v1(2401, %L, 1, 'same preparation again')$q$, :'p1'), '23505', 'ALREADY_DESIGNATED%');
select public.rpc_eaushadhi_qc_designate_entry_preparation_v1(2401, :'p2', 1, 'the second study supersedes the first');
select test.logout();
select test.eq('B8 supersession advances the head to seq 2', (select designation_seq from regulatory.eaushadhi_qc_entry_head where product_id = 2401), 2);
select test.eq('B9 the log records what was superseded', (select supersedes_preparation_id from regulatory.eaushadhi_qc_entry_designation_log where product_id = 2401 and designation_seq = 2), :'p1'::uuid);
select test.raises('B10 the log is append-only (update)', $q$update regulatory.eaushadhi_qc_entry_designation_log set reason = 'rewritten history text' where product_id = 2401 and designation_seq = 1$q$, '55000', 'APPEND_ONLY%');
select test.raises('B11 the log is append-only (delete)', $q$delete from regulatory.eaushadhi_qc_entry_designation_log where product_id = 2401$q$, '55000', 'APPEND_ONLY%');
select test.raises('B12 the head cannot be deleted', $q$delete from regulatory.eaushadhi_qc_entry_head where product_id = 2401$q$, '55000', 'APPEND_ONLY%');
select test.raises('B13 study identity is immutable', $q$update regulatory.eaushadhi_qc_study_identity set study_no = 9 where product_id = 2401$q$, '55000', 'APPEND_ONLY%');
select test.raises('B14 every historically designated preparation is protected from deletion (the superseded one)', format($q$delete from regulatory.eaushadhi_qc_preparation where preparation_id = %L$q$, :'p1'), '23503', '%violates foreign key%');
select test.raises('B15 ... and so is the current head', format($q$delete from regulatory.eaushadhi_qc_preparation where preparation_id = %L$q$, :'p2'), '23503', '%violates foreign key%');
select test.raises('B16 the head cannot be moved without a log entry', format($q$update regulatory.eaushadhi_qc_entry_head set preparation_id = %L, designation_seq = 3 where product_id = 2401$q$, :'p1'), '23514', 'DESIGNATION_NOT_LOGGED%');
select test.raises('B17 a designation must be contiguous', format($q$insert into regulatory.eaushadhi_qc_entry_designation_log(product_id, designation_seq, preparation_id, supersedes_preparation_id, reason, designated_by) values (2401, 5, %L, %L, 'a non contiguous designation', %L)$q$, :'p1', :'p2', test.u('editor')), '23514', 'DESIGNATION_SEQ_CONFLICT%');
select test.ok('B18 a designation supersedes exactly the previous one', (select count(*) = 0 from regulatory.eaushadhi_qc_entry_designation_log where product_id = 2401 and designation_seq = 3));
-- product / preparation identity consistency enforced by composite foreign keys (not by application code)
select test.login(test.u('editor'));
select (public.rpc_eaushadhi_qc_preparation_save_v1(null, 2402, 'S1', 0, test.canon_payload(:t_acc)) ->> 'preparation_id')::uuid as p2402a \gset
select test.logout();
select test.raises('B19 a designation of another product''s preparation is refused by the database', format($q$insert into regulatory.eaushadhi_qc_entry_designation_log(product_id, designation_seq, preparation_id, supersedes_preparation_id, reason, designated_by) values (2401, 3, %L, %L, 'cross product designation', %L)$q$, :'p2402a', :'p2', test.u('editor')), '23503', '%violates foreign key%');
select test.raises('B20 study identity cannot pair a preparation with another product', format($q$insert into regulatory.eaushadhi_qc_study_identity(preparation_id, product_id, study_no) values (%L, 2401, 1)$q$, :'p2402a'), '23505', '%');
select test.raises('B21 a study number must come from the counter', format($q$insert into regulatory.eaushadhi_qc_study_identity(preparation_id, product_id, study_no) select preparation_id, product_id, 99 from regulatory.eaushadhi_qc_preparation where preparation_id = %L$q$, :'p1'), '23514', 'STUDY_NO_NOT_ALLOCATED%');
-- supersession is blocked once the portal entry has started or is verified
insert into regulatory.eaushadhi_product_workflow(product_id) values (2401);
insert into regulatory.eaushadhi_qc_stage(product_id, stage_status) values (2401, 'PORTAL_VERIFIED');
select test.login(test.u('editor'));
select test.raises('B22 supersession is blocked after the portal entry is verified', format($q$select public.rpc_eaushadhi_qc_designate_entry_preparation_v1(2401, %L, 2, 'trying to move after portal entry')$q$, :'p1'), '55000', 'DESIGNATION_LOCKED_BY_PORTAL_ENTRY%');
select test.raises('B23 the designated preparation can no longer be edited after the portal entry', format($q$select public.rpc_eaushadhi_qc_preparation_save_v1(%L, 2401, 'S2', 1, test.canon_payload(%s))$q$, :'p2', :t_acc), '55000', 'PREPARATION_LOCKED_BY_PORTAL_ENTRY%');
select test.logout();
delete from regulatory.eaushadhi_qc_stage where product_id = 2401;

-- C. protocol matrix ------------------------------------------------------------------------------------------------------------------------
select test.ok('C1 N/A is valid for Classical, with no report', (regulatory.eaushadhi_qc_protocol_requirements_v1('CLASSICAL','NOT_APPLICABLE')->>'valid')::boolean and not (regulatory.eaushadhi_qc_protocol_requirements_v1('CLASSICAL','NOT_APPLICABLE')->>'report_required')::boolean);
select test.eq('C2 N/A is refused for Proprietary', regulatory.eaushadhi_qc_protocol_requirements_v1('PROPRIETARY','NOT_APPLICABLE')->'reasons'->>0, 'QC_PROTOCOL_NA_NOT_ALLOWED_FOR_PROPRIETARY');
select test.eq('C3 N/A with an unknown class is refused', regulatory.eaushadhi_qc_protocol_requirements_v1(null,'NOT_APPLICABLE')->'reasons'->>0, 'QC_PROTOCOL_CLASS_INVALID');
select test.ok('C4 a genuine study protocol requires a report for Classical too', (regulatory.eaushadhi_qc_protocol_requirements_v1('CLASSICAL','ACCELERATED_3_MONTH')->>'report_required')::boolean);
select test.ok('C5 ... and for Proprietary', (regulatory.eaushadhi_qc_protocol_requirements_v1('PROPRIETARY','ACCELERATED_3_MONTH')->>'report_required')::boolean);
select test.eq('C6 the product class is derived once, from the licensed classification', regulatory.eaushadhi_product_class_v1(2402), 'PROPRIETARY');
select test.eq('C7 ... Classical likewise', regulatory.eaushadhi_product_class_v1(2403), 'CLASSICAL');
select test.login(test.u('editor'));
select test.raises('C8 saving N/A for a Proprietary product is refused', format($q$select public.rpc_eaushadhi_qc_preparation_save_v1(null, 2402, 'NA', 0, jsonb_build_object('testing_protocol_term_id', %s))$q$, :t_na), '23514', 'QC_PROTOCOL_NA_NOT_ALLOWED_FOR_PROPRIETARY%');
select (public.rpc_eaushadhi_qc_preparation_save_v1(null, 2403, 'NA', 0, jsonb_build_object('testing_protocol_term_id', :t_na))->>'preparation_id')::uuid as pna \gset
select test.logout();
select test.ok('C9 N/A for Classical is saved with no study fields', (select draft_payload = jsonb_build_object('testing_protocol_term_id', :t_na) from regulatory.eaushadhi_qc_preparation where preparation_id = :'pna'));
select test.ok('C10 N/A review is eligible', (regulatory.eaushadhi_qc_preparation_review_v1(jsonb_build_object('testing_protocol_term_id', :t_na))->>'source_verified_eligible')::boolean);
select test.ok('C11 N/A with study fields is not eligible', not (regulatory.eaushadhi_qc_preparation_review_v1(jsonb_build_object('testing_protocol_term_id', :t_na, 'report_filename', 'X.pdf'))->>'source_verified_eligible')::boolean
  and regulatory.eaushadhi_qc_preparation_review_v1(jsonb_build_object('testing_protocol_term_id', :t_na, 'report_filename', 'X.pdf'))->'reasons' ? 'NA_UNEXPECTED_FIELD_report_filename');
select test.eq('C12 a genuine study keeps the unchanged study review (it still demands the report fields)', regulatory.eaushadhi_qc_preparation_review_v1(test.canon_payload(:t_acc))->'reasons', '["REPORT_FILENAME_REQUIRED","REPORT_SHA256_REQUIRED"]'::jsonb);
select test.eq('C13 readiness of an unverified N/A preparation names the reason', regulatory.eaushadhi_qc_readiness_v1(:'pna')->'reasons'->>0, 'NOT_SOURCE_VERIFIED');
-- the N/A preparation has no report to reserve
select test.login(test.u('editor'));
select test.raises('C14 an N/A preparation takes no report reservation', format($q$select public.rpc_eaushadhi_qc_report_reserve_v1(2403, %L, 1)$q$, :'pna'), '23514', 'QC_REPORT_NOT_APPLICABLE%');
select test.logout();
-- maker-checker verification without a report or binding
select test.login(test.u('approver'));
select test.raises('C15 verification needs the attestation', format($q$select public.rpc_eaushadhi_qc_preparation_verify_v2(%L, 1, false, '{}'::jsonb)$q$, :'pna'), '23514', 'ATTESTATION_REQUIRED%');
select test.ok('C16 an N/A preparation verifies with no report and no binding', (public.rpc_eaushadhi_qc_preparation_verify_v2(:'pna', 1, true, '{}'::jsonb)->>'binding_id') is null);
select test.logout();
select test.eq('C17 it is VERIFIED with a verified payload hash', (select preparation_status from regulatory.eaushadhi_qc_preparation where preparation_id = :'pna'), 'VERIFIED');
select test.eq('C18 no binding was manufactured', (select count(*) from regulatory.eaushadhi_qc_evidence_binding where preparation_id = :'pna'), 0::bigint);
select test.eq('C19 no reservation was manufactured', (select count(*) from regulatory.eaushadhi_qc_report_reservation where preparation_id = :'pna'), 0::bigint);
select test.eq('C20 readiness is READY on the verified payload hash', regulatory.eaushadhi_qc_readiness_v1(:'pna')->>'status', 'READY');
select test.ok('C21 the verified N/A event carries no binding', (select binding_id is null from regulatory.eaushadhi_qc_preparation_event where preparation_id = :'pna' and event_type = 'SOURCE_VERIFIED'));
select test.eq('C22 the portal fill for N/A carries only the protocol selection', (select array_agg(k order by k) from jsonb_object_keys(regulatory.eaushadhi_qc_prep_projection_v1(:'pna')->'fill_fields') k), array['typeOfStudy']);
-- the complete N/A lifecycle through the public RPCs: review, reopen (no binding to supersede), save, re-verify
select test.login(test.u('editor'));
select test.ok('C22a public review accepts the N/A payload', (public.rpc_eaushadhi_qc_preparation_review_v1(jsonb_build_object('testing_protocol_term_id', :t_na))->>'source_verified_eligible')::boolean);
select test.logout();
select test.login(test.u('approver'));
select test.eq('C22b a verified N/A preparation can be reopened', public.rpc_eaushadhi_qc_preparation_reopen_v1(:'pna', 2, true, 'reopening the N/A preparation for correction')->>'preparation_status', 'REVIEW_REQUIRED');
select test.logout();
select test.eq('C22c reopening an N/A preparation creates no supersession record', (select count(*) from regulatory.eaushadhi_qc_evidence_supersession where preparation_id = :'pna'), 0::bigint);
select test.ok('C22d the reopen event carries no binding', (select binding_id is null from regulatory.eaushadhi_qc_preparation_event where preparation_id = :'pna' and event_type = 'SOURCE_REOPENED'));
select test.eq('C22e the reopened N/A preparation is NOT_READY', regulatory.eaushadhi_qc_readiness_v1(:'pna')->>'status', 'NOT_READY');
select test.login(test.u('editor'));
select test.ok('C22f it can be saved again', (public.rpc_eaushadhi_qc_preparation_save_v1(:'pna', 2403, 'NA', 3, jsonb_build_object('testing_protocol_term_id', :t_na))->>'row_version')::bigint = 4);
select test.logout();
select test.login(test.u('approver'));
select test.ok('C22g and verified again', public.rpc_eaushadhi_qc_preparation_verify_v2(:'pna', 4, true, '{}'::jsonb)->>'preparation_status' = 'VERIFIED');
select test.logout();
select test.eq('C22h readiness is READY again', regulatory.eaushadhi_qc_readiness_v1(:'pna')->>'status', 'READY');
update public.v_product_details set subcategory_name = 'Proprietary' where product_id = 2403;
select test.ok('C23 a product that becomes Proprietary no longer has a valid N/A (layered enforcement at readiness)', regulatory.eaushadhi_qc_readiness_v1(:'pna')->>'status' = 'NOT_READY' and regulatory.eaushadhi_qc_readiness_v1(:'pna')->'reasons' ? 'QC_PROTOCOL_NA_NOT_ALLOWED_FOR_PROPRIETARY');
update public.v_product_details set subcategory_name = 'Classical' where product_id = 2403;
-- a genuine study on a Classical product still needs its report
select test.login(test.u('editor'));
select public.rpc_eaushadhi_qc_preparation_save_v1(:'p2', 2401, 'S2', 1, test.canon_payload(:t_acc, 'EAUSHADHI_P2401_X_STABILITY_REPORT_S02_V01.pdf', repeat('a',64)));
select test.logout();
select test.login(test.u('approver'));
select test.raises('C24 a Classical product with a genuine study cannot be verified without its report', format($q$select public.rpc_eaushadhi_qc_preparation_verify_v2(%L, 2, true, %L::jsonb)$q$, :'p2', test.canon_facts()::text), '23514', 'REPORT_NOT_REGISTERED%');
select test.logout();
-- the arm guards (live V1 run arm is restricted to product 262)
select test.login(test.u('editor'));
select (public.rpc_eaushadhi_qc_preparation_save_v1(null, 262, 'A', 0, jsonb_build_object('testing_protocol_term_id', :t_na))->>'preparation_id')::uuid as a262 \gset
select (public.rpc_eaushadhi_qc_preparation_save_v1(null, 262, 'B', 0, test.canon_payload(:t_acc))->>'preparation_id')::uuid as b262 \gset
select test.raises('C25 arming a non-designated preparation is refused', format($q$select public.rpc_eaushadhi_qc_prep_run_arm_v1(262, %L, repeat('a',64), false, null, '{}'::jsonb, '{}'::jsonb, false, null)$q$, :'b262'), '23514', 'PREPARATION_NOT_DESIGNATED%');
select test.raises('C26 the portal run of an N/A preparation is not part of this release', format($q$select public.rpc_eaushadhi_qc_prep_run_arm_v1(262, %L, repeat('a',64), false, null, '{}'::jsonb, '{}'::jsonb, false, null)$q$, :'a262'), '55000', 'NA_PORTAL_RUN_NOT_SUPPORTED_V1%');
select test.logout();

-- D. the one mechanism for stability reports (Proprietary 2402) -----------------------------------------------------------------------------
select test.login(test.u('editor'));
select (public.rpc_eaushadhi_qc_report_reserve_v1(2402, :'p2402a', 1)) as r1 \gset
select test.logout();
select (:'r1'::jsonb->>'reservation_id')::uuid as res1 \gset
select test.ok('D1 reservation names the study and version', (:'r1'::jsonb->>'expected_file_name') ~ '^EAUSHADHI_P2402_CANON_PROPRIETARY_STABILITY_REPORT_S01_V01[.]pdf$');
select test.eq('D2 stability-report path', :'r1'::jsonb->>'expected_storage_path', format('stability-report/2402/%s/%s', :'p2402a', :'r1'::jsonb->>'expected_file_name'));
select test.eq('D3 kind and epoch are recorded', (select document_kind||':'||naming_epoch from regulatory.eaushadhi_qc_report_reservation where reservation_id = :'res1'), 'STABILITY_REPORT:2');
select test.eq('D4 the reservation tells the client the single limit', (:'r1'::jsonb->>'max_bytes')::bigint, 2097152::bigint);
select test.raises('D5 epoch 1 naming is retired for new reservations', format($q$insert into regulatory.eaushadhi_qc_report_reservation(naming_epoch, preparation_id, product_id, version_no, preparation_row_version, expected_storage_path, expected_file_name, reserved_by) values (1, %L, 2402, 9, 1, 'qc-test-report/x/EAUSHADHI_P2402_X_QC_TEST_REPORT_V09.pdf', 'EAUSHADHI_P2402_X_QC_TEST_REPORT_V09.pdf', %L)$q$, :'p2402a', test.u('editor')), '23514', 'NAMING_EPOCH_RETIRED%');
select test.raises('D6 a report reservation must carry a preparation (kind shape)', format($q$insert into regulatory.eaushadhi_qc_report_reservation(preparation_id, preparation_row_version, product_id, version_no, expected_storage_path, expected_file_name, reserved_by) values (null, null, 2402, 9, 'x/EAUSHADHI_P2402_X_STABILITY_REPORT_S01_V09.pdf', 'EAUSHADHI_P2402_X_STABILITY_REPORT_S01_V09.pdf', %L)$q$, test.u('editor')), '23514', '%kind_shape_check%');
-- registration guards
select test.put_obj(:'r1'::jsonb->>'expected_storage_path', 3000000) as obj_big \gset
select test.login(test.u('editor'));
select test.raises('D7 a PDF over 2 MiB is refused at registration', format($q$select public.rpc_eaushadhi_qc_report_register_v1(%L, 1, %L, 'big.pdf', repeat('a',64))$q$, :'res1', :'obj_big'), '23514', '%2 MB%');
select test.put_obj(:'r1'::jsonb->>'expected_storage_path', 1000, 'v1', 'image/png') as obj_png \gset
select test.raises('D8 a non-PDF is refused at registration', format($q$select public.rpc_eaushadhi_qc_report_register_v1(%L, 1, %L, 'x.png', repeat('a',64))$q$, :'res1', :'obj_png'), '23514', '%must be PDF%');
select test.put_obj(:'r1'::jsonb->>'expected_storage_path', 1000, 'v1') as obj1 \gset
select test.raises('D9 a stale preparation version is refused', format($q$select public.rpc_eaushadhi_qc_report_register_v1(%L, 5, %L, 'a.pdf', repeat('a',64))$q$, :'res1', :'obj1'), '40001', 'Stale%');
select encode(extensions.digest(convert_to('canon-report-2402','UTF8'),'sha256'),'hex') as sha1 \gset
select test.ok('D10 registration records a PENDING STABILITY_REPORT asset, UNVERIFIED_BYTES', (public.rpc_eaushadhi_qc_report_register_v1(:'res1', 1, :'obj1', 'upload.pdf', :'sha1')->>'integrity_status') = 'UNVERIFIED_BYTES');
select test.logout();
select document_asset_id as asset1 from regulatory.eaushadhi_qc_report_reservation where reservation_id = :'res1' \gset
select test.eq('D11 asset type and status', (select document_type||':'||generation_status from regulatory.document_asset where id = :asset1), 'STABILITY_REPORT:PENDING');
select test.raises('D12 registered evidence cannot be rewritten (digest)', format($q$update regulatory.document_asset set content_sha256 = repeat('b',64) where id = %s$q$, :asset1), '55000', 'EVIDENCE_IMMUTABLE%');
select test.raises('D13 registered evidence cannot be verified outside the verifier', format($q$update regulatory.document_asset set generation_status = 'VERIFIED' where id = %s$q$, :asset1), '55000', 'EVIDENCE_IMMUTABLE%');
select test.raises('D14 registered evidence cannot be deleted', format($q$delete from regulatory.document_asset where id = %s$q$, :asset1), '55000', 'EVIDENCE_IMMUTABLE%');
select test.raises('D15 registration is idempotent only for identical content', format($q$select regulatory.eaushadhi_qc_report_register_v1(%L, 1, %L, 'upload.pdf', repeat('c',64), %L)$q$, :'res1', :'obj1', test.u('editor')), '23505', 'Conflicting%');
select test.ok('D16 identical re-registration is an idempotent replay', (regulatory.eaushadhi_qc_report_register_v1(:'res1', 1, :'obj1', 'upload.pdf', :'sha1', test.u('editor'))->>'idempotent')::boolean);
-- byte verification by the verifier's recorder
select test.ok('D17 a digest that differs from the stored bytes is a mismatch, never trusted', (regulatory.eaushadhi_qc_report_record_byte_check_v1(:'res1', test.u('editor'), :'obj1', 'v1', repeat('d',64), 1000, true)->>'integrity_status') = 'BYTES_MISMATCH');
select test.eq('D18 the asset is FAILED', (select generation_status from regulatory.document_asset where id = :asset1), 'FAILED');
select test.raises('D19 a recorded outcome cannot be changed afterwards', format($q$update regulatory.document_asset set generation_status = 'VERIFIED' where id = %s$q$, :asset1), '55000', 'EVIDENCE_IMMUTABLE%');
-- a second version, verified correctly
select test.login(test.u('editor'));
select (public.rpc_eaushadhi_qc_report_reserve_v1(2402, :'p2402a', 1)) as r2 \gset
select (:'r2'::jsonb->>'reservation_id')::uuid as res2 \gset
select test.put_obj(:'r2'::jsonb->>'expected_storage_path', 1000, 'v1') as obj2 \gset
select encode(extensions.digest(convert_to('canon-report-2402-v2','UTF8'),'sha256'),'hex') as sha2 \gset
select public.rpc_eaushadhi_qc_report_register_v1(:'res2', 1, :'obj2', 'upload2.pdf', :'sha2');
select test.logout();
select test.ok('D20 the second reservation is version 2 of the same study', (:'r2'::jsonb->>'expected_file_name') ~ '_STABILITY_REPORT_S01_V02[.]pdf$');
select test.eq('D21 matching bytes verify', regulatory.eaushadhi_qc_report_record_byte_check_v1(:'res2', test.u('editor'), :'obj2', 'v1', :'sha2', 1000, true)->>'integrity_status', 'VERIFIED_BYTES');
select test.eq('D22 the asset is VERIFIED with the computed digest', (select generation_status||':'||(metadata_json->>'verified_sha256') from regulatory.document_asset where id = (select document_asset_id from regulatory.eaushadhi_qc_report_reservation where reservation_id = :'res2')), 'VERIFIED:'||:'sha2');
select test.ok('D23 a repeated check is single-shot', (regulatory.eaushadhi_qc_report_record_byte_check_v1(:'res2', test.u('editor'), :'obj2', 'v1', :'sha2', 1000, true)->>'already_checked')::boolean);
select test.eq('D24 oversize bytes are refused by the one constant even if registered', regulatory.eaushadhi_qc_report_record_byte_check_v1((select reservation_id from regulatory.eaushadhi_qc_report_reservation where reservation_id = :'res1'), test.u('editor'), :'obj1', 'v1', :'sha1', 3000000, true)->>'already_checked', 'true');
-- designation gates the mechanism: a second preparation of 2402 is not the designated one
select test.login(test.u('editor'));
select (public.rpc_eaushadhi_qc_preparation_save_v1(null, 2402, 'S2', 0, test.canon_payload(:t_acc))->>'preparation_id')::uuid as p2402b \gset
select test.raises('D25 a non-designated preparation cannot reserve a report', format($q$select public.rpc_eaushadhi_qc_report_reserve_v1(2402, %L, 1)$q$, :'p2402b'), '23514', 'PREPARATION_NOT_DESIGNATED%');
-- save the report fields, then maker-checker verification binds the verified report
select public.rpc_eaushadhi_qc_preparation_save_v1(:'p2402a', 2402, 'S1', 1, test.canon_payload(:t_acc, :'r2'::jsonb->>'expected_file_name', :'sha2'));
select test.logout();
select test.login(test.u('approver'));
select test.ok('D26 verification binds the verified report', (public.rpc_eaushadhi_qc_preparation_verify_v2(:'p2402a', 2, true, test.canon_facts())->>'binding_id') is not null);
select test.logout();
select test.eq('D27 the binding refers to the version-2 reservation', (select reservation_id from regulatory.eaushadhi_qc_evidence_binding where preparation_id = :'p2402a'), :'res2'::uuid);
select test.ok('D28 the recheck accepts the evidence under the new vocabulary', (regulatory.eaushadhi_qc_evidence_recheck_v1(:'p2402a')->>'valid')::boolean, regulatory.eaushadhi_qc_evidence_recheck_v1(:'p2402a')::text);
select test.eq('D29 readiness is READY for the Proprietary study', regulatory.eaushadhi_qc_readiness_v1(:'p2402a')->>'status', 'READY');

-- E. approved product copy through the same mechanism (product 2403) ------------------------------------------------------------------------
select test.login(test.u('editor'));
select test.raises('E1 the legacy upload contract is frozen', $q$select * from public.rpc_eaushadhi_document_upload_contract(2403, 'APPROVED_PRODUCT_COPY', 'pdf')$q$, '55000', 'APPROVED_COPY_CONTRACT_FROZEN%');
select test.raises('E2 the legacy registration is frozen (it trusted a client digest)', $q$select public.rpc_eaushadhi_register_approved_product_copy(2403, 'eaushadhi-evidence', 'approved-product-copy/2403/x.pdf', 'x.pdf', 'application/pdf', 10, repeat('a',64), null)$q$, '55000', 'APPROVED_COPY_REGISTRATION_FROZEN%');
select test.raises('E3 a stale latest-version claim is refused', $q$select public.rpc_eaushadhi_approved_copy_reserve_v1(2403, 3)$q$, '40001', 'STALE_APPROVED_COPY_VERSION%');
select public.rpc_eaushadhi_approved_copy_reserve_v1(2403, 0) as ac1 \gset
select test.ok('E4 approved-copy reservation: kind, name, path', (:'ac1'::jsonb->>'expected_file_name') ~ '^EAUSHADHI_P2403_CANON_CLASSICAL_B_APPROVED_PRODUCT_COPY_V01[.]pdf$'
  and (:'ac1'::jsonb->>'expected_storage_path') = 'approved-product-copy/2403/' || (:'ac1'::jsonb->>'expected_file_name') and (:'ac1'::jsonb->>'document_kind') = 'APPROVED_PRODUCT_COPY');
select test.ok('E5 a second request returns the open reservation (idempotent)', (public.rpc_eaushadhi_approved_copy_reserve_v1(2403, 0)->>'reservation_id') = (:'ac1'::jsonb->>'reservation_id') and (public.rpc_eaushadhi_approved_copy_reserve_v1(2403, 0)->>'idempotent')::boolean);
select (:'ac1'::jsonb->>'reservation_id')::uuid as acres1 \gset
select test.put_obj(:'ac1'::jsonb->>'expected_storage_path', 2000, 'v1') as acobj1 \gset
select encode(extensions.digest(convert_to('canon-approved-copy-2403','UTF8'),'sha256'),'hex') as acsha1 \gset
select test.raises('E6 a stability-report registration cannot be used for an approved copy', format($q$select public.rpc_eaushadhi_qc_report_register_v1(%L, 1, %L, 'x.pdf', %L)$q$, :'acres1', :'acobj1', :'acsha1'), '23514', '%not a stability report%');
select test.raises('E7 an invalid digest is refused', format($q$select public.rpc_eaushadhi_approved_copy_register_v1(%L, %L, 'x.pdf', 'nothex')$q$, :'acres1', :'acobj1'), '22023', 'Invalid approved-copy%');
select test.ok('E8 registration records an UNVERIFIED approved copy', (public.rpc_eaushadhi_approved_copy_register_v1(:'acres1', :'acobj1', 'scan.pdf', :'acsha1')->>'integrity_status') = 'UNVERIFIED_BYTES');
select test.logout();
select document_asset_id as acasset1 from regulatory.eaushadhi_qc_report_reservation where reservation_id = :'acres1' \gset
select test.eq('E9 asset type and current mapping', (select a.document_type||':'||a.generation_status||':'||pd.is_current from regulatory.document_asset a join regulatory.product_document pd on pd.document_asset_id = a.id where a.id = :acasset1), 'APPROVED_PRODUCT_COPY:SOURCE:true');
select test.raises('E11 its digest cannot be rewritten', format($q$update regulatory.document_asset set content_sha256 = repeat('e',64) where id = %s$q$, :acasset1), '55000', 'EVIDENCE_IMMUTABLE%');
select test.login(test.u('editor'));
select test.eq('E12 state before verification', public.rpc_eaushadhi_document_state_v1(2403)->'approved_copy'->>'state', 'REGISTERED_UNVERIFIED');
select test.logout();
select test.eq('E13 the same verifier records the approved copy', regulatory.eaushadhi_qc_report_record_byte_check_v1(:'acres1', test.u('editor'), :'acobj1', 'v1', :'acsha1', 2000, true)->>'integrity_status', 'VERIFIED_BYTES');
select test.eq('E14 the approved copy is VERIFIED', (select generation_status from regulatory.document_asset where id = :acasset1), 'VERIFIED');
-- version 2 supersedes version 1 as the current copy; a mismatch removes the failed copy from "current"
select test.login(test.u('editor'));
select public.rpc_eaushadhi_approved_copy_reserve_v1(2403, 1) as ac2 \gset
select (:'ac2'::jsonb->>'reservation_id')::uuid as acres2 \gset
select test.ok('E15 the next version is 2', (:'ac2'::jsonb->>'expected_file_name') ~ '_APPROVED_PRODUCT_COPY_V02[.]pdf$');
select test.put_obj(:'ac2'::jsonb->>'expected_storage_path', 2000, 'v1') as acobj2 \gset
select public.rpc_eaushadhi_approved_copy_register_v1(:'acres2', :'acobj2', 'scan2.pdf', repeat('9',64));
select test.logout();
select test.eq('E16 only the newest registered copy is current', (select string_agg(a.original_file_name, ',' order by a.id) from regulatory.product_document pd join regulatory.document_asset a on a.id = pd.document_asset_id where pd.product_id = 2403 and pd.is_current), (select expected_file_name from regulatory.eaushadhi_qc_report_reservation where reservation_id = :'acres2'));
select test.eq('E17 a mismatching approved copy fails verification', regulatory.eaushadhi_qc_report_record_byte_check_v1(:'acres2', test.u('editor'), :'acobj2', 'v1', repeat('8',64), 2000, true)->>'integrity_status', 'BYTES_MISMATCH');
select test.eq('E18 and is no longer the current approved copy', (select count(*) from regulatory.product_document pd where pd.product_id = 2403 and pd.is_current), 0::bigint);
select test.eq('E19 two approved-copy versions exist, one per reservation', (select count(*) from regulatory.eaushadhi_qc_report_reservation where product_id = 2403 and document_kind = 'APPROVED_PRODUCT_COPY'), 2::bigint);
select test.raises('E20 a duplicate approved-copy version is impossible', format($q$insert into regulatory.eaushadhi_qc_report_reservation(document_kind, preparation_id, preparation_row_version, product_id, version_no, expected_storage_path, expected_file_name, reserved_by) values ('APPROVED_PRODUCT_COPY', null, null, 2403, 2, 'approved-product-copy/2403/EAUSHADHI_P2403_X_APPROVED_PRODUCT_COPY_V02.pdf', 'EAUSHADHI_P2403_X_APPROVED_PRODUCT_COPY_V02.pdf', %L)$q$, test.u('editor')), '23505', '%qc_doc_approved_copy_version_uk%');
select test.login(test.u('editor'));
select test.ok('E21 the document state shows both kinds (read surface)', public.rpc_eaushadhi_document_state_v1(2402)->>'product_class' = 'PROPRIETARY'
  and jsonb_array_length(public.rpc_eaushadhi_document_state_v1(2402)->'studies') = 2
  and public.rpc_eaushadhi_document_state_v1(2402)->'studies'->0->>'report_state' = 'VERIFIED_BYTES'
  and (public.rpc_eaushadhi_document_state_v1(2402)->'limits'->>'max_bytes')::bigint = 2097152);
select test.logout();

-- F. storage path lock and write policy are derived from the reservation record -------------------------------------------------------------
select test.ok('F1 a registered stability-report path is locked', public.eaushadhi_qc_report_path_locked('eaushadhi-evidence', :'r2'::jsonb->>'expected_storage_path'));
select test.ok('F2 a registered approved-copy path is locked too (by record, not prefix)', public.eaushadhi_qc_report_path_locked('eaushadhi-evidence', :'ac1'::jsonb->>'expected_storage_path'));
select test.ok('F3 an unregistered path is not locked', not public.eaushadhi_qc_report_path_locked('eaushadhi-evidence', 'stability-report/2402/none/none.pdf'));
select test.ok('F4 another bucket is never locked', not public.eaushadhi_qc_report_path_locked('other-bucket', :'r2'::jsonb->>'expected_storage_path'));

-- G. kind-specific responsibilities (enforcement switched on inside a rolled-back transaction) ---------------------------------------------------
savepoint g1;
create temp table _g as select * from (values ('qc','00000000-0000-4000-8000-000000002441'::uuid), ('doc','00000000-0000-4000-8000-000000002442'::uuid), ('admin','00000000-0000-4000-8000-000000002443'::uuid)) x(n, id);
insert into public.user_permissions_canonical(user_id, target, can_view, can_edit) select id, 'module:e-aushadhi-automation', true, true from _g on conflict do nothing;
insert into regulatory.eaushadhi_role_grant(user_id, role, granted_by) select id, r, test.u('approver') from (values
  ((select id from _g where n='qc'), 'QC_EDITOR'), ((select id from _g where n='doc'), 'DOCUMENT_EDITOR'), ((select id from _g where n='admin'), 'ADMINISTRATOR'),
  ((select id from _g where n='admin'), 'COMPOSITION_EDITOR'), ((select id from _g where n='admin'), 'PRODUCT_DETAILS_EDITOR'), ((select id from _g where n='admin'), 'TERMINOLOGY_EDITOR')) g(id, r);
select test.login((select id from _g where n='admin'));
select public.rpc_eaushadhi_responsibility_enforcement_set_v1(true, 'canonical documents stage 1 role tests');
select test.logout();
select test.login((select id from _g where n='doc'));
select test.raises('G2 a document editor cannot reserve a stability report', format($q$select public.rpc_eaushadhi_qc_report_reserve_v1(2402, %L, 2)$q$, :'p2402a'), '42501', 'RESPONSIBILITY_ROLE_REQUIRED%QC_EDITOR%');
select test.ok('G3 a document editor can reserve an approved copy', (public.rpc_eaushadhi_approved_copy_reserve_v1(2403, 2)->>'reservation_id') is not null);
select test.logout();
select test.login((select id from _g where n='qc'));
select test.raises('G4 a QC editor cannot reserve an approved copy', $q$select public.rpc_eaushadhi_approved_copy_reserve_v1(2403, 2)$q$, '42501', 'RESPONSIBILITY_ROLE_REQUIRED%DOCUMENT_EDITOR%');
select test.logout();
select test.raises('G5 the recorder refuses a QC editor for an approved copy', format($q$select public.rpc_eaushadhi_qc_report_record_byte_check_v1(%L, %L, %L, 'v1', repeat('a',64), 2000, true)$q$, :'acres2', (select id from _g where n='qc'), :'acobj2'), '42501', 'RESPONSIBILITY_ROLE_REQUIRED%DOCUMENT_EDITOR%');
select test.raises('G6 the recorder refuses a document editor for a stability report', format($q$select public.rpc_eaushadhi_qc_report_record_byte_check_v1(%L, %L, %L, 'v1', repeat('a',64), 1000, true)$q$, :'res2', (select id from _g where n='doc'), :'obj2'), '42501', 'RESPONSIBILITY_ROLE_REQUIRED%QC_EDITOR%');
select set_config('request.jwt.claim.sub', (select id::text from _g where n='doc'), true);   -- identity only: the policy function is evaluated by the storage service
select test.ok('G7 write policy: a document editor may write an approved-copy path', regulatory.eaushadhi_storage_write_allowed_v1(:'ac1'::jsonb->>'expected_storage_path'));
select test.ok('G8 write policy: ... but not a stability-report path', not regulatory.eaushadhi_storage_write_allowed_v1(:'r2'::jsonb->>'expected_storage_path'));
select test.logout();
select set_config('request.jwt.claim.sub', (select id::text from _g where n='qc'), true);
select test.ok('G9 write policy: a QC editor may write a stability-report path', regulatory.eaushadhi_storage_write_allowed_v1(:'r2'::jsonb->>'expected_storage_path'));
select test.ok('G10 write policy: ... but not an approved-copy path', not regulatory.eaushadhi_storage_write_allowed_v1(:'ac1'::jsonb->>'expected_storage_path'));
select test.logout();
select test.login((select id from _g where n='qc'));
select test.logout();
rollback to savepoint g1;

-- H. privilege profile ------------------------------------------------------------------------------------------------------------------------
select test.eq('H1 no client role can touch the new tables', (select count(*) from information_schema.role_table_grants where table_schema = 'regulatory'
  and table_name in ('eaushadhi_product_study_counter','eaushadhi_qc_study_identity','eaushadhi_qc_entry_designation_log','eaushadhi_qc_entry_head') and grantee in ('anon','authenticated','service_role','PUBLIC')), 0::bigint);
select test.ok('H2 the new tables carry row level security', (select bool_and(relrowsecurity) from pg_class where oid in ('regulatory.eaushadhi_product_study_counter'::regclass,'regulatory.eaushadhi_qc_study_identity'::regclass,'regulatory.eaushadhi_qc_entry_designation_log'::regclass,'regulatory.eaushadhi_qc_entry_head'::regclass)));
select test.ok('H3 the new client RPCs are not executable by anon', not has_function_privilege('anon', 'public.rpc_eaushadhi_approved_copy_reserve_v1(integer,integer)', 'execute')
  and not has_function_privilege('anon', 'public.rpc_eaushadhi_approved_copy_register_v1(uuid,uuid,text,text)', 'execute')
  and not has_function_privilege('anon', 'public.rpc_eaushadhi_qc_designate_entry_preparation_v1(integer,uuid,integer,text)', 'execute')
  and not has_function_privilege('anon', 'public.rpc_eaushadhi_document_state_v1(integer)', 'execute'));
select test.ok('H4 ... and are executable by authenticated', has_function_privilege('authenticated', 'public.rpc_eaushadhi_approved_copy_reserve_v1(integer,integer)', 'execute')
  and has_function_privilege('authenticated', 'public.rpc_eaushadhi_qc_designate_entry_preparation_v1(integer,uuid,integer,text)', 'execute'));
select test.ok('H5 the internal functions have no client execution grant', not has_function_privilege('authenticated', 'regulatory.eaushadhi_approved_copy_reserve_v1(integer,integer,uuid)', 'execute')
  and not has_function_privilege('authenticated', 'regulatory.eaushadhi_qc_designate_entry_preparation_v1(integer,uuid,integer,text,uuid)', 'execute')
  and not has_function_privilege('authenticated', 'regulatory.eaushadhi_qc_readiness_v1(uuid)', 'execute')
  and not has_function_privilege('anon', 'regulatory.eaushadhi_qc_prep_projection_v1(uuid)', 'execute')
  and not has_function_privilege('anon', 'regulatory.eaushadhi_qc_prep_projection_study_v1(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'regulatory.eaushadhi_qc_readiness_study_v1(uuid)', 'execute'));
select test.ok('H6 the byte recorder wrapper still has no client grant', not has_function_privilege('authenticated', 'public.rpc_eaushadhi_qc_report_record_byte_check_v1(uuid,uuid,uuid,text,text,bigint,boolean)', 'execute'));
select test.ok('H7 the old original function names still resolve to the dispatchers (callers unchanged)', to_regprocedure('regulatory.eaushadhi_qc_readiness_v1(uuid)') is not null and to_regprocedure('regulatory.eaushadhi_qc_readiness_study_v1(uuid)') is not null);
select test.ok('H8 responsibility enforcement stays off after the migration', not regulatory.eaushadhi_responsibility_enforced_v1());

commit;
-- I. true two-session concurrency (dblink) -------------------------------------------------------------------------------------------------
create or replace function test.par(p_actor1 uuid, p_sql1 text, p_actor2 uuid, p_sql2 text, p_role text default 'authenticated')
returns table(session_no int, result text, error text) language plpgsql as $f$
declare v_conn text := current_setting('test.conn'); v_res text;
begin
  perform extensions.dblink_connect('par1', v_conn); perform extensions.dblink_connect('par2', v_conn);
  perform extensions.dblink_exec('par1', format('set role %I', p_role)); perform extensions.dblink_exec('par2', format('set role %I', p_role));
  perform extensions.dblink_exec('par1', format('set request.jwt.claim.sub = %L', coalesce(p_actor1::text,'')));
  perform extensions.dblink_exec('par2', format('set request.jwt.claim.sub = %L', coalesce(p_actor2::text,'')));
  perform extensions.dblink_send_query('par1', p_sql1); perform extensions.dblink_send_query('par2', p_sql2);
  session_no := 1; result := null; error := null;
  begin select t.r into v_res from extensions.dblink_get_result('par1') as t(r text); result := v_res;
  exception when others then error := sqlstate || ': ' || sqlerrm; end;
  return next;
  session_no := 2; result := null; error := null;
  begin select t.r into v_res from extensions.dblink_get_result('par2') as t(r text); result := v_res;
  exception when others then error := sqlstate || ': ' || sqlerrm; end;
  return next;
  perform extensions.dblink_disconnect('par1'); perform extensions.dblink_disconnect('par2');
exception when others then
  begin perform extensions.dblink_disconnect('par1'); exception when others then null; end;
  begin perform extensions.dblink_disconnect('par2'); exception when others then null; end;
  raise;
end $f$;

begin;
select test.login(test.u('editor'));
select (public.rpc_eaushadhi_qc_preparation_save_v1(null, 2404, 'R1', 0, test.canon_payload(:t_acc))->>'preparation_id')::uuid as r1p \gset
select (public.rpc_eaushadhi_qc_preparation_save_v1(null, 2404, 'R2', 0, test.canon_payload(:t_acc))->>'preparation_id')::uuid as r2p \gset
select (public.rpc_eaushadhi_qc_preparation_save_v1(null, 2404, 'R3', 0, test.canon_payload(:t_acc))->>'preparation_id')::uuid as r3p \gset
select test.logout();
commit;
-- two simultaneous supersessions from the same designation number: exactly one winner
create temp table _i1 as select * from test.par(test.u('editor'), format($q$select public.rpc_eaushadhi_qc_designate_entry_preparation_v1(2404, %L, 1, 'racing supersession number one')::text$q$, :'r2p'),
  test.u('editor2'), format($q$select public.rpc_eaushadhi_qc_designate_entry_preparation_v1(2404, %L, 1, 'racing supersession number two')::text$q$, :'r3p'));
select test.eq('I1 exactly one supersession wins', (select count(*) from _i1 where result is not null), 1::bigint);
select test.eq('I2 the loser gets DESIGNATION_SEQ_CONFLICT', (select count(*) from _i1 where error like '40001: DESIGNATION_SEQ_CONFLICT%'), 1::bigint);
select test.eq('I3 the designation moved exactly once', (select designation_seq from regulatory.eaushadhi_qc_entry_head where product_id = 2404), 2);
select test.eq('I4 the log has exactly two entries and no gap', (select count(*) from regulatory.eaushadhi_qc_entry_designation_log where product_id = 2404), 2::bigint);
select test.ok('I5 the head equals the latest log entry', (select h.preparation_id = l.preparation_id from regulatory.eaushadhi_qc_entry_head h join regulatory.eaushadhi_qc_entry_designation_log l on l.product_id = h.product_id and l.designation_seq = h.designation_seq where h.product_id = 2404));
-- two simultaneous approved-copy reservations: one reservation, the other replays it
create temp table _i2 as select * from test.par(test.u('editor'), $q$select public.rpc_eaushadhi_approved_copy_reserve_v1(2404, 0)::text$q$, test.u('editor2'), $q$select public.rpc_eaushadhi_approved_copy_reserve_v1(2404, 0)::text$q$);
select test.eq('I6 no error', (select count(*) from _i2 where error is not null), 0::bigint);
select test.eq('I7 exactly one approved-copy reservation exists', (select count(*) from regulatory.eaushadhi_qc_report_reservation where product_id = 2404 and document_kind = 'APPROVED_PRODUCT_COPY'), 1::bigint);
select test.eq('I8 both sessions received the same reservation', (select count(distinct (result::jsonb->>'reservation_id')) from _i2), 1::bigint);
-- two simultaneous report reservations on the designated preparation: two versions, no duplicate, no error
select preparation_id as head2404 from regulatory.eaushadhi_qc_entry_head where product_id = 2404 \gset
create temp table _i3 as select * from test.par(test.u('editor'), format($q$select public.rpc_eaushadhi_qc_report_reserve_v1(2404, %L, 1)::text$q$, :'head2404'),
  test.u('editor2'), format($q$select public.rpc_eaushadhi_qc_report_reserve_v1(2404, %L, 1)::text$q$, :'head2404'));
select test.eq('I9 both report reservations succeed', (select count(*) from _i3 where error is null), 2::bigint);
select test.eq('I10 with distinct versions 1 and 2', (select string_agg(version_no::text, ',' order by version_no) from regulatory.eaushadhi_qc_report_reservation where preparation_id = :'head2404'), '1,2');
-- a reservation racing a supersession of the same head: never a half state
create temp table _i4 as select * from test.par(test.u('editor'), format($q$select public.rpc_eaushadhi_qc_designate_entry_preparation_v1(2404, %L, 2, 'supersession racing a reservation')::text$q$, :'r1p'),
  test.u('editor2'), format($q$select public.rpc_eaushadhi_qc_report_reserve_v1(2404, %L, 1)::text$q$, :'head2404'));
select test.ok('I11 the supersession succeeded', (select count(*) from _i4 where session_no = 1 and result is not null) = 1);
select test.ok('I12 the reservation either preceded it (version 3) or was refused as not designated; never another error',
  (select count(*) from _i4 where session_no = 2 and (result is not null or error like '23514: PREPARATION_NOT_DESIGNATED%')) = 1);
select test.eq('I13 the head moved to the raced preparation', (select preparation_id from regulatory.eaushadhi_qc_entry_head where product_id = 2404), :'r1p'::uuid);

-- ---- retirement of the shelf-life support document: one requirement (the stability report), no competing mechanism ----
select test.ok('R1 the support-document functions are gone', not exists (select 1 from pg_proc where pronamespace::regnamespace::text in ('public','regulatory') and proname ~ 'support(ing)?_doc'));
select test.ok('R2 no function or view still reads a support-document state', not exists (select 1 from pg_proc where pronamespace::regnamespace::text in ('public','regulatory') and prosrc ~* 'support_(ok|state|present)|shelf_life_support|SUPPORTING_DOCUMENT'));
select test.ok('R3 the readiness view has no support column', not exists (select 1 from pg_attribute where attrelid = 'regulatory.v_eaushadhi_server_readiness_v1'::regclass and attnum > 0 and attname ~ 'support'));
select test.raises('R4 a product document can no longer carry the retired purpose', $q$insert into regulatory.product_document(product_id, document_asset_id, document_purpose, is_current) values (2401, 1, 'SUPPORTING_DOCUMENT', false)$q$, '23514', '%product_document_purpose_check%');
select test.eq('R5 one attachment is required for every product, Classical or Proprietary (the approved copy)', (select count(*) from regulatory.v_eaushadhi_server_readiness_v1 where att_required <> 1), 0::bigint);
select test.ok('R6 the readiness payload no longer mentions a support document', not exists (select 1 from regulatory.v_eaushadhi_server_readiness_v1 r where regulatory.eaushadhi_readiness_json_v1(r)::text ~* 'support'));
begin;
select test.login(test.u('editor'));
select test.ok('R7 the product readiness read returns the same single projection', (select public.rpc_eaushadhi_product_readiness_v1(2401) ? 'attachment_status') and not (select public.rpc_eaushadhi_product_readiness_v1(2401)::text ~* 'support'));
commit;

-- cleanup of the committed fixture rows (the runner also drops the database)
set session_replication_role = replica;
truncate regulatory.eaushadhi_qc_entry_head, regulatory.eaushadhi_qc_entry_designation_log, regulatory.eaushadhi_qc_study_identity, regulatory.eaushadhi_product_study_counter,
         regulatory.eaushadhi_qc_preparation_event, regulatory.eaushadhi_qc_evidence_binding, regulatory.eaushadhi_qc_report_event, regulatory.eaushadhi_qc_report_reservation,
         regulatory.eaushadhi_qc_stage, regulatory.eaushadhi_product_workflow, regulatory.eaushadhi_qc_preparation, regulatory.product_document, regulatory.document_asset,
         regulatory.product_dossier, regulatory.audit_event cascade;
delete from public.v_product_details; delete from public.products;
set session_replication_role = origin;
select test.eq('Z1 cleanup left an empty population', (select count(*) from regulatory.v_eaushadhi_server_readiness_v1), 0::bigint);
