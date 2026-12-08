-- Dependency-specific demand-scope fingerprint (v2), with evidence-backed migration of existing dispositions.
--
-- Problem: the v1 fingerprint hashed every item in the line's category, so creating any unrelated RM or PM item
-- (e.g. inv_stock_item 2850 on 2026-12-08) invalidated every category-scoped disposition and withheld all rates.
-- v2 hashes only what materially supports a disposition: explicit/evidence items, items whose name key or tally alias matches
-- the source name, SKU aliases of that key, and category members that share a significant name token with the source name
-- (genuine uncertainty stays conservative). A line amendment still invalidates through line_hash in the join.
-- v1 is preserved as inv_movement_scope_master_hash_v1 (with an optional creation cut-off used only by this migration).
-- Existing rows are migrated only when provably unchanged except for items created after their review that share nothing
-- with the source name; every migration, and every row left stale, is recorded in the audit table with both hashes.

create or replace function public.inv_scope_name_tokens(p_name text)
returns text[] language sql immutable set search_path=pg_catalog,public as $$
  select coalesce(array_agg(distinct t order by t),'{}'::text[])
  from unnest(regexp_split_to_array(lower(coalesce(p_name,'')),'[^a-z0-9]+')) t
  where length(t)>=4 and t <> all (array['bulk','stock','label','semi','finished','carry','sticker','packing','material','sample','nos','100','1000'])
$$;

-- v1: previous definition, unchanged semantics; optional creation cut-off for evidence-backed migration.
create or replace function public.inv_movement_scope_master_hash_v1(
  p_name text,p_items bigint[],p_category text,p_group text,p_exclude_created_after timestamptz default null)
returns text language sql stable set search_path=pg_catalog,public as $$
  with k as materialized (select public.normalise_alias_key(p_name) name_key),
  a as materialized (
    select a.inv_stock_item_id,a.status from k join public.inv_stock_item_alias a on a.alias_key=k.name_key
    where a.source_system='tally'
  ), items as (
    select i.stock_item_id,i.name,i.active,i.default_uom_id,i.category_code,i.group_code
    from public.v_inv_stock_item_with_class i cross join k
    join public.inv_stock_item si on si.id=i.stock_item_id
    where (p_exclude_created_after is null or si.created_at<=p_exclude_created_after)
      and (i.stock_item_id=any(p_items)
       or public.normalise_alias_key(i.name)=k.name_key
       or (i.category_code=p_category and (p_group is null or i.group_code=p_group))
       or i.stock_item_id in (select a.inv_stock_item_id from a))
  )
  select encode(sha256(convert_to(jsonb_build_array(
    coalesce((select jsonb_agg(jsonb_build_array(i.stock_item_id,i.name,i.active,
      i.default_uom_id,i.category_code,i.group_code) order by i.stock_item_id) from items i),'[]'::jsonb),
    coalesce((select jsonb_agg(distinct jsonb_build_array(a.inv_stock_item_id,a.status)
                        order by jsonb_build_array(a.inv_stock_item_id,a.status)) from a),'[]'::jsonb),
    coalesce((select jsonb_agg(distinct a.sku_id order by a.sku_id)
      from public.sku_aliases a join k on public.normalise_alias_key(a.alias_text)=k.name_key),'[]'::jsonb)
  )::text,'UTF8')), 'hex');
$$;

-- v2: dependency-specific.
create or replace function public.inv_movement_scope_master_hash(p_name text,p_items bigint[],p_category text,p_group text)
returns text language sql stable set search_path=pg_catalog,public as $$
  with k as materialized (
    select public.normalise_alias_key(p_name) name_key, public.inv_scope_name_tokens(p_name) toks),
  a as materialized (
    select a.inv_stock_item_id,a.status from k join public.inv_stock_item_alias a on a.alias_key=k.name_key
    where a.source_system='tally'
  ), items as (
    select i.stock_item_id,i.name,i.active,i.default_uom_id,i.category_code,i.group_code
    from public.v_inv_stock_item_with_class i cross join k
    where i.stock_item_id=any(coalesce(p_items,'{}'::bigint[]))
       or public.normalise_alias_key(i.name)=k.name_key
       or i.stock_item_id in (select a.inv_stock_item_id from a)
       or (p_category is not null and i.category_code=p_category and (p_group is null or i.group_code=p_group)
           and public.inv_scope_name_tokens(i.name) && k.toks)
  )
  select encode(sha256(convert_to(jsonb_build_array(
    'v2', p_category, p_group,
    coalesce((select jsonb_agg(jsonb_build_array(i.stock_item_id,i.name,i.active,
      i.default_uom_id,i.category_code,i.group_code) order by i.stock_item_id) from items i),'[]'::jsonb),
    coalesce((select jsonb_agg(distinct jsonb_build_array(a.inv_stock_item_id,a.status)
                        order by jsonb_build_array(a.inv_stock_item_id,a.status)) from a),'[]'::jsonb),
    coalesce((select jsonb_agg(distinct a.sku_id order by a.sku_id)
      from public.sku_aliases a join k on public.normalise_alias_key(a.alias_text)=k.name_key),'[]'::jsonb)
  )::text,'UTF8')), 'hex');
$$;

-- @@PHASE2@@ (marker used by the isolated fixture to seed v1 fingerprints between the function and data steps)
alter table public.inv_movement_demand_scope add column if not exists fingerprint_version smallint not null default 1;

create table if not exists public.inv_movement_demand_scope_fingerprint_audit(
  id bigint generated always as identity primary key,
  company text not null, voucher_guid text not null, line_key text not null,
  old_version smallint not null, old_hash text not null, new_version smallint, new_hash text,
  basis text not null, post_review_items_excluded bigint[] not null default '{}',
  recorded_at timestamptz not null default now());
alter table public.inv_movement_demand_scope_fingerprint_audit enable row level security;
revoke all on public.inv_movement_demand_scope_fingerprint_audit from anon, authenticated;
grant select on public.inv_movement_demand_scope_fingerprint_audit to service_role;

do $$
declare r record; v1_now text; v1_cut text; post bigint[]; related int; mig int:=0; kept int:=0; stale_left int:=0;
begin
  for r in
    select s.company,s.voucher_guid,s.line_key,s.master_hash,s.category_code,s.group_code,s.reviewed_at,
           l.tally_item_name,(s.affected_items||s.evidence_item_ids) p_items
    from public.inv_movement_demand_scope s
    join public.inv_movement_line l using(company,voucher_guid,line_key,voucher_date,line_hash)
    where s.fingerprint_version=1
  loop
    v1_now := public.inv_movement_scope_master_hash_v1(r.tally_item_name,r.p_items,r.category_code,r.group_code);
    post := '{}';
    if r.master_hash is distinct from v1_now then
      -- changed since review: acceptable only if excluding items created after review restores the stored hash
      v1_cut := public.inv_movement_scope_master_hash_v1(r.tally_item_name,r.p_items,r.category_code,r.group_code,r.reviewed_at);
      if v1_cut is distinct from r.master_hash then
        insert into public.inv_movement_demand_scope_fingerprint_audit(company,voucher_guid,line_key,old_version,old_hash,basis)
        values (r.company,r.voucher_guid,r.line_key,1,r.master_hash,'LEFT_STALE_CHANGE_NOT_EXPLAINED_BY_NEW_ITEMS');
        stale_left := stale_left+1; continue;
      end if;
      select coalesce(array_agg(si.id order by si.id),'{}') into post
      from public.inv_stock_item si where si.created_at>r.reviewed_at;
      -- any post-review item that matches the source name, alias or a shared token is a relevant change: stay stale
      select count(*) into related
      from public.v_inv_stock_item_with_class i join public.inv_stock_item si on si.id=i.stock_item_id
      where si.created_at>r.reviewed_at
        and (public.normalise_alias_key(i.name)=public.normalise_alias_key(r.tally_item_name)
          or (r.category_code is not null and i.category_code=r.category_code and (r.group_code is null or i.group_code=r.group_code)
              and public.inv_scope_name_tokens(i.name) && public.inv_scope_name_tokens(r.tally_item_name)));
      if related>0 then
        insert into public.inv_movement_demand_scope_fingerprint_audit(company,voucher_guid,line_key,old_version,old_hash,basis,post_review_items_excluded)
        values (r.company,r.voucher_guid,r.line_key,1,r.master_hash,'LEFT_STALE_RELEVANT_ITEM_CREATED_AFTER_REVIEW',post);
        stale_left := stale_left+1; continue;
      end if;
      insert into public.inv_movement_demand_scope_fingerprint_audit(company,voucher_guid,line_key,old_version,old_hash,new_version,new_hash,basis,post_review_items_excluded)
      values (r.company,r.voucher_guid,r.line_key,1,r.master_hash,2,
              public.inv_movement_scope_master_hash(r.tally_item_name,r.p_items,r.category_code,r.group_code),
              'UNRELATED_ITEMS_CREATED_AFTER_REVIEW',post);
    else
      insert into public.inv_movement_demand_scope_fingerprint_audit(company,voucher_guid,line_key,old_version,old_hash,new_version,new_hash,basis)
      values (r.company,r.voucher_guid,r.line_key,1,r.master_hash,2,
              public.inv_movement_scope_master_hash(r.tally_item_name,r.p_items,r.category_code,r.group_code),
              'UNCHANGED_SINCE_REVIEW');
      kept := kept+1;
    end if;
    update public.inv_movement_demand_scope
       set master_hash=public.inv_movement_scope_master_hash(r.tally_item_name,r.p_items,r.category_code,r.group_code),
           fingerprint_version=2
     where company=r.company and voucher_guid=r.voucher_guid and line_key=r.line_key;
    mig := mig+1;
  end loop;
  -- every migrated row must validate under v2; rows that were valid before must still be valid
  if exists (select 1 from public.inv_movement_demand_scope s
             join public.inv_movement_line l using(company,voucher_guid,line_key,voucher_date,line_hash)
             where s.fingerprint_version=2
               and s.master_hash <> public.inv_movement_scope_master_hash(l.tally_item_name,s.affected_items||s.evidence_item_ids,s.category_code,s.group_code)) then
    raise exception 'v2 fingerprint parity failed after migration';
  end if;
  raise notice 'fingerprint v2: migrated %, of which unchanged %, left stale %', mig, kept, stale_left;
end $$;
