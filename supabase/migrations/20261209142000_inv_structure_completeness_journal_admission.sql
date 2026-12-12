-- Receipt 36. Structural completeness of extraction + evidence-specific stock admission for Journal ledger allocations.
-- NOT YET APPLIED when committed. Depends on 20261209140000_inv_stock_posting_admission.sql (already registered).
--
-- (A) Structural completeness, independent of business classification. The worker reports, per company/day, how many
--     stock-item-bearing elements were SUPPORTED (read), DUPLICATE (nested in a read entry; never read twice) and
--     UNSUPPORTED (inventory evidence the parser does not turn into a movement). Unsupported ones are stored with voucher
--     identity and XML ancestry and surface through the existing integrity-exception function (rules 7 and 8). Valid
--     lines of the same day are NOT withdrawn: the exception is scoped to the voucher/ancestry.
-- (B) Stock-only admission for plain Journal vouchers whose stock sits under a ledger entry (parse flag
--     LEDGER_ALLOCATION_STOCK). The line stays UNCLASSIFIED (no purchase/consumption claim, no demand sign), is admitted
--     to the BOOK-STOCK equation only (direction/sign agree, mapped item, resolved unit) and is labelled
--     STOCK_POSTED_JOURNAL_BOOK. A Journal OUT line is admitted only inside a voucher that also has an IN line (BOTH).
--     Lone Journal OUT lines remain CLASSIFICATION_REVIEW. Narration is not used.
-- Rollback: re-create the view from 20261209140000 (without the required_parse_flag predicate); delete the two
--     JOURNAL_LEDGER_STOCK_* policies; drop column required_parse_flag; re-create inv_integrity_exceptions from
--     20261208111917; drop function record_inv_movement_structure, tables inv_movement_structure_exception and
--     inv_movement_structure_day.

begin;

create table if not exists public.inv_movement_structure_day (
  company text not null,
  extract_date date not null,
  run_key text,
  parser_version text not null,
  inventory_bearing_vouchers integer not null default 0,
  supported_allocations integer not null default 0,
  duplicate_representations integer not null default 0,
  unsupported_allocations integer not null default 0,
  unsupported_vouchers integer not null default 0,
  recorded_at timestamptz not null default now(),
  primary key (company, extract_date)
);
create table if not exists public.inv_movement_structure_exception (
  id bigint generated always as identity primary key,
  company text not null,
  extract_date date not null,
  voucher_guid text not null,
  voucher_type text not null,
  voucher_number text,
  ancestry text not null,
  allocations integer not null check (allocations > 0),
  parser_version text not null,
  recorded_at timestamptz not null default now(),
  unique (company, extract_date, voucher_guid, ancestry)
);
alter table public.inv_movement_structure_day enable row level security;
alter table public.inv_movement_structure_exception enable row level security;
revoke all on public.inv_movement_structure_day, public.inv_movement_structure_exception from public, anon, authenticated;
grant select on public.inv_movement_structure_day, public.inv_movement_structure_exception to service_role;

create or replace function public.record_inv_movement_structure(
  p_company text, p_date date, p_run_key text, p_parser_version text, p_structure jsonb)
returns jsonb language plpgsql set search_path = pg_catalog, public as $$
declare n integer := 0;
begin
  if p_company is null or p_date is null or p_structure is null then
    raise exception 'company, date and structure are required';
  end if;
  insert into public.inv_movement_structure_day as d
    (company, extract_date, run_key, parser_version, inventory_bearing_vouchers, supported_allocations,
     duplicate_representations, unsupported_allocations, unsupported_vouchers, recorded_at)
  values (p_company, p_date, p_run_key, coalesce(p_parser_version,'unknown'),
          coalesce((p_structure->>'inventory_bearing_vouchers')::int,0), coalesce((p_structure->>'supported_allocations')::int,0),
          coalesce((p_structure->>'duplicate_representations')::int,0), coalesce((p_structure->>'unsupported_allocations')::int,0),
          coalesce((p_structure->>'unsupported_vouchers')::int,0), now())
  on conflict (company, extract_date) do update set
    run_key = excluded.run_key, parser_version = excluded.parser_version,
    inventory_bearing_vouchers = excluded.inventory_bearing_vouchers, supported_allocations = excluded.supported_allocations,
    duplicate_representations = excluded.duplicate_representations, unsupported_allocations = excluded.unsupported_allocations,
    unsupported_vouchers = excluded.unsupported_vouchers, recorded_at = now();
  -- the latest extraction of the day is authoritative: a later run that finds no unsupported structure clears it
  delete from public.inv_movement_structure_exception where company = p_company and extract_date = p_date;
  insert into public.inv_movement_structure_exception
    (company, extract_date, voucher_guid, voucher_type, voucher_number, ancestry, allocations, parser_version)
  select p_company, p_date, e->>'voucher_guid', coalesce(e->>'voucher_type',''), e->>'voucher_number', e->>'ancestry',
         greatest(coalesce((e->>'allocations')::int,1),1), coalesce(p_parser_version,'unknown')
  from jsonb_array_elements(coalesce(p_structure->'exceptions','[]'::jsonb)) e
  where coalesce(e->>'voucher_guid','') <> '' and coalesce(e->>'ancestry','') <> ''
  on conflict (company, extract_date, voucher_guid, ancestry) do nothing;
  get diagnostics n = row_count;
  return jsonb_build_object('company',p_company,'date',p_date,'exceptions',n);
end $$;
revoke all on function public.record_inv_movement_structure(text,date,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.record_inv_movement_structure(text,date,text,text,jsonb) to service_role;

create or replace function app_private.inv_integrity_exceptions()
returns table(rule text, severity text, detail jsonb)
language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  -- 1 unrecovered extraction failures: a FAILED receipt in the last 7 days with no later SUCCESS for the same company/day
  return query
    select 'UNRECOVERED_EXTRACTION_FAILURE', 'high',
           jsonb_build_object('company',r.company,'date',r.vreg_date,'failed_at',max(r.created_at),'attempts',count(*))
    from public.inv_movement_receipt r
    where r.outcome='FAILED' and r.created_at>now()-interval '7 days'
      and not exists (select 1 from public.inv_movement_receipt s where s.company=r.company and s.vreg_date=r.vreg_date
                      and s.outcome='SUCCESS' and s.created_at>r.created_at)
    group by r.company,r.vreg_date having max(r.created_at)<now()-interval '24 hours';
  -- 2 missing reporting coverage in any company, and lag in the company whose FY contains today
  return query
    select 'MISSING_REPORTING_COVERAGE', case when h.failed_days>0 or h.unavailable_days>0 then 'high' else 'medium' end,
           jsonb_build_object('company',h.company,'failed_days',h.failed_days,'unavailable_days',h.unavailable_days,
                              'complete_days',h.complete_days,'expected_days',h.expected_days,'days_behind',h.days_behind)
    from public.v_inv_movement_etl_health h
    where h.failed_days>0 or h.unavailable_days>0
       or (h.complete_days<h.expected_days and h.last_complete_day is distinct from least(h.fy_to,today-1))
       or (today between h.fy_from and h.fy_to and h.days_behind>2);
  -- 3 stale dispositions (fingerprint no longer matches its dependencies, the line is unchanged)
  return query
    select 'STALE_DEMAND_DISPOSITIONS', 'high', jsonb_build_object('rows',count(*),'sample',(array_agg(s.line_key order by s.line_key))[1:5])
    from public.inv_movement_demand_scope s
    join public.inv_movement_line l using(company,voucher_guid,line_key,voucher_date,line_hash)
    where s.master_hash <> public.inv_movement_scope_master_hash(l.tally_item_name,s.affected_items||s.evidence_item_ids,s.category_code,s.group_code)
    having count(*)>0;
  -- 4 overdue projection publication
  return query
    select 'OVERDUE_PROJECTION_PUBLICATION', 'high', jsonb_build_object('dirty_months',count(*),'oldest',min(d.marked_at))
    from app_private.inv_month_projection_dirty d having count(*)>0 and min(d.marked_at)<now()-interval '15 minutes';
  return query
    select 'OVERDUE_PROJECTION_PUBLICATION', 'high', jsonb_build_object('calendar_month',c.calendar_month,'rebuild_all',c.rebuild_all,'published_at',c.published_at)
    from app_private.inv_month_projection_control c
    where (c.rebuild_all or c.calendar_month is distinct from date_trunc('month',now() at time zone 'Asia/Kolkata')::date)
      and c.published_at<now()-interval '15 minutes';
  -- 5 failed projection refresh (latest cron run for the refresh job failed, or no run in 20 minutes)
  return query
    select 'PROJECTION_REFRESH_FAILED', 'high', jsonb_build_object('status',d.status,'started',d.start_time,'message',left(d.return_message,200))
    from (select d.* from cron.job j join cron.job_run_details d on d.jobid=j.jobid
          where j.jobname='inv_preview_material_month_refresh' order by d.start_time desc limit 1) d
    where d.status='failed' or d.start_time<now()-interval '20 minutes';
  -- 6 reporting freshness: any of the last 8 reporting days without a successful receipt for the active company
  return query
    select 'REPORTING_FRESHNESS_FAILURE', 'high', jsonb_build_object('missing_days',count(*),'dates',array_agg(e.reporting_date order by e.reporting_date))
    from (select today-o reporting_date from generate_series(1,8) o) e
    join public.inv_movement_company c on c.active and e.reporting_date between c.fy_from and c.fy_to
    where not exists (select 1 from public.v_inv_movement_receipted_day b where b.company=c.company and b.extract_date=e.reporting_date and b.last_attempt_status='SUCCESS')
    having count(*)>0;
  -- 7 unsupported inventory structure: a voucher names a stock item in a place the parser does not read
  return query
    select 'UNSUPPORTED_INVENTORY_STRUCTURE', 'high',
           jsonb_build_object('company',x.company,'date',x.extract_date,'vouchers',count(distinct x.voucher_guid),
                              'allocations',sum(x.allocations),'voucher_types',array_agg(distinct x.voucher_type),
                              'sample_ancestry',(array_agg(distinct x.ancestry))[1:3])
    from public.inv_movement_structure_exception x
    group by x.company,x.extract_date;
  -- 8 structure evidence missing: a recent successful v1.2+ extraction of an inventory-bearing day has no structure record
  return query
    select 'STRUCTURE_EVIDENCE_MISSING', 'medium',
           jsonb_build_object('company',r.company,'date',r.vreg_date,'parser_version',max(r.parser_version))
    from public.inv_movement_receipt r
    where r.action='upsert' and r.outcome='SUCCESS' and r.created_at>now()-interval '7 days'
      and r.parser_version>='inv-movement-v1.2' and coalesce(r.vouchers_with_inventory,0)>0
      and not exists (select 1 from public.inv_movement_structure_day d where d.company=r.company and d.extract_date=r.vreg_date)
    group by r.company,r.vreg_date;
end $$;

revoke all on function app_private.inv_integrity_exceptions() from public, anon, authenticated;
grant execute on function app_private.inv_integrity_exceptions() to service_role;

alter table public.inv_stock_posting_admission_policy add column if not exists required_parse_flag text;

insert into public.inv_stock_posting_admission_policy
  (policy_code, voucher_type, voucher_shape, direction, movement_class, item_subcategory_code, required_parse_flag, posted_status, note)
values
 ('JOURNAL_LEDGER_STOCK_IN',  'Journal', null,   'IN',  'unclassified', null, 'LEDGER_ALLOCATION_STOCK', 'STOCK_POSTED_JOURNAL_BOOK',
  'Recorded book-stock inward from a Journal ledger allocation. Not a purchase, receipt certification or demand signal.'),
 ('JOURNAL_LEDGER_STOCK_OUT', 'Journal', 'BOTH', 'OUT', 'unclassified', null, 'LEDGER_ALLOCATION_STOCK', 'STOCK_POSTED_JOURNAL_BOOK',
  'Outward line inside a Journal voucher that also carries an inward line for stock (net correction); book stock only.')
on conflict (policy_code) do nothing;

create or replace view public.v_inv_movement_stock_posting with (security_invoker=true) as
with adm as (
  select l.id, p.posted_status
  from public.inv_movement_line l
  left join public.v_inv_stock_item_with_class c on c.stock_item_id = l.inv_stock_item_id
  cross join lateral (
    select p.posted_status
    from public.inv_stock_posting_admission_policy p
    where p.active
      and p.voucher_type = l.voucher_type
      and p.movement_class = l.movement_class
      and p.direction = l.direction
      and (p.voucher_shape is null or p.voucher_shape = l.voucher_shape)
      and (p.item_subcategory_code is null or c.subcategory_code = p.item_subcategory_code)
      and (p.required_parse_flag is null or l.parse_flags @> array[p.required_parse_flag]::text[])
    order by p.policy_code
    limit 1
  ) p
  where l.norm_status = 'OK'
    and l.inv_stock_item_id is not null
    and l.qty_norm_signed is not null
    and ((l.direction = 'IN' and l.qty_norm_signed > 0) or (l.direction = 'OUT' and l.qty_norm_signed < 0))
)
select l.company,l.inv_stock_item_id,l.tally_item_name,l.godown,l.voucher_date,
       l.voucher_guid,l.line_key,l.uom_norm_id,
       case
         when w.voucher_guid is not null then w.physical_line_qty
         when r.return_status='VERIFIED_RETURN' then r.physical_return_qty
         when l.norm_status='OK' and l.in_stock_equation then l.qty_norm_signed
         when a.id is not null then l.qty_norm_signed
       end physical_qty,
       w.financial_purchase_qty,w.source_financial_amount,
       case
         when w.voucher_guid is not null then w.reconciliation_status
         when r.id is not null then r.return_status
         when l.in_stock_equation and l.norm_status<>'OK' then 'UOM_REVIEW'
         when a.id is not null then a.posted_status
         when l.classification_status='UNCLASSIFIED' then 'CLASSIFICATION_REVIEW'
         else 'CLASSIFIED'
       end stock_status,
       case when w.voucher_guid is not null then w.physical_line_qty is null
            when r.id is not null then r.return_status<>'VERIFIED_RETURN'
            when a.id is not null and not l.in_stock_equation then false
            else (l.in_stock_equation and l.norm_status<>'OK') or l.classification_status='UNCLASSIFIED'
       end physical_withheld
from public.inv_movement_line l
left join public.v_inv_warehouse_receipt_invoice_line_state w
  on (w.company,w.voucher_guid,w.line_key)=(l.company,l.voucher_guid,l.line_key)
left join public.v_inv_movement_return_projection r on r.id=l.id
left join adm a on a.id=l.id
union all
select g.company,g.inv_stock_item_id,i.name,null,g.correction_effective_date,
       null,'warehouse-correction:'||g.id,g.uom_id,g.physical_correction_qty,
       null,null,'DATED_CORRECTION',false
from public.v_inv_warehouse_receipt_invoice_group_state g
join public.inv_stock_item i on i.id=g.inv_stock_item_id
where g.reconciliation_status='DATED_CORRECTION';

revoke all on public.v_inv_movement_stock_posting from public,anon,authenticated;
grant select on public.v_inv_movement_stock_posting to service_role;

commit;
