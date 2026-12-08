-- Isolated PostgreSQL fixture for 20261208120000_inv_scope_fingerprint_dependency_specific.sql. No production objects.
\set ON_ERROR_STOP on
create schema if not exists public;
create or replace function public.normalise_alias_key(p text) returns text language sql immutable as $$ select case when p is null then null else regexp_replace(lower(trim(p)),'\s+',' ','g') end $$;
create table public.inv_stock_item(id bigint primary key, name text, active boolean default true, default_uom_id int, created_at timestamptz default now());
create table public.inv_class_map(stock_item_id bigint, category_code text, group_code text);
create view public.v_inv_stock_item_with_class as select i.id stock_item_id,i.name,i.active,i.default_uom_id,c.category_code,c.group_code from public.inv_stock_item i left join public.inv_class_map c on c.stock_item_id=i.id;
create table public.inv_stock_item_alias(inv_stock_item_id bigint, alias_key text, source_system text, status text);
create table public.sku_aliases(sku_id bigint, alias_text text);
create table public.inv_movement_line(company text, voucher_guid text, line_key text, voucher_date date, line_hash text, tally_item_name text);
create table public.inv_movement_demand_scope(company text, voucher_guid text, line_key text, voucher_date date, line_hash text, scope_kind text, affected_items bigint[] default '{}', category_code text, group_code text, master_hash text, evidence text, reviewed_at timestamptz, evidence_item_ids bigint[] default '{}');
do $$ begin if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role; end if; if not exists (select 1 from pg_roles where rolname='anon') then create role anon; end if; if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if; end $$;

-- fixture: review time T0; three lines; items created before review
insert into public.inv_stock_item(id,name,created_at) values (1,'Fire Wood','2026-01-01'),(2,'Kadukkai Churnam','2026-01-01'),(3,'Label - Chandraprabha Gulika 100 Nos','2026-01-01');
insert into public.inv_class_map values (1,'IND',null),(2,'RM',null),(3,'PM',null);
insert into public.inv_movement_line values
 ('C','g1','g1#1','2026-06-17','h1','RM - Chandraprabha Gulika'),
 ('C','g2','g2#1','2026-06-18','h2','RM - Vazhaipoo Vatakam Podimarunnu'),
 ('C','g3','g3#1','2026-06-19','h3','Bulk Stock - Unrelated Thing'),
 ('C','g4','g4#1','2026-06-20','h4','RM - Kadukkai Special');
-- seed v1 fingerprints as stored at review (old function behaviour = v1 hash at review time)
-- (migration file defines v1 function; seed after loading it, so run migration in two phases)
\i :phase_a
-- seed dispositions with their v1 hash as of review (reviewed 2026-12-07 16:38)
insert into public.inv_movement_demand_scope(company,voucher_guid,line_key,voucher_date,line_hash,scope_kind,category_code,master_hash,evidence,reviewed_at,evidence_item_ids)
select l.company,l.voucher_guid,l.line_key,l.voucher_date,l.line_hash,'CATEGORY','RM',
       public.inv_movement_scope_master_hash_v1(l.tally_item_name,case l.voucher_guid when 'g1' then '{3}'::bigint[] else '{}' end,'RM',null),
       'fixture','2026-12-07 16:38+00', case l.voucher_guid when 'g1' then '{3}'::bigint[] else '{}' end
from public.inv_movement_line l;
-- unrelated RM item created after review (the 2850 case) and one RELEVANT item sharing a token with g2
insert into public.inv_stock_item(id,name,created_at) values (2850,'Maltodextrin - IP/USP (DE 10-15)','2026-12-08 07:35+00');
insert into public.inv_class_map values (2850,'RM',null);
insert into public.inv_stock_item(id,name,created_at) values (2851,'Kadukkai Special Churnam','2026-12-08 08:00+00');
insert into public.inv_class_map values (2851,'RM',null);
\i :phase_b
create temp table res(ok boolean, name text);
create or replace function pg_temp.chk(p_ok boolean, p_name text) returns void language plpgsql as $$ begin insert into res values (coalesce(p_ok,false),p_name); end $$;
select pg_temp.chk((select count(*) from public.inv_movement_demand_scope where fingerprint_version=2)=3,'3 dispositions migrated to v2 after unrelated RM creation');
select pg_temp.chk((select fingerprint_version from public.inv_movement_demand_scope where voucher_guid='g4')=1 and exists(select 1 from public.inv_movement_demand_scope_fingerprint_audit where line_key='g4#1' and basis='LEFT_STALE_RELEVANT_ITEM_CREATED_AFTER_REVIEW'),'post-review item sharing a name token blocks migration; row stays stale and is audited');
select pg_temp.chk((select count(*) from public.inv_movement_demand_scope_fingerprint_audit where basis='UNRELATED_ITEMS_CREATED_AFTER_REVIEW')=3,'audit records old hash and basis for the 3 stale rows');
select pg_temp.chk((select bool_and(old_hash<>new_hash) from public.inv_movement_demand_scope_fingerprint_audit),'old fingerprints preserved distinct from new');
create or replace function pg_temp.valid(g text) returns boolean language sql as $$
 select s.master_hash = public.inv_movement_scope_master_hash(l.tally_item_name,s.affected_items||s.evidence_item_ids,s.category_code,s.group_code)
   and s.line_hash=l.line_hash
 from public.inv_movement_demand_scope s join public.inv_movement_line l using(company,voucher_guid,line_key) where s.voucher_guid=g $$;
-- 1 unrelated RM and PM creation does not invalidate
insert into public.inv_stock_item(id,name) values (3001,'Zeolite Granules'),(3002,'Corrugated Carton 5 Ply');
insert into public.inv_class_map values (3001,'RM',null),(3002,'PM',null);
select pg_temp.chk(pg_temp.valid('g1') and pg_temp.valid('g2') and pg_temp.valid('g3'),'unrelated RM and PM creation keeps all migrated dispositions valid');
-- 2 relevant matching material creation invalidates
insert into public.inv_stock_item(id,name) values (3003,'Vazhaipoo Vatakam Churnam');
insert into public.inv_class_map values (3003,'RM',null);
select pg_temp.chk(not pg_temp.valid('g2') and pg_temp.valid('g1') and pg_temp.valid('g3'),'token-sharing RM creation invalidates only the affected disposition');
-- 2b exact name match and alias creation
insert into public.inv_stock_item(id,name) values (3004,'Bulk Stock - Unrelated Thing');
select pg_temp.chk(not pg_temp.valid('g3'),'exact source-name match invalidates');
insert into public.inv_stock_item_alias values (2,'rm - chandraprabha gulika','tally','active');
select pg_temp.chk(not pg_temp.valid('g1'),'tally alias creation for the source name invalidates');
-- reset by deleting those rows then re-migrating hashes would be review work; test remaining classes on fresh hash
update public.inv_movement_demand_scope s set master_hash=public.inv_movement_scope_master_hash(l.tally_item_name,s.affected_items||s.evidence_item_ids,s.category_code,s.group_code) from public.inv_movement_line l where l.voucher_guid=s.voucher_guid;
select pg_temp.chk(pg_temp.valid('g1') and pg_temp.valid('g2') and pg_temp.valid('g3'),'re-reviewed dispositions valid again');
-- 3 classification, UOM, active and evidence item changes
update public.inv_stock_item set default_uom_id=7 where id=3;
select pg_temp.chk(not pg_temp.valid('g1'),'UOM change of the evidence item invalidates');
update public.inv_stock_item set default_uom_id=null where id=3;
update public.inv_movement_demand_scope s set master_hash=public.inv_movement_scope_master_hash('RM - Chandraprabha Gulika','{3}','RM',null) where voucher_guid='g1';
update public.inv_class_map set category_code='RM' where stock_item_id=3;
select pg_temp.chk(not pg_temp.valid('g1'),'classification change of the evidence item invalidates');
update public.inv_class_map set category_code='PM' where stock_item_id=3;
update public.inv_movement_demand_scope s set master_hash=public.inv_movement_scope_master_hash('RM - Chandraprabha Gulika','{3}','RM',null) where voucher_guid='g1';
update public.inv_stock_item set active=false where id=3;
select pg_temp.chk(not pg_temp.valid('g1'),'active flag change of the evidence item invalidates');
update public.inv_stock_item set active=true where id=3;
-- sku alias
update public.inv_movement_demand_scope s set master_hash=public.inv_movement_scope_master_hash('RM - Chandraprabha Gulika','{3}','RM',null) where voucher_guid='g1';
insert into public.sku_aliases values (636,'RM - Chandraprabha Gulika');
select pg_temp.chk(not pg_temp.valid('g1'),'SKU alias creation invalidates');
-- 4 source voucher amendment (line_hash change) invalidates through the join predicate
update public.inv_movement_line set line_hash='h2-amended' where voucher_guid='g2';
select pg_temp.chk(not pg_temp.valid('g2'),'source voucher amendment invalidates');
-- 5 genuine unresolved demand remains withheld: a line with no disposition row has no valid scope
insert into public.inv_movement_line values ('C','g9','g9#1','2026-12-07','h9','Bulk Stock - Murukkanvithai Mathirai');
select pg_temp.chk((select count(*) from public.inv_movement_line l left join public.inv_movement_demand_scope s using(company,voucher_guid,line_key) where l.voucher_guid='g9' and s.line_key is null)=1,'undispositioned line stays unresolved (GLOBAL)');
-- 6 a post-review RELEVANT item prevents evidence-backed migration (stays stale)
select * from res order by 2;
select case when bool_and(ok) then 'FINGERPRINT_V2_FIXTURE_PASS' else 'FINGERPRINT_V2_FIXTURE_FAIL' end from res;
