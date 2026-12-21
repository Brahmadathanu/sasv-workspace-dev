create table regulatory.eaushadhi_product_review (
  product_id integer primary key references regulatory.eaushadhi_product_workflow(product_id) on delete cascade,
  suggested_permission_purpose_term_id bigint references regulatory.controlled_term(id) on delete restrict,
  selected_permission_purpose_term_id bigint references regulatory.controlled_term(id) on delete restrict,
  selected_composition_title text,
  selected_diseases_conditions_text text,
  selected_contains_bhang boolean,
  selected_contains_opium boolean,
  selected_contains_other_narcotic boolean,
  selected_contains_schedule_e1 boolean,
  selected_contains_self_generated_alcohol boolean,
  review_status text not null default 'PENDING' check (review_status in ('PENDING','IN_REVIEW','VERIFIED')),
  suggestion_basis jsonb not null default '{}'::jsonb,
  review_notes text,
  row_version bigint not null default 1 check (row_version > 0),
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint eaushadhi_product_review_title_nonblank check (selected_composition_title is null or btrim(selected_composition_title) <> ''),
  constraint eaushadhi_product_review_diseases_nonblank check (selected_diseases_conditions_text is null or btrim(selected_diseases_conditions_text) <> '')
);
alter table regulatory.eaushadhi_product_review enable row level security;
alter table regulatory.eaushadhi_product_review force row level security;
create policy deny_direct_client_access on regulatory.eaushadhi_product_review for all to anon, authenticated using (false) with check (false);
create trigger eaushadhi_product_review_audit after insert or update or delete on regulatory.eaushadhi_product_review for each row execute function regulatory.trg_audit_row();
insert into regulatory.eaushadhi_product_review(product_id,suggestion_basis)
select product_id, jsonb_build_object('seeded_from','eaushadhi_product_workflow','seeded_at',now())
from regulatory.eaushadhi_product_workflow on conflict (product_id) do nothing;

create or replace function public.rpc_eaushadhi_product_review_get(p_product_id integer)
returns table(product_id integer, product_name text, system_label text, medicine_class_label text, dosage_form_label text, subtype_label text,
  suggested_permission_purpose_term_id bigint,suggested_permission_purpose_label text,selected_permission_purpose_term_id bigint,selected_permission_purpose_label text,
  selected_composition_title text,selected_diseases_conditions_text text,selected_contains_bhang boolean,selected_contains_opium boolean,
  selected_contains_other_narcotic boolean,selected_contains_schedule_e1 boolean,selected_contains_self_generated_alcohol boolean,
  review_status text,suggestion_basis jsonb,review_notes text,row_version bigint)
language sql security definer set search_path='public','regulatory','auth' as $$
  select pr.product_id,vpd.product_name,sys.label,mc.label,df.label,st.label,
         pr.suggested_permission_purpose_term_id,spp.label,pr.selected_permission_purpose_term_id,selpp.label,
         pr.selected_composition_title,pr.selected_diseases_conditions_text,pr.selected_contains_bhang,pr.selected_contains_opium,
         pr.selected_contains_other_narcotic,pr.selected_contains_schedule_e1,pr.selected_contains_self_generated_alcohol,
         pr.review_status,pr.suggestion_basis,pr.review_notes,pr.row_version
  from regulatory.eaushadhi_product_review pr
  join public.v_product_details vpd on vpd.product_id=pr.product_id
  join regulatory.product_dossier d on d.product_id=pr.product_id
  left join regulatory.controlled_term sys on sys.id=d.system_term_id
  left join regulatory.controlled_term mc on mc.id=d.medicine_class_term_id
  left join regulatory.controlled_term df on df.id=d.dosage_form_term_id
  left join regulatory.controlled_term st on st.id=d.subtype_term_id
  left join regulatory.controlled_term spp on spp.id=pr.suggested_permission_purpose_term_id
  left join regulatory.controlled_term selpp on selpp.id=pr.selected_permission_purpose_term_id
  where pr.product_id=p_product_id and auth.uid() is not null
    and exists(select 1 from public.user_permissions_canonical up where up.user_id=auth.uid() and up.target='module:e-aushadhi-automation' and (up.can_view or up.can_edit));
$$;

create or replace function public.rpc_eaushadhi_product_review_save(
  p_product_id integer,p_expected_row_version bigint,p_permission_purpose_term_id bigint,p_composition_title text,p_diseases_conditions_text text,
  p_contains_bhang boolean,p_contains_opium boolean,p_contains_other_narcotic boolean,p_contains_schedule_e1 boolean,p_contains_self_generated_alcohol boolean,
  p_review_notes text default null,p_verify boolean default false)
returns regulatory.eaushadhi_product_review language plpgsql security definer set search_path='public','regulatory','auth' as $$
declare v_user uuid:=auth.uid(); v_row regulatory.eaushadhi_product_review;
begin
  if v_user is null then raise exception using errcode='42501',message='Not authenticated'; end if;
  if not exists(select 1 from public.user_permissions_canonical up where up.user_id=v_user and up.target='module:e-aushadhi-automation' and up.can_edit) then
    raise exception using errcode='42501',message='E-Aushadhi Automation edit permission is required'; end if;
  perform regulatory.assert_term_domain(p_permission_purpose_term_id,'PERMISSION_PURPOSE');
  if p_verify and (p_permission_purpose_term_id is null or nullif(btrim(p_composition_title),'') is null or nullif(btrim(p_diseases_conditions_text),'') is null
      or p_contains_bhang is null or p_contains_opium is null or p_contains_other_narcotic is null or p_contains_schedule_e1 is null or p_contains_self_generated_alcohol is null) then
    raise exception 'All product review fields are required before verification'; end if;
  update regulatory.eaushadhi_product_review set selected_permission_purpose_term_id=p_permission_purpose_term_id,
    selected_composition_title=nullif(btrim(p_composition_title),''),selected_diseases_conditions_text=nullif(btrim(p_diseases_conditions_text),''),
    selected_contains_bhang=p_contains_bhang,selected_contains_opium=p_contains_opium,selected_contains_other_narcotic=p_contains_other_narcotic,
    selected_contains_schedule_e1=p_contains_schedule_e1,selected_contains_self_generated_alcohol=p_contains_self_generated_alcohol,
    review_status=case when p_verify then 'VERIFIED' else 'IN_REVIEW' end,review_notes=nullif(btrim(p_review_notes),''),row_version=row_version+1,
    reviewed_by=case when p_verify then v_user else reviewed_by end,reviewed_at=case when p_verify then now() else reviewed_at end,updated_at=now(),updated_by=v_user
  where product_id=p_product_id and row_version=p_expected_row_version returning * into v_row;
  if not found then raise exception 'Product review row changed or not found; refresh and retry'; end if;
  if p_verify then
    update regulatory.product_dossier set permission_purpose_term_id=p_permission_purpose_term_id,composition_title=nullif(btrim(p_composition_title),''),
      diseases_conditions_text=nullif(btrim(p_diseases_conditions_text),''),reviewed_by=v_user,reviewed_at=now(),row_version=row_version+1,updated_at=now(),updated_by=v_user
    where product_id=p_product_id;
    insert into regulatory.product_controlled_declaration(product_id,contains_bhang,contains_opium,contains_other_narcotic,contains_schedule_e1,contains_self_generated_alcohol,verification_status,evidence_notes,verified_by,verified_at,created_by,updated_by)
    values(p_product_id,p_contains_bhang,p_contains_opium,p_contains_other_narcotic,p_contains_schedule_e1,p_contains_self_generated_alcohol,'VERIFIED',nullif(btrim(p_review_notes),''),v_user,now(),v_user,v_user)
    on conflict (product_id) do update set contains_bhang=excluded.contains_bhang,contains_opium=excluded.contains_opium,contains_other_narcotic=excluded.contains_other_narcotic,
      contains_schedule_e1=excluded.contains_schedule_e1,contains_self_generated_alcohol=excluded.contains_self_generated_alcohol,verification_status='VERIFIED',evidence_notes=excluded.evidence_notes,
      verified_by=v_user,verified_at=now(),updated_at=now(),updated_by=v_user;
  end if;
  return v_row;
end $$;
grant execute on function public.rpc_eaushadhi_product_review_get(integer) to authenticated;
grant execute on function public.rpc_eaushadhi_product_review_save(integer,bigint,bigint,text,text,boolean,boolean,boolean,boolean,boolean,text,boolean) to authenticated;