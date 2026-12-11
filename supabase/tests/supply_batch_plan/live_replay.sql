-- Isolated replay of the read-only 11 December snapshot.
\set ON_ERROR_STOP on
create temporary table live_plan (
  header_id bigint, header_status text, batch_id bigint, product_id bigint, product_name text,
  bmr_id integer, bmr_item text, batch_number text, bmr_created_at timestamp, bmr_lifecycle text,
  bmr_linked_at timestamptz, planned_size numeric, uom text, legacy_wip_rows integer
);
\copy live_plan from 'docs/supply-batch-plan/live-plan-snapshot.csv' with (format csv, header)
insert into public.products(id,item) select distinct product_id,product_name from live_plan;
insert into public.bmr_details(id,item,bn,batch_size,uom,created_at,product_id,lifecycle_status)
select bmr_id,bmr_item,batch_number,planned_size,uom,bmr_created_at,product_id,bmr_lifecycle from live_plan;
insert into public.products(id,item)
select 10000+n, 'Unrelated '||n from generate_series(1,1207) n;
insert into public.bmr_details(id,item,bn,batch_size,uom,created_at,product_id)
select 10000+n, 'Unrelated '||(1+n%1207), 'B'||n, 10, 'Kg', timestamp '2026-01-01', 10001+n%1207
from generate_series(1,2127) n;
insert into public.batch_plan_headers(id,window_from,window_to)
values (33,'2026-11-01','2026-11-30'),(34,'2026-12-01','2026-12-31');
insert into public.batch_plan_lines(id,header_id,product_id,month_start)
select batch_id,l.header_id,l.product_id,h.window_from from live_plan l
join public.batch_plan_headers h on h.id=l.header_id;
insert into public.batch_plan_batches(id,header_id,line_id,product_id,month_start,batch_size,bmr_id,bmr_linked_at)
select l.batch_id,l.header_id,l.batch_id,l.product_id,h.window_from,l.planned_size,l.bmr_id,l.bmr_linked_at
from live_plan l join public.batch_plan_headers h on h.id=l.header_id;
update public.batch_plan_headers set status='applied' where id in (33,34);

create temporary table live_log (
  batch_id bigint, work_log_id integer, item text, batch_number text, status text, activity text,
  started_on date, log_date date, completed_on date, batch_size numeric, batch_uom text
);
\copy live_log from 'docs/supply-batch-plan/live-work-log-evidence.csv' with (format csv, header)
insert into public.daily_work_log(id,item,batch_number,status,activity,started_on,log_date,completed_on,batch_size,batch_uom)
select distinct work_log_id,item,batch_number,status,activity,started_on,log_date,completed_on,batch_size,batch_uom
from live_log;

-- Preserve live source cardinality while using synthetic unrelated rows.
insert into public.daily_work_log(id,item,batch_number,status,activity,started_on)
select 30000+n, 'Unrelated '||(n%513), lpad(n::text,5,'0'),
  case when n%277=0 then 'Doing' when n%197=0 then 'In Storage' else 'Done' end,
  'Mix', date '2026-01-01' + n%300
from generate_series(1,22613) n;
analyze public.daily_work_log;
analyze public.batch_plan_batches;
analyze public.bmr_details;
analyze public.products;

create temporary table legacy_wips as select batch_id, bool_or(is_wip) as is_wip
from public.v_batch_plan_batches_status group by batch_id;
explain (analyze,buffers,timing off) select count(*) filter(where is_wip)
from public.v_batch_plan_batches_status where header_id in (33,34);

\ir ../../migrations/20261211152000_supply_batch_plan_wip_chronology.sql
analyze public.daily_work_log;

explain (analyze,buffers,timing off) select chronology_status,count(*)
from public.v_batch_plan_batches_status where header_id in (33,34) group by chronology_status;

select v.header_id,h.status,v.chronology_status,count(*) batches,count(*) filter(where v.is_wip) wip
from public.v_batch_plan_batches_status v join public.batch_plan_headers h on h.id=v.header_id
group by 1,2,3 order by 1,3;

create temporary table expected_classification as
select header_id,batch_id,chronology_status,chronology_conflict,chronology_review_required,
       is_wip,commenced_on,commencement_log_id,commencement_activity,commencement_evidence_quality
from public.v_batch_plan_batches_status with no data;
\copy expected_classification from 'docs/supply-batch-plan/replayed-classification.csv' with (format csv, header)

do $$
begin
  if (select count(*) from public.v_batch_plan_batches_status where header_id=33) <> 81
     or (select count(*) from public.v_batch_plan_batches_status where header_id=34) <> 98
     or exists (select 1 from live_plan l join legacy_wips w using (batch_id)
                where w.is_wip is distinct from (l.legacy_wip_rows > 0))
     or exists (select 1 from public.batch_plan_headers where id in (33,34) and status <> 'applied')
     or (select count(*) from public.v_batch_plan_batches_status
         where header_id=33 and is_wip and chronology_status='VALID') <> 23
     or exists (select 1 from public.v_batch_plan_batches_status where header_id=33 and chronology_conflict)
     or (select count(*) from public.v_batch_plan_batches_status where header_id=34 and chronology_conflict) <> 5
     or (select count(*) from public.v_batch_plan_batches_status
         where header_id=34 and chronology_status='REVIEW_SAME_DAY') <> 1
     or exists (
       select 1 from expected_classification e
       full join public.v_batch_plan_batches_status v using (header_id,batch_id)
       where (e.chronology_status,e.chronology_conflict,e.chronology_review_required,
              e.is_wip,e.commenced_on,e.commencement_log_id,e.commencement_activity,e.commencement_evidence_quality)
          is distinct from
             (v.chronology_status,v.chronology_conflict,v.chronology_review_required,
              v.is_wip,v.commenced_on,v.commencement_log_id,v.commencement_activity,v.commencement_evidence_quality)
     )
  then raise exception 'Live replay classification or applied state differs'; end if;
end;
$$;
