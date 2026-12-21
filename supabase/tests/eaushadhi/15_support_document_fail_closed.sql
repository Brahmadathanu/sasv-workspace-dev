-- 15 — fail-closed behaviour of supporting_document_detail for (A) ambiguous licensed classification and (B) malformed storage-object identity.
-- The authoritative readiness implementation is NOT altered by this suite or by the extension. Where the existing implementation itself
-- misbehaves (D1: a non-UUID storage object id makes eaushadhi_support_doc_state_v1 raise), the suite pins the behaviour as a pre-existing
-- defect and proves it comes from the unchanged authority, not from the extension. All data is synthetic and rolls back.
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

select test.seed_product(1501, 'P1501 control (one licensed row)', 'Ayurveda', 'Proprietary');
select test.seed_product(1502, 'P1502 conflicting licensed rows', 'Ayurveda', 'Proprietary');
select test.seed_product(1503, 'P1503 identical duplicate licensed rows', 'Ayurveda', 'Classical');
select test.seed_product(1504, 'P1504 object id not a uuid', 'Ayurveda', 'Proprietary');
select test.seed_product(1505, 'P1505 object id blank', 'Ayurveda', 'Proprietary');
select test.seed_product(1506, 'P1506 object id points at another object', 'Ayurveda', 'Proprietary');
select test.seed_product(1507, 'P1507 object version missing', 'Ayurveda', 'Proprietary');
select test.seed_product(1508, 'P1508 verified metadata does not match its event', 'Ayurveda', 'Proprietary');

-- ===== A. ambiguous licensed classification ===========================================================================
select test.reg(1502, 1);
insert into public.v_product_details(product_id, product_name, status, subcategory_name, category_name) values (1502, 'P1502 conflicting licensed rows', 'ACTIVE', 'Classical', 'Ayurveda');
insert into public.v_product_details(product_id, product_name, status, subcategory_name, category_name) values (1503, 'P1503 identical duplicate licensed rows', 'ACTIVE', 'Classical', 'Ayurveda');
select test.ok('fixture: the existing readiness view yields more than one row for each ambiguous product (pre-existing behaviour, see D2)',
  (select count(*) from regulatory.v_eaushadhi_server_readiness_v1 where product_id = 1502) > 1 and (select count(*) from regulatory.v_eaushadhi_server_readiness_v1 where product_id = 1503) > 1);
select test.eq('conflicting classification fails closed: applicability unknown, no identity, no history, actions disabled',
  test.dd(1502), jsonb_build_object('applies', null, 'available', false, 'unavailable_reason', 'CLASSIFICATION_UNCONFIRMED', 'current', null, 'history', '[]'::jsonb));
select test.eq('identical duplicate rows are equally ambiguous (never silently trusted)',
  test.dd(1503), jsonb_build_object('applies', null, 'available', false, 'unavailable_reason', 'CLASSIFICATION_UNCONFIRMED', 'current', null, 'history', '[]'::jsonb));
select test.ok('the answer is stable across repeated reads (no row-order dependence)',
  (select count(distinct test.dd(1502)::text) from generate_series(1, 8)) = 1);
select test.ok('ambiguity never alters any pre-existing readiness value: the builder output for the chosen row is returned unchanged',
  (select bool_or((test.rd(1502) - 'as_of') #- '{attachment_status,supporting_document_detail}' = regulatory.eaushadhi_readiness_json_v1(r)) from regulatory.v_eaushadhi_server_readiness_v1 r where r.product_id = 1502));
select test.ok('control: a product with a single licensed row is unaffected', test.dd(1501)->>'available' = 'true' and test.dd(1501)->>'applies' = 'true');

-- ===== B. malformed storage-object identity ===========================================================================
-- B1 blank object id: no object can be resolved -> OBJECT_MISSING, identity retained, no verified provenance
select test.reg(1505, 1);
update regulatory.document_asset set metadata_json = metadata_json || '{"storage_object_id":""}' where original_file_name like 'SUPPORT_P1505%';
select test.ok('blank storage object id: OBJECT_MISSING, identity retained, verified_* null, nothing guessed',
  test.rd(1505)->'attachment_status'->>'shelf_life_support_document' = 'OBJECT_MISSING' and test.dd(1505)->>'available' = 'true'
  and test.dd(1505)->'current'->>'asset_id' is not null and test.dd(1505)->'current'->'verified_at' = 'null'::jsonb and test.dd(1505)->'current'->'verified_sha256' = 'null'::jsonb);
-- B2 object id of a different, valid object
select test.reg(1506, 1);
select test.put_object('supporting-document/1506/SOMEONE_ELSES.pdf', 1007, 'v1') as other_obj \gset
update regulatory.document_asset set metadata_json = jsonb_set(metadata_json, '{storage_object_id}', to_jsonb(:'other_obj'::text)) where original_file_name like 'SUPPORT_P1506%';
select test.ok('object id of another object: OBJECT_CHANGED and no verified provenance',
  test.rd(1506)->'attachment_status'->>'shelf_life_support_document' = 'OBJECT_CHANGED' and test.dd(1506)->'current'->'verified_at' = 'null'::jsonb);
-- B3 object version removed
select test.reg(1507, 1);
update regulatory.document_asset set metadata_json = metadata_json - 'storage_object_version' where original_file_name like 'SUPPORT_P1507%';
select test.ok('missing object version: OBJECT_CHANGED and no verified provenance',
  test.rd(1507)->'attachment_status'->>'shelf_life_support_document' = 'OBJECT_CHANGED' and test.dd(1507)->'current'->'verified_at' = 'null'::jsonb);
-- B4 verified metadata that disagrees with the trusted event: state may still be VERIFIED, provenance is withheld
select test.reg(1508, 1) as a8 \gset
select test.verify(1508, :a8);
select test.ok('control: a matching trusted event gives verified provenance', test.dd(1508)->'current'->>'verified_at' is not null);
update regulatory.document_asset set metadata_json = metadata_json || '{"verified_object_id":"zzz-not-a-uuid"}' where id = :a8;
select test.ok('verified object id in metadata disagrees with the trusted event: state unchanged, every verified_* null',
  test.rd(1508)->'attachment_status'->>'shelf_life_support_document' = (select regulatory.eaushadhi_support_doc_state_v1(:a8))
  and test.dd(1508)->'current'->'verified_at' = 'null'::jsonb and test.dd(1508)->'current'->'verified_by_user_id' = 'null'::jsonb
  and test.dd(1508)->'current'->'verified_sha256' = 'null'::jsonb and test.dd(1508)->'current'->'verified_size_bytes' = 'null'::jsonb);

-- ===== D1 (pre-existing defect, reported separately): a non-UUID storage object id breaks the AUTHORITATIVE state function ============
select test.reg(1504, 1) as a4 \gset
update regulatory.document_asset set metadata_json = metadata_json || '{"storage_object_id":"not-a-uuid"}' where id = :a4;
select test.raises('D1 the unchanged state function itself raises 22P02 for a non-UUID object id', format($q$select regulatory.eaushadhi_support_doc_state_v1(%s)$q$, :a4), '22P02', 'invalid input syntax for type uuid%');
select test.raises('D1 so the product read fails closed with the same error (no partial or misleading answer is returned)', $q$select test.rd(1504)$q$, '22P02', 'invalid input syntax for type uuid%');
select test.raises('D1 the unchanged readiness view fails for that product with the same error', $q$select regulatory.eaushadhi_readiness_json_v1(r) from regulatory.v_eaushadhi_server_readiness_v1 r where r.product_id = 1504$q$, '22P02', 'invalid input syntax for type uuid%');
rollback;
