-- Run after installing the migration against the isolated catalog.
\set ON_ERROR_STOP on
create function pg_temp.assert_true(ok boolean, reason text) returns void language plpgsql
as $$ begin if ok is not true then raise exception '%', reason; end if; end $$;
create function pg_temp.reject(command text, expected_state text, message_fragment text) returns void language plpgsql
as $$
begin
  execute command;
  raise exception 'Unexpected success: %', command;
exception when others then
  if sqlstate <> expected_state or position(message_fragment in sqlerrm) = 0 then
    raise exception 'Expected % (%), received % (%), command: %',
      expected_state, message_fragment, sqlstate, sqlerrm, command;
  end if;
end;
$$;

select pg_temp.assert_true((select chronology_status = 'VALID' and is_wip and commenced_on = date '2030-01-03'
  from public.v_batch_plan_batches_status where batch_id=1), 'IST and earliest completed event');
select pg_temp.assert_true((select chronology_status = 'CONFLICT' and not is_wip and chronology_conflict
  from public.v_batch_plan_batches_status where batch_id=2), 'historical commencement before mapping');
select pg_temp.assert_true((select chronology_status = 'REVIEW_SAME_DAY' and chronology_review_required and not chronology_conflict
  from public.v_batch_plan_batches_status where batch_id=3), 'same day date-only evidence');
select pg_temp.assert_true((select chronology_status = 'REVIEW_MISSING_MAPPING'
  from public.v_batch_plan_batches_status where batch_id=4), 'null mapping stays unknown');
select pg_temp.assert_true((select chronology_status = 'NO_COMMENCEMENT_EVIDENCE' and not is_wip
  from public.v_batch_plan_batches_status where batch_id=5), 'no commencement and cross-product WIP ignored');
select pg_temp.assert_true((select chronology_status = 'REVIEW_MISSING_COMMENCEMENT'
  from public.v_batch_plan_batches_status where batch_id=6), 'started activity without date needs review');
select pg_temp.assert_true((select chronology_status = 'REVIEW_IDENTITY' and commenced_on is null
  from public.v_batch_plan_batches_status where batch_id=7), 'superseded and reused identity is ambiguous');
select pg_temp.assert_true((select chronology_status = 'VALID' and commencement_log_id = 10
  from public.v_batch_plan_batches_status where batch_id=8), 'governed rename resolves to same product');
select pg_temp.assert_true((select chronology_status = 'CONFLICT' and commencement_log_id = 11
  from public.v_batch_plan_batches_status where batch_id=9), 'historical in-place number correction retains BMR');
select pg_temp.assert_true((select count(*) = count(distinct batch_id)
  from public.v_batch_plan_batches_status), 'one row per batch across multiple activities');
select pg_temp.assert_true((select chronology_status = 'NO_COMMENCEMENT_EVIDENCE'
  from public.v_batch_plan_batches_status where batch_id=14), 'old BMR work never inherited across distinct-number remap');
select pg_temp.assert_true((select chronology_status = 'REVIEW_IDENTITY' and not is_wip
  from public.v_batch_plan_batches_status where batch_id=15), 'alias reused by a different product');
select pg_temp.assert_true((select chronology_status = 'REVIEW_MISSING_COMMENCEMENT'
  from public.v_batch_plan_batches_status where batch_id=16), 'contradictory dates require review');

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
select pg_temp.assert_true((select chronology_status = 'VALID' from public.v_batch_plan_batches_status where batch_id=1),
  'normal authenticated view has canonical evidence without history-table ACLs');
select pg_temp.reject('select * from public.product_master_audit', '42501', 'permission denied');
select pg_temp.reject('select * from public.bmr_administrative_corrections', '42501', 'permission denied');
update public.batch_plan_headers set status='applied' where id=1;
select pg_temp.reject('update public.batch_plan_headers set status=''applied'' where id=2', '23514', '1 chronology conflicts');
select pg_temp.reject('update public.batch_plan_headers set status=''applied'' where id=3', '23514', '1 require evidence review');
update public.batch_plan_headers set status='applied' where id=5;
select pg_temp.reject('update public.batch_plan_headers set status=''applied'' where id=10', '23514', 'unmapped');
select pg_temp.reject('update public.batch_plan_headers set status=''applied'' where id=11', '23514', 'invalid BMR');
select pg_temp.reject('update public.batch_plan_headers set status=''applied'' where id=12', '23P01', 'batch_plan_applied_window_no_overlap');
select pg_temp.reject('insert into public.batch_plan_headers(id,window_from,window_to,status) values (99,''2031-01-01'',''2031-01-31'',''applied'')', '23514', 'Create a draft');
select pg_temp.reject('update public.batch_plan_headers set status=''draft'' where id=1', '23514', 'read-only');
select pg_temp.reject('delete from public.batch_plan_headers where id=1', '23514', 'cannot be deleted');
select pg_temp.reject('update public.batch_plan_batches set header_id=10 where id=1', '23514', 'different header');
select pg_temp.reject('update public.batch_plan_lines set final_make_qty=50 where id=1', '23514', 'applied (read-only)');
set app.bmr_admin_correction_request = 'spoofed';
set app.allow_force_unlink = '1';
select pg_temp.reject('update public.batch_plan_batches set bmr_id=null where id=1', '23514', 'read-only');
reset app.bmr_admin_correction_request;
reset app.allow_force_unlink;

select public.map_batch_to_bmr(20, 20);
select public.map_plan_batch_to_bmr(21, 21, '00000000-0000-0000-0000-000000000099');
select public.map_batch_to_bmr_by_bn(22, 'W22');
select public.map_plan_batch_to_bnr_by_bn(23, 'W23');
update public.batch_plan_batches set bmr_id=24, bmr_linked_at='1999-01-01' where id=24;
insert into public.batch_plan_batches(id,header_id,line_id,product_id,month_start,batch_size,bmr_id)
values (25,25,25,1,'2032-01-01',10,25);
select pg_temp.assert_true((select count(*)=6 and bool_and(
  bmr_linked_at between statement_timestamp() - interval '2 minutes' and statement_timestamp()
  and bmr_linked_by=auth.uid()) from public.batch_plan_batches where id between 20 and 25),
  'every mapping writer stamps server timestamp and authenticated actor');
create temporary table writer_snapshot as select id,bmr_linked_at,bmr_linked_by,updated_at
  from public.batch_plan_batches where id between 20 and 25;
reset role;
insert into public.daily_work_log(id,item,batch_number,batch_size,batch_uom,status,activity,started_on)
values (100,'Current name','W20',10,'Kg','Doing','Mix',current_date),
       (101,'Current name','W21',10,'Kg','Doing','Mix',current_date),
       (102,'Current name','W22',10,'Kg','Doing','Mix',current_date),
       (103,'Current name','W23',10,'Kg','Doing','Mix',current_date);
set role authenticated;
select public.map_batch_to_bmr(20, 20);
select public.map_plan_batch_to_bmr(21, 21);
select public.map_batch_to_bmr_by_bn(22, 'W22');
select public.map_plan_batch_to_bnr_by_bn(23, 'W23');
select pg_temp.assert_true((select bool_and(b.bmr_linked_at=s.bmr_linked_at and
  b.bmr_linked_by=s.bmr_linked_by and b.updated_at=s.updated_at)
  from public.batch_plan_batches b join writer_snapshot s using(id) where b.id between 20 and 23),
  'all four RPC retries remain no-ops even once WIP starts');
update public.batch_plan_batches set bmr_linked_at='1999-01-01' where id=24;
select pg_temp.assert_true((select b.bmr_linked_at=s.bmr_linked_at from public.batch_plan_batches b
  join writer_snapshot s using(id) where b.id=24), 'direct writes cannot restamp same mapping');
select pg_temp.reject('update public.batch_plan_batches set bmr_id=20 where id=26', '23505', 'unique');
select pg_temp.reject('update public.batch_plan_batches set bmr_id=27 where id=24', '23514', 'cannot remap directly');
select pg_temp.reject('update public.batch_plan_batches set bmr_id=53 where id=26', '23514', 'not ACTIVE');
select pg_temp.reject('update public.batch_plan_batches set bmr_id=31 where id=26', '23514', 'product and size');
update public.batch_plan_batches set bmr_id=null where id=24;
select pg_temp.assert_true((select bmr_linked_at is null and bmr_linked_by is null
  from public.batch_plan_batches where id=24), 'unmap clears mapping evidence');

select pg_temp.reject($$select public.rpc_admin_correct_bmr_plan_mapping('REMAP_BMR', 5, 28,
  p_reason=>'Authorised test correction', p_impact_acknowledged=>true)$$, '42501', 'Permission denied');
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000003';
select public.map_batch_to_bmr(27,27);
select public.map_batch_to_bmr(29,29);
select public.rpc_admin_correct_bmr_plan_mapping('UNLINK_BMR',27,
  p_reason=>'Authorised test unlink',p_impact_acknowledged=>true);
select public.rpc_admin_correct_bmr_plan_mapping('CORRECT_BMR_SIZE',29,
  p_new_batch_size=>11,p_reason=>'Authorised test size correction',p_impact_acknowledged=>true);
select pg_temp.assert_true((select count(*)=2 and bool_and(bmr_id is null and bmr_linked_at is null and
  bmr_linked_by is null) from public.batch_plan_batches where id in (27,29)),
  'governed unlink and size correction clear link evidence');
select public.rpc_admin_correct_bmr_plan_mapping('REMAP_BMR', 5, 28,
  p_reason=>'Authorised test correction', p_impact_acknowledged=>true,
  p_client_request_id=>'00000000-0000-0000-0000-000000000111');
select pg_temp.assert_true((public.rpc_admin_correct_bmr_plan_mapping('REMAP_BMR', 5, 28,
  p_reason=>'Authorised test correction', p_impact_acknowledged=>true,
  p_client_request_id=>'00000000-0000-0000-0000-000000000111')->>'idempotent_replay')::boolean,
  'governed retry replays audit');
select pg_temp.reject($$select public.rpc_admin_correct_bmr_plan_mapping('UNLINK_BMR', 1,
  p_reason=>'Used BMR cannot unlink', p_impact_acknowledged=>true)$$, '23514', 'operationally used');
select pg_temp.reject($$select public.rpc_admin_correct_bmr_plan_mapping('CORRECT_BMR_NUMBER', 5,
  p_new_bn=>'new-number',p_reason=>'Authorised test correction', p_impact_acknowledged=>true)$$, '23514', 'retired');
update public.batch_plan_headers set status='archived' where id=5;
select pg_temp.reject('update public.batch_plan_headers set status=''draft'' where id=5', '23514', 'read-only');
select pg_temp.reject('update public.batch_plan_batches set bmr_id=null where id=5', '23514', 'archived (read-only)');
reset role;
select pg_temp.assert_true((select b.bmr_id=28 and d.lifecycle_status='SUPERSEDED' and
  a.after_snapshot #>> '{plan_batch,bmr_linked_at}' is not null
  from public.batch_plan_batches b join public.bmr_details d on d.id=5
  join public.bmr_administrative_corrections a on a.old_bmr_id=d.id where b.id=5),
  'authorised correction preserves audit and supersedes old BMR');

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002';
select pg_temp.assert_true((select count(*)=0 from public.v_batch_plan_batches_status), 'reviewer view quarantine');
select pg_temp.assert_true((select count(*)=0 from app_private.batch_plan_commencement(1)), 'helper enforces reviewer gate');
select pg_temp.reject('update public.batch_plan_batches set bmr_linked_at=now() where id=1', '42501', 'External reviewer');
select pg_temp.reject('update public.batch_plan_headers set status=''applied'' where id=10', '42501', 'External reviewer');
select pg_temp.reject($$select public.rpc_admin_correct_bmr_plan_mapping('UNLINK_BMR', 1,
  p_reason=>'Reviewer test no writes', p_impact_acknowledged=>true)$$, '42501', 'Permission denied');
reset role;
set role anon;
select pg_temp.reject('select * from public.v_batch_plan_batches_status', '42501', 'permission denied');
select pg_temp.reject('select public.map_batch_to_bmr(26,26)', '42501', 'permission denied');
reset role;
set role authenticated;
reset request.jwt.claim.sub;
select pg_temp.assert_true((select count(*)=0 from public.v_batch_plan_batches_status), 'signed-in identity required');
reset role;
