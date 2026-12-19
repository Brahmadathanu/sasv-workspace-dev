#!/usr/bin/env bash
# Gate: the freshness fingerprint must change for committed BOM, issue, SKU, route, function/view-definition and
# offsetting per-item stock changes, each made in a SEPARATE database session, and must be stable otherwise.
set -euo pipefail
export PGHOST=${PGHOST:-127.0.0.1} PGPORT=${PGPORT:-55432} PGUSER=${PGUSER:-postgres}
HERE=$(cd "$(dirname "$0")" && pwd); DB=fp_sessions
psql -X -qd template1 -c "drop database if exists $DB" -c "create database $DB"
P="psql -X -qAt -v ON_ERROR_STOP=1 -d $DB"
$P <<'SQL'
CREATE SCHEMA app_private; CREATE SCHEMA periodic_private; CREATE SCHEMA costing;
DO $$ BEGIN CREATE ROLE anon; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE authenticated; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE TABLE public.rm_bom_line(id int PRIMARY KEY, product_id bigint, item text, qty numeric);
CREATE TABLE public.product_skus(id int PRIMARY KEY, product_id bigint, pack numeric);
CREATE TABLE costing.product_process_route(id int PRIMARY KEY, product_id bigint, route text);
CREATE TABLE public.tally_rm_pm_issues_snapshot(id int PRIMARY KEY, item text, qty numeric);
CREATE TABLE public.stock_src(source_kind text, inv_stock_item_id int, code text, qty_value numeric, avg_rate_value numeric);
CREATE TABLE public.plm_tpl_line(id int PRIMARY KEY, qty numeric);
CREATE VIEW public.v_stock_current_by_item AS SELECT * FROM public.stock_src;
CREATE TABLE public.v_batch_canonical_in_process_keyed(product_id bigint,batch_number text,primary_state text);
CREATE FUNCTION public.f_norm_key(t text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ select lower(t) $$;
CREATE FUNCTION public.f_nothing(i int) RETURNS int LANGUAGE sql AS 'select 1';
CREATE FUNCTION public.plm_sku_bom_effective(i int) RETURNS numeric LANGUAGE sql STABLE AS $$ select qty*public.f_nothing(1) from public.plm_tpl_line where id=i $$;
CREATE VIEW periodic_private.v_independent_stage_material_evidence AS
 SELECT b.product_id, public.f_norm_key(b.item) item, b.qty, s.pack, r.route, i.qty issued, public.plm_sku_bom_effective(1) plm, k.qty_value
 FROM public.rm_bom_line b JOIN public.product_skus s USING(product_id) JOIN costing.product_process_route r USING(product_id)
 LEFT JOIN public.tally_rm_pm_issues_snapshot i ON i.item=b.item LEFT JOIN public.v_stock_current_by_item k ON k.code=b.item;
INSERT INTO public.rm_bom_line VALUES (1,1,'a',2); INSERT INTO public.product_skus VALUES (1,1,100);
INSERT INTO costing.product_process_route VALUES (1,1,'R1'); INSERT INTO public.tally_rm_pm_issues_snapshot VALUES (1,'a',5);
INSERT INTO public.stock_src VALUES ('RM',1,'a',10,1),('RM',2,'b',20,1); INSERT INTO public.plm_tpl_line VALUES (1,3);
INSERT INTO public.v_batch_canonical_in_process_keyed VALUES (1,'B1','WIP');
SQL
{ sed -n '1,/^DO \$patch\$/p' "$HERE/prepared/corrections-641-followup.sql" | sed '$d'
  sed -n '/^CREATE OR REPLACE FUNCTION app_private.material_readiness_source_fingerprint/,/^\$f\$;/p' "$HERE/prepared/corrections-641-functions.sql"; } | $P
fp(){ $P -c "select app_private.material_readiness_source_fingerprint()::text"; }
cnt=0; fail(){ echo "FAIL: $1"; exit 1; }
step(){ sleep 2.2; local a b; a=$(fp); "$@"; sleep 2.2; b=$(fp); [ "$a" != "$b" ] || fail "fingerprint unchanged after: $LABEL"; echo "ok  changed: $LABEL"; }
# stable when nothing changes
a=$(fp); sleep 2.5; b=$(fp); [ "$a" = "$b" ] || fail "unstable without changes"; echo "ok  stable without changes"
# graph audit: every table of the recursive graph is covered
n=$($P -c "select count(*) from app_private.material_readiness_dependency_catalog() where kind='table'"); [ "$n" -ge 6 ] || fail "catalog tables=$n"; echo "ok  catalog tables=$n (incl. function-body table plm_tpl_line: $($P -c "select count(*) from app_private.material_readiness_dependency_catalog() where name='public.plm_tpl_line'"))"
echo "ok  catalog functions: $($P -c "select string_agg(name,',' order by name) from app_private.material_readiness_dependency_catalog() where kind='function'")"
LABEL="committed BOM line update"; step $P -c "update public.rm_bom_line set qty=3 where id=1"
LABEL="committed SKU pack change";  step $P -c "update public.product_skus set pack=250 where id=1"
LABEL="committed route change";      step $P -c "update costing.product_process_route set route='R2' where id=1"
LABEL="committed issue insert";      step $P -c "insert into public.tally_rm_pm_issues_snapshot values (2,'a',1)"
LABEL="function-body table change (plm_tpl_line)"; step $P -c "update public.plm_tpl_line set qty=9 where id=1"
LABEL="committed delete";            step $P -c "delete from public.tally_rm_pm_issues_snapshot where id=2"
LABEL="truncate+reload with identical rows"; step $P -c "begin; create temp table t as select * from public.rm_bom_line; truncate public.rm_bom_line; insert into public.rm_bom_line select * from t; commit"
LABEL="offsetting stock edit (sum and count unchanged)"; step $P -c "update public.stock_src set qty_value=qty_value+7 where code='a'; update public.stock_src set qty_value=qty_value-7 where code='b'"
LABEL="nested function definition change"; step $P -c "create or replace function public.f_nothing(i int) returns int language sql as 'select 2'"
LABEL="function definition change";  step $P -c "create or replace function public.f_norm_key(t text) returns text language sql immutable as 'select upper(t)'"
LABEL="view definition change";      step $P -c "create or replace view periodic_private.v_independent_stage_material_evidence as select b.product_id, public.f_norm_key(b.item) item, b.qty, s.pack, r.route, i.qty issued, public.plm_sku_bom_effective(1) plm, k.qty_value, 1 extra from public.rm_bom_line b join public.product_skus s using(product_id) join costing.product_process_route r using(product_id) left join public.tally_rm_pm_issues_snapshot i on i.item=b.item left join public.v_stock_current_by_item k on k.code=b.item"
a=$(fp); sleep 2.5; b=$(fp); [ "$a" = "$b" ] || fail "unstable after changes"; echo "ok  stable again"
echo FOLLOWUP_641_SESSIONS_PASS
