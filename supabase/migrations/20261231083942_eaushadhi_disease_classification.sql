do $guard$
begin
  if (select count(*) from public.therapeutic_indication_action where mapping_status='DRAFT') <> 107
     or (select count(*) from public.therapeutic_indication_action) <> 107
     or (select count(*) from public.therapeutic_action) <> 46 then
    raise exception 'data has changed since the test run; review before applying';
  end if;
end
$guard$;

create table public.body_system (
  id bigint generated always as identity primary key,
  name text not null check (btrim(name) <> ''),
  active boolean not null default true,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid);
create unique index ux_body_system_name on public.body_system (lower(btrim(name)));
create table public.condition_group (
  id bigint generated always as identity primary key,
  body_system_id bigint not null references public.body_system(id) on delete restrict,
  name text not null check (btrim(name) <> ''),
  active boolean not null default true,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid);
create unique index ux_condition_group_name on public.condition_group (body_system_id, lower(btrim(name)));
do $do$
declare t text;
begin
  foreach t in array array['body_system','condition_group'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('create policy external_reviewer_quarantine on public.%I as restrictive for all to authenticated using (not (select app_is_external_reviewer())) with check (not (select app_is_external_reviewer()))', t);
    execute format('create trigger external_reviewer_reject_dml before insert or delete or update or truncate on public.%I for each statement execute function app_external_reviewer_reject_dml()', t);
  end loop;
end
$do$;
alter table public.therapeutic_action add column condition_group_id bigint references public.condition_group(id) on delete restrict;
create index ix_therapeutic_action_group on public.therapeutic_action (condition_group_id);
alter table regulatory.eaushadhi_therapeutic_action_map drop constraint eaushadhi_therapeutic_action_map_action_term_id_key;
create index ix_eaushadhi_action_map_term on regulatory.eaushadhi_therapeutic_action_map (action_term_id);
delete from public.therapeutic_indication_action where mapping_status = 'DRAFT';
update regulatory.eaushadhi_therapeutic_action_map set mapping_status = 'REJECTED', updated_at = now()
 where action_id in (select id from public.therapeutic_action where source_scope = 'EAUSHADHI_PORTAL');
update public.therapeutic_action set active = false, updated_at = now() where source_scope = 'EAUSHADHI_PORTAL';
alter table public.therapeutic_action add constraint therapeutic_action_active_needs_group check (not active or condition_group_id is not null);
alter table public.therapeutic_indication_action drop constraint therapeutic_indication_action_indication_id_action_id_key;
alter table public.therapeutic_indication_action add constraint therapeutic_indication_action_one_per_disease unique (indication_id);

do $do$
declare
  l text; f text[]; v_system bigint; v_group bigint; v_action bigint;
begin
  foreach l in array string_to_array($data$Musculoskeletal|Arthritis & joint disorders|Joint Care & Anti-arthritic|115|13 133 194 244 249
Musculoskeletal|Arthritis & joint disorders|Rheumatoid & Inflammatory Joint Care|115|17 141 146
Musculoskeletal|Spine, neck & back|Back, Neck & Spine Relief|115|1 63 128 139 231 245 274 275
Musculoskeletal|Movement, stiffness & posture|Stiffness & Mobility Relief|115|71 95 129 131 136 137 153 175
Musculoskeletal|Movement, stiffness & posture|Posture & Gait Support|115|75 78 140
Musculoskeletal|Spine, neck & back|Sciatica Relief|115|144
Musculoskeletal|Bone & soft tissue injury|Bone & Fracture Healing|115|19 97 222
Musculoskeletal|Bone & soft tissue injury|Soft Tissue & Injury Recovery|115|4 24 217 235 238
Musculoskeletal|Muscle & limb|Muscle Nourishment (anti-wasting)|115|142
Musculoskeletal|Muscle & limb|Limb Pain Relief|115|260 273
Pain & inflammation|General pain|Analgesic|146|5 59 74 181 199 265 266
Pain & inflammation|Headache|Headache & Migraine Relief|146|32 90 216 226
Pain & inflammation|Swelling & burning|Anti-inflammatory & Anti-oedema|146|14 135
Pain & inflammation|Swelling & burning|Cooling (burning sensation)|146|62
Fever & infections|Fever|Antipyretic|131|22 155 187 191 214 224 242 254 255 271 278
Immune, lymphatic & general health|Lymph glands|Lymphatic & Glandular Swelling Care|131|83 88 248
Fever & infections|Infections & parasites|Abscess & Sinus Tract Care|131|132 163
Fever & infections|Infections & parasites|Antimicrobial|145|253 277
Fever & infections|Infections & parasites|Anthelmintic|136|192 259
Nervous system|Paralysis & movement disorders|Neuroprotective (paralysis & numbness)|111|7 11 16 66 251
Nervous system|Paralysis & movement disorders|Anti-tremor|111|10 68 72
Nervous system|Seizures, consciousness & balance|Anticonvulsant|111|6 8 173
Nervous system|Seizures, consciousness & balance|Consciousness Restorative|111|185 241
Nervous system|Seizures, consciousness & balance|Anti-vertigo|111|198
Nervous system|General nerve & head care|Vata-pacifying Nervine|111|37 46 89 197 209
Nervous system|General nerve & head care|Head & Cranial Care|111|31 33 36 267
Nervous system|General nerve & head care|Speech Support|111|154
Nervous system|General nerve & head care|Sense Organ Tonic|111|40
Mind, memory & sleep|Memory & intellect|Nootropic (memory & intellect)|134|150 156 166 169
Mind, memory & sleep|Mood & mental health|Mood & Mind Support|124|12 35 195
Toxicology & addiction|Poisoning & intoxication|Intoxication & Alcohol Recovery|125|159 258
Toxicology & addiction|Poisoning & intoxication|Antitoxic|125|115 149 171
Mind, memory & sleep|Sleep|Sleep Support|143|126
Digestive system|Appetite, digestion & acidity|Digestive Stimulant & Appetiser|114|21 178 184 200 202 243 247
Digestive system|Gas, colic & abdomen|Carminative & Anti-colic|114|2 127 170 176 229 239 276 279
Digestive system|Appetite, digestion & acidity|Antacid (heartburn)|114|193 207
Digestive system|Bowel disorders|Laxative|114|3 183
Digestive system|Bowel disorders|Anti-diarrhoeal & Gut Restorative|114|158 174
Digestive system|Bowel disorders|Anti-emetic|114|190
Digestive system|Anorectal disorders|Anorectal Care (piles, fistula, prolapse)|114|130 134 165
Digestive system|Gas, colic & abdomen|Hernia Support|114|18
Digestive system|Appetite, digestion & acidity|Pitta-pacifying|114|125 201 219
Digestive system|Appetite, digestion & acidity|Thirst Relief|114|179
Liver, spleen & blood|Liver & spleen|Hepatoprotective|141|81
Liver, spleen & blood|Liver & spleen|Spleen Support|141|162
Liver, spleen & blood|Anaemia & bleeding|Haematinic (anaemia)|135|93 240
Liver, spleen & blood|Anaemia & bleeding|Haemostatic (bleeding disorders)|135|58 257
Cardiovascular system|Heart disorders|Cardioprotective|112|84 168 205 262
Cardiovascular system|Circulation|Vatashonita & Circulatory Support|112|47 143
Respiratory system|Cough, asthma & breathing|Antitussive (cough)|113|60
Respiratory system|Cough, asthma & breathing|Anti-asthmatic & Breathing Support|113|86 203 204 237
Respiratory system|Cough, asthma & breathing|Anti-hiccup|113|246
Ear, nose, throat & mouth|Nose, sinus, voice & throat|Sinus & Nasal Care|113|29 213
Ear, nose, throat & mouth|Nose, sinus, voice & throat|Voice & Throat Care|113|45 172 215 227
Respiratory system|Cough, asthma & breathing|Expectorant (Kapha-reducing)|113|114 177
Respiratory system|Cough, asthma & breathing|Pulmonary Consumption Support|113|30
Ear, nose, throat & mouth|Teeth, gums & mouth|Dental Care|130|20 119 268 269
Ear, nose, throat & mouth|Teeth, gums & mouth|Gum Care|130|210
Ear, nose, throat & mouth|Teeth, gums & mouth|Mouth, Tongue & Palate Care|129|25 87 206
Eye|Eye disorders & vision|Eye Care|149|27 28 65 208 225 228 270
Eye|Eye disorders & vision|Night Vision Support|149|211 218 221
Ear, nose, throat & mouth|Ear & hearing|Ear Care|156|23 70 123
Ear, nose, throat & mouth|Ear & hearing|Hearing Support|156|64 69
Urinary system|Urinary disorders|Diuretic & Urine Flow Support|118|26 85 272
Urinary system|Urinary disorders|Urinary Infection Care|118|94
Urinary system|Urinary disorders|Anti-urolithic (stones)|118|79
Urinary system|Fluid retention|Generalised Oedema Relief|118|252
Metabolic & endocrine|Diabetes & lipids|Anti-diabetic|150|57 61
Metabolic & endocrine|Diabetes & lipids|Anti-hyperlipidaemic|116|160
Women's health|Menstrual & uterine|Menstrual Health Support|153|42 50 148 157 182
Women's health|Menstrual & uterine|Uterine & Vaginal Care|122|38 189 230 250
Women's health|Fertility, pregnancy & postpartum|Postpartum Care|122|34
Women's health|Fertility, pregnancy & postpartum|Female Fertility Support|122|80 161
Women's health|Fertility, pregnancy & postpartum|Pregnancy & Prenatal Support|122|138 220
Men's health|Male reproductive & sexual health|Semen Health|121|44 145 261
Men's health|Male reproductive & sexual health|Male Genital Care|121|99 147 167
Men's health|Male reproductive & sexual health|Male Sexual Wellness|138|82
Skin|Skin diseases & infections|Skin Disease Care|119|73 100 103 104 105 109 116 124 236 263 264
Skin|Skin diseases & infections|Skin Infection Care|119|76 110 117
Skin|Wounds|Wound Healing|119|112 120 121 122 186
Skin|Skin diseases & infections|Pigmentation Care|119|101 102
Skin|Skin diseases & infections|Sweat & Body Odour Care|119|212
Skin|Allergy|Allergy & Urticaria Relief|142|118
Skin|Beauty & ageing|Complexion & Beauty Enhancer|128|113 151
Skin|Beauty & ageing|Anti-ageing|127|77
Hair & scalp|Hair & scalp|Hair Growth & Anti-hairfall|120|92 107 108
Hair & scalp|Hair & scalp|Hair Colour & Protection|120|67 232 233
Hair & scalp|Hair & scalp|Scalp Care|120|106 111
Tumours|Tumour support|Antitumour Support (adjunct)|147|152
Immune, lymphatic & general health|Strength & nourishment tonics|Strength & Vitality Tonic (Balya)|126|15 96 164 196 234 256
Immune, lymphatic & general health|Strength & nourishment tonics|Nourishing Tonic (Brimhana)|117|39 48 49 91
Immune, lymphatic & general health|Strength & nourishment tonics|Vitality & Life-force Tonic|117|41
Immune, lymphatic & general health|Rejuvenation & balance|Tridosha Balancing|117|223
Immune, lymphatic & general health|Rejuvenation & balance|Rasayana (rejuvenation & longevity)|152|43 98
Child health|Child nutrition & development|Child Health & Nourishment|132|9 188
Immune, lymphatic & general health|Rejuvenation & balance|Auspiciousness & Well-being (classical claim)|156|180$data$, E'\n') loop
    f := string_to_array(btrim(l, E'\r'), '|');
    select id into v_system from public.body_system where name = f[1];
    if v_system is null then insert into public.body_system(name) values (f[1]) returning id into v_system; end if;
    select id into v_group from public.condition_group where body_system_id = v_system and name = f[2];
    if v_group is null then insert into public.condition_group(body_system_id, name) values (v_system, f[2]) returning id into v_group; end if;
    insert into public.therapeutic_action(canonical_label, source_scope, condition_group_id) values (f[3], 'SASV_MASTER', v_group) returning id into v_action;
    insert into regulatory.eaushadhi_therapeutic_action_map(action_id, action_term_id, mapping_status, source_basis)
    values (v_action, f[4]::bigint, 'VERIFIED', 'Owner-checked list, 31 December 2026');
    insert into public.therapeutic_indication_action(indication_id, action_id, mapping_status, reviewed_at, rationale)
    select x::bigint, v_action, 'VERIFIED', now(), 'Owner-checked list, 31 December 2026' from unnest(string_to_array(f[5], ' ')) x;
  end loop;
end
$do$;
update public.therapeutic_indication
   set modern_equivalent = 'Supports healthy prenatal development / fetal nourishment and stabilization', updated_at = now()
 where id = 220 and ayurveda_sanskrit_term = 'Pumsavanam';

create view regulatory.disease_classification as
select i.id as indication_id, i.ayurveda_sanskrit_term as disease, i.modern_equivalent as meaning,
       a.id as action_id, a.canonical_label as action_name,
       g.id as group_id, g.name as group_name, s.id as system_id, s.name as system_name,
       t.id as portal_term_id, t.label as portal_heading,
       case when t.label = 'Other' then a.canonical_label end as portal_specify
  from public.therapeutic_indication i
  left join public.therapeutic_indication_action ia on ia.indication_id = i.id and ia.mapping_status = 'VERIFIED'
  left join public.therapeutic_action a on a.id = ia.action_id and a.active
  left join public.condition_group g on g.id = a.condition_group_id
  left join public.body_system s on s.id = g.body_system_id
  left join regulatory.eaushadhi_therapeutic_action_map m on m.action_id = a.id and m.mapping_status = 'VERIFIED'
  left join regulatory.controlled_term t on t.id = m.action_term_id
 where i.active;
revoke all on regulatory.disease_classification from anon, authenticated;

create function public.rpc_eaushadhi_disease_classification()
returns setof regulatory.disease_classification
language plpgsql stable security definer set search_path to 'public', 'regulatory', 'pg_temp'
as $function$
begin
  perform public.rpc_eaushadhi_require_permission(false);
  return query select * from regulatory.disease_classification order by disease;
end
$function$;
create function public.rpc_eaushadhi_action_list()
returns table(action_id bigint, action_name text, group_id bigint, group_name text, system_id bigint, system_name text, portal_term_id bigint, portal_heading text, diseases integer)
language plpgsql stable security definer set search_path to 'public', 'regulatory', 'pg_temp'
as $function$
begin
  perform public.rpc_eaushadhi_require_permission(false);
  return query
  select a.id, a.canonical_label, g.id, g.name, s.id, s.name, t.id, t.label,
         (select count(*)::int from public.therapeutic_indication_action x where x.action_id = a.id and x.mapping_status = 'VERIFIED')
    from public.therapeutic_action a
    join public.condition_group g on g.id = a.condition_group_id
    join public.body_system s on s.id = g.body_system_id
    left join regulatory.eaushadhi_therapeutic_action_map m on m.action_id = a.id and m.mapping_status = 'VERIFIED'
    left join regulatory.controlled_term t on t.id = m.action_term_id
   where a.active
   order by s.name, g.name, a.canonical_label;
end
$function$;
create function public.rpc_eaushadhi_medicines_by_classification(
  p_system_id bigint default null, p_group_id bigint default null, p_indication_id bigint default null)
returns table(product_id integer, product_name text, main_indication boolean, matched_diseases text)
language plpgsql stable security definer set search_path to 'public', 'regulatory', 'pg_temp'
as $function$
begin
  perform public.rpc_eaushadhi_require_permission(false);
  if p_system_id is null and p_group_id is null and p_indication_id is null then
    raise exception using errcode='22023', message='Choose a body system, condition group or disease';
  end if;
  return query
  select p.id::integer, p.item::text, coalesce(bool_or(pti.is_eaushadhi_primary), false),
         string_agg(distinct c.disease, ', ')
    from public.product_therapeutic_indication pti
    join public.products p on p.id = pti.product_id
    join regulatory.disease_classification c on c.indication_id = pti.indication_id
   where pti.mapping_status in ('CAPTURED', 'VERIFIED')
     and (p_system_id is null or c.system_id = p_system_id)
     and (p_group_id is null or c.group_id = p_group_id)
     and (p_indication_id is null or c.indication_id = p_indication_id)
   group by p.id, p.item
   order by 3 desc, p.item;
end
$function$;
drop function public.rpc_eaushadhi_disease_map_save(bigint, text, text, bigint[]);
create function public.rpc_eaushadhi_disease_map_save(p_indication_id bigint, p_name text, p_meaning text, p_action_id bigint)
returns bigint
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp'
as $function$
declare
  v_uid uuid; v_id bigint := p_indication_id; v_name text := nullif(btrim(p_name), '');
begin
  v_uid := regulatory.eaushadhi_require_responsibility_v1(public.rpc_eaushadhi_require_permission(true), 'PRODUCT_DETAILS_EDITOR');
  if v_name is null then raise exception using errcode='22023', message='The disease or condition needs a name'; end if;
  if v_name ~ '[,;]' then raise exception using errcode='22023', message='A name cannot contain a comma or semicolon'; end if;
  if not exists (select 1 from public.therapeutic_action a where a.id = p_action_id and a.active) then
    raise exception using errcode='22023', message='Choose an action from the list';
  end if;
  if exists (select 1 from public.therapeutic_indication t
             where t.active and lower(btrim(t.ayurveda_sanskrit_term)) = lower(v_name) and t.id is distinct from p_indication_id) then
    raise exception using errcode='23505', message=format('"%s" is already in the list', v_name);
  end if;
  if v_id is null then
    insert into public.therapeutic_indication(ayurveda_sanskrit_term, modern_equivalent, created_by, updated_by)
    values (v_name, nullif(btrim(p_meaning), ''), v_uid, v_uid) returning id into v_id;
  else
    update public.therapeutic_indication
       set ayurveda_sanskrit_term = v_name, modern_equivalent = nullif(btrim(p_meaning), ''), updated_at = now(), updated_by = v_uid
     where id = v_id and active;
    if not found then raise exception using errcode='P0002', message='That disease is no longer in the list'; end if;
  end if;
  insert into public.therapeutic_indication_action(indication_id, action_id, mapping_status, reviewed_by, reviewed_at, created_by, updated_by)
  values (v_id, p_action_id, 'VERIFIED', v_uid, now(), v_uid, v_uid)
  on conflict (indication_id) do update
    set action_id = excluded.action_id, mapping_status = 'VERIFIED', reviewed_by = v_uid, reviewed_at = now(), updated_at = now(), updated_by = v_uid;
  return v_id;
end
$function$;
create function public.rpc_eaushadhi_action_save(p_action_id bigint, p_name text, p_group_id bigint, p_portal_term_id bigint)
returns bigint
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp'
as $function$
declare
  v_uid uuid; v_id bigint := p_action_id; v_name text := nullif(btrim(p_name), '');
begin
  v_uid := regulatory.eaushadhi_require_responsibility_v1(public.rpc_eaushadhi_require_permission(true), 'PRODUCT_DETAILS_EDITOR');
  if v_name is null then raise exception using errcode='22023', message='The action needs a name'; end if;
  if not exists (select 1 from public.condition_group g where g.id = p_group_id and g.active) then
    raise exception using errcode='22023', message='Choose a condition group';
  end if;
  if not exists (select 1 from regulatory.controlled_term t where t.id = p_portal_term_id and t.domain_code = 'PHARMACOLOGICAL_ACTION' and t.is_active) then
    raise exception using errcode='22023', message='Choose a portal heading from the list';
  end if;
  if exists (select 1 from public.therapeutic_action a where lower(btrim(a.canonical_label)) = lower(v_name) and a.id is distinct from p_action_id) then
    raise exception using errcode='23505', message=format('"%s" is already in the list', v_name);
  end if;
  if v_id is null then
    insert into public.therapeutic_action(canonical_label, source_scope, condition_group_id, created_by, updated_by)
    values (v_name, 'SASV_MASTER', p_group_id, v_uid, v_uid) returning id into v_id;
  else
    update public.therapeutic_action
       set canonical_label = v_name, condition_group_id = p_group_id, updated_at = now(), updated_by = v_uid
     where id = v_id and active;
    if not found then raise exception using errcode='P0002', message='That action is no longer in the list'; end if;
  end if;
  insert into regulatory.eaushadhi_therapeutic_action_map(action_id, action_term_id, mapping_status, created_by, updated_by)
  values (v_id, p_portal_term_id, 'VERIFIED', v_uid, v_uid)
  on conflict (action_id) do update
    set action_term_id = excluded.action_term_id, mapping_status = 'VERIFIED', updated_at = now(), updated_by = v_uid;
  return v_id;
end
$function$;
create function public.rpc_eaushadhi_condition_group_add(p_system_name text, p_group_name text)
returns bigint
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp'
as $function$
declare
  v_uid uuid; v_system bigint; v_group bigint;
  v_s text := nullif(btrim(p_system_name), ''); v_g text := nullif(btrim(p_group_name), '');
begin
  v_uid := regulatory.eaushadhi_require_responsibility_v1(public.rpc_eaushadhi_require_permission(true), 'PRODUCT_DETAILS_EDITOR');
  if v_s is null or v_g is null then raise exception using errcode='22023', message='Give both a body system and a condition group'; end if;
  select id into v_system from public.body_system where lower(btrim(name)) = lower(v_s);
  if v_system is null then
    insert into public.body_system(name, created_by, updated_by) values (v_s, v_uid, v_uid) returning id into v_system;
  end if;
  if exists (select 1 from public.condition_group g where g.body_system_id = v_system and lower(btrim(g.name)) = lower(v_g)) then
    raise exception using errcode='23505', message=format('"%s" is already in the list', v_g);
  end if;
  insert into public.condition_group(body_system_id, name, created_by, updated_by) values (v_system, v_g, v_uid, v_uid) returning id into v_group;
  return v_group;
end
$function$;
do $do$
declare f text;
begin
  foreach f in array array[
    'public.rpc_eaushadhi_disease_classification()', 'public.rpc_eaushadhi_action_list()',
    'public.rpc_eaushadhi_medicines_by_classification(bigint,bigint,bigint)',
    'public.rpc_eaushadhi_disease_map_save(bigint,text,text,bigint)',
    'public.rpc_eaushadhi_action_save(bigint,text,bigint,bigint)',
    'public.rpc_eaushadhi_condition_group_add(text,text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end
$do$;

set constraints all immediate;
do $check$
begin
  if (select md5(string_agg(concat_ws('~', indication_id, action_name, group_name, system_name, portal_term_id), ';' order by indication_id))
        from regulatory.disease_classification) is distinct from '4d6a9a6b933e3b8a13d2928a5766fb5a' then
    raise exception 'loaded data does not match the checked spreadsheet';
  end if;
end
$check$;