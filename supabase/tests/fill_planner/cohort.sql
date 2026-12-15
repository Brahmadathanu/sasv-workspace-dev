create temp table timings(pid bigint,bulk numeric,ms numeric,result jsonb);
do $$
declare t timestamptz; d record; a jsonb;
begin
for d in select pid,sum(eff*pack_size*conversion_to_base)*factor bulk from facts_fixture
cross join unnest(array[.05,.25,1,2,4,10]) factor group by pid,factor having sum(eff*pack_size*conversion_to_base)>0 order by 1,2 loop
 t:=clock_timestamp();
 a:=public.calc_fill_plan(d.pid,d.bulk,'[]'::jsonb,'[]'::jsonb);
 insert into timings values(d.pid,d.bulk,1000*extract(epoch from clock_timestamp()-t),a);
 if (a->>'used_bulk')::numeric+(a->>'residual_bulk')::numeric<>d.bulk or (a->>'residual_bulk')::numeric<0
 or (select sum((x->>'pack')::numeric*(x->>'total_units')::numeric) from jsonb_array_elements(a->'rows') x)<>(a->>'used_bulk')::numeric
 or exists(select from jsonb_to_recordset(a->'rows') r("auto" numeric,stock numeric,demand numeric,cap_mos numeric,pack numeric,"limit" numeric)
 where "auto"<0 or "auto"<>trunc("auto") or ("auto">0 and (demand<=0 or stock+"auto">demand*cap_mos))
 or ("auto"<"limit" and pack<=(a->>'residual_bulk')::numeric)) then raise exception 'Invariant failed %',d; end if;
end loop;
end$$;
select count(distinct pid),count(*) scenarios,percentile_cont(array[.5,.95,1]) within group(order by ms) milliseconds,
count(*) filter(where (result->>'residual_bulk')::numeric>bulk*.01) residual_over_1pct from timings;
select count(*) filter(where stock<=0 and demand>0) stockouts,count(*) filter(where stock<=0 and demand>0 and "auto"=0) missed,
 count(*) filter(where "auto">0 and post_mos>12) above_year,percentile_cont(array[.5,.95]) within group(order by post_mos) filter(where "auto">0) months
 from timings cross join lateral jsonb_to_recordset(result->'rows') r(stock numeric,demand numeric,"auto" numeric,post_mos numeric);
