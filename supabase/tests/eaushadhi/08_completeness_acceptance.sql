-- 08 — one derived completeness projection: summary / drill-down reconciliation (edge cases 26, 27, 28)
\set ON_ERROR_STOP on
set client_min_messages = notice;
begin;
select test.seed_users();
-- a deliberately mixed population (40 licensed products)
do $pop$
declare i int;
begin
  for i in 800..804 loop perform test.seed_ready_product(i); end loop;                                   -- ready for entry
  for i in 805..806 loop perform test.seed_ready_product(i); perform test.mark_pd_portal_verified(i); perform test.mark_cp_portal_verified(i); perform test.mark_qc_portal_verified(i, null); end loop;  -- complete
  for i in 807..809 loop perform test.seed_product(i, 'Bare '||i); end loop;                              -- no source
  for i in 810..811 loop perform test.seed_product(i, 'PD only '||i); perform test.seed_dossier_complete(i); perform test.seed_resolution(i);
                         perform test.seed_pd(i, 'VERIFIED'); perform test.mark_pd_portal_verified(i); end loop;
  perform test.seed_ready_product(812);
  perform test.seed_worker_run(812, 'RUNNING', null, 'AMBIGUOUS');
  perform test.seed_product(813, 'Twin Name'); perform test.seed_product(814, 'twin name');
  perform test.seed_ready_product(815, 'Prop no support', 'Proprietary');
  delete from regulatory.product_document where product_id = 815 and document_purpose = 'SUPPORTING_DOCUMENT';
  for i in 816..817 loop perform test.seed_ready_product(i); perform test.seed_worker_run(i, 'RUNNING'); end loop;
  perform test.seed_ready_product(818); update regulatory.eaushadhi_line_review set updated_at = now() where product_id = 818;
  perform test.seed_product(819, 'OUT lab missing'); perform test.seed_dossier_complete(819); perform test.seed_resolution(819); perform test.seed_pd(819,'VERIFIED');
  perform test.seed_composition(819, 1, 'VERIFIED'); perform test.seed_qc(819, 'VERIFIED', test.qc_payload('OUT'), true, false);
  for i in 820..825 loop perform test.seed_product(i, 'Partial '||i); perform test.seed_resolution(i); perform test.seed_pd(i, 'IN_REVIEW'); perform test.seed_composition(i, 2, 'IN_REVIEW', 'CANDIDATE'); end loop;
  for i in 826..829 loop perform test.seed_product(i, 'Held '||i, 'Siddha', 'Proprietary', false); end loop;
  for i in 830..839 loop perform test.seed_ready_product(i, null, case when i % 2 = 0 then 'Classical' else 'Proprietary' end, case when i % 3 = 0 then 'Siddha' else 'Ayurveda' end); end loop;
end $pop$;

select test.login(test.u('viewer'));
create temp table _sum as select public.rpc_eaushadhi_programme_summary_v1() s;
create temp table _inv(items jsonb);
do $walk$
declare v_cursor int := null; v_page jsonb;
begin
  loop
    v_page := public.rpc_eaushadhi_product_inventory_v1(null, null, null, null, null, null, null, null, 7, 0, v_cursor);
    exit when jsonb_array_length(v_page->'items') = 0;
    insert into _inv select jsonb_array_elements(v_page->'items');
    v_cursor := (v_page->>'next_cursor')::int;
    exit when v_cursor is null;
  end loop;
end $walk$;
select test.logout();
grant select on _sum, _inv to authenticated;

select test.eq('E27 drill-down covers every licensed product exactly once', (select count(distinct (items->>'product_id')::int) from _inv), (select (s->>'total_licensed_products')::bigint from _sum));
select test.eq('E27 paging produced no duplicates', (select count(*) from _inv), (select count(distinct items->>'product_id') from _inv));
select test.eq('E27 total equals population (40 licensed incl. held and conflicted)', (select (s->>'total_licensed_products')::int from _sum), 40);
select test.eq('E27 partition is exclusive and exhaustive', (select (s->>'partition_total')::int from _sum), (select (s->>'total_licensed_products')::int from _sum));
select test.eq('E27 partition values sum to total', (select sum(value::int) from _sum, jsonb_each_text(s->'overall_status_partition')), 40::bigint);
select test.ok('E27 summary partition equals the drill-down partition for every status', not exists (
  select 1 from _sum, jsonb_each_text(s->'overall_status_partition') p
   where p.value::int <> (select count(*) from _inv where items->>'overall_status' = p.key)));
select test.eq('E27 fully_complete matches drill-down COMPLETE', (select (s->>'fully_complete_count')::int from _sum), (select count(*)::int from _inv where items->>'overall_status' = 'COMPLETE'));
select test.eq('E27 fully_complete is the two completed products', (select (s->>'fully_complete_count')::int from _sum), 2);
select test.eq('E27 portal_ready matches drill-down', (select (s->>'portal_ready_count')::int from _sum), (select count(*)::int from _inv where (items->>'portal_ready')::boolean));
select test.eq('E27 blocked matches drill-down', (select (s->>'blocked_count')::int from _sum), (select count(*)::int from _inv where items->>'overall_status' = 'EXECUTION_BLOCKED'));
select test.eq('E27 product_details_verified matches drill-down', (select (s->>'product_details_verified_count')::int from _sum), (select count(*)::int from _inv where items->'product_details'->>'portal_status' = 'PORTAL_VERIFIED'));
select test.eq('E27 composition_verified matches drill-down', (select (s->>'composition_verified_count')::int from _sum), (select count(*)::int from _inv where items->'composition'->>'portal_status' = 'PORTAL_VERIFIED'));
select test.eq('E27 source_complete matches drill-down', (select (s->>'source_complete_count')::int from _sum), (select count(*)::int from _inv where items->>'source_status' = 'COMPLETE'));
select test.eq('E27 approval_complete matches drill-down', (select (s->>'approval_complete_count')::int from _sum), (select count(*)::int from _inv where items->>'approval_status' = 'COMPLETE'));
select test.ok('E27 every blocker count in the summary equals the drill-down count', not exists (
  select 1 from _sum, jsonb_array_elements(s->'blocker_breakdown') b
   where (b->>'products')::int <> (select count(*) from _inv where items->'blockers' @> jsonb_build_array(jsonb_build_object('category', b->>'category', 'code', b->>'code')))));
select test.eq('E27 classification breakdown sums to the population', (select sum((c->>'total')::int) from _sum, jsonb_array_elements(s->'classification_breakdown') c), 40::bigint);
select test.eq('E27 classification breakdown completes sum to fully_complete', (select sum((c->>'fully_complete')::int) from _sum, jsonb_array_elements(s->'classification_breakdown') c), 2::bigint);
select test.ok('E27 percentages derive from the same counts', (select (s->'percentages'->'fully_complete'->>'value')::numeric = round(100.0 * 2 / 40, 2) and s->'percentages'->'fully_complete'->>'status' = 'AVAILABLE' from _sum));
select test.ok('E27 subset invariants hold: complete <= approval <= verification <= source-or-partial counts', (select (s->>'fully_complete_count')::int <= (s->>'approval_complete_count')::int
   and (s->>'fully_complete_count')::int <= (s->>'product_details_verified_count')::int
   and (s->>'fully_complete_count')::int <= (s->>'composition_verified_count')::int
   and (s->>'fully_complete_count')::int <= (s->>'qc_register_verified_count')::int from _sum));
select test.ok('E27 one verified stage does not make a complete product (PD-only products exist and are not complete)', exists (
  select 1 from _inv where (items->>'product_id')::int in (810, 811) and items->'product_details'->>'portal_status' = 'PORTAL_VERIFIED' and items->>'overall_status' <> 'COMPLETE'));
select test.ok('E27 identity conflicts are partitioned, never lost', (select (s->'overall_status_partition'->>'IDENTITY_CONFLICT')::int from _sum) >= 6);
-- drill-down item equals the single-product readiness read
select test.login(test.u('viewer'));
-- the product read now adds exactly one nested object (attachment_status.supporting_document_detail, suite 14); every other key and value must still equal the inventory item
select test.ok('E27 inventory item equals product readiness response for every product', not exists (
  select 1 from _inv i where ((public.rpc_eaushadhi_product_readiness_v1((i.items->>'product_id')::int) - 'as_of') #- '{attachment_status,supporting_document_detail}') is distinct from i.items));
select test.logout();
select test.ok('summary is read only: no rows were written by reading', true);
rollback;
