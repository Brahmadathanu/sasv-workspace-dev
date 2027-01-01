-- 1. Chemical name (IUPAC) as its own field of an ingredient, and the 17 minerals whose chemical name stood under Common name.
-- 2. Purified: a tick on a recipe line and on a stock link, so that a line points to the raw or to the purified stock item.
-- 3. Our own product: an ingredient that is made here is linked to its product; the ten missing ones are added.
-- 4. Malayalam names that had no English letters get them.
set local lock_timeout = '800ms';
set local statement_timeout = '60s';

-- columns first: the audit trigger must not see these tables before they have them
alter table public.ingredient add column chemical_name text, add column product_id integer references public.products(id) on delete restrict;
alter table public.ingredient drop constraint ingredient_one_name, drop constraint ingredient_name_text,
  add constraint ingredient_one_name check (num_nonnulls(scientific_name, chemical_name, common_name, trade_name) > 0),
  add constraint ingredient_name_text check (app_private.is_text(common_name, 'LATIN', 300) and app_private.is_text(chemical_name, 'LATIN', 300) and app_private.is_text(trade_name, 'LATIN', 300) and app_private.is_text(variety, 'LATIN', 100)),
  add constraint ingredient_not_both_names check (num_nonnulls(scientific_name, chemical_name) < 2);
drop index public.ingredient_base_name_uidx;
create unique index ingredient_base_name_uidx on public.ingredient (lower(coalesce(scientific_name, chemical_name, common_name, trade_name)), lower(coalesce(variety, ''))) where is_active;
create unique index ingredient_product_uidx on public.ingredient (product_id) where product_id is not null and is_active;
alter table public.product_recipe_line add column is_purified boolean not null default false;
alter table public.ingredient_stock_item add column is_purified boolean not null default false;
comment on column public.ingredient.chemical_name is 'IUPAC name of a mineral or chemical; a plant or animal has a scientific name instead';
comment on column public.ingredient.product_id is 'Set when the ingredient is a preparation made here; its own recipe is the recipe of that product';
comment on column public.product_recipe_line.is_purified is 'The material is purified (sodhana) before use; in stock it is a semi-processed item of its own';
comment on column public.ingredient_stock_item.is_purified is 'This stock item is the purified form of the ingredient';

-- the view and the functions: each change must be found exactly as expected, or nothing is changed
do $$
declare d text;
begin
  d := pg_get_viewdef('public.v_ingredient'::regclass, true);
  if position('COALESCE(i.scientific_name, i.common_name, i.trade_name)' in d) = 0 or position('    i.row_version' in d) = 0 then raise exception 'v_ingredient is not as expected'; end if;
  d := replace(d, 'COALESCE(i.scientific_name, i.common_name, i.trade_name)', 'COALESCE(i.scientific_name, i.chemical_name, i.common_name, i.trade_name)');
  d := replace(d, '    i.row_version', '    i.row_version, i.chemical_name, i.product_id');
  execute 'create or replace view public.v_ingredient with (security_invoker = true) as ' || d;
end $$;

create function pg_temp.change(p_fn regprocedure, variadic p text[]) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  for i in 1 .. array_length(p, 1) / 2 loop
    if position(p[2*i - 1] in d) = 0 then raise exception '% is not as expected: %', p_fn, p[2*i - 1]; end if;
    d := replace(d, p[2*i - 1], p[2*i]);
  end loop;
  execute d;
end $$;

select pg_temp.change('app_private.ingredient_json(bigint)', $a$'part_id', coalesce(m.part_id, pc.part_id), 'code'$a$, $a$'part_id', coalesce(m.part_id, pc.part_id), 'is_purified', m.is_purified, 'code'$a$);
select pg_temp.change('app_private.product_recipe_snapshot(bigint)', $a$'quantity', l.quantity,$a$, $a$'is_purified', l.is_purified, 'quantity', l.quantity,$a$);
select pg_temp.change('public.rpc_product_recipe_lookup()', 'coalesce(i.scientific_name, i.common_name, i.trade_name)', 'coalesce(i.scientific_name, i.chemical_name, i.common_name, i.trade_name)');
select pg_temp.change('public.rpc_product_recipe_save(integer, bigint, jsonb)',
  $a$note = nullif(btrim(v_line->>'note'), '')$a$, $a$note = nullif(btrim(v_line->>'note'), ''), is_purified = coalesce((v_line->>'is_purified')::boolean, false)$a$,
  $a$  delete from public.product_recipe_line where recipe_id$a$, $a$  if exists (select 1 from public.product_recipe_line l join public.ingredient i on i.id = l.ingredient_id where l.id = any(v_keep) and i.product_id = p_product_id) then
    raise exception using errcode='22023', message='A product cannot be an ingredient of itself'; end if;
  delete from public.product_recipe_line where recipe_id$a$);
select pg_temp.change('public.rpc_ingredient_save(bigint, bigint, jsonb)',
  $a$v_common text := $a$, $a$v_chem text := app_private.clean_text(p_ingredient->>'chemical_name'); v_product integer := (p_ingredient->>'product_id')::integer; v_common text := $a$,
  'num_nonnulls(v_sci, v_common, v_trade)', 'num_nonnulls(v_sci, v_chem, v_common, v_trade)',
  'Give a scientific, common or trade name', 'Give a scientific, chemical, common or trade name',
  $a$  if not v_active and exists$a$, $a$  if num_nonnulls(v_sci, v_chem) = 2 then raise exception using errcode='22023', message='Fill in the scientific name or the chemical name, not both'; end if;
  if v_active and exists (select 1 from public.ingredient i where i.product_id = v_product and i.is_active and i.id is distinct from p_id) then
    raise exception using errcode='22023', message='Another ingredient is already linked to this product of ours'; end if;
  if exists (select 1 from public.product_recipe_line l join public.product_recipe q on q.id = l.recipe_id where l.ingredient_id = p_id and q.product_id = v_product) then
    raise exception using errcode='22023', message='The recipe of this product uses this ingredient, so the two cannot be the same'; end if;
  if not v_active and exists$a$,
  'coalesce(i.scientific_name, i.common_name, i.trade_name)', 'coalesce(i.scientific_name, i.chemical_name, i.common_name, i.trade_name)',
  'coalesce(v_sci, v_common, v_trade)', 'coalesce(v_sci, v_chem, v_common, v_trade)',
  'insert into public.ingredient(scientific_name, common_name, trade_name, variety, created_by) values (v_sci, v_common, v_trade, v_variety, v_uid)',
  'insert into public.ingredient(scientific_name, chemical_name, common_name, trade_name, variety, created_by) values (v_sci, v_chem, v_common, v_trade, v_variety, v_uid)',
  'set scientific_name = v_sci, common_name', 'set scientific_name = v_sci, chemical_name = v_chem, product_id = v_product, common_name',
  $a$insert into public.ingredient_stock_item(ingredient_id, part_id, stock_item_id)
  select r.id, (e->>'part_id')::bigint, (e->>'stock_item_id')::bigint from$a$, $a$insert into public.ingredient_stock_item(ingredient_id, part_id, stock_item_id, is_purified)
  select r.id, (e->>'part_id')::bigint, (e->>'stock_item_id')::bigint, coalesce((e->>'is_purified')::boolean, false) from$a$,
  'do update set part_id = excluded.part_id where ingredient_stock_item.part_id is distinct from excluded.part_id',
  'do update set part_id = excluded.part_id, is_purified = excluded.is_purified where (ingredient_stock_item.part_id, ingredient_stock_item.is_purified) is distinct from (excluded.part_id, excluded.is_purified)',
  'Write the scientific name like Zingiber officinale. Other names go under common or trade name.',
  'Write the scientific name like Zingiber officinale. The name of a mineral or chemical goes under Chemical name, other names under common or trade name.');
-- e-Aushadhi shows the same name as before for the minerals that move
select pg_temp.change(p.oid::regprocedure, a.alias || '.scientific_name, ' || a.alias || '.common_name, ' || a.alias || '.trade_name)', a.alias || '.scientific_name, ' || a.alias || '.chemical_name, ' || a.alias || '.common_name, ' || a.alias || '.trade_name)')
  from pg_proc p join (values ('rpc_eaushadhi_ingredient_identity_search_v1', 'i'), ('rpc_eaushadhi_ingredient_lookup_v1', 'i'), ('rpc_eaushadhi_source_issue_context', 'ii')) a(fn, alias) on a.fn = p.proname
 where p.pronamespace = 'public'::regnamespace;

-- 1. the chemical names; a common name that was kept under Other names moves to its own field
create temp table chem36(old text primary key, common text, listed text) on commit drop;
insert into chem36 values ('Copper (II) sulfate', null, null), ('Zinc Carbonate', null, null), ('Zinc Sulphate', null, null), ('Iron (II) Sulphate Heptahydrate', null, null), ('Calcium Silicate', null, null),
  ('Ammonium chloride', 'Sal Ammoniac', 'Sal Ammoniac'), ('Potassium Nitrate', 'Saltpetre', 'Saltpetre'), ('Sodium Tetraborate Decahydrate', 'Borax', 'Borax'), ('Sodium Chloride', 'Sea Salt', 'Sea Salt'),
  ('Arsenic (III) Sulphide', 'Orpiment', 'Orpiment'), ('Arsenic Sulphide', 'Realgar', 'Realgar'), ('Lead Monoxide', 'Litharge', 'Litharge'), ('Mercury (I) Chloride', 'Calomel', 'Calomel'),
  ('Mercury (II) chloride', 'Corrosive Sublimate', 'Corossive Sublimate'), ('Sodium Bicarbonate', 'Baking Soda', 'Baking Soda'), ('Magnesium Carbonate', 'Magnesite', 'Magnesite'), ('Mercury (II) Oxide', 'Mercuric Oxide', null);
do $$ declare n int; begin
  select count(*) into n from chem36 c join public.ingredient i on i.common_name = c.old and i.scientific_name is null and i.chemical_name is null and i.is_active;
  if n <> 17 then raise exception 'Expected 17 minerals, found %', n; end if;
end $$;
delete from public.ingredient_name n using public.ingredient i, chem36 c where i.common_name = c.old and i.is_active and n.ingredient_id = i.id and n.name_type = 'COMMON' and n.part_id is null and n.name_roman = c.listed;
update public.ingredient i set chemical_name = c.old, common_name = c.common, row_version = i.row_version + 1 from chem36 c where i.common_name = c.old and i.is_active;

-- 4. the English letters of names that had only the Malayalam script; where the two halves of a name stood apart, they are put together
create temp table rom36(native text primary key, roman text not null) on commit drop;
insert into rom36 values
  ('ഗോമാത ജവ്വാദ് പൊടി', 'Gōmāta Javvādu Poṭi'), ('കസ്തൂരികല്പ രസായനം', 'Kastūrikalpa Rasāyanam'), ('ലോകാമയഹര കസ്തൂരി', 'Lōkāmayahara Kastūri'), ('മനോരഞ്ജിതം', 'Manōrañjitam'),
  ('താളക പർപം', 'Tāḷaka Parpam'), ('തൈമോൾ', 'Taimōḷ'), ('പ്രവാള ഭസ്മം', 'Pravāḷa Bhasmam'), ('ഗുൽഗുലു - ശുദ്ധി', 'Gulgulu - Śuddhi'),
  ('അമുക്കുരം - ശുദ്ധി', 'Amukkuram - Śuddhi'), ('കാന്ത ചെന്ദൂരം', 'Kānta Cendūram'), ('കാസീസ ഭസ്മം', 'Kāsīsa Bhasmam'), ('ലോഹമണ്ഡൂരം', 'Lōhamaṇḍūram'),
  ('ശംഖ് പർപം', 'Śaṅkhu Parpam'), ('നത്തൈ പർപം', 'Nattai Parpam'), ('മുത്തു പർപം', 'Muttu Parpam'), ('താമ്ര പർപം', 'Tāmra Parpam'),
  ('പഞ്ചലവണ പർപം', 'Pañcalavaṇa Parpam'), ('രജത ഭസ്മം', 'Rajata Bhasmam'), ('കർപൂര ശിലാജതു ഭസ്മം', 'Karpūra Śilājatu Bhasmam'), ('ലിംഗ ചെന്ദൂരം', 'Liṅga Cendūram'),
  ('മകരധ്വജം', 'Makaradhvajam'), ('അന്നഭേദി ചെന്ദൂരം', 'Annabhēdi Cendūram'), ('വാതാഗ്നികുമാര രസം', 'Vātāgnikumāra Rasam'), ('അഭ്രക ഭസ്മം', 'Abhraka Bhasmam'),
  ('വംഗ ഭസ്മം', 'Vaṅga Bhasmam'), ('താമ്ര ഭസ്മം', 'Tāmra Bhasmam'), ('നാക പർപം', 'Nāka Parpam'), ('വെൾവംഗ പർപം', 'Veḷvaṅga Parpam'),
  ('ചീനപ്പാവ് - ശുദ്ധി', 'Cīnappāvu - Śuddhi'), ('കൊടുവേലി വേര് - ശുദ്ധി', 'Koṭuvēli Vēru - Śuddhi'), ('ചേർക്കുരു - ശുദ്ധി', 'Cērkkuru - Śuddhi'), ('ചായില്യം - ശുദ്ധി', 'Cāyilyam - Śuddhi'),
  ('അഭ്രക പർപം', 'Abhraka Parpam'), ('നിലക്കാഞ്ഞിരം', 'Nilakkāññiram'), ('വയൽ കാഞ്ഞിരം', 'Vayal Kāññiram'), ('പെരുംപീള', 'Perumpīḷa'),
  ('ആനമയക്കി', 'Ānamayakki'), ('രാമനാമപച്ച', 'Rāmanāmapacca'), ('കരിമുത്തിൾ', 'Karimuttiḷ'), ('കരിംകുടങ്ങൽ', 'Kariṅkuṭaṅṅal'),
  ('പെരിംക്ലാവ്', 'Periṅklāvu'), ('ചെരിംക്ലാവ്', 'Ceriṅklāvu'), ('സോമവല്ലി', 'Sōmavalli'), ('പവിഴ പർപം', 'Paviḻa Parpam'),
  ('ശിലാസത്ത് പർപം', 'Śilāsattu Parpam'), ('കരുണക്കിഴങ്ങ്', 'Karuṇakkiḻaṅṅu'), ('ചണ്ണക്കിഴങ്ങ്', 'Caṇṇakkiḻaṅṅu'), ('കരിന്തുമ്പ', 'Karintumpa'),
  ('വാടാക്കൊടി', 'Vāṭākkoṭi'), ('ലോഹ ഭസ്മം', 'Lōha Bhasmam'), ('അയ ചെന്ദൂരം', 'Aya Cendūram'), ('നാഗ ഭസ്മം', 'Nāga Bhasmam'),
  ('ശൃംഗ ഭസ്മം', 'Śr̥ṅga Bhasmam'), ('മുക്ത ഭസ്മം', 'Mukta Bhasmam'), ('മണ്ഡൂര സിന്ദൂരം', 'Maṇḍūra Sindūram'), ('പലകറൈ പർപം', 'Palakaṟai Parpam'),
  ('ശൃംഗി പർപം', 'Śr̥ṅgi Parpam'), ('ശിവനാർ അമൃതം', 'Śivanār Amr̥tam'), ('മണ്ഡൂര ചെന്ദൂരം', 'Maṇḍūra Cendūram');
create temp table half36 on commit drop as
select a.id as roman_id, b.id as native_id, b.name_native from public.ingredient_name a join public.ingredient_name b on b.ingredient_id = a.ingredient_id and b.name_type = 'MALAYALAM' and b.name_roman is null and b.part_id is not distinct from a.part_id
  join rom36 r on r.native = b.name_native and lower(r.roman) = lower(a.name_roman) where a.name_type = 'MALAYALAM' and a.name_native is null;
do $$ begin if (select count(*) from half36) <> 5 or exists (select 1 from half36 h join public.ingredient_name n on n.id = h.native_id where n.is_main) then raise exception 'The divided names are not as expected'; end if; end $$;
-- an ingredient page that is open while this runs must be reloaded before it can be saved
update public.ingredient i set row_version = i.row_version + 1 where exists (select 1 from public.ingredient_name n join rom36 r on r.native = n.name_native where n.ingredient_id = i.id and n.name_type = 'MALAYALAM' and n.name_roman is null);
delete from public.ingredient_name n using half36 h where n.id = h.native_id;
update public.ingredient_name n set name_native = h.name_native from half36 h where n.id = h.roman_id;
update public.ingredient_name n set name_roman = r.roman from rom36 r where n.name_type = 'MALAYALAM' and n.name_roman is null and n.name_native = r.native;

-- 3. own preparations: the ten that the recipes need, and the link to our product for all whose product exists
create temp table own36(name text primary key, malayalam text not null, sanskrit text, tamil text) on commit drop;
insert into own36 values ('Aya Chendooram', 'അയ ചെന്ദൂരം', null, 'Aya Centūram'), ('Loha Bhasma', 'ലോഹ ഭസ്മം', 'Lōha Bhasma', null), ('Mandoora Chendooram', 'മണ്ഡൂര ചെന്ദൂരം', null, 'Maṇṭūra Centūram'),
  ('Mandoora Sindooram', 'മണ്ഡൂര സിന്ദൂരം', 'Maṇḍūra Sindūram', null), ('Muktha Bhasma', 'മുക്ത ഭസ്മം', 'Mukta Bhasma', null), ('Naga Bhasma', 'നാഗ ഭസ്മം', 'Nāga Bhasma', null), ('Palakarai Parpam', 'പലകറൈ പർപം', null, 'Palakarai Paṟpam'),
  ('Sivanar Amritham', 'ശിവനാർ അമൃതം', null, 'Sivaṉār Amritam'), ('Sringa Bhasma', 'ശൃംഗ ഭസ്മം', 'Śr̥ṅga Bhasma', null), ('Sringi Parpam', 'ശൃംഗി പർപം', null, 'Śr̥ṅgi Paṟpam');
insert into public.ingredient(common_name) select name from own36;
insert into public.ingredient_name(ingredient_id, name_type, name_roman, name_native, is_main)
select i.id, v.name_type, app_private.clean_text(v.roman), app_private.clean_text(v.native), true from own36 o join public.ingredient i on i.common_name = o.name and i.is_active left join rom36 r on r.native = o.malayalam
  cross join lateral (values ('MALAYALAM', r.roman, o.malayalam), ('SANSKRIT', o.sanskrit, null), ('TAMIL', o.tamil, null)) v(name_type, roman, native) where v.roman is not null;
update public.ingredient i set product_id = p.id, row_version = i.row_version + 1
  from public.products p join public.sub_groups s on s.id = p.sub_group_id join public.product_groups g on g.id = s.product_group_id
 where i.is_active and i.scientific_name is null and g.group_name in ('Bhasmam / Sindooram / Rasam / Louham / Mandoora / Ksharam', 'Chendooram / Chunnam / Karuppu / Parpam')
   and lower(p.item) in (lower(i.common_name), lower(i.common_name) || 'm', case i.common_name when 'Muktha Bhasma' then 'mukta bhasmam' when 'Kaseesa Bhasma' then 'kasisa bhasmam' when 'Velvanka Parpam' then 'velvanga parpam' end);
drop function pg_temp.change(regprocedure, text[]);