\set ON_ERROR_STOP 1
create function test.expect(q text, code text) returns text language plpgsql as $$
begin
  begin execute q; exception when others then
    if sqlerrm = code then return 'ok   refused '||code||' : '||q; end if;
    raise exception 'wrong error % for %', sqlerrm, q; end;
  if code = '' then return 'ok   allowed : '||q; end if;
  raise exception 'was allowed, expected % : %', code, q;
end $$;
\set A '00000000-0000-0000-0000-00000000000a'
\set B '00000000-0000-0000-0000-00000000000b'
\set C '00000000-0000-0000-0000-00000000000c'
\set P '00000000-0000-0000-0000-0000000000f1'
insert into test.approvers values (:'A'),(:'B');
insert into test.who values (:'A');
insert into regulatory.eaushadhi_product_review(product_id,review_status,reviewed_by,selected_composition_title,selected_diseases_conditions_portal_text,diseases_conditions_portal_review_status) values (1,'VERIFIED',:'A','t','p','VERIFIED');
insert into regulatory.eaushadhi_product_classification_review(product_id,review_status,reviewed_by) values (1,'VERIFIED',:'A');
insert into regulatory.eaushadhi_line_review(source_composition_line_id,product_id,review_status,reviewed_by) values (7,1,'VERIFIED',:'A');
insert into regulatory.eaushadhi_product_action_review values (1,1,'x','VERIFIED',:'A');
insert into regulatory.eaushadhi_qc_preparation(preparation_id,preparation_status,draft_payload,verified_by) values (:'P','VERIFIED','{"a":1}',:'A');
-- locked
select test.expect($$update regulatory.eaushadhi_product_review set selected_composition_title='z'$$,'APPROVED_RECORD_LOCKED');
select test.expect($$update regulatory.eaushadhi_product_review set selected_diseases_conditions_portal_text='z'$$,'APPROVED_RECORD_LOCKED');
select test.expect($$update regulatory.eaushadhi_product_review set review_status='IN_REVIEW'$$,'APPROVED_RECORD_LOCKED');
insert into regulatory.eaushadhi_product_workflow values (1,'IN_PROGRESS');
select test.expect($$update regulatory.eaushadhi_product_review set selected_diseases_conditions_portal_text='corrected'$$,'');
select test.expect($$update regulatory.eaushadhi_product_review set selected_composition_title='z'$$,'APPROVED_RECORD_LOCKED');
delete from regulatory.eaushadhi_product_workflow;
select test.expect($$update regulatory.eaushadhi_product_review set review_notes='note only'$$,'');
select test.expect($$update regulatory.eaushadhi_product_classification_review set selected_product_type_option_id=5$$,'APPROVED_RECORD_LOCKED');
select test.expect($$update regulatory.eaushadhi_line_review set selected_part_used_option_id=5$$,'APPROVED_RECORD_LOCKED');
select test.expect($$delete from regulatory.eaushadhi_line_review$$,'APPROVED_RECORD_LOCKED');
select test.expect($$update regulatory.eaushadhi_product_action_review set action_text='y'$$,'APPROVED_RECORD_LOCKED');
select test.expect($$delete from regulatory.eaushadhi_product_action_review$$,'APPROVED_RECORD_LOCKED');
select test.expect($$update regulatory.eaushadhi_qc_preparation set draft_payload='{"a":2}', preparation_status='REVIEW_REQUIRED'$$,'APPROVED_RECORD_LOCKED');
select test.expect($$insert into regulatory.eaushadhi_qc_report_reservation(preparation_id,status) values ('00000000-0000-0000-0000-0000000000f1','RESERVED')$$,'APPROVED_RECORD_LOCKED');
-- the approver cannot reopen
select test.expect($$select public.rpc_eaushadhi_reopen_product_review(1,1,'a long enough reason','REOPEN')$$,'REOPEN_SAME_PERSON');
select test.expect($$select public.rpc_eaushadhi_reopen_product_classification(1,1,'a long enough reason','REOPEN')$$,'REOPEN_SAME_PERSON');
select test.expect($$select * from public.rpc_eaushadhi_reopen_product_actions(1,1,'a long enough reason','REOPEN')$$,'REOPEN_SAME_PERSON');
select test.expect($$select * from public.rpc_eaushadhi_reopen_line_review(7,1,'a long enough reason','REOPEN')$$,'REOPEN_SAME_PERSON');
select test.expect($$select public.rpc_eaushadhi_qc_preparation_reopen_v1('00000000-0000-0000-0000-0000000000f1',1,true,'a long enough reason','REOPEN')$$,'REOPEN_SAME_PERSON');
-- not an approver
update test.who set id=:'C';
select test.expect($$select public.rpc_eaushadhi_reopen_product_review(1,1,'a long enough reason','REOPEN')$$,'APPROVER_ROLE_REQUIRED');
-- the other approver, with and without the safeguards
update test.who set id=:'B';
select test.expect($$select public.rpc_eaushadhi_reopen_product_review(1,1,'short','REOPEN')$$,'REOPEN_REASON_REQUIRED');
select test.expect($$select public.rpc_eaushadhi_reopen_product_review(1,1,'a long enough reason')$$,'REOPEN_CONFIRMATION_REQUIRED');
select test.expect($$select public.rpc_eaushadhi_reopen_product_review(1,1,'a long enough reason','reopen')$$,'REOPEN_CONFIRMATION_REQUIRED');
select test.expect($$select public.rpc_eaushadhi_reopen_product_review(1,1,'a long enough reason','REOPEN')$$,'');
select test.expect($$select public.rpc_eaushadhi_reopen_product_classification(1,1,'a long enough reason','REOPEN')$$,'');
select test.expect($$select * from public.rpc_eaushadhi_reopen_product_actions(1,1,'a long enough reason','REOPEN')$$,'');
select test.expect($$select * from public.rpc_eaushadhi_reopen_line_review(7,1,'a long enough reason','REOPEN')$$,'');
select test.expect($$select public.rpc_eaushadhi_qc_preparation_reopen_v1('00000000-0000-0000-0000-0000000000f1',1,true,'a long enough reason','REOPEN')$$,'');
-- after reopening, edits work; the unlock does not linger
select test.expect($$update regulatory.eaushadhi_qc_preparation set draft_payload='{"a":2}'$$,'');
select test.expect($$insert into regulatory.eaushadhi_qc_report_reservation(preparation_id,status) values ('00000000-0000-0000-0000-0000000000f1','RESERVED')$$,'');
update regulatory.eaushadhi_line_review set review_status='VERIFIED';
begin;
select * from public.rpc_eaushadhi_post_entry_reconcile_line_ingredient_form(7,1,1,1,'x');
select test.expect($$update regulatory.eaushadhi_line_review set selected_part_used_option_id=1$$,'APPROVED_RECORD_LOCKED');
commit;
select 'ok   old functions are closed to clients: ' || bool_and(not has_function_privilege('authenticated', p.oid, 'execute'))::text from pg_proc p where p.proname like 'core_eaushadhi%';
