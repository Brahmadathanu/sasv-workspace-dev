-- 04 — permissions and four-eyes, executed under real role contexts (edge cases 10,12,13, 29,30 authority)
\set ON_ERROR_STOP on
set client_min_messages = notice;
begin;
select test.seed_users();
select test.seed_ready_product(401, 'Perm Product', 'Proprietary');
select test.seed_product(402, 'Perm Mutation Target'); select test.seed_resolution(402); select test.seed_composition(402, 1, 'PENDING', 'NONE', false);

-- E13 anonymous
select test.login_anon();
select test.raises('E13 anon cannot call inventory', $q$select public.rpc_eaushadhi_product_inventory_v1()$q$, '42501', '%permission denied%');
select test.raises('E13 anon cannot call readiness', $q$select public.rpc_eaushadhi_product_readiness_v1(401)$q$, '42501', '%permission denied%');
select test.raises('E13 anon cannot call summary', $q$select public.rpc_eaushadhi_programme_summary_v1()$q$, '42501', '%permission denied%');
select test.raises('E13 anon cannot call bulk preparation', $q$select public.rpc_eaushadhi_prepare_stage_rows_v1(array[402],'anonymous attempt',gen_random_uuid())$q$, '42501', '%permission denied%');
select test.raises('E13 anon cannot call document registration', $q$select public.rpc_eaushadhi_register_supporting_document_v1(401,'supporting-document/401/a.pdf','a.pdf','application/pdf',1,repeat('a',64),null,'anonymous attempt',gen_random_uuid())$q$, '42501', '%permission denied%');
select test.raises('E13 anon cannot read the projection view', $q$select * from regulatory.v_eaushadhi_server_readiness_v1$q$, '42501', null);
select test.logout();

-- authenticated without module permission
select test.login(test.u('nobody'));
select test.raises('no module permission => permission denied on read', $q$select public.rpc_eaushadhi_programme_summary_v1()$q$, '42501', '%permission is required%');
select test.raises('no module permission => permission denied on mutation', $q$select public.rpc_eaushadhi_prepare_stage_rows_v1(array[402],'unprivileged attempt',gen_random_uuid())$q$, '42501', '%permission is required%');
select test.logout();

-- E12 viewer (view permission only)
select test.login(test.u('viewer'));
select test.ok('viewer can read inventory', (public.rpc_eaushadhi_product_inventory_v1()->>'total')::int >= 1);
select test.ok('viewer can read summary', public.rpc_eaushadhi_programme_summary_v1() ? 'as_of');
select test.raises('E12 viewer cannot run bulk preparation', $q$select public.rpc_eaushadhi_prepare_stage_rows_v1(array[402],'viewer attempt here',gen_random_uuid())$q$, '42501', '%permission is required%');
select test.raises('E12 viewer cannot register a document', $q$select public.rpc_eaushadhi_register_supporting_document_v1(401,'supporting-document/401/a.pdf','a.pdf','application/pdf',1,repeat('a',64),null,'viewer attempt here',gen_random_uuid())$q$, '42501', '%permission is required%');
select test.raises('direct table write denied (workflow)', $q$insert into regulatory.eaushadhi_product_workflow(product_id) values (9999)$q$, '42501', '%permission denied%');
select test.raises('direct table write denied (documents)', $q$insert into regulatory.product_document(product_id, document_asset_id, document_purpose) values (402,1,'SUPPORTING_DOCUMENT')$q$, '42501', '%permission denied%');
select test.raises('direct table write denied (audit)', $q$delete from regulatory.audit_event$q$, '42501', '%permission denied%');
select test.raises('direct table read denied (line review)', $q$select * from regulatory.eaushadhi_line_review$q$, '42501', '%permission denied%');
select test.logout();

-- editor can mutate within the module
select test.login(test.u('editor'));
select test.ok('editor can run bulk preparation', (public.rpc_eaushadhi_prepare_stage_rows_v1(array[402],'editor preparation run',gen_random_uuid())->>'success')::boolean);
select test.logout();

-- Four-eyes through the live triggers (owner context, actor = claim): verifier saves for review, a different approver approves
select test.seed_product(410, 'FourEyes Product'); select test.seed_resolution(410); select test.seed_composition(410, 1, 'PENDING', 'VERIFIED');
select test.as_actor(test.u('editor'));
update regulatory.eaushadhi_line_review set review_status = 'IN_REVIEW', review_notes = 'checked' where product_id = 410;
select test.eq('saving for review records the saver', (select saved_for_review_by from regulatory.eaushadhi_line_review where product_id = 410), test.u('editor'));
select test.as_actor(test.u('editor2'));
select test.raises('approval by a non-approver is refused', $q$update regulatory.eaushadhi_line_review set review_status = 'VERIFIED', reviewed_by = auth.uid(), reviewed_at = now() where product_id = 410$q$, '42501', 'APPROVER_ROLE_REQUIRED%');
-- E10: the person who saved for review holds the approver role too
select test.as_actor(test.u('approver'));
update regulatory.eaushadhi_line_review set review_notes = 'approver edits', selected_ingredient_type_option_id = test.opt('INGREDIENT_TYPE','T2') where product_id = 410;
select test.eq('an approver who changes content becomes the saver', (select saved_for_review_by from regulatory.eaushadhi_line_review where product_id = 410), test.u('approver'));
select test.raises('E10 same actor cannot approve what they saved', $q$update regulatory.eaushadhi_line_review set review_status = 'VERIFIED', reviewed_by = auth.uid(), reviewed_at = now() where product_id = 410$q$, '42501', 'FOUR_EYES_SAME_PERSON%');
select test.as_actor(test.u('approver2'));
select test.raises('approving while changing content is refused', $q$update regulatory.eaushadhi_line_review set review_status = 'VERIFIED', reviewed_by = auth.uid(), selected_ingredient_type_option_id = test.opt('INGREDIENT_TYPE','T3'), reviewed_at = now() where product_id = 410$q$, '42501', 'FOUR_EYES_CHANGED_ON_APPROVE%');
update regulatory.eaushadhi_line_review set review_status = 'VERIFIED', reviewed_by = auth.uid(), reviewed_at = now() where product_id = 410;
select test.eq('a different approver approves', (select review_status from regulatory.eaushadhi_line_review where product_id = 410), 'VERIFIED');
select test.as_actor(null);
-- stage never saved for review cannot be approved in one step
select test.seed_product(411, 'One Step Product'); select test.seed_resolution(411); select test.seed_composition(411, 1, 'PENDING', 'VERIFIED');
select test.as_actor(test.u('approver'));
select test.raises('approval without a prior save-for-review is refused', $q$update regulatory.eaushadhi_line_review set review_status = 'VERIFIED', reviewed_by = auth.uid(), reviewed_at = now() where product_id = 411$q$, '42501', 'FOUR_EYES_NOT_SAVED_FOR_REVIEW%');
select test.as_actor(null);
-- error semantics
select test.eq('class: APPROVER_ROLE_REQUIRED', regulatory.eaushadhi_error_class_v1('APPROVER_ROLE_REQUIRED','42501'), 'PERMISSION_DENIED');
select test.eq('class: FOUR_EYES_SAME_PERSON', regulatory.eaushadhi_error_class_v1('FOUR_EYES_SAME_PERSON','42501'), 'APPROVAL_CONFLICT');
select test.eq('class: stale workflow row version', regulatory.eaushadhi_error_class_v1('Stale workflow row version'), 'STALE_ROW_VERSION');
select test.eq('class: STALE_ROW_VERSION code', regulatory.eaushadhi_error_class_v1('STALE_ROW_VERSION: x','P0001'), 'STALE_ROW_VERSION');
select test.eq('class: invalid input', regulatory.eaushadhi_error_class_v1('INVALID_INPUT: nope','22023'), 'INVALID_INPUT');
select test.eq('class: missing evidence', regulatory.eaushadhi_error_class_v1('Complete QC before-list evidence is required'), 'MISSING_EVIDENCE');
select test.eq('class: invalid transition', regulatory.eaushadhi_error_class_v1('Composition final stage verification requires current stage PARTIAL'), 'INVALID_TRANSITION');
select test.eq('class: active run', regulatory.eaushadhi_error_class_v1('An active Composition run already exists for this product'), 'ACTIVE_RUN_CONFLICT');
select test.eq('class: active run code', regulatory.eaushadhi_error_class_v1('ACTIVE_RUN_EXISTS'), 'ACTIVE_RUN_CONFLICT');
select test.eq('class: ambiguous outcome', regulatory.eaushadhi_error_class_v1('Adoption requires server-recorded SAVE_AMBIGUOUS on the same run'), 'AMBIGUOUS_PORTAL_OUTCOME');
select test.eq('class: already complete', regulatory.eaushadhi_error_class_v1('ALREADY_ROW_VERIFIED'), 'ALREADY_COMPLETE');
select test.eq('class: portal gate', regulatory.eaushadhi_error_class_v1('PORTAL_ENTRY_NOT_ENABLED','42501'), 'PERMISSION_DENIED');
select test.eq('class: product 262 restriction', regulatory.eaushadhi_error_class_v1('Composition execution V1 is restricted to Product 262'), 'PERMISSION_DENIED');
select test.eq('class: content changed', regulatory.eaushadhi_error_class_v1('Composition content hash changed before run arm'), 'CONTENT_CHANGED');
select test.eq('class: not found', regulatory.eaushadhi_error_class_v1('Worker run not found'), 'NOT_FOUND');
select test.eq('class: unknown stays unclassified', regulatory.eaushadhi_error_class_v1('zzz'), 'UNCLASSIFIED');
select test.login(test.u('viewer'));
select test.eq('classify RPC returns class', public.rpc_eaushadhi_error_classify_v1('FOUR_EYES_SAME_PERSON','42501')->>'class', 'APPROVAL_CONFLICT');
select test.logout();
-- E29/E30 execution authority: data-readiness is never execution authority; the gate governs and nothing authorises Submit
select test.login(test.u('viewer'));
select test.eq('E29 a ready product has no execution authority without its gate',
   (public.rpc_eaushadhi_product_readiness_v1(401)->'product_details'->>'execution_authorized')::boolean, false);
select test.ok('E29 portal_ready is true yet execution_authorized is false', (public.rpc_eaushadhi_product_readiness_v1(401)->>'portal_ready')::boolean);
select test.logout();
select test.raises('E29 gate refuses a product that is not enabled (Product != pilot)', $q$select regulatory.eaushadhi_portal_entry_require_v1(401)$q$, '42501', 'PORTAL_ENTRY_NOT_ENABLED%');
insert into regulatory.eaushadhi_portal_entry_gate(product_id, enabled, notes) values (401, true, 'pilot gate enabled for test');
select test.eq('gate enabled reflected in projection', (test.row(401)->>'gate_enabled')::boolean, true);
rollback;
