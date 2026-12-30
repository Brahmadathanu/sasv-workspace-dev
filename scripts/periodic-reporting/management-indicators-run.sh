#!/usr/bin/env bash
# Local acceptance: apply, verify, refuse a second apply, roll back to the exact preimages, re-apply, then compare the Finished Goods read before and after at production-like size.
# Usage: PGHOST=127.0.0.1 PGPORT=.. PGUSER=postgres management-indicators-run.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"
case "${PGHOST:-}" in /*|localhost|127.0.0.1|::1) ;; *) echo "REFUSED: PGHOST is not a local socket/loopback" >&2; exit 2;; esac
DB=ei_final_closure_fixture_management; MIG="$ROOT/supabase/migrations/20261231090000_periodic_management_indicators.sql"; T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
q() { psql -X -q -v ON_ERROR_STOP=1 -d $DB "$@"; }
one() { psql -X -At -v ON_ERROR_STOP=1 -d $DB -c "$1"; }
FG="public.get_mis_finished_goods_scope_analytics(text,text,text)"; SEC="periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)"
defs() { one "select string_agg(md5(pg_get_functiondef(p.oid))||coalesce(p.proacl::text,''),',' order by p.oid::regprocedure::text) from pg_proc p where p.oid in ('$FG'::regprocedure,'$SEC'::regprocedure) or p.proname='sales_districts_v1'"; }
unset POSTGREST; bash "$HERE/ei-final-closure-641-origin-run.sh" $DB >"$T/base.log" 2>&1 || { tail -20 "$T/base.log"; exit 1; }
# the Finished Goods function in the fixture IS the production preimage, so its pin is used unmodified
test "$(one "select md5(pg_get_functiondef('$FG'::regprocedure))")" = 9e36767b7136a430d6aba9fe84694493
q -f "$HERE/management-indicators-fixture.sql" >/dev/null
sed 's/\r//' "$ROOT/supabase/migrations/20261220060311_ei_periodic_final_operational_641.sql" | awk '/CREATE OR REPLACE FUNCTION periodic_private.section_v1/{p=1} p{print} /^END \$function\$;/{if(p)exit}' >"$T/section.sql"
q -f "$T/section.sql"; q -c "REVOKE ALL ON FUNCTION $SEC FROM PUBLIC"
if q -f "$MIG" >"$T/guard.log" 2>&1; then echo "FAIL: an unreviewed preimage was accepted" >&2; exit 1; fi
grep -q 'not the reviewed preimage' "$T/guard.log"
# only the section pin is replaced by the fixture definition's; production runs the file unmodified
PIN="$(one "select md5(pg_get_functiondef('$SEC'::regprocedure))")"
for f in "$MIG" "$HERE/management-indicators-rollback.sql"; do sed "s/4830e686700e9f1a6766746861c3243e/$PIN/" "$f" >"$T/$(basename "$f")"; done
MIG="$T/$(basename "$MIG")"; RB="$T/management-indicators-rollback.sql"
q -c "CREATE TABLE public.fg_before AS SELECT public.t_as('00000000-0000-0000-0000-0000000000a5','authenticated','SELECT public.get_mis_finished_goods_scope_analytics() a')->0->'a' a" \
  -c "CREATE TABLE public.section_before AS SELECT periodic_private.section_v1(jsonb_build_object('kind','weekly','from','2026-11-20','to','2026-11-26','mtd_from','2026-11-01','report_id','r','capabilities','{\"lenses\":{\"sales\":{\"view\":true}}}'::jsonb),'{}','sales_territory',200,0,true)-'retrieved_at' j"
PRE="$(defs)"
q -f "$MIG"; POST="$(defs)"; test "$POST" != "$PRE"
q -f "$HERE/management-indicators-acceptance.sql" 2>&1 | grep -E 'ok - |FAIL|ERROR|PASS' | sed 's/^psql:.*NOTICE:  //'
if q -f "$MIG" 2>/dev/null; then echo "FAIL: a second apply was not refused" >&2; exit 1; fi
test "$(defs)" = "$POST"
q -f "$RB"; test "$(defs)" = "$PRE"
if q -f "$RB" 2>/dev/null; then echo "FAIL: a second rollback was not refused" >&2; exit 1; fi
q -f "$MIG"; test "$(defs)" = "$POST"
echo MANAGEMENT_INDICATORS_ROLLBACK_AND_REAPPLY_PASS
# priority SKUs: a second migration on top of the first; both files run unmodified, because the Finished Goods function is the production one
PMIG="$ROOT/supabase/migrations/20261231100000_periodic_fg_priority_skus.sql"; PRB="$HERE/fg-priority-rollback.sql"
q -f "$HERE/fg-priority-fixture.sql"
q -c "CREATE TABLE public.fgp_before AS SELECT public.t_as('00000000-0000-0000-0000-0000000000a5','authenticated','SELECT public.get_mis_finished_goods_scope_analytics() a')->0->'a' a"
if q -f "$PRB" 2>/dev/null; then echo "FAIL: a rollback before the change was not refused" >&2; exit 1; fi
q -f "$PMIG"; PPOST="$(defs)"; test "$PPOST" != "$POST"
q -f "$HERE/fg-priority-acceptance.sql" 2>&1 | grep -E 'ok - |FAIL|ERROR|PASS' | sed 's/^psql:.*NOTICE:  //'
if q -f "$PMIG" 2>/dev/null; then echo "FAIL: a second apply was not refused" >&2; exit 1; fi
if q -f "$RB" 2>/dev/null; then echo "FAIL: the first rollback ran beneath the second change" >&2; exit 1; fi
test "$(defs)" = "$PPOST"; q -f "$PRB"; test "$(defs)" = "$POST"; q -f "$PMIG"; test "$(defs)" = "$PPOST"; q -f "$PRB"
echo FG_PRIORITY_ROLLBACK_AND_REAPPLY_PASS
# cost: 650 SKUs at three godowns; same database, before and after, alternating
q -c "SET session_replication_role=replica; INSERT INTO public.products(id,item,sub_group_id,status,uom_base,conversion_to_base,is_traded_product) SELECT i,'Synthetic Scale '||i,1,'Active','g',1,false FROM generate_series(5000,5649) i;
 INSERT INTO public.product_skus(id,product_id,pack_size,uom,is_active) SELECT i+10000,i,100,'g',true FROM generate_series(5000,5649) i;" \
 -c "INSERT INTO public.sku_stock_snapshot(sku_id,godown_id,qty_units,as_of_date,stock_value) SELECT i+10000,g.id,(i*g.id)%40,current_date-d,((i*g.id)%40)*9 FROM generate_series(5000,5649) i,public.godowns g,generate_series(0,60) d;
 INSERT INTO public.sku_forecast_monthly_base(month_start,sku_id,godown_id,y_hat) SELECT DISTINCT f.month_start,i+10000,g.id,i%25 FROM generate_series(5000,5649) i,public.godowns g,(SELECT month_start FROM public.sku_forecast_monthly_base LIMIT 1) f; ANALYZE"
time_fg() { PGOPTIONS="-c jit=off" psql -X -At -d $DB -c "SET request.jwt.claim.sub='00000000-0000-0000-0000-0000000000a5'" -c "DO \$\$ DECLARE t timestamptz; a numeric[]:='{}'; BEGIN PERFORM public.get_mis_finished_goods_scope_analytics(); FOR i IN 1..9 LOOP t:=clock_timestamp(); PERFORM public.get_mis_finished_goods_scope_analytics(); a:=a||(extract(epoch FROM clock_timestamp()-t)*1000)::numeric; END LOOP; PERFORM set_config('f.r',(SELECT round(percentile_cont(0.5) WITHIN GROUP (ORDER BY x)::numeric,1)::text FROM unnest(a) x),false); END \$\$" -c "SELECT current_setting('f.r')" | tail -1; }
A1="$(time_fg)"; q -f "$RB"; B1="$(time_fg)"; q -f "$MIG"; A2="$(time_fg)"; q -f "$RB"; B2="$(time_fg)"
echo "MANAGEMENT_INDICATORS_FG_COST median ms, before: $B1 / $B2, after: $A1 / $A2"
python3 -c "import sys; b,a=min($B1,$B2),min($A1,$A2); sys.exit(0 if a<=b*1.25+20 else 1)" || { echo "FAIL: the added Finished Goods cost is above the limit" >&2; exit 1; }
q -c "INSERT INTO public.fixture_mrp SELECT i+10000,50,50+(i%4)*10 FROM generate_series(5000,5649) i; ANALYZE"; q -f "$MIG"; C1="$(time_fg)"; q -f "$PMIG"; D1="$(time_fg)"; q -f "$PRB"; C2="$(time_fg)"; q -f "$PMIG"; D2="$(time_fg)"
echo "FG_PRIORITY_COST median ms, before: $C1 / $C2, after: $D1 / $D2"
python3 -c "import sys; b,a=min($C1,$C2),min($D1,$D2); sys.exit(0 if a<=b*1.25+20 else 1)" || { echo "FAIL: the added priority SKU cost is above the limit" >&2; exit 1; }
psql -X -q -d postgres -c "DROP DATABASE $DB"
echo MANAGEMENT_INDICATORS_COST_PASS
echo FG_PRIORITY_COST_PASS
