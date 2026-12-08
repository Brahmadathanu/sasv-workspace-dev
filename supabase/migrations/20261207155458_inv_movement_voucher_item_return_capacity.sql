-- A return can name an issue voucher without naming a precise issue line.
create table public.inv_movement_issue_return_voucher_link (
    company text not null, return_guid text not null, return_line_key text not null,
    return_date date not null, return_hash text not null,
    issue_guid text not null, issue_date date not null check(issue_date<=return_date),
    inv_stock_item_id bigint not null, uom_norm_id bigint not null,
    issue_set_hash text not null, evidence text not null check(length(btrim(evidence))>0),
    primary key(company,return_guid,return_line_key)
);
alter table public.inv_movement_issue_return_voucher_link enable row level security;
revoke all on public.inv_movement_issue_return_voucher_link from public,anon,authenticated;
grant select,insert,update on public.inv_movement_issue_return_voucher_link to service_role;

create function public.inv_movement_issue_voucher_capacity(text,text,date,bigint,bigint)
returns table(issue_set_hash text, quantity numeric, eligible_lines bigint)
language sql stable set search_path=pg_catalog,public as $$
    select encode(sha256(convert_to(jsonb_agg(
               jsonb_build_array(l.line_key,l.line_hash,l.voucher_date,l.uom_norm_id,l.direction,
                   l.norm_status,l.consumption_sign,l.replenishment_sign,l.qty_norm_signed)
               order by l.line_key)::text,'UTF8')),'hex'),
           coalesce(sum(-l.qty_norm_signed) filter(where eligible),0),
           count(*) filter(where eligible)
    from public.inv_movement_line l
    cross join lateral (select l.norm_status='OK' and l.direction='OUT'
        and l.qty_norm_signed<0 and l.consumption_sign=1 and l.replenishment_sign=1
        and l.uom_norm_id=$5 as eligible) e
    where l.company=$1 and l.voucher_guid=$2 and l.voucher_date=$3 and l.inv_stock_item_id=$4;
$$;
revoke all on function public.inv_movement_issue_voucher_capacity(text,text,date,bigint,bigint) from public,anon,authenticated;
grant execute on function public.inv_movement_issue_voucher_capacity(text,text,date,bigint,bigint) to service_role;

create or replace view public.v_inv_movement_issue_return_state with (security_invoker=true) as
with line_state as (
 WITH reviewed AS (
         SELECT a.company,
            a.return_guid,
            a.return_line_key,
            a.issue_guid,
            a.issue_line_key,
            r.id AS return_id,
            r.inv_stock_item_id,
            r.uom_norm_id,
            r.qty_norm_signed AS return_qty,
            i.qty_norm_signed AS issue_signed_qty,
            COALESCE(r.id IS NOT NULL AND i.id IS NOT NULL AND r.inv_stock_item_id = i.inv_stock_item_id AND r.uom_norm_id = i.uom_norm_id AND r.norm_status = 'OK'::text AND i.norm_status = 'OK'::text AND r.direction = 'IN'::text AND i.direction = 'OUT'::text AND r.qty_norm_signed > 0::numeric AND i.qty_norm_signed < 0::numeric AND i.consumption_sign = 1 AND i.replenishment_sign = 1 AND (r.movement_class = 'issue_return'::text OR r.classification_status = 'UNCLASSIFIED'::text AND r.voucher_shape = 'IN_ONLY'::text AND (r.voucher_type = ANY (ARRAY['Stock Journal : RMS'::text, 'Production Return'::text, 'Material In'::text]))), false) AS source_valid
           FROM inv_movement_issue_return_link a
             LEFT JOIN inv_movement_line r ON r.company = a.company AND r.voucher_guid = a.return_guid AND r.line_key = a.return_line_key AND r.voucher_date = a.return_date AND r.line_hash = a.return_hash
             LEFT JOIN inv_movement_line i ON i.company = a.company AND i.voucher_guid = a.issue_guid AND i.line_key = a.issue_line_key AND i.voucher_date = a.issue_date AND i.line_hash = a.issue_hash
        ), capped AS (
         SELECT r.company,
            r.return_guid,
            r.return_line_key,
            r.issue_guid,
            r.issue_line_key,
            r.return_id,
            r.inv_stock_item_id,
            r.uom_norm_id,
            r.return_qty,
            r.issue_signed_qty,
            r.source_valid,
            sum(r.return_qty) FILTER (WHERE r.source_valid) OVER (PARTITION BY r.company, r.issue_guid, r.issue_line_key) AS total_reviewed
           FROM reviewed r
        )
 SELECT company,
    return_guid,
    return_line_key,
    issue_guid,
    issue_line_key,
    return_id,
    inv_stock_item_id,
    uom_norm_id,
    return_qty,
    - issue_signed_qty AS issue_qty,
    total_reviewed,
        CASE
            WHEN NOT source_valid THEN 'SOURCE_REVIEW'::text
            WHEN total_reviewed > (- issue_signed_qty) THEN 'OVER_ISSUE_QUANTITY'::text
            ELSE 'VERIFIED_RETURN'::text
        END AS return_status
   FROM capped
), voucher_state as (
    select a.company,a.return_guid,a.return_line_key,a.issue_guid,null::text issue_line_key,
        r.id return_id,a.inv_stock_item_id,a.uom_norm_id,r.qty_norm_signed return_qty,
        cap.quantity issue_qty,null::numeric total_reviewed,a.issue_date,
        case when r.id is null or cap.issue_set_hash is distinct from a.issue_set_hash
                    or cap.eligible_lines=0 then 'SOURCE_REVIEW' else 'VERIFIED_RETURN' end return_status
    from public.inv_movement_issue_return_voucher_link a
    left join public.inv_movement_line r
      on (r.company,r.voucher_guid,r.line_key,r.voucher_date,r.line_hash)
       = (a.company,a.return_guid,a.return_line_key,a.return_date,a.return_hash)
     and r.inv_stock_item_id=a.inv_stock_item_id and r.uom_norm_id=a.uom_norm_id
     and r.norm_status='OK' and r.direction='IN' and r.qty_norm_signed>0
     and (r.movement_class='issue_return' or (r.classification_status='UNCLASSIFIED'
          and r.voucher_shape='IN_ONLY' and r.voucher_type in ('Stock Journal : RMS','Production Return','Material In')))
    cross join lateral public.inv_movement_issue_voucher_capacity(
        a.company,a.issue_guid,a.issue_date,a.inv_stock_item_id,a.uom_norm_id) cap
), cohorts as (
    select distinct company,issue_guid,issue_date,inv_stock_item_id,uom_norm_id,issue_qty
    from voucher_state where return_status='VERIFIED_RETURN'
), combined as (
    select l.*, a.issue_date
    from line_state l join public.inv_movement_issue_return_link a
        using(company,return_guid,return_line_key)
    union all
    select company,return_guid,return_line_key,issue_guid,issue_line_key,return_id,
        inv_stock_item_id,uom_norm_id,return_qty,issue_qty,total_reviewed,return_status,issue_date
    from voucher_state
), duplicates as (
    select company,return_guid,return_line_key
    from combined group by 1,2,3 having count(*)>1
), claims as (
    select c.company,c.issue_guid,c.issue_date,c.inv_stock_item_id,c.uom_norm_id,
           sum(c.return_qty) as claimed
    from combined c
    where c.return_status in ('VERIFIED_RETURN','OVER_ISSUE_QUANTITY')
    group by 1,2,3,4,5
)
select distinct on(c.company,c.return_guid,c.return_line_key)
       c.company,c.return_guid,c.return_line_key,c.issue_guid,c.issue_line_key,c.return_id,
       c.inv_stock_item_id,c.uom_norm_id,c.return_qty,c.issue_qty,
       case when c.issue_line_key is null then k.claimed else c.total_reviewed end total_reviewed,
       case when d.company is not null then 'DUPLICATE_RETURN_CLAIM'
            when c.return_status='VERIFIED_RETURN' and k.claimed>h.issue_qty then 'OVER_ISSUE_QUANTITY'
            else c.return_status end return_status
from combined c
left join duplicates d using(company,return_guid,return_line_key)
left join cohorts h using(company,issue_guid,issue_date,inv_stock_item_id,uom_norm_id)
left join claims k using(company,issue_guid,issue_date,inv_stock_item_id,uom_norm_id)
order by c.company,c.return_guid,c.return_line_key,c.issue_line_key nulls last;

with issue as (
    select l.company,l.voucher_guid,l.voucher_date,l.inv_stock_item_id,l.uom_norm_id
    from public.inv_movement_line l
    where l.company='SASV 2024-2025' and l.voucher_type='RM - Issue' and l.voucher_number='229'
      and l.voucher_date=date '2024-05-11' and l.tally_item_name='Thalakam Sudhi'
      and l.qty_norm_signed=-0.750 and l.norm_status='OK' and l.direction='OUT'
      and l.consumption_sign=1 and l.replenishment_sign=1
    group by 1,2,3,4,5 having count(*)=2
), returned as (
    select r.* from public.inv_movement_line r
    where r.company='SASV 2024-2025' and r.voucher_type='Stock Journal : RMS' and r.voucher_number='129'
      and r.voucher_date=date '2024-07-17' and r.tally_item_name='Thalakam Sudhi'
      and r.narration='Stock return from the issue dated 11 may2024(voucher no :229)'
      and r.qty_norm_signed=0.750 and r.movement_class='issue_return' and r.norm_status='OK'
)
insert into public.inv_movement_issue_return_voucher_link
select r.company,r.voucher_guid,r.line_key,r.voucher_date,r.line_hash,
       i.voucher_guid,i.voucher_date,i.inv_stock_item_id,i.uom_norm_id,cap.issue_set_hash,
       'RMS 129 references the date and number of RM issue 229. Both indistinguishable 0.750 Kg Thalakam Sudhi lines belong to that voucher.'
from issue i join returned r using(company,inv_stock_item_id,uom_norm_id)
cross join lateral public.inv_movement_issue_voucher_capacity(
    i.company,i.voucher_guid,i.voucher_date,i.inv_stock_item_id,i.uom_norm_id) cap
where cap.eligible_lines=2 and cap.quantity=1.500
  and (select count(*) from issue)=1 and (select count(*) from returned)=1
  and not exists (select 1 from public.inv_movement_issue_return_link a
                  where (a.company,a.return_guid,a.return_line_key)=(r.company,r.voucher_guid,r.line_key));
