-- 16 — canonical licensed-product uniqueness (D2) and document-integrity resilience (D1): inventory, summary, paging and registration.
-- Corrected inherited defects: duplicated licensed records no longer multiply product rows; conflicting classification / system of medicine is an explicit
-- IDENTITY_CONFLICT (never an arbitrary value, never an inflated count, never a registration target); one malformed storage-object id fails closed for its own document only.
-- All data is synthetic and rolls back.
\set ON_ERROR_STOP on
set client_min_messages = notice;
begin;
select test.seed_users();
create or replace function test.rd(p_id integer, p_user text default 'viewer') returns jsonb language plpgsql as $f$
declare v jsonb;
begin
  perform test.login(test.u(p_user));
  v := public.rpc_eaushadhi_product_readiness_v1(p_id);
  perform test.logout();
  return v;
end $f$;
create or replace function test.dd(p_id integer, p_user text default 'viewer') returns jsonb language sql as $f$
  select test.rd(p_id, p_user)->'attachment_status'->'supporting_document_detail' $f$;
-- register the n-th governed version of a product's supporting document through the real RPC as the given user
create or replace function test.reg(p_id integer, p_n integer, p_actor text default 'editor') returns bigint language plpgsql as $f$
declare v_name text := format('SUPPORT_P%s_V%s.pdf', p_id, lpad(p_n::text, 2, '0')); v_path text; v_cur bigint; v_res jsonb;
        v_sha text := encode(extensions.digest(convert_to('sup:' || p_id || ':' || p_n, 'UTF8'), 'sha256'), 'hex');
begin
  v_path := 'supporting-document/' || p_id || '/' || v_name;
  perform test.put_object(v_path, 1000 + p_n, 'v1');
  select document_asset_id into v_cur from regulatory.product_document where product_id = p_id and document_purpose = 'SUPPORTING_DOCUMENT' and is_current;
  perform test.login(test.u(p_actor));
  v_res := public.rpc_eaushadhi_register_supporting_document_v1(p_id, v_path, v_name, 'application/pdf', 1000 + p_n, v_sha, v_cur,
             'registered for the supporting document read test', gen_random_uuid());
  perform test.logout();
  return (v_res->>'document_asset_id')::bigint;
end $f$;
-- the trusted verifier (service_role) records a byte check for the product and asset, on behalf of an actor
create or replace function test.verify(p_id integer, p_asset bigint, p_ok boolean default true, p_actor text default 'editor2') returns jsonb language plpgsql as $f$
declare a record; v jsonb;
begin
  select (metadata_json->>'storage_object_id')::uuid as o, metadata_json->>'storage_object_version' as ver, content_sha256 as sha, file_size_bytes as sz
    into a from regulatory.document_asset where id = p_asset;
  execute 'set local role service_role';
  v := public.rpc_eaushadhi_support_doc_record_byte_check_v1(p_id, p_asset, test.u(p_actor), a.o, a.ver, case when p_ok then a.sha else repeat('a', 64) end, a.sz);
  execute 'reset role';
  return v;
end $f$;
-- every key at every depth of a jsonb value
create or replace function test.allkeys(p jsonb) returns text[] language sql immutable as $f$
  with recursive t(v) as (select p union all
    select e from t, lateral (select value as e from jsonb_each(case when jsonb_typeof(t.v) = 'object' then t.v else '{}'::jsonb end)
                              union all select value from jsonb_array_elements(case when jsonb_typeof(t.v) = 'array' then t.v else '[]'::jsonb end)) x)
  select coalesce(array_agg(distinct k order by k), '{}') from t, lateral jsonb_object_keys(case when jsonb_typeof(t.v) = 'object' then t.v else '{}'::jsonb end) k $f$;
grant execute on all functions in schema test to anon, authenticated, service_role;


create or replace function test.inv(p_limit integer default 50, p_after integer default null, p_offset integer default 0) returns jsonb language plpgsql as $f$
declare v jsonb;
begin
  perform test.login(test.u('viewer'));
  v := public.rpc_eaushadhi_product_inventory_v1(null, null, null, null, null, null, null, null, p_limit, p_offset, p_after);
  perform test.logout();
  return v;
end $f$;
create or replace function test.sm() returns jsonb language plpgsql as $f$
declare v jsonb;
begin
  perform test.login(test.u('viewer'));
  v := public.rpc_eaushadhi_programme_summary_v1();
  perform test.logout();
  return v;
end $f$;
grant execute on all functions in schema test to anon, authenticated, service_role;

select test.seed_product(1601, 'P1601 control one licensed row', 'Ayurveda', 'Proprietary');
select test.seed_product(1602, 'P1602 identical duplicate (case and spacing differ)', 'Ayurveda', 'Proprietary');
select test.seed_product(1603, 'P1603 conflicting classification', 'Ayurveda', 'Proprietary');
select test.seed_product(1604, 'P1604 conflicting system of medicine', 'Ayurveda', 'Proprietary');
select test.seed_product(1605, 'P1605 malformed evidence id', 'Ayurveda', 'Proprietary');
select test.seed_product(1606, 'P1606 healthy neighbour', 'Ayurveda', 'Proprietary');
select test.seed_product(1607, 'P1607 classical control', 'Ayurveda', 'Classical');

select (test.sm()->>'total_licensed_products')::int as n0, (test.sm()->>'fully_complete_count')::int as c0, (test.sm()->>'partition_total')::int as pt0 \gset
select test.ok('baseline: total equals partition total equals distinct products in the view',
  :n0 = :pt0 and :n0 = (select count(distinct product_id) from regulatory.v_eaushadhi_server_readiness_v1) and :n0 = (select count(*) from regulatory.v_eaushadhi_server_readiness_v1));

-- duplicated licensed records
insert into public.v_product_details(product_id, product_name, status, subcategory_name, category_name) values (1602, 'P1602 identical duplicate (case and spacing differ)', 'ACTIVE', ' proprietary ', 'Ayurveda');
insert into public.v_product_details(product_id, product_name, status, subcategory_name, category_name) values (1602, 'P1602 identical duplicate (case and spacing differ)', 'ACTIVE', 'Proprietary', 'Ayurveda');
insert into public.v_product_details(product_id, product_name, status, subcategory_name, category_name) values (1603, 'P1603 conflicting classification', 'ACTIVE', 'Classical', 'Ayurveda');
insert into public.v_product_details(product_id, product_name, status, subcategory_name, category_name) values (1604, 'P1604 conflicting system of medicine', 'ACTIVE', 'Proprietary', 'Siddha');

select test.ok('exactly one operational readiness row per product, whatever the number of licensed records',
  (select count(*) from regulatory.v_eaushadhi_server_readiness_v1) = (select count(distinct product_id) from regulatory.v_eaushadhi_server_readiness_v1)
  and (select count(*) from regulatory.v_eaushadhi_server_readiness_v1 where product_id in (1601,1602,1603,1604)) = 4);
select test.ok('programme counts are not inflated: total, partition total and fully-complete count are unchanged by duplicates',
  (test.sm()->>'total_licensed_products')::int = :n0 and (test.sm()->>'partition_total')::int = :pt0 and (test.sm()->>'fully_complete_count')::int = :c0);
select test.ok('inventory total equals the number of distinct products', (test.inv(200)->>'total')::int = :n0 and (test.inv(200)->>'returned')::int = :n0);

-- identical duplicates collapse; conflicts stay explicit
select test.ok('identical duplicates collapse to the common classification (no conflict, identity resolved)',
  lower(btrim(test.rd(1602)->>'classification')) = lower(test.rd(1601)->>'classification') and test.rd(1602)->>'overall_status' <> 'IDENTITY_CONFLICT'
  and test.dd(1602)->>'applies' = 'true');
select test.ok('conflicting classification: no arbitrary value, IDENTITY_CONFLICT, explicit blocker, never complete',
  test.rd(1603)->>'classification' is null and test.rd(1603)->>'overall_status' = 'IDENTITY_CONFLICT'
  and test.has_blocker(1603, 'LICENSED_CLASSIFICATION_CONFLICT') and coalesce((test.rd(1603)->>'is_complete')::boolean, false) = false
  and test.dd(1603)->>'unavailable_reason' = 'CLASSIFICATION_UNCONFIRMED');
select test.ok('conflicting system of medicine: no arbitrary value, IDENTITY_CONFLICT, explicit blocker, classification still known',
  test.rd(1604)->>'system_of_medicine' is null and test.rd(1604)->>'overall_status' = 'IDENTITY_CONFLICT'
  and test.has_blocker(1604, 'LICENSED_SYSTEM_OF_MEDICINE_CONFLICT') and test.rd(1604)->>'classification' = 'Proprietary');
select test.ok('conflicting products stay in the inventory and are counted as IDENTITY_CONFLICT (not silently excluded)',
  (select count(*) from jsonb_array_elements(test.inv(200)->'items') e where (e->>'product_id')::int in (1603,1604) and e->>'overall_status' = 'IDENTITY_CONFLICT') = 2
  and (test.sm()->'overall_status_partition'->>'IDENTITY_CONFLICT')::int >= 2);

-- paging consistency
select test.ok('keyset paging over the duplicated products: unique ids, complete, consistent with total',
  (with recursive pg(cur, ids, n) as (
      select null::int, '{}'::int[], 0
      union all
      select (j->>'next_cursor')::int, ids || (select array_agg((e->>'product_id')::int) from jsonb_array_elements(j->'items') e), n + 1
        from pg, lateral (select test.inv(3, cur) as j) x
       where n = 0 or cur is not null)
   select cardinality(ids) = :n0 and cardinality(ids) = (select count(distinct i) from unnest(ids) i)
     from pg order by n desc limit 1));
select test.ok('offset paging gives the same ordered ids as keyset paging',
  (select array_agg((e->>'product_id')::int order by ord) from (select e, ord from jsonb_array_elements(test.inv(4, null, 0)->'items') with ordinality t(e, ord)) q)
  = (select array_agg(product_id order by product_id) from (select product_id from regulatory.v_eaushadhi_server_readiness_v1 order by product_id limit 4) z));

-- registration
select test.raises('registration is refused for a conflicting classification', $q$select test.reg(1603, 1)$q$, '22023', 'INVALID_INPUT: product identity or licensed classification is unresolved%');
select test.raises('registration is refused for a conflicting system of medicine', $q$select test.reg(1604, 1)$q$, '22023', 'INVALID_INPUT: product identity or licensed classification is unresolved%');
select test.ok('nothing was recorded for the refused products',
  not exists (select 1 from regulatory.product_document where product_id in (1603, 1604) and document_purpose = 'SUPPORTING_DOCUMENT'));
select test.ok('registration still succeeds for the control and for an identical-duplicate product', test.reg(1601, 1) is not null and test.reg(1602, 1) is not null);
select test.raises('registration is still refused for a non-proprietary product', $q$select test.reg(1607, 1)$q$, '22023', 'INVALID_INPUT: a shelf-life support document applies to proprietary products only');

-- D1: malformed evidence on one product does not break anything else
select test.reg(1605, 1) as a5 \gset
update regulatory.document_asset set metadata_json = metadata_json || '{"storage_object_id":"not-a-uuid"}' where id = :a5;
select test.reg(1606, 1) as a6 \gset
select test.ok('malformed evidence: that product fails closed for its own document only (OBJECT_MISSING, blocker, not complete)',
  test.rd(1605)->'attachment_status'->>'shelf_life_support_document' = 'OBJECT_MISSING'
  and test.has_blocker(1605, 'SHELF_LIFE_SUPPORT_DOCUMENT_INTEGRITY_FAILED') and coalesce((test.rd(1605)->>'is_complete')::boolean, false) = false);
select test.ok('malformed evidence on one product does not break the inventory (all products still listed)',
  (test.inv(200)->>'total')::int = :n0 and (select count(*) from jsonb_array_elements(test.inv(200)->'items') e where e->'attachment_status'->>'shelf_life_support_document' = 'OBJECT_MISSING') = 1);
select test.ok('malformed evidence on one product does not break the programme summary',
  (test.sm()->>'total_licensed_products')::int = :n0 and (test.sm()->>'partition_total')::int = :n0);
select test.ok('malformed evidence on one product does not break another product read', test.rd(1606)->'attachment_status'->>'shelf_life_support_document' = 'REGISTERED_UNVERIFIED' and test.rd(1601)->>'product_id' = '1601');
rollback;
