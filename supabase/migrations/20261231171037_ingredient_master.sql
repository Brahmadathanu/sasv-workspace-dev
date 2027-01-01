-- Take the busy tables first and give way at once if a live job is using them, so this can never block or cancel that job in a deadlock.
set local lock_timeout = '800ms';
set local statement_timeout = '60s';
lock table public.inv_stock_item, public.inv_class_subgroup in access exclusive mode;

-- One ingredient master, independent of e-Aushadhi. The e-Aushadhi ingredient list becomes public.ingredient and keeps its numbers, so no saved line changes;
-- e-Aushadhi then reads the master through its own functions and its own map of parts. Nothing in the master refers to e-Aushadhi.
-- Replaces inv_material_identity, inv_material_identity_name, inv_material_identity_part, inv_material_stock_item_map,
-- regulatory.ingredient_identity and regulatory.ingredient_stock_item_map. Run as a single transaction.

-- A full copy of everything removed stays in the permanent audit log.
insert into regulatory.audit_event(entity_schema, entity_table, entity_key, action, old_data, application_name)
select s, t, 'ALL', 'DELETE', d, 'one_ingredient_master' from (values
  ('public', 'inv_material_identity', (select jsonb_agg(to_jsonb(x)) from public.inv_material_identity x)),
  ('public', 'inv_material_identity_name', (select jsonb_agg(to_jsonb(x)) from public.inv_material_identity_name x)),
  ('public', 'inv_material_identity_part', (select jsonb_agg(to_jsonb(x)) from public.inv_material_identity_part x)),
  ('public', 'inv_material_stock_item_map', (select jsonb_agg(to_jsonb(x)) from public.inv_material_stock_item_map x)),
  ('regulatory', 'ingredient_identity', (select jsonb_agg(to_jsonb(x)) from regulatory.ingredient_identity x)),
  ('regulatory', 'ingredient_stock_item_map', (select jsonb_agg(to_jsonb(x)) from regulatory.ingredient_stock_item_map x))) v(s, t, d);

drop view regulatory.v_source_line_material_resolution;                         -- used by nothing

-- One spelling of a text: single spaces, no invisible characters, one form of the Malayalam chillu letters. Blank becomes null.
create function app_private.clean_text(p text) returns text
language sql immutable strict parallel safe set search_path to ''
as $function$
  select nullif(btrim(regexp_replace(regexp_replace(normalize(
           replace(replace(replace(replace(replace(p, E'\u0D23\u0D4D\u200D', E'\u0D7A'), E'\u0D28\u0D4D\u200D', E'\u0D7B'), E'\u0D30\u0D4D\u200D', E'\u0D7C'),
             E'\u0D32\u0D4D\u200D', E'\u0D7D'), E'\u0D33\u0D4D\u200D', E'\u0D7E'), NFC),
         '[\u200B-\u200F\u2060\uFEFF]', '', 'g'), '[\s\u00A0]+', ' ', 'g')), '');
$function$;
-- A clean text in Latin letters (English or romanised), or in one Indian script. Null is accepted.
create function app_private.is_text(p text, p_script text, p_max integer) returns boolean
language sql immutable parallel safe set search_path to ''
as $function$
  select p is null or (p is not distinct from app_private.clean_text(p) and length(p) <= p_max and case p_script
    when 'LATIN' then p !~ '[\u0900-\u0D7F]'
    when 'SANSKRIT' then p ~ '[\u0900-\u097F]' and p !~ '[\u0B80-\u0BFF\u0D00-\u0D7F]'
    when 'TAMIL' then p ~ '[\u0B80-\u0BFF]' and p !~ '[\u0900-\u097F\u0D00-\u0D7F]'
    when 'MALAYALAM' then p ~ '[\u0D00-\u0D7F]' and p !~ '[\u0900-\u097F\u0B80-\u0BFF]' else false end);
$function$;
revoke all on function app_private.clean_text(text), app_private.is_text(text, text, integer) from public, anon, authenticated;
grant execute on function app_private.clean_text(text), app_private.is_text(text, text, integer) to service_role;

create table public.ingredient_family (
  id bigint generated always as identity primary key,
  name text not null check (app_private.is_text(name, 'LATIN', 100)));
create unique index ingredient_family_name_uidx on public.ingredient_family (lower(name));

-- An ingredient is known by its scientific, common or trade name: at least one is needed. Variety tells apart white and red kunni, or navara and champa rice.
alter table regulatory.ingredient_identity set schema public;
alter table public.ingredient_identity rename to ingredient;
alter table public.ingredient rename column identity_notes to notes;
drop index public.ingredient_identity_scientific_name_idx, public.ingredient_identity_active_scientific_uidx;
alter table public.ingredient
  add column common_name text, add column trade_name text, add column variety text,
  add column family_id bigint references public.ingredient_family(id) on delete restrict,
  add column longevity text check (longevity in ('Annual', 'Annual - Perennial', 'Biennial', 'Ephemeral', 'Perennial')),
  add column habit text check (habit in ('Aquatic', 'Carnivorous', 'Climber', 'Creeper', 'Epiphyte', 'Herb', 'Parasitic', 'Shrub', 'Succulent', 'Tree', 'Twiner'));
update public.ingredient set common_name = scientific_name, scientific_name = null
 where scientific_name !~ '^[A-Z][a-z]+ (x )?[a-z][a-z-]+' or scientific_name in ('Ammonium chloride', 'Iron filings');
alter table public.ingredient
  add constraint ingredient_one_name check (num_nonnulls(scientific_name, common_name, trade_name) > 0),
  add constraint ingredient_scientific_form check (app_private.is_text(scientific_name, 'LATIN', 300) and scientific_name ~ '^[A-Z][a-z]+ (x )?[a-z][a-z-]+'),
  add constraint ingredient_name_text check (app_private.is_text(common_name, 'LATIN', 300) and app_private.is_text(trade_name, 'LATIN', 300) and app_private.is_text(variety, 'LATIN', 100));
alter index public.ingredient_identity_pkey rename to ingredient_pkey;
create unique index ingredient_base_name_uidx on public.ingredient (lower(coalesce(scientific_name, common_name, trade_name)), lower(coalesce(variety, ''))) where is_active;
create index ingredient_family_idx on public.ingredient (family_id);
alter trigger ingredient_identity_audit on public.ingredient rename to audit_row;

-- The master's own list of parts, with every language side by side.
create table public.officinal_part (
  id bigint generated always as identity primary key,
  name text not null check (app_private.is_text(name, 'LATIN', 100)),
  short_form text check (app_private.is_text(short_form, 'LATIN', 30)),
  sanskrit_roman text check (app_private.is_text(sanskrit_roman, 'LATIN', 100)), sanskrit_native text check (app_private.is_text(sanskrit_native, 'SANSKRIT', 100)),
  tamil_roman text check (app_private.is_text(tamil_roman, 'LATIN', 100)), tamil_native text check (app_private.is_text(tamil_native, 'TAMIL', 100)),
  malayalam_roman text check (app_private.is_text(malayalam_roman, 'LATIN', 100)), malayalam_native text check (app_private.is_text(malayalam_native, 'MALAYALAM', 100)));
create unique index officinal_part_name_uidx on public.officinal_part (lower(name));

-- Stock classification keeps the same part twice, fresh and dried. This ties both to the one part.
create table public.officinal_part_stock_class (
  subgroup_id bigint primary key references public.inv_class_subgroup(id) on delete cascade,
  part_id bigint not null references public.officinal_part(id) on delete restrict);
create index officinal_part_stock_class_part_idx on public.officinal_part_stock_class (part_id);

-- e-Aushadhi's side: which of its own part names stands for a part of the master. A part without a row is simply not offered there.
create table regulatory.officinal_part_term (
  part_id bigint primary key references public.officinal_part(id) on delete restrict,
  controlled_term_id bigint not null,
  domain_code text not null default 'PART_USED' check (domain_code = 'PART_USED'),
  foreign key (controlled_term_id, domain_code) references regulatory.controlled_term(id, domain_code) on delete restrict);
create index officinal_part_term_term_idx on regulatory.officinal_part_term (controlled_term_id);

create table public.ingredient_part (
  id bigint generated always as identity primary key,
  ingredient_id bigint not null references public.ingredient(id) on delete restrict,
  part_id bigint not null references public.officinal_part(id) on delete restrict,
  unique (ingredient_id, part_id));
create index ingredient_part_part_idx on public.ingredient_part (part_id);

-- Every other name, one per row, romanised and in its own script side by side. A name may belong to one part only (nutmeg and mace, neem and neem oil).
-- One name of each language is the main one; the rest are its other names.
create table public.ingredient_name (
  id bigint generated always as identity primary key,
  ingredient_id bigint not null references public.ingredient(id) on delete restrict,
  part_id bigint,
  name_type text not null check (name_type in ('SCIENTIFIC', 'COMMON', 'TRADE', 'SANSKRIT', 'TAMIL', 'MALAYALAM')),
  name_roman text check (app_private.is_text(name_roman, 'LATIN', 300)),
  name_native text check (app_private.is_text(name_native, name_type, 300)),
  is_main boolean not null default false,
  constraint ingredient_name_not_empty check (name_roman is not null or name_native is not null),
  constraint ingredient_name_main_place check (not is_main or part_id is not null or name_type in ('SANSKRIT', 'TAMIL', 'MALAYALAM')),   -- the main English names stand on the ingredient itself
  foreign key (ingredient_id, part_id) references public.ingredient_part(ingredient_id, part_id) on delete restrict);
create unique index ingredient_name_roman_uidx on public.ingredient_name (ingredient_id, name_type, coalesce(part_id, 0), lower(name_roman)) where name_roman is not null;
create unique index ingredient_name_native_uidx on public.ingredient_name (ingredient_id, name_type, coalesce(part_id, 0), name_native) where name_native is not null;
create unique index ingredient_name_main_uidx on public.ingredient_name (ingredient_id, name_type, coalesce(part_id, 0)) where is_main;

-- An ingredient may have many stock items; a stock item is one ingredient. Plant, animal or mineral, and fresh or dried, are read from the stock classification.
create table public.ingredient_stock_item (
  stock_item_id bigint primary key references public.inv_stock_item(id) on delete restrict,
  ingredient_id bigint not null references public.ingredient(id) on delete restrict,
  part_id bigint,
  foreign key (ingredient_id, part_id) references public.ingredient_part(ingredient_id, part_id) on delete restrict);
create index ingredient_stock_item_ingredient_idx on public.ingredient_stock_item (ingredient_id, part_id);

-- What regulates an ingredient and what that restricts. Regulations and their categories are rows, so a new law or list needs no change here.
create table public.regulation (
  id bigint generated always as identity primary key,
  name text not null check (app_private.is_text(name, 'LATIN', 200)),
  short_name text not null check (app_private.is_text(short_name, 'LATIN', 40)),
  kind text not null check (kind in ('Conservation status', 'Law or treaty', 'Trade rule', 'Company rule')));
create unique index regulation_name_uidx on public.regulation (lower(name));
create unique index regulation_short_name_uidx on public.regulation (lower(short_name));

create table public.regulation_category (
  id bigint generated always as identity primary key,
  regulation_id bigint not null references public.regulation(id) on delete restrict,
  name text not null check (app_private.is_text(name, 'LATIN', 150)),
  sort_order smallint not null default 0,
  unique (regulation_id, id));
create unique index regulation_category_name_uidx on public.regulation_category (regulation_id, lower(name));

-- One row for each time an ingredient, or one part of it, stands under a regulation. An ended row stays as history.
create table public.ingredient_regulation (
  id bigint generated always as identity primary key,
  ingredient_id bigint not null references public.ingredient(id) on delete restrict,
  part_id bigint,
  regulation_id bigint not null references public.regulation(id) on delete restrict,
  category_id bigint,
  effective_from date, effective_to date,
  checked_on date,
  reference text check (app_private.is_text(reference, 'LATIN', 500)),
  note text check (app_private.is_text(note, 'LATIN', 1000)),
  constraint ingredient_regulation_dates check (effective_to >= effective_from),
  foreign key (regulation_id, category_id) references public.regulation_category(regulation_id, id) on delete restrict,
  foreign key (ingredient_id, part_id) references public.ingredient_part(ingredient_id, part_id) on delete restrict);
create unique index ingredient_regulation_open_uidx on public.ingredient_regulation (ingredient_id, regulation_id, coalesce(part_id, 0)) where effective_to is null;
create index ingredient_regulation_category_idx on public.ingredient_regulation (regulation_id, category_id);

-- What it restricts: which activity, for wild or cultivated material, and how.
create table public.ingredient_restriction (
  id bigint generated always as identity primary key,
  ingredient_regulation_id bigint not null references public.ingredient_regulation(id) on delete cascade,
  activity text not null check (activity in ('Collection', 'Procurement', 'Possession', 'Use in manufacture', 'Sale', 'Export', 'Import')),
  source text not null default 'Any' check (source in ('Any', 'Wild', 'Cultivated or captive-bred')),
  effect text not null check (effect in ('Banned', 'Permit needed', 'Quota', 'Allowed with conditions')),
  condition text check (app_private.is_text(condition, 'LATIN', 500)),
  constraint ingredient_restriction_condition check (effect not in ('Quota', 'Allowed with conditions') or condition is not null),
  unique (ingredient_regulation_id, activity, source));

insert into public.regulation(name, short_name, kind) values
  ('IUCN Red List of Threatened Species', 'IUCN', 'Conservation status'),
  ('Convention on International Trade in Endangered Species of Wild Fauna and Flora', 'CITES', 'Law or treaty'),
  ('Wild Life (Protection) Act, 1972', 'Wild Life Act', 'Law or treaty'),
  ('Export policy of India (DGFT)', 'Export policy', 'Trade rule');
insert into public.regulation_category(regulation_id, name, sort_order)
select r.id, c.name, c.o from (values
  ('IUCN', 1, 'Extinct (EX)'), ('IUCN', 2, 'Extinct in the Wild (EW)'), ('IUCN', 3, 'Critically Endangered (CR)'), ('IUCN', 4, 'Endangered (EN)'), ('IUCN', 5, 'Vulnerable (VU)'),
  ('IUCN', 6, 'Near Threatened (NT)'), ('IUCN', 7, 'Least Concern (LC)'), ('IUCN', 8, 'Data Deficient (DD)'), ('IUCN', 9, 'Not Evaluated (NE)'),
  ('CITES', 1, 'Appendix I'), ('CITES', 2, 'Appendix II'), ('CITES', 3, 'Appendix III'),
  ('Wild Life Act', 1, 'Schedule I'), ('Wild Life Act', 2, 'Schedule II'), ('Wild Life Act', 3, 'Schedule III'), ('Wild Life Act', 4, 'Schedule IV'),
  ('Export policy', 1, 'Prohibited'), ('Export policy', 2, 'Restricted'), ('Export policy', 3, 'Free')) c(short_name, o, name)
  join public.regulation r on r.short_name = c.short_name;

create function app_private.ingredient_stock_item_check() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare v_name text; v_rm boolean; v_part bigint;
begin
  select s.name, coalesce(c.code = 'RM', false), pc.part_id into v_name, v_rm, v_part from public.inv_stock_item s
    left join public.inv_stock_item_class_map m on m.stock_item_id = s.id left join public.inv_class_category c on c.id = m.category_id
    left join public.officinal_part_stock_class pc on pc.subgroup_id = m.subgroup_id where s.id = new.stock_item_id;
  if not v_rm then raise exception using errcode = '23514', message = format('%s is not a raw material', v_name); end if;
  if v_part <> new.part_id then raise exception using errcode = '23514', message = format('%s is classified under another part in stock', v_name); end if;
  return new;
end
$function$;
create trigger ingredient_stock_item_check before insert or update on public.ingredient_stock_item for each row execute function app_private.ingredient_stock_item_check();
revoke all on function app_private.ingredient_stock_item_check() from public, anon, authenticated;

-- Carry over what exists.
insert into public.officinal_part(name, short_form, malayalam_native)
select case when t.label = upper(t.label) then initcap(t.label) else t.label end, (select min(s.abbr) from public.inv_class_subgroup s where lower(s.label) = lower(t.label)),
       (select min(p.malayalam_part_name) from public.inv_material_identity_part p where lower(p.canonical_part_name) = lower(t.label))
  from regulatory.controlled_term t where t.domain_code = 'PART_USED' and t.code <> 'AS_PER_TEXT' order by lower(t.label);
insert into regulatory.officinal_part_term(part_id, controlled_term_id)
select p.id, t.id from public.officinal_part p join regulatory.controlled_term t on t.domain_code = 'PART_USED' and lower(t.label) = lower(p.name);
insert into public.officinal_part_stock_class(subgroup_id, part_id)
select s.id, p.id from public.inv_class_subgroup s join public.officinal_part p on lower(p.name) = lower(s.label);

insert into public.ingredient_part(ingredient_id, part_id)
select distinct i.id, o.id from public.inv_material_identity_part p
  join public.ingredient i on i.material_identity_id = p.material_identity_id
  join public.officinal_part o on lower(o.name) = lower(p.canonical_part_name) where p.active;

with n as (
  select i.id as ingredient_id, o.id as part_id, n.name_type, n.name_value,
         count(*) over (partition by i.id, o.id, n.name_type) as same
    from public.inv_material_identity_name n join public.ingredient i on i.material_identity_id = n.material_identity_id
    left join public.inv_material_identity_part p on p.id = n.material_part_id
    left join public.officinal_part o on lower(o.name) = lower(p.canonical_part_name)
   where n.active
), malayalam as (                                                               -- one romanised and one native name: the same name
  select coalesce(r.ingredient_id, v.ingredient_id) as ingredient_id, coalesce(r.part_id, v.part_id) as part_id, r.name_value as roman, v.name_value as native
    from (select * from n where name_type = 'MALAYALAM_ROMAN') r
    full join (select * from n where name_type = 'MALAYALAM_NATIVE') v
      on v.ingredient_id = r.ingredient_id and coalesce(v.part_id, 0) = coalesce(r.part_id, 0) and v.same = 1 and r.same = 1
), rows_ as (
  select ingredient_id, part_id, 'MALAYALAM' as name_type, roman, native from malayalam
  union all select ingredient_id, part_id, name_type, name_value, null from n where name_type in ('SANSKRIT', 'TAMIL')
  union all select id, null, 'SANSKRIT', canonical_name, null from public.ingredient where canonical_name <> coalesce(scientific_name, common_name)   -- one duplicate no longer in use
)
insert into public.ingredient_name(ingredient_id, part_id, name_type, name_roman, name_native, is_main)
select ingredient_id, part_id, name_type, roman, native, count(*) over (partition by ingredient_id, part_id, name_type) = 1
  from rows_ order by ingredient_id, name_type, roman, native;

insert into public.ingredient_stock_item(ingredient_id, stock_item_id)
select ingredient_id, stock_item_id from regulatory.ingredient_stock_item_map where mapping_status in ('DRAFT', 'VERIFIED');

do $do$
begin
  if exists (select 1 from public.inv_material_identity_name n join public.ingredient i on i.material_identity_id = n.material_identity_id where n.active
              and not exists (select 1 from public.ingredient_name x where x.ingredient_id = i.id and n.name_value in (x.name_roman, x.name_native)))
     or (select count(*) from public.ingredient_part) <> (select count(*) from public.inv_material_identity_part where active)
     or exists (select 1 from public.inv_material_identity m where not exists (select 1 from public.ingredient i where i.material_identity_id = m.id and coalesce(i.scientific_name, i.common_name) = m.scientific_name))
     or exists (select 1 from public.ingredient where sanskrit_name is not null or tamil_name is not null or malayalam_name is not null) then
    raise exception 'Something was not carried over; nothing has been changed';
  end if;
end
$do$;

update public.ingredient set notes = null where notes like 'Provisional %' or notes = 'Added while linking a composition line.';
alter table public.ingredient drop column material_identity_id, drop column canonical_name, drop column sanskrit_name, drop column tamil_name, drop column malayalam_name, drop column ingredient_kind,
  add column row_version bigint not null default 1;                             -- last: the updated_at trigger counts it up on every later change

-- Recipes (still empty) point to the new master, and a line can only name a part listed for its ingredient.
alter table public.product_recipe_line drop constraint product_recipe_line_material_identity_id_fkey, drop constraint product_recipe_line_part_term_id_fkey;
alter table public.product_recipe_line rename column material_identity_id to ingredient_id;
alter table public.product_recipe_line rename column part_term_id to part_id;
alter table public.product_recipe_line add foreign key (ingredient_id) references public.ingredient(id) on delete restrict,
  add foreign key (part_id) references public.officinal_part(id) on delete restrict,
  add constraint product_recipe_line_ingredient_part_fkey foreign key (ingredient_id, part_id) references public.ingredient_part(ingredient_id, part_id) on delete restrict;
alter index public.ix_product_recipe_line_material rename to ix_product_recipe_line_ingredient;

drop table regulatory.ingredient_stock_item_map, public.inv_material_stock_item_map, public.inv_material_identity_name,
           public.inv_material_identity_part, public.inv_material_identity;

-- No direct reads or writes; every change is written to the audit log.
do $do$
declare t text;
begin
  foreach t in array array['public.ingredient_family', 'public.officinal_part', 'public.officinal_part_stock_class', 'regulatory.officinal_part_term', 'public.ingredient_part', 'public.ingredient_name', 'public.ingredient_stock_item',
    'public.regulation', 'public.regulation_category', 'public.ingredient_regulation', 'public.ingredient_restriction'] loop
    execute format('alter table %s enable row level security', t);
    execute format('revoke all on %s from anon, authenticated', t);
    execute format('create policy external_reviewer_quarantine on %s as restrictive for all to authenticated using (not (select app_is_external_reviewer())) with check (not (select app_is_external_reviewer()))', t);
    execute format('create trigger external_reviewer_reject_dml before insert or delete or update or truncate on %s for each statement execute function app_external_reviewer_reject_dml()', t);
    execute format('create trigger audit_row after insert or delete or update on %s for each row execute function regulatory.trg_audit_row()', t);
  end loop;
end
$do$;
revoke all on public.ingredient from anon, authenticated;
grant select, insert, update, delete on regulatory.officinal_part_term to service_role;

-- One line per ingredient with its main names, for other functions to read.
create view public.v_ingredient with (security_invoker = true) as
select i.id, coalesce(i.scientific_name, i.common_name, i.trade_name) || coalesce(' (' || i.variety || ')', '') as name, i.scientific_name, i.common_name, i.trade_name, i.variety,
       f.name as family, i.longevity, i.habit, n.sanskrit_name, n.sanskrit_native, n.tamil_name, n.tamil_native, n.malayalam_name, n.malayalam_native, i.notes, i.is_active, i.row_version
  from public.ingredient i
  left join public.ingredient_family f on f.id = i.family_id
  left join lateral (
    select string_agg(x.name_roman, ' / ' order by x.id) filter (where x.name_type = 'SANSKRIT') as sanskrit_name,
           string_agg(x.name_native, ' / ' order by x.id) filter (where x.name_type = 'SANSKRIT') as sanskrit_native,
           string_agg(x.name_roman, ' / ' order by x.id) filter (where x.name_type = 'TAMIL') as tamil_name,
           string_agg(x.name_native, ' / ' order by x.id) filter (where x.name_type = 'TAMIL') as tamil_native,
           string_agg(x.name_roman, ' / ' order by x.id) filter (where x.name_type = 'MALAYALAM') as malayalam_name,
           string_agg(x.name_native, ' / ' order by x.id) filter (where x.name_type = 'MALAYALAM') as malayalam_native
      from public.ingredient_name x where x.ingredient_id = i.id and x.is_main
       and (x.part_id is null or not exists (select 1 from public.ingredient_name y where y.ingredient_id = i.id and y.name_type = x.name_type and y.is_main and y.part_id is null))) n on true;
revoke all on public.v_ingredient from anon, authenticated;

-- ---------------------------------------------------------------- Product Recipes functions
create function app_private.ingredient_regulations_json(p_id bigint) returns jsonb
language sql stable security definer set search_path to 'public', 'pg_temp'
as $function$
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'regulation_id', x.regulation_id, 'regulation', r.short_name, 'kind', r.kind, 'category_id', x.category_id, 'category', c.name, 'part_id', x.part_id,
           'effective_from', x.effective_from, 'effective_to', x.effective_to, 'checked_on', x.checked_on, 'reference', x.reference, 'note', x.note,
           'in_force', current_date between coalesce(x.effective_from, current_date) and coalesce(x.effective_to, current_date),
           'restrictions', (select coalesce(jsonb_agg(jsonb_build_object('activity', s.activity, 'source', s.source, 'effect', s.effect, 'condition', s.condition) order by s.id), '[]'::jsonb)
                              from public.ingredient_restriction s where s.ingredient_regulation_id = x.id)) order by x.effective_to desc nulls first, r.id, x.id), '[]'::jsonb)
    from public.ingredient_regulation x join public.regulation r on r.id = x.regulation_id left join public.regulation_category c on c.id = x.category_id where x.ingredient_id = p_id;
$function$;

create function app_private.ingredient_json(p_id bigint) returns jsonb
language sql stable security definer set search_path to 'public', 'pg_temp'
as $function$
  select to_jsonb(v) - array['sanskrit_native', 'tamil_native', 'malayalam_native'] || jsonb_build_object('malayalam_name', v.malayalam_native,
    'names', (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'type', n.name_type, 'part_id', n.part_id, 'roman', n.name_roman, 'native', n.name_native, 'main', n.is_main)
                                        order by n.name_type, n.is_main desc, n.id), '[]'::jsonb) from public.ingredient_name n where n.ingredient_id = v.id),
    'part_ids', (select coalesce(jsonb_agg(p.part_id order by p.id), '[]'::jsonb) from public.ingredient_part p where p.ingredient_id = v.id),
    'stock_items', (select coalesce(jsonb_agg(jsonb_build_object('stock_item_id', m.stock_item_id, 'part_id', coalesce(m.part_id, pc.part_id), 'code', s.code, 'name', s.name,
                                                                 'stock_class', b.label, 'stock_group', g.label, 'active', s.active) order by s.name), '[]'::jsonb)
                      from public.ingredient_stock_item m join public.inv_stock_item s on s.id = m.stock_item_id
                      left join public.inv_stock_item_class_map c on c.stock_item_id = s.id left join public.inv_class_subcategory b on b.id = c.subcategory_id
                      left join public.inv_class_group g on g.id = c.group_id left join public.officinal_part_stock_class pc on pc.subgroup_id = c.subgroup_id where m.ingredient_id = v.id),
    'regulations', app_private.ingredient_regulations_json(v.id),
    'used_in', (select count(distinct l.recipe_id) from public.product_recipe_line l where l.ingredient_id = v.id))
    from public.v_ingredient v where v.id = p_id;
$function$;

create or replace function public.rpc_product_recipe_lookup() returns jsonb
language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
begin
  perform public.require_permission('module:product-recipes', false);
  return jsonb_build_object(
    'ingredients', (select coalesce(jsonb_agg(app_private.ingredient_json(i.id) order by coalesce(i.scientific_name, i.common_name, i.trade_name), i.variety nulls first), '[]'::jsonb) from public.ingredient i where i.is_active),
    'parts', (select coalesce(jsonb_agg(to_jsonb(o) order by lower(o.name)), '[]'::jsonb) from public.officinal_part o),
    'families', (select coalesce(jsonb_agg(f.name order by f.name), '[]'::jsonb) from public.ingredient_family f),
    'regulations', (select coalesce(jsonb_agg(to_jsonb(r) || jsonb_build_object('categories', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by c.sort_order, c.id), '[]'::jsonb)
                                                                    from public.regulation_category c where c.regulation_id = r.id)) order by r.id), '[]'::jsonb) from public.regulation r),
    'units', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'code', u.code) order by u.id), '[]'::jsonb) from public.inv_uom u),
    'books', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.text_name) order by b.text_name), '[]'::jsonb) from public.publication_details b));
end
$function$;

-- One save for the whole ingredient: names, parts and stock items together. Creates it when p_id is empty.
create function public.rpc_ingredient_save(p_id bigint, p_row_version bigint, p_ingredient jsonb) returns jsonb
language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  r public.ingredient; v_uid uuid := auth.uid(); v_sci text := app_private.clean_text(p_ingredient->>'scientific_name'); v_common text := app_private.clean_text(p_ingredient->>'common_name');
  v_trade text := app_private.clean_text(p_ingredient->>'trade_name'); v_variety text := app_private.clean_text(p_ingredient->>'variety'); v_family text := app_private.clean_text(p_ingredient->>'family');
  v_active boolean := coalesce((p_ingredient->>'is_active')::boolean, true); v_family_id bigint; v_parts bigint[]; v_name_id bigint; n jsonb; v_text text; v_constraint text;
begin
  perform public.require_permission('module:product-recipes', true);
  if jsonb_typeof(p_ingredient->'names') is distinct from 'array' or jsonb_typeof(p_ingredient->'part_ids') is distinct from 'array'
     or jsonb_typeof(p_ingredient->'stock_items') is distinct from 'array' then raise exception using errcode='22023', message='The names, parts or stock items are missing'; end if;
  if num_nonnulls(v_sci, v_common, v_trade) = 0 then raise exception using errcode='22023', message='Give a scientific, common or trade name'; end if;
  if not v_active and exists (select 1 from public.product_recipe_line l where l.ingredient_id = p_id) then
    raise exception using errcode='22023', message='A recipe uses this ingredient, so it must stay in the list'; end if;
  if v_family is not null then
    insert into public.ingredient_family(name) values (v_family) on conflict (lower(name)) do nothing;
    select id into v_family_id from public.ingredient_family where lower(name) = lower(v_family);
  end if;
  if p_id is not null then
    select * into r from public.ingredient where id = p_id for update;
    if not found then raise exception using errcode='P0002', message='This ingredient no longer exists'; end if;
    if r.row_version is distinct from p_row_version then raise exception using errcode='40001', message='Someone else changed this ingredient. Reload it and try again.'; end if;
  end if;
  if v_active and exists (select 1 from public.ingredient i where i.is_active and i.id is distinct from p_id
       and lower(coalesce(i.scientific_name, i.common_name, i.trade_name)) = lower(coalesce(v_sci, v_common, v_trade)) and lower(coalesce(i.variety, '')) = lower(coalesce(v_variety, ''))) then
    raise exception using errcode='22023', message=format('%s is already in the list. If this is another variety of it, fill in Variety.', coalesce(v_sci, v_common, v_trade)); end if;
  if p_id is null then
    insert into public.ingredient(scientific_name, common_name, trade_name, variety, created_by) values (v_sci, v_common, v_trade, v_variety, v_uid) returning * into r;
  end if;
  update public.ingredient set scientific_name = v_sci, common_name = v_common, trade_name = v_trade, variety = v_variety, family_id = v_family_id,
         longevity = nullif(p_ingredient->>'longevity', ''), habit = nullif(p_ingredient->>'habit', ''),
         notes = app_private.clean_text(p_ingredient->>'notes'), is_active = v_active, updated_by = v_uid, row_version = row_version + 1 where id = r.id;

  select coalesce(array_agg(distinct value::bigint), '{}') into v_parts from jsonb_array_elements_text(p_ingredient->'part_ids');
  insert into public.ingredient_part(ingredient_id, part_id) select r.id, unnest(v_parts) on conflict do nothing;

  delete from public.ingredient_name x where x.ingredient_id = r.id and not exists (select 1 from jsonb_array_elements(p_ingredient->'names') e where (e->>'id')::bigint = x.id);
  update public.ingredient_name set is_main = false where ingredient_id = r.id and is_main;
  for n in select value from jsonb_array_elements(p_ingredient->'names') loop
    v_name_id := (n->>'id')::bigint;
    if v_name_id is null then
      insert into public.ingredient_name(ingredient_id, part_id, name_type, name_roman, name_native, is_main)
      values (r.id, (n->>'part_id')::bigint, n->>'type', app_private.clean_text(n->>'roman'), app_private.clean_text(n->>'native'), coalesce((n->>'main')::boolean, false));
    else
      update public.ingredient_name set part_id = (n->>'part_id')::bigint, name_type = n->>'type', name_roman = app_private.clean_text(n->>'roman'),
             name_native = app_private.clean_text(n->>'native'), is_main = coalesce((n->>'main')::boolean, false) where id = v_name_id and ingredient_id = r.id;
      if not found then raise exception using errcode='22023', message='A name does not belong to this ingredient'; end if;
    end if;
  end loop;
  update public.ingredient_name x set is_main = true where x.ingredient_id = r.id and not x.is_main and (x.part_id is not null or x.name_type in ('SANSKRIT', 'TAMIL', 'MALAYALAM'))   -- the only name of its kind is the main one
     and not exists (select 1 from public.ingredient_name y where y.ingredient_id = r.id and y.name_type = x.name_type and y.part_id is not distinct from x.part_id and y.id <> x.id);

  delete from public.ingredient_stock_item x where x.ingredient_id = r.id and not exists (select 1 from jsonb_array_elements(p_ingredient->'stock_items') e where (e->>'stock_item_id')::bigint = x.stock_item_id);
  select string_agg(format('%s is already linked to %s', s.name, i.name), E'\n') into v_text from jsonb_array_elements(p_ingredient->'stock_items') e
    join public.ingredient_stock_item x on x.stock_item_id = (e->>'stock_item_id')::bigint and x.ingredient_id <> r.id
    join public.inv_stock_item s on s.id = x.stock_item_id join public.v_ingredient i on i.id = x.ingredient_id;
  if v_text is not null then raise exception using errcode='22023', message=v_text; end if;
  insert into public.ingredient_stock_item(ingredient_id, part_id, stock_item_id)
  select r.id, (e->>'part_id')::bigint, (e->>'stock_item_id')::bigint from jsonb_array_elements(p_ingredient->'stock_items') e
  on conflict (stock_item_id) do update set part_id = excluded.part_id where ingredient_stock_item.part_id is distinct from excluded.part_id;
  delete from public.ingredient_part where ingredient_id = r.id and part_id <> all(v_parts);
  return app_private.ingredient_json(r.id);
exception
  when foreign_key_violation then raise exception using errcode='22023', message='A name, stock item, regulation or recipe uses a part that is not in this list of parts';
  when unique_violation then raise exception using errcode='22023', message='The same name is entered twice, or two names are marked as the main one';
  when check_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = '' then raise; end if;                                                                               -- our own plain message
    raise exception using errcode='22023', message = case
      when v_constraint = 'ingredient_scientific_form' then 'Write the scientific name like Zingiber officinale. Other names go under common or trade name.'
      when v_constraint like 'ingredient_name%' then 'A name is empty, too long, or in the wrong script for its language'
      else 'Choose longevity and habit from their lists' end;
end
$function$;

-- The regulations of one ingredient, saved together with their restrictions.
create function public.rpc_ingredient_regulations_save(p_id bigint, p_row_version bigint, p_regulations jsonb) returns jsonb
language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare v_version bigint; v_id bigint; n jsonb;
begin
  perform public.require_permission('module:product-recipes', true);
  if jsonb_typeof(p_regulations) is distinct from 'array' then raise exception using errcode='22023', message='The regulations are missing'; end if;
  select row_version into v_version from public.ingredient where id = p_id for update;
  if not found then raise exception using errcode='P0002', message='This ingredient no longer exists'; end if;
  if v_version is distinct from p_row_version then raise exception using errcode='40001', message='Someone else changed this ingredient. Reload it and try again.'; end if;
  delete from public.ingredient_regulation x where x.ingredient_id = p_id and not exists (select 1 from jsonb_array_elements(p_regulations) e where (e->>'id')::bigint = x.id);
  for n in select value from jsonb_array_elements(p_regulations) order by value->>'effective_to' nulls last loop                -- ended ones first, so a new one can take the place
    v_id := (n->>'id')::bigint;
    if jsonb_array_length(coalesce(n->'restrictions', '[]'::jsonb)) > 0 and exists (select 1 from public.regulation r where r.id = (n->>'regulation_id')::bigint and r.kind = 'Conservation status') then
      raise exception using errcode='22023', message='A conservation status does not restrict anything by itself. Enter the restriction under the law or rule that makes it.'; end if;
    if v_id is null then
      insert into public.ingredient_regulation(ingredient_id, regulation_id, part_id, effective_to)
      values (p_id, (n->>'regulation_id')::bigint, (n->>'part_id')::bigint, nullif(n->>'effective_to', '')::date) returning id into v_id;
    end if;
    update public.ingredient_regulation set regulation_id = (n->>'regulation_id')::bigint, category_id = (n->>'category_id')::bigint, part_id = (n->>'part_id')::bigint,
           effective_from = nullif(n->>'effective_from', '')::date, effective_to = nullif(n->>'effective_to', '')::date, checked_on = nullif(n->>'checked_on', '')::date,
           reference = app_private.clean_text(n->>'reference'), note = app_private.clean_text(n->>'note') where id = v_id and ingredient_id = p_id;
    if not found then raise exception using errcode='22023', message='A regulation does not belong to this ingredient'; end if;
    delete from public.ingredient_restriction where ingredient_regulation_id = v_id;
    insert into public.ingredient_restriction(ingredient_regulation_id, activity, source, effect, condition)
    select v_id, e->>'activity', coalesce(nullif(e->>'source', ''), 'Any'), e->>'effect', app_private.clean_text(e->>'condition') from jsonb_array_elements(coalesce(n->'restrictions', '[]'::jsonb)) e;
  end loop;
  update public.ingredient set updated_by = auth.uid(), row_version = row_version + 1 where id = p_id;
  return app_private.ingredient_json(p_id);
exception
  when unique_violation then raise exception using errcode='22023', message='The same regulation or restriction is entered twice. End the old one with a date first.';
  when foreign_key_violation or not_null_violation then raise exception using errcode='22023', message='Choose the regulation, its own category, a part of this ingredient, and what is restricted';
  when check_violation then raise exception using errcode='22023', message='Check the dates and restrictions. A quota or a condition must say what it is.';
end
$function$;

-- Add or change a regulation and its categories.
create function public.rpc_regulation_save(p_id bigint, p_regulation jsonb) returns bigint
language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare v_id bigint := p_id; v_name text := app_private.clean_text(p_regulation->>'name'); v_short text := app_private.clean_text(p_regulation->>'short_name'); n record;
begin
  perform public.require_permission('module:product-recipes', true);
  if v_name is null or v_short is null or jsonb_typeof(p_regulation->'categories') is distinct from 'array' then raise exception using errcode='22023', message='Give the name, short name and categories'; end if;
  if v_id is null then
    insert into public.regulation(name, short_name, kind) values (v_name, v_short, p_regulation->>'kind') returning id into v_id;
  else
    update public.regulation set name = v_name, short_name = v_short, kind = p_regulation->>'kind' where id = v_id;
    if not found then raise exception using errcode='P0002', message='This regulation no longer exists'; end if;
  end if;
  if p_regulation->>'kind' = 'Conservation status' and exists (select 1 from public.ingredient_restriction s join public.ingredient_regulation x on x.id = s.ingredient_regulation_id where x.regulation_id = v_id) then
    raise exception using errcode='22023', message='Restrictions are recorded under this regulation, so it cannot become a conservation status'; end if;
  delete from public.regulation_category c where c.regulation_id = v_id and not exists (select 1 from jsonb_array_elements(p_regulation->'categories') e where (e->>'id')::bigint = c.id);
  for n in select (value->>'id')::bigint as id, app_private.clean_text(value->>'name') as name, ordinality as o from jsonb_array_elements(p_regulation->'categories') with ordinality loop
    if n.id is null then insert into public.regulation_category(regulation_id, name, sort_order) values (v_id, n.name, n.o);
    else update public.regulation_category set name = n.name, sort_order = n.o where id = n.id and regulation_id = v_id; end if;
  end loop;
  return v_id;
exception
  when unique_violation then raise exception using errcode='22023', message='This regulation or category is already in the list';
  when foreign_key_violation then raise exception using errcode='22023', message='An ingredient uses a category you removed';
  when check_violation or not_null_violation then raise exception using errcode='22023', message='A name or the kind of regulation is missing or not valid';
end
$function$;

create function public.rpc_officinal_part_save(p_id bigint, p_part jsonb) returns bigint
language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare v_id bigint := p_id; v public.officinal_part;
begin
  perform public.require_permission('module:product-recipes', true);
  select (jsonb_populate_record(null::public.officinal_part, jsonb_object_agg(e.key, app_private.clean_text(e.value)))).* into v from jsonb_each_text(p_part) e;
  if v.name is null then raise exception using errcode='22023', message='Give the name of the part'; end if;
  if v_id is null then
    insert into public.officinal_part(name) values (v.name) returning id into v_id;
  end if;
  update public.officinal_part set name = v.name, short_form = v.short_form, sanskrit_roman = v.sanskrit_roman, sanskrit_native = v.sanskrit_native,
         tamil_roman = v.tamil_roman, tamil_native = v.tamil_native, malayalam_roman = v.malayalam_roman, malayalam_native = v.malayalam_native where id = v_id;
  if not found then raise exception using errcode='P0002', message='This part no longer exists'; end if;
  return v_id;
exception
  when unique_violation then raise exception using errcode='22023', message='This part is already in the list';
  when check_violation then raise exception using errcode='22023', message='A name is too long or in the wrong script for its language';
end
$function$;

create function public.rpc_ingredient_stock_item_search(p_query text) returns table(id bigint, code text, name text, stock_class text, stock_group text, part_id bigint, linked_to text)
language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
begin
  perform public.require_permission('module:product-recipes', false);
  return query select s.id, s.code, s.name, b.label, g.label, pc.part_id, i.name from public.inv_stock_item s
    join public.inv_stock_item_class_map m on m.stock_item_id = s.id join public.inv_class_category c on c.id = m.category_id and c.code = 'RM'
    left join public.inv_class_subcategory b on b.id = m.subcategory_id left join public.inv_class_group g on g.id = m.group_id
    left join public.officinal_part_stock_class pc on pc.subgroup_id = m.subgroup_id
    left join public.ingredient_stock_item x on x.stock_item_id = s.id left join public.v_ingredient i on i.id = x.ingredient_id
   where s.active and not exists (select 1 from regexp_split_to_table(lower(btrim(p_query)), '\s+') w where position(w in lower(concat_ws(' ', s.name, s.code))) = 0
           and not exists (select 1 from public.inv_stock_item_alias a where a.inv_stock_item_id = s.id and position(w in lower(a.tally_item_name)) > 0))
   order by position(lower(btrim(p_query)) in lower(s.name)) <> 1, s.name limit 40;
end
$function$;

do $do$
declare f text; d text;
begin
  foreach f in array array['public.rpc_ingredient_save(bigint,bigint,jsonb)', 'public.rpc_ingredient_regulations_save(bigint,bigint,jsonb)', 'public.rpc_regulation_save(bigint,jsonb)', 'public.rpc_officinal_part_save(bigint,jsonb)', 'public.rpc_ingredient_stock_item_search(text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  revoke all on function app_private.ingredient_json(bigint), app_private.ingredient_regulations_json(bigint) from public, anon, authenticated;

  -- Functions that only need the new names.
  foreach f in array array['app_private.product_recipe_snapshot(bigint)', 'app_private.product_recipe_gaps(bigint)', 'public.rpc_product_recipe_save(integer,bigint,jsonb)',
      'public.rpc_eaushadhi_line_identity_set_v1(integer,bigint,bigint,bigint,text)', 'public.rpc_eaushadhi_preparation_state_v1(integer)',
      'public.rpc_eaushadhi_activity_v1(text,text,uuid,date,date,integer,integer)'] loop
    d := pg_get_functiondef(f::regprocedure);
    if f like '%product_recipe%' then
      d := replace(replace(replace(replace(replace(replace(replace(replace(replace(d, 'public.inv_material_identity m', 'public.v_ingredient m'), 'm.canonical_name', 'm.name'), 'm.malayalam_name_native', 'm.malayalam_native'),
        'material_identity_id', 'ingredient_id'), 'part_term_id', 'part_id'), 'left join regulatory.controlled_term t', 'left join public.officinal_part t'), 't.label', 't.name'),
        'select 1 from regulatory.controlled_term t where t.id = (v_line->>''part_id'')::bigint and t.domain_code = ''PART_USED''',
        'select 1 from public.ingredient_part t where t.part_id = (v_line->>''part_id'')::bigint and t.ingredient_id = coalesce((v_line->>''ingredient_id'')::bigint, t.ingredient_id)'),
        'Line %s: choose the part from the list', 'Line %s: this part is not listed for the ingredient');
    else
      d := replace(replace(replace(replace(d, 'regulatory.ingredient_identity ii', 'public.v_ingredient ii'), 'ii.canonical_name', 'ii.name'), 'regulatory.ingredient_identity i ', 'public.ingredient i '),
        'when ''ingredient_identity'' then ''Ingredient list''', 'when ''ingredient_identity'' then ''Ingredient list'' when ''ingredient'' then ''Ingredient list'' when ''ingredient_name'' then ''Ingredient list'' when ''ingredient_part'' then ''Ingredient list'' when ''ingredient_stock_item'' then ''Ingredient list'' when ''officinal_part'' then ''Ingredient list'' when ''regulation'' then ''Ingredient list'' when ''regulation_category'' then ''Ingredient list'' when ''ingredient_regulation'' then ''Ingredient list'' when ''ingredient_restriction'' then ''Ingredient list''');
    end if;
    if d = pg_get_functiondef(f::regprocedure) or d ~ 'inv_material_identity|regulatory\.ingredient_identity\M' or (f like '%product_recipe%' and d ~ 'controlled_term') then raise exception 'Could not update %', f; end if;
    execute d;
  end loop;
end
$do$;

-- ---------------------------------------------------------------- e-Aushadhi functions: same names and answers, reading the master
-- e-Aushadhi knows one name per ingredient and calls it scientific; honey arrives here as its common name.
create or replace function public.rpc_eaushadhi_ingredient_identity_create_v1(p_canonical_name text, p_scientific_name text, p_ingredient_kind text, p_notes text) returns jsonb
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp'
as $function$
declare v_actor uuid; v_name text := app_private.clean_text(p_canonical_name); v_base text := coalesce(app_private.clean_text(p_scientific_name), v_name); v_sci boolean; v_existing record; v_id bigint;
begin
  v_actor := regulatory.eaushadhi_require_responsibility_v1(public.rpc_eaushadhi_require_permission(true), 'TERMINOLOGY_EDITOR');
  if v_name is null or length(v_name) > 300 or length(v_base) > 300 then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: a canonical name (up to 300 characters) is required'; end if;
  if v_base ~ '[\u0900-\u0D7F]' then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: give the scientific, common or trade name in English letters first'; end if;
  if upper(coalesce(nullif(btrim(p_ingredient_kind), ''), 'UNKNOWN')) not in ('PLANT','MINERAL','ANIMAL','CHEMICAL','TRADE_MATERIAL','MIXED','OTHER','UNKNOWN') then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: unknown ingredient kind'; end if;
  perform pg_advisory_xact_lock(hashtextextended('eaushadhi:ingredient_identity', 0));
  select i.id, i.name into v_existing from public.v_ingredient i where i.is_active and lower(v_base) in (lower(i.name), lower(i.scientific_name), lower(i.common_name), lower(i.trade_name)) order by i.variety nulls first, i.id limit 1;
  if found then
    return jsonb_build_object('ok', true, 'created', false, 'ingredient_identity_id', v_existing.id, 'canonical_name', v_existing.name, 'scientific_name', v_existing.name);
  end if;
  v_sci := v_base ~ '^[A-Z][a-z]+ (x )?[a-z][a-z-]+';
  insert into public.ingredient(scientific_name, common_name, notes, created_by, updated_by)
  values (case when v_sci then v_base end, case when not v_sci then v_base when v_name !~ '[\u0900-\u0D7F]' and lower(v_name) <> lower(v_base) then v_name end, app_private.clean_text(p_notes), v_actor, v_actor) returning id into v_id;
  if v_name ~ '[\u0D00-\u0D7F]' then
    insert into public.ingredient_name(ingredient_id, name_type, name_native, is_main) values (v_id, 'MALAYALAM', v_name, true);
  end if;
  return jsonb_build_object('ok', true, 'created', true, 'ingredient_identity_id', v_id, 'canonical_name', v_base, 'scientific_name', v_base);
end $function$;

create or replace function public.rpc_eaushadhi_ingredient_identity_search_v1(p_query text, p_limit integer default 25) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'regulatory', 'pg_temp'
as $function$
declare v_q text := lower(btrim(coalesce(p_query, '')));
begin
  perform public.rpc_eaushadhi_require_permission(false);
  if length(v_q) < 2 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.rank, x.canonical_name) from (
    select i.id as ingredient_identity_id, i.name as canonical_name, i.name as scientific_name, 'UNKNOWN' as ingredient_kind,
           case when lower(i.name) = v_q then 0 when starts_with(lower(i.name), v_q) then 1 else 2 end as rank
      from public.v_ingredient i
     where i.is_active and (position(v_q in lower(concat_ws(' ', i.name, i.common_name, i.trade_name))) > 0 or exists (
             select 1 from public.ingredient_name n where n.ingredient_id = i.id and position(v_q in lower(concat_ws(' ', n.name_roman, n.name_native))) > 0))
     order by 5, i.name limit least(greatest(coalesce(p_limit, 25), 1), 100)) x), '[]'::jsonb);
end $function$;

create or replace function public.rpc_eaushadhi_ingredient_lookup_v1() returns jsonb
language plpgsql stable security definer set search_path to 'public', 'regulatory', 'pg_temp'
as $function$
begin
  perform public.rpc_eaushadhi_require_permission(false);
  return jsonb_build_object(
    'parts', coalesce((
      select jsonb_agg(jsonb_build_object('name', t.label, 'portal', o.label) order by t.label)
        from regulatory.controlled_term t
        left join regulatory.term_portal_mapping tm on tm.controlled_term_id = t.id and tm.portal_code = 'E_AUSHADHI'
             and tm.mapping_status = 'VERIFIED' and tm.effective_to is null
        left join regulatory.portal_option o on o.id = tm.portal_option_id
       where t.domain_code = 'PART_USED' and t.is_active), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'ingredient_identity_id', i.id, 'canonical_name', i.name, 'scientific_name', i.name,
               'names', coalesce((
                 select jsonb_agg(jsonb_build_object('type', x.type, 'value', x.value) order by x.is_main desc, x.value)
                   from (select case when n.name_type = 'MALAYALAM' then 'MALAYALAM_ROMAN' else n.name_type end as type, n.name_roman as value, n.is_main
                           from public.ingredient_name n where n.ingredient_id = i.id and n.name_roman is not null
                         union all
                         select n.name_type || '_NATIVE', n.name_native, n.is_main from public.ingredient_name n where n.ingredient_id = i.id and n.name_native is not null) x), '[]'::jsonb),
               'parts', coalesce((
                 select jsonb_agg(distinct t.label) from public.ingredient_part p join regulatory.officinal_part_term pt on pt.part_id = p.part_id
                   join regulatory.controlled_term t on t.id = pt.controlled_term_id where p.ingredient_id = i.id), '[]'::jsonb))
             order by i.name)
        from public.v_ingredient i where i.is_active), '[]'::jsonb));
end $function$;

create or replace function public.rpc_eaushadhi_source_issue_context(p_source_composition_line_id bigint)
returns table(source_composition_line_id bigint, source_row_no integer, source_product_name text, raw_ingredient_name text, raw_scientific_name text, raw_part_used text,
              current_resolution_id bigint, current_resolution_status text, current_ingredient_identity_id bigint, canonical_ingredient_name text, canonical_scientific_name text,
              suggested_part_used_term_id bigint, suggested_part_used_code text, suggested_part_used_label text, suggestion_basis jsonb, open_issues jsonb)
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp'
as $function$
begin
  perform public.rpc_eaushadhi_require_permission(false);
  return query
  select scl.id, scl.source_row_no, scl.source_product_name, scl.raw_ingredient_name, scl.raw_scientific_name, scl.raw_part_used,
         lsr.id, lsr.resolution_status, lsr.ingredient_identity_id, ii.name, ii.name, ap.id, ap.code, ap.label,
         jsonb_strip_nulls(jsonb_build_object(
           'mode', case when ap.id is not null then 'EXACT_CANONICAL_ALIAS_PART' else 'CANONICAL_IDENTITY_ONLY' end,
           'alias_id', ap.alias_id, 'canonical_part_name', ap.label, 'malayalam_part_name', ap.malayalam_native)),
         coalesce((select jsonb_agg(jsonb_build_object('issue_id', ri.id, 'issue_code', ri.issue_code, 'severity', ri.severity, 'status', ri.status, 'details', ri.details_json)
                     order by case ri.severity when 'BLOCKER' then 1 when 'ERROR' then 2 when 'WARNING' then 3 else 4 end, ri.id)
                     from regulatory.reconciliation_issue ri where ri.left_source_line_id = scl.id and ri.status in ('OPEN', 'IN_REVIEW')), '[]'::jsonb)
    from regulatory.source_composition_line scl
    left join regulatory.latest_source_line_resolution lsr on lsr.source_composition_line_id = scl.id
    left join public.v_ingredient ii on ii.id = lsr.ingredient_identity_id
    left join lateral (
      select t.id, t.code, t.label, o.malayalam_native, n.id as alias_id
        from public.ingredient_name n
        join public.officinal_part o on o.id = n.part_id
        join regulatory.officinal_part_term pt on pt.part_id = o.id
        join regulatory.controlled_term t on t.id = pt.controlled_term_id and t.is_active
       where n.ingredient_id = lsr.ingredient_identity_id and scl.raw_ingredient_name in (n.name_roman, n.name_native)
       order by n.is_main desc, n.id limit 1) ap on true
   where scl.id = p_source_composition_line_id;
end;
$function$;