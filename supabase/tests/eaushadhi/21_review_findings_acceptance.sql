-- 21 — independent-review findings (EA-NATIVE-PREP): (1) import deletion cannot remove working or approved composition information,
-- (2) the legacy worklist stays truthful for natively prepared products. The production foreign-key set (verified read-only against the live
-- catalog: line_review/evidence/issue = RESTRICT, resolution/run = NO ACTION, source_composition_line -> source_import = CASCADE) is mirrored here.
\set ON_ERROR_STOP on
set client_min_messages = notice;
begin;
select test.seed_users();
alter table regulatory.source_composition_line add constraint source_composition_line_source_import_id_fkey foreign key (source_import_id) references regulatory.source_import(id) on delete cascade;
select test.seed_product(2101, 'Import Delete Approved'); select test.seed_product(2102, 'Import Delete Unapproved'); select test.seed_product(2103, 'Import Delete Backfill');
select test.seed_product(2104, 'Import Delete Clean');
create function test.mk_import(p_name text) returns bigint language sql as $f$
  insert into regulatory.source_import(source_type, source_system, file_name, import_status) values ('OTHER', 'TEST', p_name, 'VALIDATED') returning id $f$;
create function test.mk_line(p_import bigint, p_product integer, p_row integer, p_name text) returns bigint language sql as $f$
  insert into regulatory.source_composition_line(source_import_id, source_row_no, source_product_name, matched_product_id, match_status, raw_ingredient_name, raw_quantity_value, raw_quantity_text, raw_unit_text, raw_part_used)
  values (p_import, p_row, 'P' || p_product, p_product, 'AUTO_MATCHED', p_name, 3, '3', 'g', 'Root') returning id $f$;

-- I1 import lines that evidence an approved formulation cannot be removed with their import --------------------------------------------------
select test.mk_import('approved-import') as i1 \gset
select test.mk_line(:i1, 2101, 1, 'Approved Ing') as l1 \gset
insert into regulatory.ingredient_identity(canonical_name, ingredient_kind) values ('Approved Ing', 'PLANT');
select test.dom_term('INGREDIENT_ROLE'), test.dom_term('MEASUREMENT_UNIT') \gset
with v as (insert into regulatory.formulation_version(product_id, version_no, composition_title, authority_type, status) values (2101, 1, 'T', 'CLASSICAL_ACCEPTED_REFERENCE', 'DRAFT') returning id)
select id as fv from v \gset
insert into regulatory.formulation_line(formulation_version_id, line_no, ingredient_id, ingredient_type_term_id, quantity_mode, quantity_value, measurement_term_id)
  select :fv, 1, (select id from regulatory.ingredient_identity where canonical_name = 'Approved Ing'), test.dom_term('INGREDIENT_ROLE'), 'EXACT', 3, test.dom_term('MEASUREMENT_UNIT');
insert into regulatory.formulation_line_evidence(formulation_line_id, source_line_id, evidence_role, comparison_result, is_authoritative)
  select id, :l1, 'STRUCTURED_SOURCE', 'NORMALIZED_MATCH', true from regulatory.formulation_line where formulation_version_id = :fv;
update regulatory.formulation_version set status = 'APPROVED', approved_by = test.u('approver'), approved_at = now() where id = :fv;

-- I2 imported lines that are unapproved working members ---------------------------------------------------------------------------------------
select test.mk_import('unapproved-import') as i2 \gset
select test.mk_line(:i2, 2102, 1, 'Working Ing') as l2 \gset
insert into regulatory.eaushadhi_line_review(source_composition_line_id, product_id) values (:l2, 2102);

-- I3 backfilled lines (written through the governed backfill) are working members too -------------------------------------------------------------
select regulatory.eaushadhi_backfill_composition_v1(2103, '[{"ingredient_name":"Backfilled Ing","scientific_name":"X y","part_used":"Root","quantity_text":"2","quantity_value":2,"unit_text":"g"}]'::jsonb,
  '{"source_system":"GOOGLE_SHEETS","file_name":"prod_ing","source_type":"OTHER"}'::jsonb, 'import deletion protection check', false, test.u('approver')) is not null as bf_ok \gset
select test.ok('I3 setup: the backfill wrote one working member', (select count(*) from regulatory.eaushadhi_line_review where product_id = 2103) = 1);
select id as i3 from regulatory.source_import where metadata_json->>'backfill_product_id' = '2103' \gset

-- I4 an import whose lines are not members and carry no dependants can still be deleted (the protection is not over-broad) -----------------------
select test.mk_import('clean-import') as i4 \gset
select test.mk_line(:i4, 2104, 1, 'Orphan Ing') as l4 \gset

create temp table _before as select
  (select count(*) from regulatory.source_composition_line) scl, (select count(*) from regulatory.eaushadhi_line_review) lr, (select count(*) from regulatory.formulation_line_evidence) ev,
  (select count(*) from regulatory.formulation_line) fl, (select count(*) from regulatory.source_import) imp;

select test.raises('I1 deleting the import of approved evidence is refused by the evidence guard (the evidence foreign key is a second, independent RESTRICT)', format($q$delete from regulatory.source_import where id = %s$q$, :i1), '55000', 'EVIDENCE_IMMUTABLE%');
select test.raises('I2 deleting the import of unapproved working lines is refused', format($q$delete from regulatory.source_import where id = %s$q$, :i2), '23001', '%violates RESTRICT setting of foreign key constraint%');
select test.raises('I3 deleting the import of backfilled working lines is refused', format($q$delete from regulatory.source_import where id = %s$q$, :i3), '23001', '%violates RESTRICT setting of foreign key constraint%');
select test.ok('I5 after the refused deletions nothing at all changed (lines, members, evidence, formulation lines, imports)', (select (scl, lr, ev, fl, imp) = ((select count(*) from regulatory.source_composition_line), (select count(*) from regulatory.eaushadhi_line_review),
   (select count(*) from regulatory.formulation_line_evidence), (select count(*) from regulatory.formulation_line), (select count(*) from regulatory.source_import)) from _before));
select test.ok('I5 approved evidence line, working member line and backfilled line are all still present', (select count(*) from regulatory.source_composition_line where id in (:l1, :l2)) = 2
   and exists (select 1 from regulatory.source_composition_line where matched_product_id = 2103 and line_origin = 'BACKFILL'));
delete from regulatory.source_import where id = :i4;
select test.eq('I4 the clean import and its dependant-free line were removed', (select count(*) from regulatory.source_composition_line where id = :l4) + (select count(*) from regulatory.source_import where id = :i4), 0::bigint);
-- even a service-role style direct delete of a single protected line is refused
select test.raises('I6 deleting an evidencing line directly is refused', format($q$delete from regulatory.source_composition_line where id = %s$q$, :l1), '55000', 'EVIDENCE_IMMUTABLE%');
select test.raises('I6 deleting a working-member line directly is refused', format($q$delete from regulatory.source_composition_line where id = %s$q$, :l2), '23001', '%violates RESTRICT setting of foreign key constraint%');

-- the reduced catalog has no product-hierarchy tables; the legacy worklist joins them, so minimal empty stand-ins are created (rolled back with the suite)
alter table public.products add column if not exists sub_group_id integer;
create table if not exists public.sub_groups(id integer primary key, product_group_id integer, sub_group_name text);
create table if not exists public.product_groups(id integer primary key, sub_category_id integer, group_name text);
create table if not exists public.sub_categories(id integer primary key, category_id integer, subcategory_name text);
create table if not exists public.categories(id integer primary key, category_name text);
create table if not exists public.product_therapeutic_indication(product_id integer);
grant select on public.sub_groups, public.product_groups, public.sub_categories, public.categories, public.product_therapeutic_indication to authenticated;
-- W1 the legacy worklist is truthful for a natively prepared product (no sheet data link exists or is needed) ----------------------------------------
insert into public.products(id, item) values (2105, 'Worklist Native');
insert into public.v_product_details(product_id, product_name, status, subcategory_name, category_name) values (2105, 'Worklist Native', 'ACTIVE', 'Classical', 'Ayurveda');
select test.login(test.u('editor'));
select public.rpc_eaushadhi_composition_line_save_v1(2105, null, 0, 'Native Ing', null, 'Root', '4', 4, 'g', null, null) is not null as w_ok \gset
select test.logout();
select test.login(test.u('viewer'));
create temp table _w as select * from public.rpc_eaushadhi_worklist_v1() where product_id = 2105;
select test.logout();
select test.ok('W1 a natively prepared product is not shown as "no data"', (select stage_overview <> 'NO_DATA' and queue <> 'NEEDS_DATA' and composition_lines >= 0 from _w));
select test.ok('W1 its composition stage reflects the working members, not a missing source', (select stage_composition not in ('NO_DATA') from _w));
rollback;
