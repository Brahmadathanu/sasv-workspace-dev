-- 18 — responsibility-based authorisation (EA-NATIVE-PREP). Module edit access is necessary but not sufficient once enforcement is on.
-- Nothing here assigns a production role: every grant below is test data inside a rolled-back transaction.
\set ON_ERROR_STOP on
set client_min_messages = notice;
begin;
select test.seed_users();
insert into public.products(id, item) values (1801, 'Responsibility Product');
insert into public.v_product_details(product_id, product_name, status, subcategory_name, category_name) values (1801, 'Responsibility Product', 'ACTIVE', 'Classical', 'Ayurveda');
-- users: administrator, one holder per responsibility, and a document-only employee (all have module edit access)
create temp table _u as select * from (values
  ('admin','00000000-0000-4000-8000-000000001801'::uuid), ('pd','00000000-0000-4000-8000-000000001802'::uuid), ('comp','00000000-0000-4000-8000-000000001803'::uuid),
  ('doc','00000000-0000-4000-8000-000000001804'::uuid), ('qc','00000000-0000-4000-8000-000000001805'::uuid), ('term','00000000-0000-4000-8000-000000001806'::uuid)) v(n, id);
grant select on _u to authenticated;
insert into public.user_permissions_canonical(user_id, target, can_view, can_edit) select id, 'module:e-aushadhi-automation', true, true from _u on conflict do nothing;

-- R1 defaults: the migration assigns nothing and enforces nothing ----------------------------------------------------------------------
select test.eq('R1 enforcement is off by default', regulatory.eaushadhi_responsibility_enforced_v1(), false);
select test.eq('R1 the migration created no responsibility grants', (select count(*) from regulatory.eaushadhi_role_grant where role in ('PRODUCT_DETAILS_EDITOR','COMPOSITION_EDITOR','DOCUMENT_EDITOR','QC_EDITOR','TERMINOLOGY_EDITOR','ADMINISTRATOR')), 0::bigint);
-- with enforcement off an ordinary module editor keeps today's behaviour (supported clients keep working during the transition)
select test.login(test.u('editor'));
create temp table _t0 as select public.rpc_eaushadhi_composition_line_save_v1(1801, null, 0, 'Transition line', null, null, '1', 1, 'g', null, null) r;
select test.logout();
select test.ok('R1 an editor without a responsibility can still work while enforcement is off', (select (r->>'ok')::boolean from _t0));

-- R2 granting rules -------------------------------------------------------------------------------------------------------------------
insert into regulatory.eaushadhi_role_grant(user_id, role, granted_by) select id, 'ADMINISTRATOR', test.u('approver') from _u where n = 'admin';   -- owner-approved service-role procedure
select test.login((select id from _u where n = 'admin'));
select test.raises('R2 the administrator role cannot be granted through the RPC', format($q$select public.rpc_eaushadhi_role_grant_set_v1(%L, 'ADMINISTRATOR', true, 'x')$q$, (select id from _u where n = 'pd')), '42501', 'ADMINISTRATOR_ASSIGNED_OUTSIDE_RPC%');
select test.raises('R2 the administrator cannot grant APPROVER (four-eyes authority stays with approvers)', format($q$select public.rpc_eaushadhi_role_grant_set_v1(%L, 'APPROVER', true, 'x')$q$, (select id from _u where n = 'pd')), '42501', 'APPROVER_ROLE_REQUIRED%');
select public.rpc_eaushadhi_role_grant_set_v1((select id from _u where n = 'pd'), 'PRODUCT_DETAILS_EDITOR', true, 'test');
select public.rpc_eaushadhi_role_grant_set_v1((select id from _u where n = 'comp'), 'COMPOSITION_EDITOR', true, 'test');
select public.rpc_eaushadhi_role_grant_set_v1((select id from _u where n = 'doc'), 'DOCUMENT_EDITOR', true, 'test');
select public.rpc_eaushadhi_role_grant_set_v1((select id from _u where n = 'qc'), 'QC_EDITOR', true, 'test');
select test.raises('R2 enforcement is refused while a responsibility has no holder', $q$select public.rpc_eaushadhi_responsibility_enforcement_set_v1(true, 'switching on responsibilities')$q$, '55000', 'RESPONSIBILITY_HOLDERS_MISSING%TERMINOLOGY_EDITOR%');
select public.rpc_eaushadhi_role_grant_set_v1((select id from _u where n = 'term'), 'TERMINOLOGY_EDITOR', true, 'test');
select test.logout();
select test.login(test.u('editor'));
select test.raises('R2 an ordinary editor cannot grant a responsibility', format($q$select public.rpc_eaushadhi_role_grant_set_v1(%L, 'DOCUMENT_EDITOR', true, 'x')$q$, (select id from _u where n = 'pd')), '42501', 'ADMINISTRATOR_ROLE_REQUIRED%');
select test.raises('R2 an ordinary editor cannot switch enforcement', $q$select public.rpc_eaushadhi_responsibility_enforcement_set_v1(true, 'trying to enforce')$q$, '42501', 'ADMINISTRATOR_ROLE_REQUIRED%');
select test.logout();
select test.login((select id from _u where n = 'admin'));
select test.raises('R2 enforcement needs a reason', $q$select public.rpc_eaushadhi_responsibility_enforcement_set_v1(true, 'x')$q$, '22023', 'INVALID_INPUT%');
select public.rpc_eaushadhi_responsibility_enforcement_set_v1(true, 'owner approved transition to responsibilities');
select test.logout();
select test.eq('R2 enforcement is now on', regulatory.eaushadhi_responsibility_enforced_v1(), true);

-- R3 a document-only employee is denied everything outside documents ----------------------------------------------------------------------
select test.login((select id from _u where n = 'doc'));
select test.raises('R3 doc-only: Product Details save denied', $q$select public.rpc_eaushadhi_product_review_save(1801, 0, null, 't', 'd', false, false, false, false, false, null, false)$q$, '42501', 'RESPONSIBILITY_ROLE_REQUIRED%PRODUCT_DETAILS_EDITOR%');
select test.raises('R3 doc-only: classification save denied', $q$select public.rpc_eaushadhi_product_classification_review_save(1801, 0, null, null, null, 'NONE', null, false)$q$, '42501', 'RESPONSIBILITY_ROLE_REQUIRED%');
select test.raises('R3 doc-only: pharmacological action save denied', $q$select public.rpc_eaushadhi_product_actions_save(1801, 0, array[]::text[], false)$q$, '42501', 'RESPONSIBILITY_ROLE_REQUIRED%');
select test.raises('R3 doc-only: portal text save denied', $q$select public.rpc_eaushadhi_product_portal_text_save(1801, 0, 'text', false, null)$q$, '42501', 'RESPONSIBILITY_ROLE_REQUIRED%');
select test.raises('R3 doc-only: composition line add denied', $q$select public.rpc_eaushadhi_composition_line_save_v1(1801, null, 0, 'Not allowed', null, null, '1', 1, 'g', null, null)$q$, '42501', 'RESPONSIBILITY_ROLE_REQUIRED%COMPOSITION_EDITOR%');
select test.raises('R3 doc-only: composition line remove denied', $q$select public.rpc_eaushadhi_composition_line_remove_v1(1801, 1, 1, 'not allowed to remove')$q$, '42501', 'RESPONSIBILITY_ROLE_REQUIRED%');
select test.raises('R3 doc-only: legacy line review save denied', $q$select public.rpc_eaushadhi_save_line_review(1, 1, null, null, null, null, false, null)$q$, '42501', 'RESPONSIBILITY_ROLE_REQUIRED%');
select test.raises('R3 doc-only: legacy working-line correction denied', $q$select public.rpc_eaushadhi_correct_working_source_line(1, 'x', null, null, null, null, null, 'not allowed to correct')$q$, '42501', 'RESPONSIBILITY_ROLE_REQUIRED%');
select test.raises('R3 doc-only: QC preparation save denied', $q$select public.rpc_eaushadhi_qc_preparation_save_v1(null, 1801, 'manual-qc:1801:primary', 0, '{}'::jsonb)$q$, '42501', 'RESPONSIBILITY_ROLE_REQUIRED%QC_EDITOR%');
select test.raises('R3 doc-only: shared terminology creation denied (reference work)', $q$select public.rpc_eaushadhi_reference_work_create('Some Reference')$q$, '42501', 'RESPONSIBILITY_ROLE_REQUIRED%TERMINOLOGY_EDITOR%');
select test.raises('R3 doc-only: shared ingredient identity creation denied', $q$select public.rpc_eaushadhi_ingredient_identity_create_v1('Turmeric', 'Curcuma longa', 'PLANT', null)$q$, '42501', 'RESPONSIBILITY_ROLE_REQUIRED%TERMINOLOGY_EDITOR%');
select test.raises('R3 doc-only: the legacy bulk path is administrator-only', $q$select public.rpc_eaushadhi_prepare_stage_rows_v1(array[1801], 'bypass attempt through bulk', gen_random_uuid())$q$, '42501', 'RESPONSIBILITY_ROLE_REQUIRED%');
select test.ok('R3 doc-only: the responsibility probe for documents passes', (select (public.rpc_eaushadhi_require_responsibility_v1('DOCUMENT_EDITOR')) is not distinct from public.rpc_eaushadhi_require_responsibility_v1('DOCUMENT_EDITOR')));
select test.raises('R3 doc-only: the same probe for composition fails', $q$select public.rpc_eaushadhi_require_responsibility_v1('COMPOSITION_EDITOR')$q$, '42501', 'RESPONSIBILITY_ROLE_REQUIRED%');
select test.ok('R3 doc-only: my_roles reports exactly the document responsibility', (select (r->>'is_document_editor')::boolean and not (r->>'is_composition_editor')::boolean and not (r->>'is_product_details_editor')::boolean and (r->>'responsibility_enforced')::boolean from (select public.rpc_eaushadhi_my_roles_v1() r) x));
select test.logout();
-- the dev catalog has no storage policies, so create the three production-named policies and replay the migration: it must wrap each exactly once
create policy eaushadhi_evidence_insert on storage.objects for insert to authenticated with check (bucket_id = 'eaushadhi-evidence');
create policy eaushadhi_evidence_update on storage.objects for update to authenticated using (bucket_id = 'eaushadhi-evidence') with check (bucket_id = 'eaushadhi-evidence');
create policy eaushadhi_evidence_delete on storage.objects for delete to authenticated using (bucket_id = 'eaushadhi-evidence');
\ir ../../migrations/20261223210000_eaushadhi_native_manual_preparation.sql
\ir ../../migrations/20261223210000_eaushadhi_native_manual_preparation.sql
select test.eq('R3 every evidence write policy consults the responsibility exactly once', (select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'eaushadhi\_evidence\_%'
   and length(coalesce(with_check, '') || coalesce(qual, '')) - length(replace(coalesce(with_check, '') || coalesce(qual, ''), 'eaushadhi_storage_write_allowed_v1', '')) = length('eaushadhi_storage_write_allowed_v1') * (case when with_check is not null and qual is not null then 2 else 1 end)), 3::bigint);
select test.eq('R3 no Product Details content was written by any denied attempt', (select count(*) from regulatory.eaushadhi_product_review where product_id = 1801 and (selected_composition_title is not null or row_version <> 1)), 0::bigint);
select test.eq('R3 no composition line was added by any denied attempt', (select count(*) from regulatory.eaushadhi_line_review where product_id = 1801), 1::bigint);
-- storage helper decides by role (called through a definer wrapper because the policies run it under the caller's own privileges)
create function test.storage_ok(p_name text) returns boolean language sql security definer as $f$ select regulatory.eaushadhi_storage_write_allowed_v1(p_name) $f$;
grant execute on function test.storage_ok(text) to authenticated;
select test.login((select id from _u where n = 'doc'));
select test.eq('R3 storage: a document editor may write supporting documents', test.storage_ok('supporting-document/1801/a.pdf'), true);
select test.eq('R3 storage: a document editor may NOT write QC test reports', test.storage_ok('qc-test-report/1801/a.pdf'), false);
select test.logout();
select test.login((select id from _u where n = 'qc'));
select test.eq('R3 storage: a QC editor may write QC test reports', test.storage_ok('qc-test-report/1801/a.pdf'), true);
select test.eq('R3 storage: a QC editor may NOT write supporting documents', test.storage_ok('supporting-document/1801/a.pdf'), false);
select test.logout();
select test.login((select id from _u where n = 'comp'));
select test.eq('R3 storage: a composition-only editor may write neither', test.storage_ok('supporting-document/1801/a.pdf') or test.storage_ok('qc-test-report/1801/a.pdf'), false);
select test.logout();

-- R4 the right holder succeeds; sharing is by responsibility, not by module access --------------------------------------------------------
create temp table _v as select (select row_version from regulatory.eaushadhi_product_workflow where product_id = 1801) wf, (select row_version from regulatory.eaushadhi_product_review where product_id = 1801) pr;
grant select on _v to authenticated;
select test.login((select id from _u where n = 'comp'));
create temp table _c1 as select public.rpc_eaushadhi_composition_line_save_v1(1801, null, (select wf from _v), 'Allowed line', null, null, '2', 2, 'g', null, null) r;
select test.ok('R4 the composition editor can add a line', (select (r->>'ok')::boolean from _c1));
select test.raises('R4 the composition editor cannot create shared terminology', $q$select public.rpc_eaushadhi_ingredient_identity_create_v1('Turmeric', 'Curcuma longa', 'PLANT', null)$q$, '42501', 'RESPONSIBILITY_ROLE_REQUIRED%TERMINOLOGY_EDITOR%');
select test.raises('R4 the composition editor cannot edit Product Details', $q$select public.rpc_eaushadhi_product_review_save(1801, 1, null, 't', 'd', false, false, false, false, false, null, false)$q$, '42501', 'RESPONSIBILITY_ROLE_REQUIRED%');
select test.logout();
select test.login((select id from _u where n = 'term'));
select test.ok('R4 the terminology editor can create a shared identity', (select (public.rpc_eaushadhi_ingredient_identity_create_v1('Turmeric', 'Curcuma longa', 'PLANT', null)->>'created')::boolean));
select test.logout();
select test.login((select id from _u where n = 'pd'));
select test.ok('R4 the Product Details editor can save Product Details', (select (to_jsonb(public.rpc_eaushadhi_product_review_save(1801, (select pr from _v), null, 'T', 'D', false, false, false, false, false, null, false))->>'row_version') is not null));
select test.raises('R4 the Product Details editor cannot touch composition', $q$select public.rpc_eaushadhi_composition_line_save_v1(1801, null, 1, 'Nope', null, null, '1', 1, 'g', null, null)$q$, '42501', 'RESPONSIBILITY_ROLE_REQUIRED%');
select test.logout();

-- R5 viewers and four-eyes are unchanged by responsibilities; a verifier is not an editor -------------------------------------------------
select test.login(test.u('viewer'));
select test.raises('R5 a viewer is still read-only', $q$select public.rpc_eaushadhi_composition_line_save_v1(1801, null, 1, 'Nope', null, null, '1', 1, 'g', null, null)$q$, '42501', '%');
select test.ok('R5 a viewer can still read the preparation state', (public.rpc_eaushadhi_preparation_state_v1(1801)->>'licensed')::boolean);
select test.logout();
select test.login(test.u('editor'));
select test.raises('R5 a module editor with only the verifier role cannot prepare any more once enforcement is on', $q$select public.rpc_eaushadhi_composition_line_save_v1(1801, null, 1, 'Nope', null, null, '1', 1, 'g', null, null)$q$, '42501', 'RESPONSIBILITY_ROLE_REQUIRED%');
select test.logout();

-- the switch itself: only an administrator, never directly on the table, never by an approver or a holder of an editor role
select test.login(test.u('approver'));
select test.raises('R5 an approver who is not an administrator cannot switch enforcement', $q$select public.rpc_eaushadhi_responsibility_enforcement_set_v1(false, 'approver trying to switch it off')$q$, '42501', 'ADMINISTRATOR_ROLE_REQUIRED%');
select test.raises('R5 nobody can edit the switch table directly', $q$update regulatory.eaushadhi_responsibility_setting set enforced = false$q$, '42501', '%permission denied%');
select test.logout();
select test.login((select id from _u where n = 'pd'));
select test.raises('R5 a Product Details editor cannot switch enforcement', $q$select public.rpc_eaushadhi_responsibility_enforcement_set_v1(false, 'editor trying to switch it off')$q$, '42501', 'ADMINISTRATOR_ROLE_REQUIRED%');
select test.logout();
select test.ok('R5 the switch is still on after every refused attempt', regulatory.eaushadhi_responsibility_enforced_v1());

-- R6 revoking: switching enforcement off restores the transition behaviour, and the audit trail records the change -------------------------
select test.login((select id from _u where n = 'admin'));
select public.rpc_eaushadhi_responsibility_enforcement_set_v1(false, 'rollback of the responsibility transition');
select test.logout();
select test.eq('R6 enforcement can be switched off again', regulatory.eaushadhi_responsibility_enforced_v1(), false);
select test.ok('R6 both changes are in the audit trail', (select count(*) from regulatory.audit_event where entity_table = 'eaushadhi_responsibility_setting') >= 2);
rollback;
