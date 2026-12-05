-- PREPARED (NOT APPLIED) — Package C2: canonical inventory movement contract (RM / PM / IND).
-- Gate 1 (consequential schema). Purely ADDITIVE: no existing table/view/function is altered.
-- Apply as a single migration after approval; rollback = PREPARED_C2_rollback.sql.
-- Intentionally kept under docs/…/prepared so it cannot be auto-applied by a supabase/migrations sweep.

begin;

-- ───────────────────────── 1. Tally UOM text -> governed inv_uom ─────────────────────────
create table if not exists public.inv_tally_uom_alias (
  tally_uom   text primary key,
  inv_uom_id  bigint references public.inv_uom(id),
  note        text
);
insert into public.inv_tally_uom_alias(tally_uom, inv_uom_id, note)
select v.t, u.id, v.n
from (values ('Kg.','Kg','verified'),('Kg','Kg','verified'),('Gm.','g','verified'),('Gm','g','verified'),
             ('Ltr','L','verified'),('Ltr.','L','verified'),('Nos','Nos','verified'),('Nos.','Nos','verified'),
             ('Pkt','Pkt','verified'),('Pkt.','Pkt','verified'),
             ('Btl',null,'UNMAPPED: no governed UOM'),('Pcs',null,'UNMAPPED: no governed UOM'),
             ('Tin',null,'UNMAPPED: no governed UOM')) as v(t,c,n)
left join public.inv_uom u on u.code = v.c
on conflict (tally_uom) do nothing;

-- ───────────────────────── 2. Classification rules (server authoritative) ─────────────────────────
create table if not exists public.inv_movement_class_rule (
  id                 bigserial primary key,
  rule_priority      int  not null default 100,
  voucher_type_like  text not null,                 -- ILIKE pattern
  entry_mode_like    text,
  direction          text check (direction in ('IN','OUT')),
  item_category_code text,                          -- RM / PM / IND (null = any)
  item_group_code    text,
  narration_regex    text,                          -- POSIX regex, case-insensitive
  cross_godown       boolean,                       -- true: dest godown differs; false: same/none; null: ignore
  movement_class     text not null,
  consumption_sign   smallint not null check (consumption_sign in (-1,0,1)),
  in_stock_equation  boolean not null,
  active             boolean not null default true,
  note               text,
  created_at         timestamptz not null default now()
);

insert into public.inv_movement_class_rule
 (rule_priority, voucher_type_like, entry_mode_like, direction, narration_regex, movement_class, consumption_sign, in_stock_equation, note)
select * from (values
 (10,'RM - Issue','%Manufacturing%','OUT',null,'consumption_production',1,true,'RM issued to a batch'),
 (11,'RM - Issue','%Manufacturing%','IN',null,'production_stub',0,false,'Parent/product stub line of the manufacturing journal, not an RM receipt'),
 (12,'RM - Issue',null,'OUT',null,'consumption_nonproduction',1,true,'RM issued via stock journal'),
 (13,'RM - Issue',null,'IN',null,'issue_return',-1,true,'Return of issued RM to store'),
 (20,'PM - Issue','%Manufacturing%','OUT',null,'consumption_production',1,true,'PM issued to a batch'),
 (21,'PM - Issue','%Manufacturing%','IN',null,'production_stub',0,false,'Parent/product stub line'),
 (22,'PM - Issue',null,'OUT',null,'consumption_nonproduction',1,true,'PM issued via stock journal'),
 (23,'PM - Issue',null,'IN',null,'issue_return',-1,true,'Return of issued PM to store'),
 (30,'Firewood - Issue',null,'OUT',null,'consumption_fuel',1,true,'Fuel (Fire Wood/Varali…) issued to boiler/drier/siddha'),
 (31,'Firewood - Issue',null,'IN',null,'issue_return',-1,true,'Return of issued fuel'),
 (40,'Stock Journal : RMS',null,'IN','(excess|surplus|found)','adjustment_positive',0,true,'Positive stock adjustment — NOT consumption'),
 (41,'Stock Journal : RMS',null,'OUT','(short|loss|deficit|damag|write ?off)','adjustment_negative',0,true,'Negative stock adjustment — NOT consumption'),
 (50,'Wastage',null,'OUT',null,'wastage',0,true,'Recorded wastage (review whether to count as consumption)'),
 (51,'Wastage',null,'IN',null,'wastage_recovery',0,true,null),
 (60,'Credit Purchase',null,'IN',null,'purchase',0,true,null),
 (61,'Credit Purchase',null,'OUT',null,'purchase_return',0,true,null),
 (62,'Purchase',null,'IN',null,'purchase',0,true,null),
 (63,'Purchase',null,'OUT',null,'purchase_return',0,true,null),
 (64,'Debit Note%',null,'OUT',null,'purchase_return',0,true,null),
 (65,'Receipt Note%',null,'IN',null,'receipt_note',0,true,'Inward before invoice; invoice-linked double count shown as reconciliation residual'),
 (70,'Stock Transfer%',null,null,null,'transfer_internal',0,true,'Godown/unit transfer'),
 (80,'Sales Order%',null,null,null,'order_no_stock_effect',0,false,'Orders do not move stock'),
 (80,'Purchase Order%',null,null,null,'order_no_stock_effect',0,false,'Orders do not move stock'),
 (80,'Proforma%',null,null,null,'order_no_stock_effect',0,false,'No stock effect'),
 (81,'Sales Return%',null,'IN',null,'sales_return',0,true,null),
 (82,'Sales%',null,'OUT',null,'sales',0,true,null),
 (85,'Sample Issue%',null,null,null,'sample_issue',0,true,null),
 (85,'Damage%',null,null,null,'damage_breakage',0,true,null),
 (85,'Medical Camp%',null,null,null,'free_issue',0,true,null),
 (90,'Production Note',null,null,null,'production_internal',0,true,null),
 (90,'WIP',null,null,null,'production_internal',0,true,null),
 (90,'Stock Journal : Prdn',null,null,null,'production_internal',0,true,null)
) as t(rule_priority, voucher_type_like, entry_mode_like, direction, narration_regex, movement_class, consumption_sign, in_stock_equation, note)
where not exists (select 1 from public.inv_movement_class_rule);

create or replace function public.inv_classify_movement_line(
  p_voucher_type text, p_entry_mode text, p_direction text, p_cat text, p_group text,
  p_narration text, p_godown text, p_dest text)
returns table(rule_id bigint, movement_class text, consumption_sign smallint, in_stock_equation boolean)
language sql stable set search_path = pg_catalog, public as $$
  with m as (
    select r.* from public.inv_movement_class_rule r
    where r.active
      and p_voucher_type ilike r.voucher_type_like
      and (r.entry_mode_like is null or coalesce(p_entry_mode,'') ilike r.entry_mode_like)
      and (r.direction is null or r.direction = p_direction)
      and (r.item_category_code is null or r.item_category_code = p_cat)
      and (r.item_group_code is null or r.item_group_code = p_group)
      and (r.narration_regex is null or coalesce(p_narration,'') ~* r.narration_regex)
      and (r.cross_godown is null
           or (r.cross_godown and coalesce(p_dest,'') <> '' and p_dest is distinct from p_godown)
           or (not r.cross_godown and (coalesce(p_dest,'') = '' or p_dest is not distinct from p_godown)))
    order by r.rule_priority, r.id limit 1)
  select m.id, m.movement_class, m.consumption_sign, m.in_stock_equation from m
  union all
  select null::bigint, 'unclassified', 0::smallint, false
  where not exists (select 1 from m)
$$;

-- ───────────────────────── 3. Extraction batches (coverage truth) ─────────────────────────
create table if not exists public.inv_movement_extract_batch (
  company            text not null,
  extract_date       date not null,
  status             text not null check (status in ('COMPLETE','FAILED','UNAVAILABLE')),
  run_key            text,
  parser_version     text,
  source_hash        text,
  source_size_bytes  bigint,
  vouchers_seen      int,
  vouchers_with_inventory int,
  vouchers_cancelled int,
  vouchers_optional  int,
  lines_parsed       int,
  lines_stored       int,
  lines_out_of_scope int,
  out_of_scope_by_class jsonb,
  error_code         text,
  error_text         text,
  finished_at        timestamptz not null default now(),
  primary key (company, extract_date)
);

-- ───────────────────────── 4. Movement fact ─────────────────────────
create table if not exists public.inv_movement_line (
  id                 bigserial primary key,
  company            text   not null,
  fy_start_date      date   not null,
  voucher_guid       text   not null,
  line_key           text   not null,
  alter_id           text,
  voucher_date       date   not null,
  voucher_type       text   not null,
  voucher_number     text,
  entry_mode         text,
  narration          text,
  tally_item_name    text   not null,
  inv_stock_item_id  bigint references public.inv_stock_item(id),
  item_category_code text,
  item_group_code    text,
  godown             text,
  dest_godown        text,
  direction          text check (direction in ('IN','OUT')),
  qty_raw            text,
  qty_orig           numeric,
  uom_orig           text,
  alt_qty            numeric,
  alt_uom            text,
  qty_signed_orig    numeric,                       -- +IN / -OUT in original UOM
  qty_norm_signed    numeric,                       -- in item default UOM, null if not verified
  uom_norm_id        bigint references public.inv_uom(id),
  norm_status        text not null,                 -- OK | UOM_UNMAPPED | NO_CONVERSION | ITEM_UNMAPPED | NO_DEFAULT_UOM | NO_QTY
  amount             numeric,
  movement_class     text not null,
  consumption_sign   smallint not null default 0,
  in_stock_equation  boolean not null default false,
  rule_id            bigint,
  classification_status text not null,              -- CLASSIFIED | UNCLASSIFIED
  parse_flags        text[] not null default '{}',
  line_hash          text not null,
  batch_run_key      text,
  parser_version     text,
  ingested_at        timestamptz not null default now(),
  unique (company, voucher_guid, line_key)
);
create index if not exists inv_movement_line_date_idx    on public.inv_movement_line(company, voucher_date);
create index if not exists inv_movement_line_item_idx    on public.inv_movement_line(inv_stock_item_id, voucher_date) where inv_stock_item_id is not null;
create index if not exists inv_movement_line_unclass_idx on public.inv_movement_line(voucher_date) where classification_status = 'UNCLASSIFIED';
create index if not exists inv_movement_line_name_idx    on public.inv_movement_line(tally_item_name, voucher_date);

alter table public.inv_tally_uom_alias        enable row level security;
alter table public.inv_movement_class_rule    enable row level security;
alter table public.inv_movement_extract_batch enable row level security;
alter table public.inv_movement_line          enable row level security;
revoke all on public.inv_tally_uom_alias, public.inv_movement_class_rule,
              public.inv_movement_extract_batch, public.inv_movement_line from anon, authenticated;

-- ───────────────────────── 5. Row resolution (item mapping, UOM, classification) ─────────────────────────
create or replace function public.inv_movement_resolve_line(
  p_item text, p_voucher_type text, p_entry_mode text, p_direction text, p_narration text,
  p_godown text, p_dest text, p_qty numeric, p_uom text)
returns table(inv_stock_item_id bigint, item_category_code text, item_group_code text,
              qty_norm_signed numeric, uom_norm_id bigint, norm_status text,
              rule_id bigint, movement_class text, consumption_sign smallint,
              in_stock_equation boolean, classification_status text)
language plpgsql stable set search_path = pg_catalog, public as $$
declare
  v_item bigint; v_cat text; v_grp text; v_def bigint; v_from bigint; v_f numeric;
  v_norm numeric; v_status text; v_sign int;
  c record;
begin
  select a.inv_stock_item_id into v_item
  from inv_stock_item_alias a
  where a.source_system='tally' and a.tally_item_name = p_item
    and coalesce(a.status,'unmapped') <> 'ignored' and a.inv_stock_item_id is not null
  limit 1;
  if v_item is not null then
    select cat.code, grp.code into v_cat, v_grp
    from inv_stock_item_class_map cm
    left join inv_class_category cat on cat.id = cm.category_id
    left join inv_class_group grp on grp.id = cm.group_id
    where cm.stock_item_id = v_item limit 1;
    select default_uom_id into v_def from inv_stock_item where id = v_item;
  end if;

  v_sign := case p_direction when 'IN' then 1 when 'OUT' then -1 else null end;
  if p_qty is null then v_status := 'NO_QTY';
  elsif v_item is null then v_status := 'ITEM_UNMAPPED';
  elsif v_def is null then v_status := 'NO_DEFAULT_UOM';
  elsif v_sign is null then v_status := 'NO_QTY';
  else
    select inv_uom_id into v_from from inv_tally_uom_alias where tally_uom = p_uom;
    if v_from is null then v_status := 'UOM_UNMAPPED';
    elsif v_from = v_def then v_norm := p_qty * v_sign; v_status := 'OK';
    else
      select factor into v_f from inv_uom_conversion where from_uom_id = v_from and to_uom_id = v_def limit 1;
      if v_f is null then  -- governed inverse of a verified reverse conversion
        select 1 / nullif(factor, 0) into v_f from inv_uom_conversion where from_uom_id = v_def and to_uom_id = v_from limit 1;
      end if;
      if v_f is null then v_status := 'NO_CONVERSION';
      else v_norm := p_qty * v_f * v_sign; v_status := 'OK'; end if;
    end if;
  end if;

  select * into c from inv_classify_movement_line(p_voucher_type, p_entry_mode, p_direction, v_cat, v_grp, p_narration, p_godown, p_dest);
  return query select v_item, v_cat, v_grp, v_norm, case when v_status='OK' then v_def end, v_status,
                      c.rule_id, c.movement_class, c.consumption_sign, c.in_stock_equation,
                      case when c.movement_class = 'unclassified' then 'UNCLASSIFIED' else 'CLASSIFIED' end;
end $$;

-- ───────────────────────── 6. Ingestion RPCs (service_role only) ─────────────────────────
create or replace function public.ingest_inv_movement_day(
  p_company text, p_date date, p_run_key text, p_stats jsonb, p_lines jsonb,
  p_allow_empty boolean default false)
returns jsonb
language plpgsql set search_path = pg_catalog, public as $$
declare
  v_n int := coalesce(jsonb_array_length(p_lines), 0);
  v_existing int; v_ins int; v_out int := 0; v_fy date; v_oos jsonb;
begin
  if p_company is null or btrim(p_company) = '' then raise exception 'INGEST_REFUSED: company required'; end if;
  if p_date is null then raise exception 'INGEST_REFUSED: date required'; end if;
  if jsonb_typeof(p_lines) <> 'array' then raise exception 'INGEST_REFUSED: p_lines must be an array'; end if;
  if coalesce((p_stats->>'lines')::int, -1) <> v_n then
    raise exception 'INGEST_REFUSED: stats.lines (%) <> payload lines (%)', p_stats->>'lines', v_n; end if;
  if exists (select 1 from jsonb_array_elements(p_lines) e where (e->>'voucher_date')::date <> p_date) then
    raise exception 'INGEST_REFUSED: line outside requested date %', p_date; end if;

  perform pg_advisory_xact_lock(hashtextextended(p_company || '|' || p_date::text, 0));
  v_fy := make_date(case when extract(month from p_date) >= 4 then extract(year from p_date)::int
                         else extract(year from p_date)::int - 1 end, 4, 1);

  select count(*) into v_existing from inv_movement_line where company = p_company and voucher_date = p_date;
  if v_n = 0 and v_existing > 0 and not p_allow_empty then
    raise exception 'EMPTY_REPLACE_REFUSED: % stored lines exist for % % and payload is empty', v_existing, p_company, p_date; end if;

  delete from inv_movement_line where company = p_company and voucher_date = p_date;

  with src as (
    select e.* from jsonb_to_recordset(p_lines) as e(
      voucher_guid text, line_key text, alter_id text, voucher_type text, voucher_number text,
      entry_mode text, narration text, tally_item_name text, godown text, dest_godown text,
      direction text, qty_raw text, qty_orig numeric, uom_orig text, alt_qty numeric, alt_uom text,
      amount numeric, parse_flags text[], line_hash text)
  ), res as (
    select s.*, r.* from src s
    cross join lateral public.inv_movement_resolve_line(s.tally_item_name, s.voucher_type, s.entry_mode,
         s.direction, s.narration, s.godown, s.dest_godown, s.qty_orig, s.uom_orig) r
  ), scoped as (
    -- Scope: governed RM/PM/IND items always; UNMAPPED items stay visible except classes that are
    -- overwhelmingly finished-goods traffic (sales, orders, transfers, production internals).
    select * from res where item_category_code in ('RM','PM','IND')
       or (item_category_code is null and movement_class not in
           ('sales','sales_return','order_no_stock_effect','sample_issue','damage_breakage',
            'free_issue','transfer_internal','production_internal','production_stub'))
  ), ins as (
    insert into inv_movement_line (company, fy_start_date, voucher_guid, line_key, alter_id, voucher_date,
       voucher_type, voucher_number, entry_mode, narration, tally_item_name, inv_stock_item_id,
       item_category_code, item_group_code, godown, dest_godown, direction, qty_raw, qty_orig, uom_orig,
       alt_qty, alt_uom, qty_signed_orig, qty_norm_signed, uom_norm_id, norm_status, amount,
       movement_class, consumption_sign, in_stock_equation, rule_id, classification_status,
       parse_flags, line_hash, batch_run_key, parser_version)
    select p_company, v_fy, voucher_guid, line_key, alter_id, p_date, voucher_type, voucher_number,
       entry_mode, narration, tally_item_name, inv_stock_item_id, item_category_code, item_group_code,
       godown, dest_godown, direction, qty_raw, qty_orig, uom_orig, alt_qty, alt_uom,
       case direction when 'IN' then qty_orig when 'OUT' then -qty_orig end,
       qty_norm_signed, uom_norm_id, norm_status, amount, movement_class, consumption_sign,
       in_stock_equation, rule_id, classification_status, coalesce(parse_flags,'{}'), line_hash,
       p_run_key, p_stats->>'parser_version'
    from scoped returning 1
  ) select count(*) into v_ins from ins;
  v_out := v_n - v_ins;
  v_oos := (select coalesce(jsonb_object_agg(movement_class, c), '{}'::jsonb) from (
              select r.movement_class, count(*) c from jsonb_to_recordset(p_lines) as e(tally_item_name text, voucher_type text, entry_mode text, direction text, narration text, godown text, dest_godown text, qty_orig numeric, uom_orig text, line_key text, voucher_guid text)
              cross join lateral public.inv_movement_resolve_line(e.tally_item_name, e.voucher_type, e.entry_mode, e.direction, e.narration, e.godown, e.dest_godown, e.qty_orig, e.uom_orig) r
              where not coalesce(r.item_category_code in ('RM','PM','IND') or (r.item_category_code is null and r.movement_class not in
                ('sales','sales_return','order_no_stock_effect','sample_issue','damage_breakage','free_issue','transfer_internal','production_internal','production_stub')), false)
              group by r.movement_class) q);

  insert into inv_movement_extract_batch(company, extract_date, status, run_key, parser_version, source_hash,
      source_size_bytes, vouchers_seen, vouchers_with_inventory, vouchers_cancelled, vouchers_optional,
      lines_parsed, lines_stored, lines_out_of_scope, out_of_scope_by_class, error_code, error_text, finished_at)
  values (p_company, p_date, 'COMPLETE', p_run_key, p_stats->>'parser_version', p_stats->>'source_hash',
      (p_stats->>'source_size_bytes')::bigint, (p_stats->>'vouchers_seen')::int,
      (p_stats->>'vouchers_with_inventory')::int, (p_stats->>'vouchers_cancelled')::int,
      (p_stats->>'vouchers_optional')::int, v_n, v_ins, v_out, v_oos, null, null, now())
  on conflict (company, extract_date) do update set status='COMPLETE', run_key=excluded.run_key,
      parser_version=excluded.parser_version, source_hash=excluded.source_hash,
      source_size_bytes=excluded.source_size_bytes, vouchers_seen=excluded.vouchers_seen,
      vouchers_with_inventory=excluded.vouchers_with_inventory, vouchers_cancelled=excluded.vouchers_cancelled,
      vouchers_optional=excluded.vouchers_optional, lines_parsed=excluded.lines_parsed,
      lines_stored=excluded.lines_stored, lines_out_of_scope=excluded.lines_out_of_scope, out_of_scope_by_class=excluded.out_of_scope_by_class,
      error_code=null, error_text=null, finished_at=now();

  return jsonb_build_object('company', p_company, 'date', p_date, 'lines_parsed', v_n,
                            'lines_stored', v_ins, 'lines_out_of_scope', v_out, 'out_of_scope_by_class', v_oos, 'replaced', v_existing);
end $$;

create or replace function public.record_inv_movement_batch_failure(
  p_company text, p_date date, p_status text, p_run_key text, p_error_code text, p_error_text text)
returns void language plpgsql set search_path = pg_catalog, public as $$
begin
  if p_status not in ('FAILED','UNAVAILABLE') then raise exception 'status must be FAILED or UNAVAILABLE'; end if;
  -- A failure must never overwrite a prior COMPLETE day's lines; it only records the attempt when none is complete.
  insert into inv_movement_extract_batch(company, extract_date, status, run_key, error_code, error_text, finished_at)
  values (p_company, p_date, p_status, p_run_key, left(p_error_code,80), left(p_error_text,500), now())
  on conflict (company, extract_date) do update
    set status = case when inv_movement_extract_batch.status = 'COMPLETE' then 'COMPLETE' else excluded.status end,
        error_code = excluded.error_code, error_text = excluded.error_text, run_key = excluded.run_key,
        finished_at = now();
end $$;

create or replace function public.inv_reclassify_movements(p_from date, p_to date)
returns int language plpgsql set search_path = pg_catalog, public as $$
declare v_n int;
begin
  with r as (
    select l.id, x.* from inv_movement_line l
    cross join lateral public.inv_movement_resolve_line(l.tally_item_name, l.voucher_type, l.entry_mode,
        l.direction, l.narration, l.godown, l.dest_godown, l.qty_orig, l.uom_orig) x
    where l.voucher_date between p_from and p_to)
  update inv_movement_line l set inv_stock_item_id = r.inv_stock_item_id, item_category_code = r.item_category_code,
     item_group_code = r.item_group_code, qty_norm_signed = r.qty_norm_signed, uom_norm_id = r.uom_norm_id,
     norm_status = r.norm_status, movement_class = r.movement_class, consumption_sign = r.consumption_sign,
     in_stock_equation = r.in_stock_equation, rule_id = r.rule_id, classification_status = r.classification_status
  from r where l.id = r.id;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

revoke all on function public.ingest_inv_movement_day(text,date,text,jsonb,jsonb,boolean) from public, anon, authenticated;
revoke all on function public.record_inv_movement_batch_failure(text,date,text,text,text,text) from public, anon, authenticated;
revoke all on function public.inv_reclassify_movements(date,date) from public, anon, authenticated;
grant execute on function public.ingest_inv_movement_day(text,date,text,jsonb,jsonb,boolean) to service_role;
grant execute on function public.record_inv_movement_batch_failure(text,date,text,text,text,text) to service_role;
grant execute on function public.inv_reclassify_movements(date,date) to service_role;

-- ───────────────────────── 7. Read contracts (views) ─────────────────────────
-- Days with a COMPLETE batch (any company; FY/company isolation lives in the fact key).
create or replace view public.v_inv_movement_covered_day as
select distinct extract_date as day from public.inv_movement_extract_batch where status = 'COMPLETE';

create or replace view public.v_inv_movement_unclassified as
select l.company, l.voucher_date, l.voucher_type, l.entry_mode, l.direction, l.tally_item_name,
       l.item_category_code, count(*) as lines, sum(l.qty_orig) as qty_orig_sum,
       array_agg(distinct l.uom_orig) as uoms, min(l.narration) as sample_narration
from public.inv_movement_line l
where l.classification_status = 'UNCLASSIFIED'
group by 1,2,3,4,5,6,7;

create or replace view public.v_inv_movement_normalisation_issues as
select company, voucher_date, tally_item_name, uom_orig, norm_status, count(*) as lines
from public.inv_movement_line where norm_status <> 'OK' and movement_class not in ('production_stub','order_no_stock_effect')
group by 1,2,3,4,5;

-- Month x item. Eligible month = EVERY calendar day of the month has a COMPLETE batch.
create or replace view public.v_inv_movement_month_coverage as
select date_trunc('month', d)::date as month_start,
       count(*) filter (where c.day is not null) as covered_days,
       max(extract(day from (date_trunc('month', d) + interval '1 month - 1 day')))::int as days_in_month,
       count(*) filter (where c.day is not null) = max(extract(day from (date_trunc('month', d) + interval '1 month - 1 day')))::int as is_complete
from generate_series((select coalesce(min(extract_date), current_date) from public.inv_movement_extract_batch),
                     current_date, interval '1 day') g(d)
left join public.v_inv_movement_covered_day c on c.day = g.d::date
group by 1;

create or replace view public.v_inv_consumption_month_v2 as
select i.id as inv_stock_item_id, m.month_start, m.is_complete,
       coalesce(sum(l.consumption_sign * abs(l.qty_norm_signed)) filter (where l.norm_status = 'OK' and l.consumption_sign <> 0), 0) as consumed_qty,
       count(l.id) filter (where l.consumption_sign <> 0 and l.norm_status <> 'OK') as unnormalised_lines,
       coalesce(sum(abs(l.qty_norm_signed)) filter (where l.movement_class in ('adjustment_positive','adjustment_negative') and l.norm_status = 'OK'), 0) as adjustment_qty_excluded
from public.inv_stock_item i
cross join public.v_inv_movement_month_coverage m
left join public.inv_movement_line l on l.inv_stock_item_id = i.id
     and l.voucher_date >= m.month_start and l.voucher_date < (m.month_start + interval '1 month')
where exists (select 1 from public.inv_stock_item_class_map cm join public.inv_class_category c on c.id = cm.category_id
              where cm.stock_item_id = i.id and c.code in ('RM','PM','IND'))
group by i.id, m.month_start, m.is_complete;

-- Rolling averages over COMPLETE months only (current partial month excluded). Zero is "verified zero" only inside covered months.
create or replace view public.v_inv_consumption_rate_v2 as
with lastm as (select max(month_start) as m from public.v_inv_movement_month_coverage where is_complete),
w as (
  select v.inv_stock_item_id,
    avg(v.consumed_qty) filter (where v.is_complete and v.month_start > (select m from lastm) - interval '3 months')  as avg_3m,
    count(*)            filter (where v.is_complete and v.month_start > (select m from lastm) - interval '3 months')  as n3,
    avg(v.consumed_qty) filter (where v.is_complete and v.month_start > (select m from lastm) - interval '6 months')  as avg_6m,
    count(*)            filter (where v.is_complete and v.month_start > (select m from lastm) - interval '6 months')  as n6,
    avg(v.consumed_qty) filter (where v.is_complete and v.month_start > (select m from lastm) - interval '12 months') as avg_12m,
    count(*)            filter (where v.is_complete and v.month_start > (select m from lastm) - interval '12 months') as n12,
    sum(v.unnormalised_lines) filter (where v.is_complete and v.month_start > (select m from lastm) - interval '6 months') as unnormalised_6m
  from public.v_inv_consumption_month_v2 v group by v.inv_stock_item_id)
select w.inv_stock_item_id, w.avg_3m, w.n3 as eligible_months_3m, w.avg_6m, w.n6 as eligible_months_6m,
       w.avg_12m, w.n12 as eligible_months_12m, (select m from lastm) as last_complete_month,
       case when w.n6 = 0 then 'NO_COVERAGE'
            when w.unnormalised_6m > 0 then 'UNNORMALISED_LINES'
            when w.n6 < 6 then 'INSUFFICIENT_COVERAGE'
            else 'OK' end as rate_status
from w;

-- Stock-equation reconciliation between consecutive daily snapshots (item, tally-name level).
create or replace view public.v_inv_snapshot_union as
select as_of_date, tally_item_name, qty_value from public.tally_rm_stock_snapshot
union all select as_of_date, tally_item_name, qty_value from public.tally_plm_stock_snapshot
union all select as_of_date, tally_item_name, qty_value from public.tally_fuel_stock_snapshot
union all select as_of_date, tally_item_name, qty_value from public.tally_consumables_stock_snapshot;

create or replace view public.v_inv_movement_reconciliation as
with s as (
  select tally_item_name, as_of_date, sum(qty_value) as closing,
         lag(sum(qty_value)) over (partition by tally_item_name order by as_of_date) as prev_closing,
         lag(as_of_date) over (partition by tally_item_name order by as_of_date) as prev_date
  from public.v_inv_snapshot_union group by tally_item_name, as_of_date)
select s.tally_item_name, s.prev_date, s.as_of_date, s.prev_closing, s.closing,
       coalesce((select sum(l.qty_norm_signed) from public.inv_movement_line l
                 where l.tally_item_name = s.tally_item_name and l.in_stock_equation and l.norm_status = 'OK'
                   and l.voucher_date > s.prev_date and l.voucher_date <= s.as_of_date), 0) as net_movement,
       s.closing - s.prev_closing - coalesce((select sum(l.qty_norm_signed) from public.inv_movement_line l
                 where l.tally_item_name = s.tally_item_name and l.in_stock_equation and l.norm_status = 'OK'
                   and l.voucher_date > s.prev_date and l.voucher_date <= s.as_of_date), 0) as residual,
       (select bool_and(exists (select 1 from public.v_inv_movement_covered_day c where c.day = g::date))
          from generate_series(s.prev_date + 1, s.as_of_date, interval '1 day') g) as window_fully_covered
from s where s.prev_date is not null;

grant select on public.v_inv_movement_covered_day, public.v_inv_movement_unclassified,
      public.v_inv_movement_normalisation_issues, public.v_inv_movement_month_coverage,
      public.v_inv_consumption_month_v2, public.v_inv_consumption_rate_v2,
      public.v_inv_snapshot_union, public.v_inv_movement_reconciliation to authenticated, service_role;

commit;
