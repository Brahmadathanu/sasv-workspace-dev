insert into public.products(id,item) values (1,'Current name'), (2,'Other product'),
  (3,'Renamed product'), (4,'Reused alias');
insert into public.product_master_audit(product_id,old_snapshot,new_snapshot)
values (3,'{"item":"Prior name"}','{"item":"Renamed product"}'),
       (1,'{"item":"Reused alias"}','{"item":"Current name"}');
insert into public.batch_plan_headers(id,window_from,window_to)
select n, month_start, (month_start + interval '1 month - 1 day')::date
from generate_series(1,43) n
cross join lateral (select case when n=12 then date '2030-01-01'
  when n in (40,41) then date '2034-01-01' when n>=42 then date '2034-02-01'
  when n>=20 then date '2032-01-01' else (date '2030-01-01' + make_interval(months=>n-1))::date end month_start) d;
insert into public.batch_plan_lines(id,header_id,product_id,month_start)
select id,id,case when id=8 then 3 else 1 end,window_from from public.batch_plan_headers;
insert into public.bmr_details(id,item,bn,batch_size,uom,created_at,product_id)
select n, case when n=8 then 'Renamed product' when n=31 then 'Other product' else 'Current name' end,
       'W'||n, case when n=11 then 12 else 10 end, 'Kg',
       case when n>=20 then timestamp '2032-01-02' else timestamp '2029-12-31' end,
       case when n=8 then 3 when n=31 then 2 else 1 end
from generate_series(1,43) n;
-- Old catalog permits loading historical rows as previously installed.
insert into public.batch_plan_batches(id,header_id,line_id,product_id,month_start,batch_size,bmr_id,bmr_linked_at)
select h.id,h.id,h.id,l.product_id,h.window_from,10,
  case when h.id not in (10,13) and h.id<20 then h.id end,
  case when h.id not in (4,10,13) and h.id<20 then timestamptz '2030-01-01 20:00:00+00' end
from public.batch_plan_headers h join public.batch_plan_lines l on l.id=h.id
where h.id not in (25,33,34);

insert into public.bmr_details(id,item,bn,batch_size,uom,created_at,product_id,lifecycle_status) values
  (50,'Old snapshot name','W7',9,'Kg','2029-01-01',1,'SUPERSEDED'),
  (51,'Other product','W5',10,'Kg','2029-01-01',2,'ACTIVE'),
  (52,'Current name','OldW14',10,'Kg','2029-01-01',1,'SUPERSEDED'),
  (53,'Current name','Nonactive',10,'Kg','2029-01-01',1,'CANCELLED');

insert into public.bmr_administrative_corrections
  (operation_type,product_id,old_bmr_id,new_bmr_id,old_bn,new_bn)
values ('CORRECT_BMR_NUMBER',1,9,9,'OldW9','W9');
-- The remap concerned a distinct batch number. Old work belongs to the superseded BMR.
insert into public.bmr_administrative_corrections
  (operation_type,product_id,old_bmr_id,new_bmr_id,old_bn,new_bn)
values ('REMAP_BMR',1,52,14,'OldW14','W14');

insert into public.daily_work_log(id,item,batch_number,batch_size,batch_uom,status,activity,started_on,completed_on) values
  (1,'Current name','W1',10,'Kg','Doing','Pack','2030-01-07',null),
  (2,'Current name','W1',10,'Kg','Done','Dispense','2030-01-03','2030-01-03'),
  (3,'Current name','W1',10,'Kg','Doing','Process','2030-01-06',null),
  (4,'Current name','W2',10,'Kg','Done','Dispense','2030-01-01','2030-01-01'),
  (5,'Current name','W3',10,'Kg','Doing','Process','2030-01-02',null),
  (6,'Other product','W5',10,'Kg','Doing','Pack','2030-01-01',null),
  (7,'Current name','W6',10,'Kg','Doing','Pack',null,null),
  (8,'Current name','W7',10,'Kg','Done','Dispense','2030-01-01','2030-01-01'),
  (10,'Prior name','W8',10,'Kg','Done','Dispense','2030-01-03','2030-01-03'),
  (11,'Current name','OldW9',10,'Kg','Done','Dispense','2030-01-01','2030-01-01'),
  (12,'Current name','OldW14',10,'Kg','Done','Dispense','2030-01-01','2030-01-01'),
  (13,'Reused alias','W15',10,'Kg','Done','Dispense','2030-01-01','2030-01-01'),
  (14,'Current name','W16',10,'Kg','Done','Dispense','2030-01-02','2030-01-01');
