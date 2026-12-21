-- Performance evidence for EA-SERVER-FINAL-CLOSURE: latency, query plans and JIT behaviour at 1,000 and 4,000 licensed products.
-- Run in a disposable database that already holds 00_fixture.sql and both candidate migrations (everything is rolled back):
--   psql ... -d <db> -f supabase/tests/eaushadhi/bench/perf_evidence.sql
-- The first transaction measures the RPCs as shipped (SET jit TO off pinned on the function). The second removes that pin inside the
-- transaction and runs with the server's default JIT thresholds, to show what the pin protects against. Nothing is committed.
\set ON_ERROR_STOP on
set client_min_messages = warning;
\pset format unaligned
\pset tuples_only on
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


grant execute on function test.time_ms(text, int), test.gen(integer, integer) to authenticated;
select 'section|' || 'server_version=' || current_setting('server_version') || ' jit=' || current_setting('jit') || ' jit_above_cost=' || current_setting('jit_above_cost');

select test.gen(1, 1000); analyze;
select 'perf_shipped|n=1000|view_ms=' || test.time_ms('select count(*) from regulatory.v_eaushadhi_server_readiness_v1')
  || '|summary_ms=' || test.time_ms('select public.rpc_eaushadhi_programme_summary_v1()')
  || '|first_page_ms=' || test.time_ms('select public.rpc_eaushadhi_product_inventory_v1()')
  || '|deep_page_ms=' || test.time_ms('select public.rpc_eaushadhi_product_inventory_v1(null,null,null,null,null,null,null,null,50,0,900)')
  || '|single_product_ms=' || test.time_ms('select public.rpc_eaushadhi_product_readiness_v1(777)');
select test.gen(1001, 4000); analyze;
select 'perf_shipped|n=4000|view_ms=' || test.time_ms('select count(*) from regulatory.v_eaushadhi_server_readiness_v1')
  || '|summary_ms=' || test.time_ms('select public.rpc_eaushadhi_programme_summary_v1()')
  || '|first_page_ms=' || test.time_ms('select public.rpc_eaushadhi_product_inventory_v1()')
  || '|deep_page_ms=' || test.time_ms('select public.rpc_eaushadhi_product_inventory_v1(null,null,null,null,null,null,null,null,50,0,3900)')
  || '|single_product_ms=' || test.time_ms('select public.rpc_eaushadhi_product_readiness_v1(3777)');

-- plans of the three query shapes the RPCs issue against the projection (4,000 products)
select 'plan|summary-shape';
explain (analyze, buffers, costs off, timing on, summary on) select count(*), count(*) filter (where is_complete) from regulatory.v_eaushadhi_server_readiness_v1;
select 'plan|first-page-shape (filtered, ordered, limit 50)';
explain (analyze, buffers, costs off, timing on, summary on) select product_id, overall_status from regulatory.v_eaushadhi_server_readiness_v1 where overall_status <> 'COMPLETE' order by product_id limit 50;
select 'plan|single-product-shape';
explain (analyze, buffers, costs off, timing on, summary on) select * from regulatory.v_eaushadhi_server_readiness_v1 where product_id = 3777;

-- JIT evidence: the same view query with JIT allowed and with JIT off, default thresholds
select 'jit|setting jit=on (default thresholds) plan cost then JIT block';
set local jit = on;
explain (analyze, costs on, timing on, summary on) select count(*), count(*) filter (where is_complete) from regulatory.v_eaushadhi_server_readiness_v1;
set local jit = off;
select 'jit|setting jit=off';
explain (analyze, costs off, timing on, summary on) select count(*), count(*) filter (where is_complete) from regulatory.v_eaushadhi_server_readiness_v1;
rollback;

-- unpinned function (jit pin removed) measured at the default server settings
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


grant execute on function test.time_ms(text, int), test.gen(integer, integer) to authenticated;
select test.gen(1, 1000); analyze;
alter function public.rpc_eaushadhi_programme_summary_v1() reset jit;
alter function public.rpc_eaushadhi_product_inventory_v1(text,integer,text,text,text,text,text,text,integer,integer,integer) reset jit;
alter function public.rpc_eaushadhi_product_readiness_v1(integer) reset jit;
set local jit = on;
select 'perf_unpinned_jit_default|n=1000|summary_ms=' || test.time_ms('select public.rpc_eaushadhi_programme_summary_v1()', 1)
  || '|first_page_ms=' || test.time_ms('select public.rpc_eaushadhi_product_inventory_v1()', 1)
  || '|single_product_ms=' || test.time_ms('select public.rpc_eaushadhi_product_readiness_v1(777)', 1);
rollback;
