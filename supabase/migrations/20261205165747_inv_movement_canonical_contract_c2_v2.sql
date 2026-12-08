-- Applied to production 2026-12-05 (registered version 20261205165747). Source of truth: docs/inventory-consumption-integrity/prepared/PREPARED_C2_inv_movement_canonical_contract.sql
-- PREPARED (NOT APPLIED) — Package C2 v2: canonical inventory movement contract (RM / PM / IND).
-- Gate 1. Purely ADDITIVE (no existing table/view/function altered). Rollback: PREPARED_C2_rollback.sql.
-- Kept under docs/…/prepared so a supabase/migrations sweep cannot auto-apply it.
-- Security model: every new table has RLS ON with NO policies for anon/authenticated (default deny);
-- every function is SECURITY INVOKER and executable by service_role only; every view is security_invoker
-- and SELECT-able by service_role only. Granting module access later is an explicit, separate decision.

-- ───────── 1. Companies (identity + financial-year bounds are data, not regexes) ─────────
create table if not exists public.inv_movement_company (
  company  text primary key,
  fy_from  date not null,
  fy_to    date not null,
  active   boolean not null default true,
  check (fy_to = (fy_from + interval '1 year' - interval '1 day')::date and extract(month from fy_from) = 4 and extract(day from fy_from) = 1)
);
insert into public.inv_movement_company(company, fy_from, fy_to) values
  ('SASV 2024-2025','2024-04-01','2025-03-31'),
  ('SASV 2025-2026','2025-04-01','2026-03-31'),
  ('SASV 2026-2027','2026-04-01','2027-03-31')
on conflict (company) do nothing;

create or replace function public.inv_company_fy_bounds(p_company text)
returns table(fy_from date, fy_to date)
language plpgsql stable set search_path = pg_catalog, public as $$
begin
  return query select c.fy_from, c.fy_to from public.inv_movement_company c where c.company = p_company and c.active;
  if not found then raise exception 'COMPANY_NOT_REGISTERED: %', p_company; end if;
end $$;

create or replace function public.inv_movement_fy(p_date date)
returns date language sql immutable set search_path = pg_catalog, public as $$
  select make_date(case when extract(month from p_date) >= 4 then extract(year from p_date)::int
                        else extract(year from p_date)::int - 1 end, 4, 1)
$$;

-- ───────── 2. UOM resolution (reuse governed inv_uom; no speculative pack conversions) ─────────
create table if not exists public.inv_tally_uom_alias (
  tally_uom  text primary key,
  inv_uom_id bigint references public.inv_uom(id),
  note       text
);
insert into public.inv_tally_uom_alias(tally_uom, inv_uom_id, note)
select v.t, u.id, v.n
from (values ('Kg.','Kg','verified'),('Kg','Kg','verified'),('Gm.','g','verified'),('Gm','g','verified'),
             ('Ltr','L','verified'),('Ltr.','L','verified'),('Nos','Nos','verified'),('Nos.','Nos','verified'),
             ('Pcs','Nos','verified: pieces = governed count unit Nos'),('Pcs.','Nos','verified: pieces = governed count unit Nos'),
             ('Pkt','Pkt','verified'),('Pkt.','Pkt','verified'),
             ('Btl',null,'UNMAPPED: equivalence to a governed count unit not established; map per item in inv_item_tally_uom_map'),
             ('Tin',null,'UNMAPPED: equivalence to a governed count unit not established; map per item in inv_item_tally_uom_map'))
     as v(t,c,n)
left join public.inv_uom u on u.code = v.c
on conflict (tally_uom) do nothing;

create table if not exists public.inv_item_tally_uom_map (        -- per-item verified equivalence (empty by default)
  inv_stock_item_id bigint not null references public.inv_stock_item(id),
  tally_uom         text   not null,
  inv_uom_id        bigint not null references public.inv_uom(id),
  verified_note     text   not null,
  primary key (inv_stock_item_id, tally_uom)
);

-- ───────── 3. Classification rules (server authoritative; first match by priority) ─────────
create table if not exists public.inv_movement_class_rule (
  id                 bigserial primary key,
  rule_priority      int  not null default 100,
  voucher_type_like  text not null,
  entry_mode_like    text,
  direction          text check (direction in ('IN','OUT')),
  voucher_shape      text check (voucher_shape in ('IN_ONLY','OUT_ONLY','BOTH')),
  item_category_code text,
  item_group_code    text,
  narration_regex    text,
  cross_godown       boolean,
  movement_class     text not null,
  consumption_sign   smallint not null check (consumption_sign   in (-1,0,1)),   -- operational consumption
  replenishment_sign smallint not null check (replenishment_sign in (-1,0,1)),   -- contributes to replenishment demand
  wastage_sign       smallint not null check (wastage_sign       in (-1,0,1)),   -- material wastage (net)
  in_stock_equation  boolean not null,
  active             boolean not null default true,
  note               text,
  created_at         timestamptz not null default now()
);

insert into public.inv_movement_class_rule
 (rule_priority, voucher_type_like, entry_mode_like, direction, voucher_shape, narration_regex, movement_class,
  consumption_sign, replenishment_sign, wastage_sign, in_stock_equation, note)
select * from (values
 (10,'RM - Issue','%Manufacturing%','OUT',null,null,'consumption_production',1,1,0,true,'RM issued to a batch'),
 (11,'RM - Issue','%Manufacturing%','IN',null,null,'production_stub',0,0,0,false,'Product stub line of the manufacturing journal, not an RM receipt'),
 (12,'RM - Issue',null,'OUT',null,null,'consumption_nonproduction',1,1,0,true,'RM issued via stock journal'),
 (13,'RM - Issue',null,'IN',null,null,'issue_return',-1,-1,0,true,'Return of issued RM to store'),
 (20,'PM - Issue','%Manufacturing%','OUT',null,null,'consumption_production',1,1,0,true,'PM issued to a batch'),
 (21,'PM - Issue','%Manufacturing%','IN',null,null,'production_stub',0,0,0,false,'Product stub line'),
 (22,'PM - Issue',null,'OUT',null,null,'consumption_nonproduction',1,1,0,true,'PM / IND item issued via stock journal'),
 (23,'PM - Issue',null,'IN',null,null,'issue_return',-1,-1,0,true,'Return of issued PM to store'),
 (30,'Firewood - Issue',null,'OUT',null,null,'consumption_fuel',1,1,0,true,'Fuel (Fire Wood, Varali …) issued to boiler/drier/siddha'),
 (31,'Firewood - Issue',null,'IN',null,null,'issue_return',-1,-1,0,true,'Return of issued fuel'),
 (40,'Stock Journal : RMS',null,null,'BOTH',null,'material_conversion',0,0,0,true,'Paired IN+OUT journal = re-designation/blend/grade conversion (verified on 3 real RMS journals); not consumption'),
 (41,'Stock Journal : RMS',null,'IN','IN_ONLY','(excess|surplus|found|new stock)','adjustment_positive',0,0,0,true,'Positive stock adjustment — not consumption'),
 (42,'Stock Journal : RMS',null,'OUT','OUT_ONLY','(short|loss|deficit|damag|write ?off)','adjustment_negative',0,0,0,true,'Negative stock adjustment — replenishment treatment awaits owner confirmation'),
 (50,'Wastage',null,'OUT',null,null,'wastage',0,0,1,true,'Material wastage (OUT-IN of the same voucher = net loss). Replenishment demand excluded until owner confirms it is not already inside prior issues'),
 (51,'Wastage',null,'IN',null,null,'wastage_recovery',0,0,-1,true,'Recovered quantity within a wastage voucher'),
 (60,'Credit Purchase',null,'IN',null,null,'purchase',0,0,0,true,null),
 (61,'Credit Purchase',null,'OUT',null,null,'purchase_return',0,0,0,true,null),
 (62,'Purchase',null,'IN',null,null,'purchase',0,0,0,true,null),
 (63,'Purchase',null,'OUT',null,null,'purchase_return',0,0,0,true,null),
 (64,'Debit Note%',null,'OUT',null,null,'purchase_return',0,0,0,true,null),
 (65,'Receipt Note%',null,'IN',null,null,'receipt_note',0,0,0,false,'Physical receipt NOT counted in the stock equation: the same inward is counted once, at the purchase invoice (no tracking link exists in sampled data). Timing differences surface as reconciliation residuals; owner to confirm if Receipt Notes are used for RM/PM/IND'),
 (70,'Stock Transfer%',null,null,null,null,'transfer_internal',0,0,0,true,'Godown/unit transfer'),
 (80,'Sales Order%',null,null,null,null,'order_no_stock_effect',0,0,0,false,'Orders do not move stock'),
 (80,'Purchase Order%',null,null,null,null,'order_no_stock_effect',0,0,0,false,'Orders do not move stock'),
 (80,'Proforma%',null,null,null,null,'order_no_stock_effect',0,0,0,false,'No stock effect'),
 (81,'Sales Return%',null,'IN',null,null,'sales_return',0,0,0,true,null),
 (82,'Sales%',null,'OUT',null,null,'sales',0,0,0,true,null),
 (85,'Sample Issue%',null,null,null,null,'sample_issue',0,0,0,true,null),
 (85,'Damage%',null,null,null,null,'damage_breakage',0,0,0,true,null),
 (85,'Medical Camp%',null,null,null,null,'free_issue',0,0,0,true,null),
 (90,'Production Note',null,null,null,null,'production_internal',0,0,0,true,null),
 (90,'WIP',null,null,null,null,'production_internal',0,0,0,true,null),
 (90,'Stock Journal : Prdn',null,null,null,null,'production_internal',0,0,0,true,null)
) as t(rule_priority, voucher_type_like, entry_mode_like, direction, voucher_shape, narration_regex, movement_class,
       consumption_sign, replenishment_sign, wastage_sign, in_stock_equation, note)
where not exists (select 1 from public.inv_movement_class_rule);

create or replace function public.inv_classify_movement_line(
  p_voucher_type text, p_entry_mode text, p_direction text, p_shape text, p_cat text, p_group text,
  p_narration text, p_godown text, p_dest text)
returns table(rule_id bigint, movement_class text, consumption_sign smallint, replenishment_sign smallint,
              wastage_sign smallint, in_stock_equation boolean)
language sql stable set search_path = pg_catalog, public as $$
  with m as (
    select r.* from public.inv_movement_class_rule r
    where r.active
      and p_voucher_type ilike r.voucher_type_like
      and (r.entry_mode_like is null or coalesce(p_entry_mode,'') ilike r.entry_mode_like)
      and (r.direction is null or r.direction = p_direction)
      and (r.voucher_shape is null or r.voucher_shape = p_shape)
      and (r.item_category_code is null or r.item_category_code = p_cat)
      and (r.item_group_code is null or r.item_group_code = p_group)
      and (r.narration_regex is null or coalesce(p_narration,'') ~* r.narration_regex)
      and (r.cross_godown is null
           or (r.cross_godown and coalesce(p_dest,'') <> '' and p_dest is distinct from p_godown)
           or (not r.cross_godown and (coalesce(p_dest,'') = '' or p_dest is not distinct from p_godown)))
    order by r.rule_priority, r.id limit 1)
  select m.id, m.movement_class, m.consumption_sign, m.replenishment_sign, m.wastage_sign, m.in_stock_equation from m
  union all
  select null::bigint, 'unclassified', 0::smallint, 0::smallint, 0::smallint, false
  where not exists (select 1 from m)
$$;

-- ───────── 4. Extraction state, receipts, evidence, facts ─────────
-- One row per company/day. status/success fields describe the LAST VALID extraction and are never
-- overwritten by a failed attempt; last_attempt_* describes the most recent try (success or failure).
create table if not exists public.inv_movement_extract_batch (
  company            text not null references public.inv_movement_company(company),
  extract_date       date not null,
  status             text not null check (status in ('COMPLETE','FAILED','UNAVAILABLE')),
  last_success_at    timestamptz,
  last_attempt_at    timestamptz not null default now(),
  last_attempt_status text not null,
  last_attempt_error_code text,
  last_attempt_error_text text,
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
  lines_evidence_only int,
  unclassified_lines int,
  unmapped_relevant_lines int,
  norm_issue_lines   int,
  primary key (company, extract_date)
);

create table if not exists public.inv_movement_receipt (
  id               bigserial primary key,
  created_at       timestamptz not null default now(),
  action           text not null check (action in ('upsert','probe','census')),
  company          text,
  vreg_date        date,
  run_key          text,
  outcome          text not null check (outcome in ('SUCCESS','FAILED','UNAVAILABLE')),
  parser_version   text,
  validation_outcome text,
  vouchers_seen    int, vouchers_with_inventory int, lines_parsed int, lines_stored int, lines_evidence_only int,
  unclassified_lines int, unmapped_relevant_lines int, norm_issue_lines int, moved_vouchers int,
  failure_code     text,
  failure_reason   text,
  source_hash      text,
  source_size_bytes bigint,
  host             text,
  started_at       timestamptz,
  finished_at      timestamptz,
  details          jsonb
);
create index if not exists inv_movement_receipt_company_idx on public.inv_movement_receipt(company, vreg_date, id desc);
create index if not exists inv_movement_receipt_created_idx on public.inv_movement_receipt(created_at desc);

create table if not exists public.inv_movement_line (
  id                 bigserial primary key,
  company            text   not null references public.inv_movement_company(company),
  fy_start_date      date   not null,
  voucher_guid       text   not null,
  line_key           text   not null,
  alter_id           text,
  voucher_date       date   not null,
  voucher_type       text   not null,
  voucher_number     text,
  entry_mode         text,
  voucher_shape      text,
  narration          text,
  tally_item_name    text   not null,
  inv_stock_item_id  bigint references public.inv_stock_item(id),
  item_category_code text,
  item_group_code    text,
  godown             text,
  dest_godown        text,
  tracking_no        text,
  direction          text check (direction in ('IN','OUT')),
  qty_raw            text,
  qty_orig           numeric,
  uom_orig           text,
  alt_qty            numeric,
  alt_uom            text,
  qty_signed_orig    numeric,
  qty_norm_signed    numeric,
  uom_norm_id        bigint references public.inv_uom(id),
  uom_factor         numeric,
  norm_status        text not null,
  amount             numeric,
  movement_class     text not null,
  consumption_sign   smallint not null default 0,
  replenishment_sign smallint not null default 0,
  wastage_sign       smallint not null default 0,
  in_stock_equation  boolean not null default false,
  rule_id            bigint,
  classification_status text not null,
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
create index if not exists inv_movement_line_guid_idx    on public.inv_movement_line(company, voucher_guid);

-- Compact evidence for lines NOT stored line-level (unmapped items in finished-goods-dominated classes).
create table if not exists public.inv_movement_unmapped_evidence (
  company         text not null references public.inv_movement_company(company),
  voucher_date    date not null,
  tally_item_name text not null,
  voucher_type    text not null,
  direction       text not null,
  uom_orig        text not null default '',
  movement_class  text not null,
  lines           int  not null,
  qty_sum         numeric,
  primary key (company, voucher_date, tally_item_name, voucher_type, direction, uom_orig)
);

alter table public.inv_movement_company          enable row level security;
alter table public.inv_tally_uom_alias           enable row level security;
alter table public.inv_item_tally_uom_map        enable row level security;
alter table public.inv_movement_class_rule       enable row level security;
alter table public.inv_movement_extract_batch    enable row level security;
alter table public.inv_movement_receipt          enable row level security;
alter table public.inv_movement_line             enable row level security;
alter table public.inv_movement_unmapped_evidence enable row level security;
revoke all on public.inv_movement_company, public.inv_tally_uom_alias, public.inv_item_tally_uom_map,
              public.inv_movement_class_rule, public.inv_movement_extract_batch, public.inv_movement_receipt,
              public.inv_movement_line, public.inv_movement_unmapped_evidence from public, anon, authenticated;
revoke all on sequence public.inv_movement_line_id_seq, public.inv_movement_receipt_id_seq, public.inv_movement_class_rule_id_seq from public, anon, authenticated;
grant all on public.inv_movement_company, public.inv_tally_uom_alias, public.inv_item_tally_uom_map,
             public.inv_movement_class_rule, public.inv_movement_extract_batch, public.inv_movement_receipt,
             public.inv_movement_line, public.inv_movement_unmapped_evidence to service_role;
grant usage, select on sequence public.inv_movement_line_id_seq, public.inv_movement_receipt_id_seq, public.inv_movement_class_rule_id_seq to service_role;

-- ───────── 5. Row resolution: item mapping, UOM normalisation, classification ─────────
create or replace function public.inv_movement_resolve_line(
  p_item text, p_voucher_type text, p_entry_mode text, p_direction text, p_shape text, p_narration text,
  p_godown text, p_dest text, p_qty numeric, p_uom text)
returns table(inv_stock_item_id bigint, item_category_code text, item_group_code text,
              qty_norm_signed numeric, uom_norm_id bigint, uom_factor numeric, norm_status text,
              rule_id bigint, movement_class text, consumption_sign smallint, replenishment_sign smallint,
              wastage_sign smallint, in_stock_equation boolean, classification_status text)
language plpgsql stable set search_path = pg_catalog, public as $$
declare
  v_item bigint; v_cat text; v_grp text; v_def bigint; v_from bigint; v_f numeric;
  v_norm numeric; v_status text; v_sign int; c record;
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
    select m.inv_uom_id into v_from from inv_item_tally_uom_map m where m.inv_stock_item_id = v_item and m.tally_uom = p_uom;
    if v_from is null then select a.inv_uom_id into v_from from inv_tally_uom_alias a where a.tally_uom = p_uom; end if;
    if v_from is null then v_status := 'UOM_UNMAPPED';
    elsif v_from = v_def then v_f := 1; v_norm := p_qty * v_sign; v_status := 'OK';
    else
      select factor into v_f from inv_uom_conversion where from_uom_id = v_from and to_uom_id = v_def limit 1;
      if v_f is null then
        select 1 / nullif(factor, 0) into v_f from inv_uom_conversion where from_uom_id = v_def and to_uom_id = v_from limit 1;
      end if;
      if v_f is null then v_status := 'NO_CONVERSION'; else v_norm := p_qty * v_f * v_sign; v_status := 'OK'; end if;
    end if;
  end if;
  select * into c from inv_classify_movement_line(p_voucher_type, p_entry_mode, p_direction, p_shape, v_cat, v_grp, p_narration, p_godown, p_dest);
  return query select v_item, v_cat, v_grp, v_norm, case when v_status='OK' then v_def end, case when v_status='OK' then v_f end,
                      v_status, c.rule_id, c.movement_class, c.consumption_sign, c.replenishment_sign, c.wastage_sign,
                      c.in_stock_equation, case when c.movement_class = 'unclassified' then 'UNCLASSIFIED' else 'CLASSIFIED' end;
end $$;

-- Finished-goods dominated classes: UNMAPPED lines of these classes are kept only as compact evidence.
create or replace function public.inv_movement_evidence_only_class(p_class text)
returns boolean language sql immutable set search_path = pg_catalog, public as $$
  select p_class in ('sales','sales_return','order_no_stock_effect','sample_issue','damage_breakage',
                     'free_issue','transfer_internal','production_internal','production_stub')
$$;

-- ───────── 6. Ingestion RPCs (service_role only) ─────────
create or replace function public.ingest_inv_movement_day(
  p_company text, p_date date, p_run_key text, p_stats jsonb, p_lines jsonb,
  p_allow_empty boolean default false)
returns jsonb
language plpgsql set search_path = pg_catalog, public as $$
declare
  v_n int := coalesce(jsonb_array_length(p_lines), 0);
  v_existing int; v_ins int; v_ev int; v_moved int; v_fy_from date; v_fy_to date;
  v_guids int; v_unclass int; v_unmapped int; v_norm int;
begin
  if p_company is null or btrim(p_company) = '' then raise exception 'INGEST_REFUSED: company required'; end if;
  if p_date is null then raise exception 'INGEST_REFUSED: date required'; end if;
  select b.fy_from, b.fy_to into v_fy_from, v_fy_to from public.inv_company_fy_bounds(p_company) b;
  if p_date < v_fy_from or p_date > v_fy_to then
    raise exception 'COMPANY_PERIOD_MISMATCH: % is outside the financial year of % (% .. %)', p_date, p_company, v_fy_from, v_fy_to; end if;
  if p_date >= current_date then raise exception 'INGEST_REFUSED: % is not a completed reporting day', p_date; end if;
  if jsonb_typeof(p_lines) <> 'array' then raise exception 'INGEST_REFUSED: p_lines must be an array'; end if;
  if coalesce((p_stats->>'lines')::int, -1) <> v_n then
    raise exception 'INGEST_REFUSED: stats.lines (%) <> payload lines (%)', p_stats->>'lines', v_n; end if;
  if coalesce(length(p_stats->>'source_hash'), 0) <> 64 or coalesce(p_stats->>'parser_version','') = ''
     or coalesce((p_stats->>'source_size_bytes')::bigint, 0) <= 0 then
    raise exception 'INGEST_REFUSED: stats must carry source_hash(64), parser_version and source_size_bytes'; end if;
  if exists (select 1 from jsonb_array_elements(p_lines) e where (e->>'voucher_date')::date <> p_date) then
    raise exception 'INGEST_REFUSED: line outside requested date %', p_date; end if;
  select count(distinct e->>'voucher_guid') into v_guids from jsonb_array_elements(p_lines) e;
  if v_guids > coalesce((p_stats->>'vouchers_with_inventory')::int, -1) then
    raise exception 'INGEST_REFUSED: payload carries % vouchers but stats.vouchers_with_inventory=%', v_guids, p_stats->>'vouchers_with_inventory'; end if;

  perform pg_advisory_xact_lock(hashtextextended(p_company || '|' || p_date::text, 0));
  select count(*) into v_existing from inv_movement_line where company = p_company and voucher_date = p_date;
  if v_n = 0 and v_existing > 0 and not p_allow_empty then
    raise exception 'EMPTY_REPLACE_REFUSED: % stored lines exist for % % and payload is empty', v_existing, p_company, p_date; end if;

  -- vouchers whose accounting date moved: drop their lines from any other day (same company) first
  with mv as (
    delete from inv_movement_line l where l.company = p_company and l.voucher_date <> p_date
       and l.voucher_guid in (select distinct e->>'voucher_guid' from jsonb_array_elements(p_lines) e)
    returning l.voucher_guid)
  select count(distinct voucher_guid) into v_moved from mv;
  delete from inv_movement_line where company = p_company and voucher_date = p_date;
  delete from inv_movement_unmapped_evidence where company = p_company and voucher_date = p_date;

  create temp table _inv_res on commit drop as
  select s.*, r.*
  from jsonb_to_recordset(p_lines) as s(
        voucher_guid text, line_key text, alter_id text, voucher_type text, voucher_number text, entry_mode text,
        voucher_shape text, narration text, tally_item_name text, godown text, dest_godown text, tracking_no text,
        direction text, qty_raw text, qty_orig numeric, uom_orig text, alt_qty numeric, alt_uom text,
        amount numeric, parse_flags text[], line_hash text)
  cross join lateral public.inv_movement_resolve_line(s.tally_item_name, s.voucher_type, s.entry_mode, s.direction,
        s.voucher_shape, s.narration, s.godown, s.dest_godown, s.qty_orig, s.uom_orig) r;

  insert into inv_movement_line (company, fy_start_date, voucher_guid, line_key, alter_id, voucher_date, voucher_type,
     voucher_number, entry_mode, voucher_shape, narration, tally_item_name, inv_stock_item_id, item_category_code,
     item_group_code, godown, dest_godown, tracking_no, direction, qty_raw, qty_orig, uom_orig, alt_qty, alt_uom,
     qty_signed_orig, qty_norm_signed, uom_norm_id, uom_factor, norm_status, amount, movement_class, consumption_sign,
     replenishment_sign, wastage_sign, in_stock_equation, rule_id, classification_status, parse_flags, line_hash,
     batch_run_key, parser_version)
  select p_company, v_fy_from, voucher_guid, line_key, alter_id, p_date, voucher_type, voucher_number, entry_mode,
     voucher_shape, narration, tally_item_name, inv_stock_item_id, item_category_code, item_group_code, godown,
     dest_godown, tracking_no, direction, qty_raw, qty_orig, uom_orig, alt_qty, alt_uom,
     case direction when 'IN' then qty_orig when 'OUT' then -qty_orig end, qty_norm_signed, uom_norm_id, uom_factor,
     norm_status, amount, movement_class, consumption_sign, replenishment_sign, wastage_sign, in_stock_equation,
     rule_id, classification_status, coalesce(parse_flags,'{}'), line_hash, p_run_key, p_stats->>'parser_version'
  from _inv_res
  where coalesce(item_category_code in ('RM','PM','IND'), false) or not public.inv_movement_evidence_only_class(movement_class);
  get diagnostics v_ins = row_count;

  insert into inv_movement_unmapped_evidence(company, voucher_date, tally_item_name, voucher_type, direction, uom_orig,
                                             movement_class, lines, qty_sum)
  select p_company, p_date, tally_item_name, voucher_type, coalesce(direction,'?'), coalesce(uom_orig,''),
         movement_class, count(*), sum(qty_orig)
  from _inv_res
  where not coalesce(item_category_code in ('RM','PM','IND'), false) and public.inv_movement_evidence_only_class(movement_class)
  group by tally_item_name, voucher_type, coalesce(direction,'?'), coalesce(uom_orig,''), movement_class;
  select coalesce(sum(lines),0) into v_ev from inv_movement_unmapped_evidence where company = p_company and voucher_date = p_date;
  drop table _inv_res;

  select count(*) filter (where classification_status = 'UNCLASSIFIED'),
         count(*) filter (where inv_stock_item_id is null),
         count(*) filter (where norm_status <> 'OK' and movement_class not in ('production_stub','order_no_stock_effect'))
    into v_unclass, v_unmapped, v_norm
  from inv_movement_line where company = p_company and voucher_date = p_date;

  insert into inv_movement_extract_batch(company, extract_date, status, last_success_at, last_attempt_at, last_attempt_status,
      run_key, parser_version, source_hash, source_size_bytes, vouchers_seen, vouchers_with_inventory, vouchers_cancelled,
      vouchers_optional, lines_parsed, lines_stored, lines_evidence_only, unclassified_lines, unmapped_relevant_lines, norm_issue_lines)
  values (p_company, p_date, 'COMPLETE', now(), now(), 'SUCCESS', p_run_key, p_stats->>'parser_version', p_stats->>'source_hash',
      (p_stats->>'source_size_bytes')::bigint, (p_stats->>'vouchers_seen')::int, (p_stats->>'vouchers_with_inventory')::int,
      (p_stats->>'vouchers_cancelled')::int, (p_stats->>'vouchers_optional')::int, v_n, v_ins, v_ev, v_unclass, v_unmapped, v_norm)
  on conflict (company, extract_date) do update set status='COMPLETE', last_success_at=now(), last_attempt_at=now(),
      last_attempt_status='SUCCESS', last_attempt_error_code=null, last_attempt_error_text=null, run_key=excluded.run_key,
      parser_version=excluded.parser_version, source_hash=excluded.source_hash, source_size_bytes=excluded.source_size_bytes,
      vouchers_seen=excluded.vouchers_seen, vouchers_with_inventory=excluded.vouchers_with_inventory,
      vouchers_cancelled=excluded.vouchers_cancelled, vouchers_optional=excluded.vouchers_optional,
      lines_parsed=excluded.lines_parsed, lines_stored=excluded.lines_stored, lines_evidence_only=excluded.lines_evidence_only,
      unclassified_lines=excluded.unclassified_lines, unmapped_relevant_lines=excluded.unmapped_relevant_lines,
      norm_issue_lines=excluded.norm_issue_lines;

  return jsonb_build_object('company', p_company, 'date', p_date, 'lines_parsed', v_n, 'lines_stored', v_ins,
      'lines_evidence_only', v_ev, 'unclassified_lines', v_unclass, 'unmapped_relevant_lines', v_unmapped,
      'norm_issue_lines', v_norm, 'moved_vouchers', coalesce(v_moved,0), 'replaced', v_existing);
end $$;

-- A failed attempt never touches the last valid facts or last_success_at.
create or replace function public.record_inv_movement_batch_failure(
  p_company text, p_date date, p_status text, p_run_key text, p_error_code text, p_error_text text)
returns void language plpgsql set search_path = pg_catalog, public as $$
begin
  if p_status not in ('FAILED','UNAVAILABLE') then raise exception 'status must be FAILED or UNAVAILABLE'; end if;
  perform 1 from public.inv_company_fy_bounds(p_company);
  insert into inv_movement_extract_batch(company, extract_date, status, last_attempt_at, last_attempt_status,
                                         last_attempt_error_code, last_attempt_error_text, run_key)
  values (p_company, p_date, p_status, now(), p_status, left(p_error_code,80), left(p_error_text,500), p_run_key)
  on conflict (company, extract_date) do update
    set last_attempt_at = now(), last_attempt_status = excluded.last_attempt_status,
        last_attempt_error_code = excluded.last_attempt_error_code, last_attempt_error_text = excluded.last_attempt_error_text,
        status = case when inv_movement_extract_batch.status = 'COMPLETE' then 'COMPLETE' else excluded.status end;
end $$;

create or replace function public.record_inv_movement_receipt(p_receipt jsonb)
returns bigint language plpgsql set search_path = pg_catalog, public as $$
declare v_id bigint;
begin
  insert into inv_movement_receipt(action, company, vreg_date, run_key, outcome, parser_version, validation_outcome,
     vouchers_seen, vouchers_with_inventory, lines_parsed, lines_stored, lines_evidence_only, unclassified_lines,
     unmapped_relevant_lines, norm_issue_lines, moved_vouchers, failure_code, failure_reason, source_hash,
     source_size_bytes, host, started_at, finished_at, details)
  values (p_receipt->>'action', p_receipt->>'company', (p_receipt->>'vreg_date')::date, p_receipt->>'run_key',
     p_receipt->>'outcome', p_receipt->>'parser_version', p_receipt->>'validation_outcome',
     (p_receipt->>'vouchers_seen')::int, (p_receipt->>'vouchers_with_inventory')::int, (p_receipt->>'lines_parsed')::int,
     (p_receipt->>'lines_stored')::int, (p_receipt->>'lines_evidence_only')::int, (p_receipt->>'unclassified_lines')::int,
     (p_receipt->>'unmapped_relevant_lines')::int, (p_receipt->>'norm_issue_lines')::int, (p_receipt->>'moved_vouchers')::int,
     p_receipt->>'failure_code', left(p_receipt->>'failure_reason', 500), p_receipt->>'source_hash',
     (p_receipt->>'source_size_bytes')::bigint, p_receipt->>'host', (p_receipt->>'started_at')::timestamptz,
     (p_receipt->>'finished_at')::timestamptz, p_receipt->'details')
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.inv_reclassify_movements(p_from date, p_to date)
returns int language plpgsql set search_path = pg_catalog, public as $$
declare v_n int;
begin
  with r as (
    select l.id, x.* from inv_movement_line l
    cross join lateral public.inv_movement_resolve_line(l.tally_item_name, l.voucher_type, l.entry_mode, l.direction,
        l.voucher_shape, l.narration, l.godown, l.dest_godown, l.qty_orig, l.uom_orig) x
    where l.voucher_date between p_from and p_to)
  update inv_movement_line l set inv_stock_item_id = r.inv_stock_item_id, item_category_code = r.item_category_code,
     item_group_code = r.item_group_code, qty_norm_signed = r.qty_norm_signed, uom_norm_id = r.uom_norm_id,
     uom_factor = r.uom_factor, norm_status = r.norm_status, movement_class = r.movement_class,
     consumption_sign = r.consumption_sign, replenishment_sign = r.replenishment_sign, wastage_sign = r.wastage_sign,
     in_stock_equation = r.in_stock_equation, rule_id = r.rule_id, classification_status = r.classification_status
  from r where l.id = r.id;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

revoke all on function public.inv_company_fy_bounds(text), public.inv_movement_fy(date),
  public.inv_classify_movement_line(text,text,text,text,text,text,text,text,text),
  public.inv_movement_resolve_line(text,text,text,text,text,text,text,text,numeric,text), public.inv_movement_evidence_only_class(text),
  public.ingest_inv_movement_day(text,date,text,jsonb,jsonb,boolean), public.record_inv_movement_batch_failure(text,date,text,text,text,text),
  public.record_inv_movement_receipt(jsonb), public.inv_reclassify_movements(date,date) from public, anon, authenticated;
grant execute on function public.inv_company_fy_bounds(text), public.inv_movement_fy(date),
  public.inv_classify_movement_line(text,text,text,text,text,text,text,text,text),
  public.inv_movement_resolve_line(text,text,text,text,text,text,text,text,numeric,text), public.inv_movement_evidence_only_class(text),
  public.ingest_inv_movement_day(text,date,text,jsonb,jsonb,boolean), public.record_inv_movement_batch_failure(text,date,text,text,text,text),
  public.record_inv_movement_receipt(jsonb), public.inv_reclassify_movements(date,date) to service_role;

-- ───────── 7. Read contracts (security_invoker views, service_role only) ─────────
create or replace view public.v_inv_movement_covered_day with (security_invoker = true) as
select company, extract_date as day from public.inv_movement_extract_batch where status = 'COMPLETE';

-- Expected company for a calendar month = the registered company whose financial year contains it.
-- A month is analytically complete only if EVERY elapsed day of THAT company has a COMPLETE extraction.
create or replace view public.v_inv_movement_month_coverage with (security_invoker = true) as
with months as (
  select g::date as month_start from generate_series((select min(fy_from) from public.inv_movement_company where active),
                                                     date_trunc('month', current_date), interval '1 month') g),
exp as (
  select m.month_start, c.company,
         (least((m.month_start + interval '1 month - 1 day')::date, current_date - 1) - m.month_start + 1) as days_expected,
         (m.month_start + interval '1 month') <= current_date as is_elapsed
  from months m left join public.inv_movement_company c on c.active and m.month_start between c.fy_from and c.fy_to)
select e.month_start, e.company as expected_company, greatest(e.days_expected, 0) as days_expected, e.is_elapsed,
       coalesce(cv.n, 0) as covered_days,
       (e.company is not null and e.days_expected > 0 and coalesce(cv.n, 0) = e.days_expected) as extraction_complete
from exp e
left join lateral (select count(distinct b.extract_date) n from public.inv_movement_extract_batch b
                   where b.company = e.company and b.status = 'COMPLETE'
                     and b.extract_date >= e.month_start and b.extract_date < e.month_start + interval '1 month') cv on true;

create or replace view public.v_inv_movement_unclassified with (security_invoker = true) as
select l.company, l.voucher_date, l.voucher_type, l.entry_mode, l.voucher_shape, l.direction, l.tally_item_name,
       l.item_category_code, count(*) as lines, sum(l.qty_orig) as qty_orig_sum,
       array_agg(distinct l.uom_orig) as uoms, min(l.narration) as sample_narration
from public.inv_movement_line l where l.classification_status = 'UNCLASSIFIED'
group by 1,2,3,4,5,6,7,8;

create or replace view public.v_inv_movement_normalisation_issues with (security_invoker = true) as
select company, voucher_date, tally_item_name, uom_orig, norm_status, count(*) as lines
from public.inv_movement_line where norm_status <> 'OK' and movement_class not in ('production_stub','order_no_stock_effect')
group by 1,2,3,4,5;

create or replace view public.v_inv_movement_unmapped_summary with (security_invoker = true) as
select 'stored_unmapped'::text as kind, company, tally_item_name, voucher_type, direction, movement_class,
       count(*) as lines, sum(qty_orig) as qty_sum, min(voucher_date) as first_day, max(voucher_date) as last_day
from public.inv_movement_line where inv_stock_item_id is null group by 2,3,4,5,6
union all
select 'evidence_only', company, tally_item_name, voucher_type, direction, movement_class,
       sum(lines), sum(qty_sum), min(voucher_date), max(voucher_date)
from public.inv_movement_unmapped_evidence group by 2,3,4,5,6;

-- Item x month facts. Three separate quantities: operational consumption, net material wastage, replenishment demand.
create or replace view public.v_inv_consumption_month_v2 with (security_invoker = true) as
with agg as (
  select l.inv_stock_item_id as item_id, date_trunc('month', l.voucher_date)::date as month_start,
    coalesce(sum(l.consumption_sign   * abs(l.qty_norm_signed)) filter (where l.norm_status = 'OK'), 0) as consumed_qty,
    coalesce(sum(l.wastage_sign       * abs(l.qty_norm_signed)) filter (where l.norm_status = 'OK'), 0) as wastage_qty,
    coalesce(sum(l.replenishment_sign * abs(l.qty_norm_signed)) filter (where l.norm_status = 'OK'), 0) as replenishment_qty,
    coalesce(sum(abs(l.qty_norm_signed)) filter (where l.movement_class = 'adjustment_positive' and l.norm_status = 'OK'), 0) as adjustment_positive_qty,
    coalesce(sum(abs(l.qty_norm_signed)) filter (where l.movement_class = 'adjustment_negative' and l.norm_status = 'OK'), 0) as adjustment_negative_qty,
    count(*) filter (where l.classification_status = 'UNCLASSIFIED') as unclassified_lines,
    count(*) filter (where l.norm_status <> 'OK' and l.movement_class not in ('production_stub','order_no_stock_effect')) as unnormalised_lines
  from public.inv_movement_line l where l.inv_stock_item_id is not null group by 1,2),
gm as (select date_trunc('month', voucher_date)::date as month_start, count(*) as unmapped_relevant_lines
       from public.inv_movement_line where inv_stock_item_id is null and classification_status <> 'UNCLASSIFIED' group by 1)
select i.id as inv_stock_item_id, mc.month_start, mc.expected_company, mc.is_elapsed, mc.extraction_complete,
       coalesce(a.consumed_qty,0) as consumed_qty, coalesce(a.wastage_qty,0) as wastage_qty,
       coalesce(a.replenishment_qty,0) as replenishment_qty,
       coalesce(a.adjustment_positive_qty,0) as adjustment_positive_qty, coalesce(a.adjustment_negative_qty,0) as adjustment_negative_qty,
       coalesce(a.unclassified_lines,0) as unclassified_lines, coalesce(a.unnormalised_lines,0) as unnormalised_lines,
       coalesce(g.unmapped_relevant_lines,0) as month_unmapped_relevant_lines,
       (mc.is_elapsed and mc.extraction_complete and coalesce(a.unclassified_lines,0) = 0 and coalesce(a.unnormalised_lines,0) = 0) as month_valid
from public.inv_stock_item i
cross join public.v_inv_movement_month_coverage mc
left join agg a on a.item_id = i.id and a.month_start = mc.month_start
left join gm g on g.month_start = mc.month_start
where exists (select 1 from public.inv_stock_item_class_map cm join public.inv_class_category c on c.id = cm.category_id
              where cm.stock_item_id = i.id and c.code in ('RM','PM','IND'));

-- Rolling replenishment rate. Windows END at the latest EXPECTED completed calendar month (the prior month), never at the
-- latest month that happens to be complete. A window average is returned ONLY when every month in it is valid.
create or replace view public.v_inv_consumption_rate_v2 with (security_invoker = true) as
with anchor as (select (date_trunc('month', current_date) - interval '1 month')::date as m),
fresh as (select b.company, max(b.last_success_at) as last_success_at, max(b.last_attempt_at) as last_attempt_at
          from public.inv_movement_extract_batch b
          where b.company = (select c.company from public.inv_movement_company c where c.active and current_date between c.fy_from and c.fy_to)
          group by 1),
w as (
  select v.inv_stock_item_id,
    count(*) filter (where v.month_start > (select m from anchor) - interval '3 months')  as n3,
    count(*) filter (where v.month_start > (select m from anchor) - interval '3 months'  and v.month_valid) as v3,
    count(*) filter (where v.month_start > (select m from anchor) - interval '3 months'  and not v.extraction_complete) as x3,
    count(*) filter (where v.month_start > (select m from anchor) - interval '3 months'  and v.unclassified_lines > 0) as c3,
    count(*) filter (where v.month_start > (select m from anchor) - interval '3 months'  and v.unnormalised_lines > 0) as u3,
    avg(v.replenishment_qty) filter (where v.month_start > (select m from anchor) - interval '3 months')  as a3,
    count(*) filter (where v.month_start > (select m from anchor) - interval '6 months')  as n6,
    count(*) filter (where v.month_start > (select m from anchor) - interval '6 months'  and v.month_valid) as v6,
    count(*) filter (where v.month_start > (select m from anchor) - interval '6 months'  and not v.extraction_complete) as x6,
    count(*) filter (where v.month_start > (select m from anchor) - interval '6 months'  and v.unclassified_lines > 0) as c6,
    count(*) filter (where v.month_start > (select m from anchor) - interval '6 months'  and v.unnormalised_lines > 0) as u6,
    avg(v.replenishment_qty) filter (where v.month_start > (select m from anchor) - interval '6 months')  as a6,
    avg(v.consumed_qty)      filter (where v.month_start > (select m from anchor) - interval '6 months')  as o6,
    count(*) filter (where v.month_start > (select m from anchor) - interval '12 months') as n12,
    count(*) filter (where v.month_start > (select m from anchor) - interval '12 months' and v.month_valid) as v12,
    count(*) filter (where v.month_start > (select m from anchor) - interval '12 months' and not v.extraction_complete) as x12,
    count(*) filter (where v.month_start > (select m from anchor) - interval '12 months' and v.unclassified_lines > 0) as c12,
    count(*) filter (where v.month_start > (select m from anchor) - interval '12 months' and v.unnormalised_lines > 0) as u12,
    avg(v.replenishment_qty) filter (where v.month_start > (select m from anchor) - interval '12 months') as a12
  from public.v_inv_consumption_month_v2 v where v.month_start <= (select m from anchor) group by 1)
select w.inv_stock_item_id, (select m from anchor) as anchor_month,
  case when w.n3 = 3 and w.v3 = 3 then 'VALID' when w.n3 < 3 or w.x3 > 0 then 'INCOMPLETE_EXTRACTION' when w.c3 > 0 then 'CLASSIFICATION_INCOMPLETE' when w.u3 > 0 then 'UOM_INCOMPLETE' else 'NO_DATA' end as window_status_3m,
  case when w.n6 = 6 and w.v6 = 6 then 'VALID' when w.n6 < 6 or w.x6 > 0 then 'INCOMPLETE_EXTRACTION' when w.c6 > 0 then 'CLASSIFICATION_INCOMPLETE' when w.u6 > 0 then 'UOM_INCOMPLETE' else 'NO_DATA' end as window_status_6m,
  case when w.n12 = 12 and w.v12 = 12 then 'VALID' when w.n12 < 12 or w.x12 > 0 then 'INCOMPLETE_EXTRACTION' when w.c12 > 0 then 'CLASSIFICATION_INCOMPLETE' when w.u12 > 0 then 'UOM_INCOMPLETE' else 'NO_DATA' end as window_status_12m,
  case when w.n3 = 3 and w.v3 = 3 then w.a3 end as replenishment_avg_3m,
  case when w.n6 = 6 and w.v6 = 6 then w.a6 end as replenishment_avg_6m,
  case when w.n12 = 12 and w.v12 = 12 then w.a12 end as replenishment_avg_12m,
  case when w.n6 = 6 and w.v6 = 6 then w.o6 end as operational_consumption_avg_6m,
  (w.n3 = 3 and w.v3 = 3 and w.a3 = 0) as verified_zero_3m,
  (w.n6 = 6 and w.v6 = 6 and w.a6 = 0) as verified_zero_6m,
  (w.n12 = 12 and w.v12 = 12 and w.a12 = 0) as verified_zero_12m,
  w.v3 as valid_months_3m, w.v6 as valid_months_6m, w.v12 as valid_months_12m,
  (select bool_and(f.last_success_at > now() - interval '3 days') from fresh f) as data_fresh,
  (select max(f.last_success_at) from fresh f) as last_success_at, (select max(f.last_attempt_at) from fresh f) as last_attempt_at,
  (w.n6 = 6 and w.v6 = 6 and coalesce((select bool_and(f.last_success_at > now() - interval '3 days') from fresh f), false)) as rate_authoritative_6m
from w;

-- Snapshot sources (scope: fuel/consumables/plm all godowns; rm Ready-to-Use; rm RMS).
create or replace view public.v_inv_snapshot_union with (security_invoker = true) as
select 'rm_ready'::text as source, as_of_date, tally_item_name, qty_value from public.tally_rm_stock_snapshot
union all select 'rm_rms', as_of_date, tally_item_name, qty_value from public.tally_rm_rms_stock_snapshot
union all select 'plm', as_of_date, tally_item_name, qty_value from public.tally_plm_stock_snapshot
union all select 'fuel', as_of_date, tally_item_name, qty_value from public.tally_fuel_stock_snapshot
union all select 'consumables', as_of_date, tally_item_name, qty_value from public.tally_consumables_stock_snapshot;

-- Stock-equation reconciliation. ALWAYS filter by item/date before use (an unfiltered scan is large).
create or replace view public.v_inv_movement_reconciliation with (security_invoker = true) as
with s as (
  select source, tally_item_name, as_of_date, sum(qty_value) as closing, count(*) as rows_same_day,
         lag(sum(qty_value)) over (partition by source, tally_item_name order by as_of_date) as prev_closing,
         lag(as_of_date)     over (partition by source, tally_item_name order by as_of_date) as prev_date
  from public.v_inv_snapshot_union group by source, tally_item_name, as_of_date),
dup as (select tally_item_name, as_of_date, count(distinct source) as sources from public.v_inv_snapshot_union group by 1,2)
select s.source, s.tally_item_name, s.prev_date, s.as_of_date, s.prev_closing, s.closing, m.net_movement,
       s.closing - s.prev_closing - m.net_movement as residual,
       m.non_native_uom_lines, m.unclassified_lines, m.norm_issue_lines,
       (s.rows_same_day > 1) as duplicate_snapshot_rows, (d.sources > 1) as item_in_multiple_snapshot_sources,
       (public.inv_movement_fy(s.prev_date) <> public.inv_movement_fy(s.as_of_date)) as crosses_fy_boundary,
       (select bool_and(exists (select 1 from public.inv_movement_extract_batch b join public.inv_movement_company c on c.company = b.company
                                where b.status = 'COMPLETE' and b.extract_date = g::date and g::date between c.fy_from and c.fy_to))
          from generate_series(s.prev_date + 1, s.as_of_date, interval '1 day') g) as window_fully_covered
from s join dup d on d.tally_item_name = s.tally_item_name and d.as_of_date = s.as_of_date
cross join lateral (
  select coalesce(sum(l.qty_norm_signed) filter (where l.in_stock_equation and l.norm_status = 'OK'), 0) as net_movement,
         count(*) filter (where l.uom_factor is distinct from 1) as non_native_uom_lines,
         count(*) filter (where l.classification_status = 'UNCLASSIFIED') as unclassified_lines,
         count(*) filter (where l.norm_status <> 'OK') as norm_issue_lines
  from public.inv_movement_line l
  where l.tally_item_name = s.tally_item_name and l.voucher_date > s.prev_date and l.voucher_date <= s.as_of_date
    and (s.source in ('fuel','consumables','plm')
         or (s.source = 'rm_ready' and l.godown = 'Warehouse No.2 (Ready to Use)')
         or (s.source = 'rm_rms'   and l.godown = 'Warehouse No.2 (RMS)'))) m
where s.prev_date is not null;

revoke all on public.v_inv_movement_covered_day, public.v_inv_movement_month_coverage, public.v_inv_movement_unclassified,
      public.v_inv_movement_normalisation_issues, public.v_inv_movement_unmapped_summary, public.v_inv_consumption_month_v2,
      public.v_inv_consumption_rate_v2, public.v_inv_snapshot_union, public.v_inv_movement_reconciliation from public, anon, authenticated;
grant select on public.v_inv_movement_covered_day, public.v_inv_movement_month_coverage, public.v_inv_movement_unclassified,
      public.v_inv_movement_normalisation_issues, public.v_inv_movement_unmapped_summary, public.v_inv_consumption_month_v2,
      public.v_inv_consumption_rate_v2, public.v_inv_snapshot_union, public.v_inv_movement_reconciliation to service_role;

