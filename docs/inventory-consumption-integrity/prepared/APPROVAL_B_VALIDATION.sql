-- Approval B verification. Run only as whole transactions in a controlled database session.
-- The snapshots and explicit fixture expectations correspond to the December 6 checkpoint.

begin;
set local lock_timeout='2s';
create or replace view public.v_inv_consumption_month_v2 with (security_invoker=true) as
select item::bigint inv_stock_item_id,
       (date_trunc('month',(now() at time zone 'Asia/Kolkata')::date)-make_interval(months=>i))::date month_start,
       'rollback_fixture'::text expected_company,true is_elapsed,true extraction_complete,
       (case when item=1 then i else 0 end)::numeric consumed_qty,0::numeric wastage_qty,
       (case when item=1 then i else 0 end)::numeric replenishment_qty,
       0::numeric adjustment_positive_qty,0::numeric adjustment_negative_qty,
       (case when item=4 and i=1 then 1 else 0 end)::bigint unclassified_lines,
       0::bigint unnormalised_lines,0::bigint month_unmapped_relevant_lines,
       not(item=4 and i=1) month_valid,
       (case when item=4 and i=1 then 'CLASSIFICATION_INCOMPLETE' when item=1 then 'VALID' else 'VERIFIED_ZERO' end)::text month_status,
       0::bigint consumption_unnormalised_lines,0::bigint month_unmapped_non_demand_lines
from generate_series(1,4) item cross join generate_series(1,12) i
where item<>3 or i<=2;
do $$ begin
if not exists(select 1 from public.v_inv_consumption_rate_v2 where inv_stock_item_id=1
  and replenishment_avg_3m=2 and replenishment_avg_6m=3.5 and replenishment_avg_12m=6.5
  and rate_authoritative_6m and window_status_3m='VALID'
  and anchor_month=(date_trunc('month',(now() at time zone 'Asia/Kolkata')::date)-interval '1 month')::date) then
  raise exception 'Complete window calculations or elapsed-month anchor differ';
end if;
if not exists(select 1 from public.v_inv_consumption_rate_v2 where inv_stock_item_id=2
  and verified_zero_3m and verified_zero_6m and verified_zero_12m and window_status_6m='VERIFIED_ZERO') then
  raise exception 'Verified zero fixture failed';
end if;
if not exists(select 1 from public.v_inv_consumption_rate_v2 where inv_stock_item_id=3
  and window_status_3m='INCOMPLETE_HISTORICAL_WINDOW' and replenishment_avg_3m is null) then
  raise exception 'Incomplete history fixture failed';
end if;
if not exists(select 1 from public.v_inv_consumption_rate_v2 where inv_stock_item_id=4
  and window_status_12m='CLASSIFICATION_INCOMPLETE' and replenishment_avg_12m is null) then
  raise exception 'Classification fixture failed';
end if;
end $$;
rollback;

begin;
set local lock_timeout='2s';
do $check$
declare expected_date date := (now() at time zone 'Asia/Kolkata')::date-1;
begin
  if not exists (select 1 from v_inv_consumption_rate_v2 where data_fresh) then
    raise exception 'Fixture requires initially fresh reporting coverage';
  end if;
  update inv_movement_extract_batch
    set last_success_at=now(),last_attempt_status='FAILED'
    where extract_date=expected_date;
  update inv_movement_extract_batch
    set last_success_at=now()
    where extract_date=date '2025-04-01';
  if exists (select 1 from v_inv_consumption_rate_v2 where data_fresh) then
    raise exception 'A historical timestamp hid a failed current reporting date';
  end if;
  if exists (select 1 from v_inv_consumption_rate_v2 where replenishment_avg_3m is not null
      or replenishment_avg_6m is not null or replenishment_avg_12m is not null) then
    raise exception 'A stale reporting window published a rate';
  end if;
end
$check$;
rollback;

begin; set local lock_timeout='2s';
-- Candidate contracts for Approval C shadow runs. Existing readers are not reassigned.
create view public.v_inv_consumption_month_shadow with (security_invoker=true) as
select m.inv_stock_item_id,
       case i.category_code when 'RM' then 'rm' when 'PM' then 'plm'
            when 'IND' then case when i.group_code='fuel' then 'fuel' else 'consumable' end end as source_kind,
       m.month_start as month_start_date,to_char(m.month_start,'YYYY-MM') as month_label,
       case when m.month_valid then case when i.category_code in ('RM','PM') then m.consumed_qty else 0 end end as rm_pm_issue_qty,
       case when m.month_valid then case when i.category_code='IND' then m.consumed_qty else 0 end end as consumable_out_qty,
       case when m.month_valid then m.consumed_qty end as total_consumed_qty,
       m.month_status, m.month_valid
from public.v_inv_consumption_month_v2 m
join public.v_inv_stock_item_with_class i on i.stock_item_id=m.inv_stock_item_id
where i.category_code in ('RM','PM','IND');

-- Candidate MOS awaiting independent validation of snapshot units in the consumer's stock scope.
create view public.v_inv_consumption_mos_shadow with (security_invoker=true) as
select r.inv_stock_item_id stock_item_id,s.qty_value stock_qty,
       r.replenishment_avg_3m avg_monthly_3m,r.replenishment_avg_6m avg_monthly_6m,
       r.replenishment_avg_12m avg_monthly_12m,
       case when r.rate_authoritative_6m and r.replenishment_avg_6m>0
            then s.qty_value / r.replenishment_avg_6m end candidate_mos_months,
       s.inv_stock_item_id is null missing_stock_record,r.window_status_6m consumption_status,
       r.rate_authoritative_6m,r.verified_zero_6m,r.data_fresh
from public.v_inv_consumption_rate_v2 r
join public.inv_stock_item i on i.id=r.inv_stock_item_id and i.active
left join public.v_stock_current_by_item s on s.inv_stock_item_id=r.inv_stock_item_id;
revoke all on public.v_inv_consumption_month_shadow,public.v_inv_consumption_mos_shadow from public,anon,authenticated;
grant select on public.v_inv_consumption_month_shadow,public.v_inv_consumption_mos_shadow to service_role;

do $$ begin
if exists (select 1 from v_inv_consumption_month_shadow where not month_valid and total_consumed_qty is not null) then raise exception 'Withheld monthly quantity escaped shadow adapter'; end if;
if exists (select 1 from v_inv_consumption_mos_shadow where candidate_mos_months is not null and not rate_authoritative_6m) then raise exception 'Unqualified MOS escaped shadow adapter'; end if;
if exists (select 1 from v_inv_consumption_mos_shadow group by stock_item_id having count(*)<>1) then raise exception 'Duplicate shadow MOS item'; end if;
if (select count(*) from v_inv_consumption_mos_shadow)<>(
  select count(*) from public.v_inv_consumption_rate_v2 r
  join public.inv_stock_item i on i.id=r.inv_stock_item_id and i.active
) then raise exception 'Shadow MOS eligibility differs from the active rate population'; end if;
end $$;
rollback;


begin;
insert into public.inv_movement_company(company,fy_from,fy_to)
values ('inventory-test-A','2000-04-01','2001-03-31'),('inventory-test-B','2000-04-01','2001-03-31');
do $test$
declare d date:=date '2000-07-01'; result jsonb; base_line jsonb; sample_stats jsonb;
begin
  base_line:='{"voucher_guid":"change-test-guid","line_key":"1","voucher_type":"RM - Issue","voucher_number":"test","entry_mode":"Stock Journal","voucher_shape":"OUT_ONLY","tally_item_name":"Fire Wood","direction":"OUT","qty_orig":5,"uom_orig":"Kg.","line_hash":"first-hash"}';
  sample_stats:=jsonb_build_object('lines',1,'parser_version','rollback-fixture','source_size_bytes',1,'source_hash',repeat('a',64),'vouchers_seen',1,'vouchers_with_inventory',1);
  if not exists(select 1 from public.inv_movement_missing_days('inventory-test-A') where missing_day=d) then raise exception 'Missing day not detectable'; end if;
  perform public.ingest_inv_movement_day('inventory-test-A',d,'fixture',sample_stats,jsonb_build_array(base_line||jsonb_build_object('voucher_date',d)));
  perform public.ingest_inv_movement_day('inventory-test-B',d,'fixture',sample_stats,jsonb_build_array(base_line||jsonb_build_object('voucher_date',d)));
  if exists(select 1 from public.inv_movement_missing_days('inventory-test-A') where missing_day=d) then raise exception 'Successfully recovered day still missing'; end if;
  perform public.ingest_inv_movement_day('inventory-test-A',d,'fixture-redo',sample_stats||jsonb_build_object('source_hash',repeat('b',64)),jsonb_build_array(base_line||jsonb_build_object('voucher_date',d,'qty_orig',7,'line_hash','amended-hash')));
  if (select qty_orig from public.inv_movement_line where company='inventory-test-A' and voucher_guid='change-test-guid')<>7 then raise exception 'Amendment did not replace the voucher'; end if;
  result:=public.ingest_inv_movement_day('inventory-test-A',d+1,'fixture-moved',sample_stats,jsonb_build_array(base_line||jsonb_build_object('voucher_date',d+1,'qty_orig',7,'line_hash','moved-hash')));
  if (result->>'moved_vouchers')::int<>1 then raise exception 'Moved voucher did not clear original day'; end if;
  if (select count(*) from public.inv_movement_line where company='inventory-test-B' and voucher_date=d and voucher_guid='change-test-guid')<>1 then raise exception 'Cross-company contamination'; end if;
  if exists (select 1 from public.inv_movement_line where company='inventory-test-A' and voucher_date=d and voucher_guid='change-test-guid') then raise exception 'Old day retained moved voucher'; end if;
  begin
    perform public.ingest_inv_movement_day('inventory-test-A',d+1,'fixture-unconfirmed',sample_stats||'{"lines":0,"vouchers_seen":0,"vouchers_with_inventory":0}'::jsonb,'[]',false);
    raise exception 'Unconfirmed empty replacement was accepted';
  exception when raise_exception then
    if SQLERRM not like 'EMPTY_REPLACE_REFUSED:%' then raise; end if;
  end;
  perform public.ingest_inv_movement_day('inventory-test-A',d+1,'fixture-deleted',sample_stats||'{"lines":0,"vouchers_seen":0,"vouchers_with_inventory":0}'::jsonb,'[]',true);
  if exists (select 1 from public.inv_movement_line where company='inventory-test-A' and voucher_guid='change-test-guid') then raise exception 'Deleted voucher retained'; end if;
end
$test$;
rollback;
