-- 10 — set-based scale: summary and worklists stay bounded and do not degrade per product (performance evidence)
\set ON_ERROR_STOP on
set client_min_messages = notice;
begin;
select test.seed_users();
select test.as_actor(test.u('viewer'));

create or replace function test.gen(p_from integer, p_to integer) returns void language plpgsql as $f$
begin
  insert into public.products(id, item) select g, 'Scale Product '||g from generate_series(p_from, p_to) g;
  insert into public.v_product_details(product_id, product_name, status, subcategory_name, category_name)
    select g, 'Scale Product '||g, 'ACTIVE', case when g % 7 = 0 then 'Proprietary' else 'Classical' end, case when g % 3 = 0 then 'Siddha' else 'Ayurveda' end
      from generate_series(p_from, p_to) g;
  insert into regulatory.product_dossier(product_id, scope_decision, dossier_status, system_term_id, medicine_class_term_id, dosage_form_term_id, subtype_term_id,
        permission_purpose_term_id, composition_title, diseases_conditions_text)
    select g, 'IN_SCOPE', 'RECONCILIATION_PENDING', case when g % 2 = 0 then test.dom_term('SYSTEM') end, test.dom_term('MEDICINE_CLASS'), test.dom_term('DOSAGE_FORM'), test.dom_term('PRODUCT_SUBTYPE'), test.dom_term('PERMISSION_PURPOSE'), case when g % 2 = 0 then 'T' end, case when g % 2 = 0 then 'D' end
      from generate_series(p_from, p_to) g;
  insert into regulatory.source_product_resolution(source_product_record_id, product_id, resolution_status) select g, g, 'VERIFIED' from generate_series(p_from, p_to) g where g % 3 < 2;
  insert into regulatory.source_composition_line(source_import_id, source_row_no, source_product_name, matched_product_id, match_status, raw_ingredient_name)
    select g, l, 'P'||g, g, 'AUTO_MATCHED', 'ing'||l from generate_series(p_from, p_to) g, generate_series(1, 6) l where g % 3 < 2;
  insert into regulatory.eaushadhi_line_review(source_composition_line_id, product_id, review_status, selected_ingredient_type_option_id, selected_ingredient_form_option_id,
        selected_part_used_option_id, selected_measurement_option_id, reviewed_by, reviewed_at, updated_at)
    select s.id, s.matched_product_id, case s.matched_product_id % 4 when 0 then 'VERIFIED' when 1 then 'IN_REVIEW' else 'PENDING' end, test.opt('INGREDIENT_TYPE'), test.opt('INGREDIENT_FORM'), test.opt('PART_USED'), test.opt('MEASUREMENT_UNIT'), test.u('approver'), now() - interval '2 hours', now() - interval '2 hours'
      from regulatory.source_composition_line s where s.matched_product_id between p_from and p_to;
  insert into regulatory.eaushadhi_qc_preparation(product_id, source_key, draft_payload, preparation_status, created_by, updated_by)
    select g, 'S1', test.qc_payload(), 'PREPARING', test.u('editor'), test.u('editor') from generate_series(p_from, p_to) g where g % 5 = 0;
end $f$;

create or replace function test.time_ms(p_sql text, p_runs int default 3) returns numeric language plpgsql as $f$
declare t0 timestamptz; best numeric := null; el numeric; i int;
begin
  for i in 1..p_runs loop
    t0 := clock_timestamp(); execute p_sql; el := extract(epoch from clock_timestamp() - t0) * 1000;
    if best is null or el < best then best := el; end if;
  end loop;
  return round(best, 1);
end $f$;
grant execute on function test.time_ms(text, int), test.gen(integer, integer) to authenticated;

select test.gen(1, 1000); analyze;
create temp table _t as select 1000 as n,
  test.time_ms('select count(*) from regulatory.v_eaushadhi_server_readiness_v1') as view_ms,
  test.time_ms('select public.rpc_eaushadhi_programme_summary_v1()') as summary_ms,
  test.time_ms('select public.rpc_eaushadhi_product_inventory_v1()') as page_ms,
  test.time_ms('select public.rpc_eaushadhi_product_inventory_v1(null,null,null,null,null,null,null,null,50,0,900)') as deep_page_ms,
  test.time_ms('select public.rpc_eaushadhi_product_readiness_v1(777)') as one_ms;
select test.gen(1001, 4000); analyze;
insert into _t select 4000,
  test.time_ms('select count(*) from regulatory.v_eaushadhi_server_readiness_v1'),
  test.time_ms('select public.rpc_eaushadhi_programme_summary_v1()'),
  test.time_ms('select public.rpc_eaushadhi_product_inventory_v1()'),
  test.time_ms('select public.rpc_eaushadhi_product_inventory_v1(null,null,null,null,null,null,null,null,50,0,3900)'),
  test.time_ms('select public.rpc_eaushadhi_product_readiness_v1(3777)');
do $p$ declare r record; begin
  for r in select * from _t order by n loop
    raise notice 'PERF|n=% view_ms=% summary_ms=% first_page_ms=% deep_page_ms=% single_product_ms=%', r.n, r.view_ms, r.summary_ms, r.page_ms, r.deep_page_ms, r.one_ms;
  end loop; end $p$;

select test.eq('population is the generated 4000 licensed products', (select count(*) from regulatory.v_eaushadhi_server_readiness_v1), 4000::bigint);
select test.login(test.u('viewer'));
select test.eq('summary total at scale', (public.rpc_eaushadhi_programme_summary_v1()->>'total_licensed_products')::int, 4000);
select test.eq('summary partition is exhaustive at scale', (public.rpc_eaushadhi_programme_summary_v1()->>'partition_total')::int, 4000);
select test.eq('first page is bounded (200 max)', jsonb_array_length(public.rpc_eaushadhi_product_inventory_v1(null,null,null,null,null,null,null,null,100000)->'items'), 200);
select test.eq('filtered worklist total at scale is consistent', (public.rpc_eaushadhi_product_inventory_v1(null,null,null,'proprietary')->>'total')::int, (select count(*)::int from generate_series(1,4000) g where g % 7 = 0));
select test.logout();
-- no per-product query loop: the summary is one statement over one scan of the view, so cost scales with population, not with queries per product
select test.ok('summary at 4000 within 10 s absolute', (select summary_ms from _t where n = 4000) < 10000);
select test.ok('page of 100 at 4000 within 5 s absolute', (select page_ms from _t where n = 4000) < 5000);
select test.ok('single product read within 2 s absolute', (select one_ms from _t where n = 4000) < 2000);
select test.ok('growth is not super-linear: 4x population costs less than 12x for the summary', (select b.summary_ms <= greatest(a.summary_ms, 20) * 12 from _t a, _t b where a.n = 1000 and b.n = 4000));
select test.ok('growth is not super-linear: 4x population costs less than 12x for the view scan', (select b.view_ms <= greatest(a.view_ms, 20) * 12 from _t a, _t b where a.n = 1000 and b.n = 4000));
rollback;
