select count(distinct pid) products,count(*) skus,count(distinct pid) filter(where n=1) single_sku from
(select pid,count(*) over(partition by pid) n from fixtures) f;
do $$declare d record;a jsonb;begin
 for d in select distinct pid from fixtures loop
  a:=public.calc_fill_plan(d.pid,100,'[]'::jsonb,'[]'::jsonb);
  if (a->>'used_bulk')::numeric+(a->>'residual_bulk')::numeric<>100 or jsonb_array_length(a->'rows')<>(select 2*count(*) from fixtures where pid=d.pid)
  then raise exception 'fixed bulk %',d;end if;
 end loop;
end$$;
