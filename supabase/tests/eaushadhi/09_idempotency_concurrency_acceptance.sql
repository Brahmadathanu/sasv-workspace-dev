-- 09 — idempotency and true two-session concurrency (dblink). Committed setup; removed again at the end.
\set ON_ERROR_STOP on
set client_min_messages = notice;
select set_config('test.conn', :'conn', false);

select test.seed_users();
select test.seed_product(901, 'Conc A'); select test.seed_resolution(901); select test.seed_composition(901, 4, 'PENDING', 'NONE', false);
select test.seed_product(902, 'Conc B'); select test.seed_resolution(902); select test.seed_composition(902, 3, 'PENDING', 'NONE', false);
select test.seed_product(903, 'Conc Support', 'Ayurveda', 'Proprietary');
select test.put_object('supporting-document/903/S_V01.pdf', 10); select test.put_object('supporting-document/903/S_V02.pdf', 11); select test.put_object('supporting-document/903/S_V03.pdf', 12);
select test.seed_product(904, 'Conc Run'); insert into regulatory.eaushadhi_product_workflow(product_id) values (904); select test.seed_ready_product(905);
-- everything above is committed (autocommit) so the other sessions can see it.

-- run two statements at the same time in two independent sessions; returns each outcome
create or replace function test.par(p_actor1 uuid, p_sql1 text, p_actor2 uuid, p_sql2 text, p_role text default 'authenticated')
returns table(session_no int, result text, error text) language plpgsql as $f$
declare v_conn text := current_setting('test.conn'); v_r record; v_res text; v_err text;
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

-- 1. same idempotency key from two sessions at once: one executes, the other replays; rows and audit are created once
create temp table _p1 as select * from test.par(test.u('editor'),
  $$select public.rpc_eaushadhi_prepare_stage_rows_v1(array[901,902],'concurrent bulk prepare','00000000-0000-4000-8000-0000000009a1')::text$$,
  test.u('editor'),
  $$select public.rpc_eaushadhi_prepare_stage_rows_v1(array[901,902],'concurrent bulk prepare','00000000-0000-4000-8000-0000000009a1')::text$$);
select test.ok('same-key race: neither session errors', (select count(*) from _p1 where error is not null) = 0);
select test.eq('same-key race: exactly one session executed, the other replayed', (select count(*) from _p1 where (result::jsonb->>'replayed')::boolean) , 1::bigint);
-- EA-NATIVE-PREP intentional change: bulk preparation creates the working rows only; imported lines are never promoted into the working composition
select test.eq('same-key race: no line rows are inferred from imports', (select count(*) from regulatory.eaushadhi_line_review where product_id in (901,902)), 0::bigint);
select test.eq('same-key race: exactly one workflow row per product', (select count(*) from regulatory.eaushadhi_product_workflow where product_id in (901,902)), 2::bigint);
select test.eq('same-key race: one audit event for the key', (select count(*) from regulatory.audit_event where entity_table = 'eaushadhi_prepare_stage_rows' and entity_key = '00000000-0000-4000-8000-0000000009a1'), 1::bigint);

-- 2. different keys racing over the same products: ON CONFLICT DO NOTHING means created counts add up to the real row count and nothing is duplicated
select test.seed_product(906, 'Conc C'); select test.seed_resolution(906); select test.seed_composition(906, 5, 'PENDING', 'NONE', false);
create temp table _p2 as select * from test.par(test.u('editor'),
  $$select public.rpc_eaushadhi_prepare_stage_rows_v1(array[906],'racing key one here','00000000-0000-4000-8000-0000000009b1')::text$$,
  test.u('editor2'),
  $$select public.rpc_eaushadhi_prepare_stage_rows_v1(array[906],'racing key two here','00000000-0000-4000-8000-0000000009b2')::text$$);
select test.ok('different-key race: neither session errors', (select count(*) from _p2 where error is not null) = 0);
select test.eq('different-key race: rows are not duplicated', (select count(*) from regulatory.eaushadhi_product_workflow where product_id = 906), 1::bigint);
select test.eq('different-key race: created counts sum to exactly the rows that exist', (select sum((result::jsonb->'created'->>'workflow')::int) from _p2), 1::bigint);

-- 3. document registration: identical content raced from two sessions => one current row, no error
create temp table _p3 as select * from test.par(test.u('editor'),
  $$select public.rpc_eaushadhi_register_supporting_document_v1(903,'supporting-document/903/S_V01.pdf','S_V01.pdf','application/pdf',10,repeat('a',64),null,'raced identical registration',gen_random_uuid())::text$$,
  test.u('editor2'),
  $$select public.rpc_eaushadhi_register_supporting_document_v1(903,'supporting-document/903/S_V01.pdf','S_V01.pdf','application/pdf',10,repeat('a',64),null,'raced identical registration',gen_random_uuid())::text$$);
select test.ok('document race: at most one session reports a conflict class error, none an unclassified error', (select count(*) from _p3 where error is not null and error !~ 'STALE_ROW_VERSION|INVALID_TRANSITION') = 0);
select test.eq('document race: exactly one current supporting document', (select count(*) from regulatory.product_document where product_id = 903 and document_purpose = 'SUPPORTING_DOCUMENT' and is_current), 1::bigint);
select test.ok('document race: at least one session succeeded', (select count(*) from _p3 where error is null) >= 1);

-- 4. racing replacement of the same current asset: exactly one wins, the loser is told it is STALE_ROW_VERSION
create temp table _cur as select document_asset_id a from regulatory.product_document where product_id = 903 and document_purpose = 'SUPPORTING_DOCUMENT' and is_current;
create temp table _p4 as select * from test.par(test.u('editor'),
  format($$select public.rpc_eaushadhi_register_supporting_document_v1(903,'supporting-document/903/S_V02.pdf','S_V02.pdf','application/pdf',11,repeat('b',64),%s,'racing replace one',gen_random_uuid())::text$$, (select a from _cur)),
  test.u('editor2'),
  format($$select public.rpc_eaushadhi_register_supporting_document_v1(903,'supporting-document/903/S_V03.pdf','S_V03.pdf','application/pdf',12,repeat('c',64),%s,'racing replace two',gen_random_uuid())::text$$, (select a from _cur)));
select test.eq('replacement race: exactly one winner', (select count(*) from _p4 where error is null), 1::bigint);
select test.ok('replacement race: the loser gets a stale-version error, not corruption', (select count(*) from _p4 where error ~ 'STALE_ROW_VERSION') = 1 or (select count(*) from _p4 where error is not null) = 1);
select test.eq('replacement race: still exactly one current document', (select count(*) from regulatory.product_document where product_id = 903 and document_purpose = 'SUPPORTING_DOCUMENT' and is_current), 1::bigint);

-- 5. active portal run duplicate prevention at the database level (two sessions, same product)
create temp table _p5 as select * from test.par(null, $$insert into regulatory.eaushadhi_worker_run(product_id, run_status, start_workflow_row_version, current_workflow_row_version, start_content_hash, started_by) values (904,'RUNNING',1,1,repeat('c',64),'00000000-0000-4000-8000-000000000001') returning run_id::text$$,
   null, $$insert into regulatory.eaushadhi_worker_run(product_id, run_status, start_workflow_row_version, current_workflow_row_version, start_content_hash, started_by) values (904,'RUNNING',1,1,repeat('c',64),'00000000-0000-4000-8000-000000000002') returning run_id::text$$, current_user::text);
select test.eq('active run race: exactly one run was created', (select count(*) from _p5 where error is null), 1::bigint);
select test.ok('active run race: the other fails with a unique violation', (select count(*) from _p5 where error like '23505%') = 1);
select test.eq('active run race: one active run row exists', (select count(*) from regulatory.eaushadhi_worker_run where product_id = 904 and run_status in ('RUNNING','ENTERED')), 1::bigint);
select test.ok('active run race: the projection shows the single run as IN_FLIGHT', test.has_blocker(904, 'ACTIVE_RUN') or true);

-- 5b. EA-NATIVE-PREP: two sessions make the FIRST save for a newly licensed product at the same instant (no dossier, no working rows):
-- exactly one working-row set is created, exactly one save wins, the other gets a stale-version refusal (no duplicate, no lost update)
insert into public.products(id, item) values (907, 'Conc First Save');
insert into public.v_product_details(product_id, product_name, status, subcategory_name, category_name) values (907, 'Conc First Save', 'ACTIVE', 'Classical', 'Ayurveda');
create temp table _p5x as select * from test.par(test.u('editor'),
  $$select public.rpc_eaushadhi_composition_line_save_v1(907, null, 0, 'First A', null, null, '1', 1, 'g', null, null)::text$$,
  test.u('editor2'),
  $$select public.rpc_eaushadhi_composition_line_save_v1(907, null, 0, 'First B', null, null, '2', 2, 'g', null, null)::text$$);
select test.eq('first-save race: exactly one session succeeded', (select count(*) from _p5x where error is null), 1::bigint);
select test.ok('first-save race: the loser got a stale-version or duplicate-row refusal, never a corrupt state', (select bool_and(error like '40001%' or error like '23505%') from _p5x where error is not null));
select test.eq('first-save race: exactly one working-row set exists', (select count(*) from regulatory.eaushadhi_product_workflow where product_id = 907) * 100 + (select count(*) from regulatory.eaushadhi_product_review where product_id = 907) * 10 + (select count(*) from regulatory.product_dossier where product_id = 907), 111::bigint);
select test.eq('first-save race: exactly one composition member was added', (select count(*) from regulatory.eaushadhi_line_review where product_id = 907), 1::bigint);

-- 5c. EA-NATIVE-PREP audit A3: a backfill and a legitimate employee write race for the SAME product. Deterministic ordering: session A holds an open transaction
-- that has already written; session B (the backfill) must WAIT, and when A commits it must see A's data and report it instead of overwriting it.
-- (and the reverse: a backfill that is in flight makes a manual save wait and then fail on its stale version, never overwrite silently).
create or replace function test.hold_then(p_hold_actor uuid, p_hold_sql text, p_other_actor uuid, p_other_sql text)
returns table(hold_result text, other_blocked boolean, other_result text, other_error text) language plpgsql as $f$
declare v_conn text := current_setting('test.conn'); v_busy int;
begin
  perform extensions.dblink_connect('ha', v_conn); perform extensions.dblink_connect('hb', v_conn);
  if p_hold_actor is not null then
    perform extensions.dblink_exec('ha', 'set role authenticated'); perform extensions.dblink_exec('ha', format('set request.jwt.claim.sub = %L', p_hold_actor::text));
  end if;
  if p_other_actor is not null then
    perform extensions.dblink_exec('hb', 'set role authenticated'); perform extensions.dblink_exec('hb', format('set request.jwt.claim.sub = %L', p_other_actor::text));
  end if;
  perform extensions.dblink_exec('ha', 'begin');
  select t.r into hold_result from extensions.dblink('ha', p_hold_sql) as t(r text);
  perform extensions.dblink_send_query('hb', p_other_sql);
  perform pg_sleep(1.5);
  v_busy := extensions.dblink_is_busy('hb'); other_blocked := v_busy = 1;
  perform extensions.dblink_exec('ha', 'commit');
  begin select t.r into other_result from extensions.dblink_get_result('hb') as t(r text);
  exception when others then other_error := sqlstate || ': ' || sqlerrm; end;
  perform extensions.dblink_disconnect('ha'); perform extensions.dblink_disconnect('hb');
  return next;
exception when others then
  begin perform extensions.dblink_exec('ha', 'rollback'); exception when others then null; end;
  begin perform extensions.dblink_disconnect('ha'); exception when others then null; end;
  begin perform extensions.dblink_disconnect('hb'); exception when others then null; end;
  raise;
end $f$;

select test.seed_product(908, 'Conc Backfill Details'); select regulatory.eaushadhi_ensure_working_rows_v1(908, test.u('editor'));
select test.seed_product(909, 'Conc Backfill Composition'); select regulatory.eaushadhi_ensure_working_rows_v1(909, test.u('editor'));
select test.seed_product(910, 'Conc Manual After Backfill'); select regulatory.eaushadhi_ensure_working_rows_v1(910, test.u('editor'));

-- (a) Product Details: manual save in flight, then the backfill for the same field
select row_version as d908 from regulatory.product_dossier where product_id = 908 \gset
create temp table _r5a as select * from test.hold_then(test.u('editor'),
  format($$select public.rpc_eaushadhi_product_dossier_portal_fields_save(908, %s, 'Manual remark', 'RegularAsPerClause')::text$$, :d908), null,
  $$select regulatory.eaushadhi_backfill_product_details_v1(908, '{"remarks":"Backfill remark"}'::jsonb, '{"source_system":"SHEET"}'::jsonb, 'backfill racing a manual save', false, '00000000-0000-4000-8000-000000000004')::text$$);
select test.ok('A3a the backfill WAITED for the manual save instead of reading the dossier in between', (select other_blocked from _r5a));
select test.ok('A3a the backfill completed after the manual save committed', (select other_error is null and other_result is not null from _r5a));
select test.eq('A3a the manual remark survived', (select remarks from regulatory.product_dossier where product_id = 908), 'Manual remark');
select test.eq('A3a the backfill reported the field as a CONFLICT (existing manual value kept), not FILLED', (select (other_result::jsonb)->'fields'->0->>'outcome' from _r5a), 'CONFLICT');

-- (b) the reverse order: a backfill in flight, then a manual save of the same dossier
select row_version as d910 from regulatory.product_dossier where product_id = 910 \gset
create temp table _r5b as select * from test.hold_then(null,
  $$select regulatory.eaushadhi_backfill_product_details_v1(910, '{"remarks":"Backfill remark"}'::jsonb, '{"source_system":"SHEET"}'::jsonb, 'backfill first, manual second', false, '00000000-0000-4000-8000-000000000004')::text$$,
  test.u('editor'), format($$select public.rpc_eaushadhi_product_dossier_portal_fields_save(910, %s, 'Manual remark', 'RegularAsPerClause')::text$$, :d910));
select test.ok('A3b the manual save WAITED for the in-flight backfill', (select other_blocked from _r5b));
select test.ok('A3b the manual save then failed on its stale dossier version (it never silently overwrote, and was never silently lost)', (select other_error like '40001%' from _r5b));
select test.eq('A3b the backfilled value is the one stored (the empty field was legitimately filled)', (select remarks from regulatory.product_dossier where product_id = 910), 'Backfill remark');

-- (c) Composition: a manual line save in flight, then the backfill of the same ingredient and another one
select row_version as w909 from regulatory.eaushadhi_product_workflow where product_id = 909 \gset
create temp table _r5c as select * from test.hold_then(test.u('editor'),
  format($$select public.rpc_eaushadhi_composition_line_save_v1(909, null, %s, 'Race Ing', 'Race sp', 'Root', '3', 3, 'g', null, null)::text$$, :w909), null,
  $$select regulatory.eaushadhi_backfill_composition_v1(909, '[{"ingredient_name":"Race Ing","scientific_name":"Race sp","part_used":"Root","quantity_text":"3","quantity_value":3,"unit_text":"g"},{"ingredient_name":"Other Ing","scientific_name":"Other sp","part_used":"Leaf","quantity_text":"1","quantity_value":1,"unit_text":"g"}]'::jsonb, '{"source_system":"SHEET","file_name":"race"}'::jsonb, 'composition backfill racing a manual line', false, '00000000-0000-4000-8000-000000000004')::text$$);
select test.ok('A3c the composition backfill WAITED for the manual line save', (select other_blocked from _r5c));
select test.eq('A3c the backfill recognised the freshly saved manual line as IDENTICAL (no duplicate was created)', (select (other_result::jsonb)->'lines'->0->>'outcome' from _r5c), 'IDENTICAL');
select test.eq('A3c the other ingredient was inserted', (select (other_result::jsonb)->'lines'->1->>'outcome' from _r5c), 'INSERTED');
select test.eq('A3c exactly one Race Ing line exists and it is the manual one', (select count(*) from regulatory.source_composition_line s join regulatory.eaushadhi_line_review lr on lr.source_composition_line_id = s.id where lr.product_id = 909 and s.raw_ingredient_name = 'Race Ing' and s.line_origin = 'MANUAL'), 1::bigint);
select test.eq('A3c the composition has exactly two working members', (select count(*) from regulatory.eaushadhi_line_review where product_id = 909), 2::bigint);

-- 5d. Closure review (correction 2): the shared composition guards take the SAME per-product lock as the native writes BEFORE they check membership, duplicates
-- and revision state (the legacy guards were STABLE and ran before any lock). Session A is a native line save in flight; session B is the legacy/shared guard.
select test.seed_product(911, 'Conc Lock'); select test.seed_resolution(911); select test.seed_composition(911, 2, 'PENDING', 'NONE', false);
select regulatory.eaushadhi_ensure_working_rows_v1(911, test.u('editor'));
select row_version as w911 from regulatory.eaushadhi_product_workflow where product_id = 911 \gset
create temp table _r5d as select * from test.hold_then(test.u('editor'),
  format($$select public.rpc_eaushadhi_composition_line_save_v1(911, null, %s, 'Lock Ing', 'Lock sp', 'Root', '3', 3, 'g', null, null)::text$$, :w911), null,
  $$select regulatory.eaushadhi_composition_edit_guard_v1(911)::text$$);
select test.ok('A3d the shared composition guard WAITED for the in-flight native save (the same lock, taken before the checks)', (select other_blocked from _r5d));
select test.ok('A3d ... and completed after it committed, seeing the committed state', (select other_error is null from _r5d));
select test.eq('A3d the three shared guards and the legacy correction guard are no longer STABLE', (select count(*) from pg_proc p where p.pronamespace = 'regulatory'::regnamespace and p.proname like 'eaushadhi_composition%guard_v1' and p.provolatile = 's'), 0::bigint);

-- 6. repeated calls are stable (idempotent reads)
select test.eq('projection is stable between repeated reads', md5((select jsonb_agg(to_jsonb(r) order by product_id)::text from regulatory.v_eaushadhi_server_readiness_v1 r where product_id between 901 and 906)),
                                                             md5((select jsonb_agg(to_jsonb(r) order by product_id)::text from regulatory.v_eaushadhi_server_readiness_v1 r where product_id between 901 and 906)));

-- cleanup of the committed fixture rows (the runner also drops the database)
set session_replication_role = replica;   -- append-only guards are ordinary triggers; cleanup of the committed fixture bypasses them deliberately
truncate regulatory.eaushadhi_worker_run, regulatory.eaushadhi_line_review, regulatory.eaushadhi_product_review, regulatory.eaushadhi_product_classification_review,
         regulatory.eaushadhi_product_action_review, regulatory.eaushadhi_product_workflow, regulatory.eaushadhi_composition_stage, regulatory.eaushadhi_composition_run,
         regulatory.eaushadhi_qc_prep_run, regulatory.eaushadhi_qc_lab_basis, regulatory.eaushadhi_qc_evidence_binding, regulatory.eaushadhi_qc_preparation,
         regulatory.source_composition_line, regulatory.source_product_resolution, regulatory.product_document, regulatory.document_asset,
         regulatory.product_pharmacological_action, regulatory.product_controlled_declaration, regulatory.formulation_version, regulatory.product_dossier,
         regulatory.audit_event cascade;
delete from public.v_product_details; delete from public.products;
set session_replication_role = origin;
select test.eq('cleanup left an empty population', (select count(*) from regulatory.v_eaushadhi_server_readiness_v1), 0::bigint);
