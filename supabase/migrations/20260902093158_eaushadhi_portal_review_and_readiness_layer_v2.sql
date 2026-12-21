insert into public.permission_targets(key,kind,label,sort_order,is_assignable,meta)
values ('module:e-aushadhi-automation','module','e-Aushadhi Automation',645,true,jsonb_build_object('scope','regulatory-review-and-portal-entry'))
on conflict (key) do update set label=excluded.label,is_assignable=excluded.is_assignable,meta=coalesce(public.permission_targets.meta,'{}'::jsonb)||excluded.meta;

insert into regulatory.controlled_term(domain_code,code,label,description,is_active)
values
 ('INGREDIENT_FORM','AS_PER_TEXT','As per text','Portal-oriented controlled term; selection requires review.',true),
 ('INGREDIENT_FORM','CHURNA_POWDER','Churna (Powder)','Portal-oriented controlled term; selection requires review.',true),
 ('INGREDIENT_FORM','RAW_HERB_FRESH','Raw Herb (Fresh)','Portal-oriented controlled term; selection requires review.',true),
 ('INGREDIENT_FORM','SWARAS','Swaras','Portal-oriented controlled term; selection requires review.',true),
 ('PART_USED','AS_PER_TEXT','As per text','Portal-oriented fallback where approved source/reference requires portal As Per Text.',true),
 ('INGREDIENT_ROLE','BHAVANA_DRAVYA','Bhavana Dravya','Portal-oriented ingredient role; selection requires review.',true)
on conflict (domain_code,code) do nothing;

insert into regulatory.term_portal_mapping(controlled_term_id,portal_code,portal_option_id,mapping_status,mapping_reason)
select ct.id,po.portal_code,po.id,'DRAFT','Exact bridge from captured historical e-Aushadhi option evidence; human verification required.'
from regulatory.controlled_term ct
join regulatory.portal_option po on po.portal_code='E_AUSHADHI'
 and ((ct.domain_code='INGREDIENT_FORM' and ct.code='AS_PER_TEXT' and po.domain_code='INGREDIENT_FORM' and po.external_id='2')
   or (ct.domain_code='INGREDIENT_FORM' and ct.code='CHURNA_POWDER' and po.domain_code='INGREDIENT_FORM' and po.external_id='49')
   or (ct.domain_code='INGREDIENT_FORM' and ct.code='RAW_HERB_FRESH' and po.domain_code='INGREDIENT_FORM' and po.external_id='64')
   or (ct.domain_code='INGREDIENT_FORM' and ct.code='SWARAS' and po.domain_code='INGREDIENT_FORM' and po.external_id='67')
   or (ct.domain_code='PART_USED' and ct.code='AS_PER_TEXT' and po.domain_code='PART_USED' and po.external_id='107')
   or (ct.domain_code='INGREDIENT_ROLE' and ct.code='BHAVANA_DRAVYA' and po.domain_code='INGREDIENT_TYPE' and po.external_id='16'))
on conflict (controlled_term_id,portal_option_id) do nothing;

create table regulatory.eaushadhi_line_review (
  source_composition_line_id bigint primary key references regulatory.source_composition_line(id) on delete restrict,
  product_id integer not null references regulatory.product_dossier(product_id) on delete cascade,
  suggested_ingredient_type_option_id bigint references regulatory.portal_option(id) on delete restrict,
  suggested_ingredient_form_option_id bigint references regulatory.portal_option(id) on delete restrict,
  suggested_part_used_option_id bigint references regulatory.portal_option(id) on delete restrict,
  suggested_measurement_option_id bigint references regulatory.portal_option(id) on delete restrict,
  selected_ingredient_type_option_id bigint references regulatory.portal_option(id) on delete restrict,
  selected_ingredient_form_option_id bigint references regulatory.portal_option(id) on delete restrict,
  selected_part_used_option_id bigint references regulatory.portal_option(id) on delete restrict,
  selected_measurement_option_id bigint references regulatory.portal_option(id) on delete restrict,
  review_status text not null default 'PENDING' check (review_status in ('PENDING','IN_REVIEW','VERIFIED')),
  suggestion_basis jsonb not null default '{}'::jsonb,
  review_notes text,
  row_version bigint not null default 1 check (row_version>0),
  reviewed_by uuid, reviewed_at timestamptz,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  constraint eaushadhi_line_review_verified_check check (
    review_status <> 'VERIFIED' or (
      selected_ingredient_type_option_id is not null and selected_ingredient_form_option_id is not null and
      selected_part_used_option_id is not null and selected_measurement_option_id is not null and
      reviewed_by is not null and reviewed_at is not null))
);
create index eaushadhi_line_review_product_idx on regulatory.eaushadhi_line_review(product_id,review_status);

create table regulatory.eaushadhi_product_workflow (
  product_id integer primary key references regulatory.product_dossier(product_id) on delete cascade,
  review_status text not null default 'PENDING' check (review_status in ('PENDING','IN_REVIEW','VERIFIED','BLOCKED')),
  entry_status text not null default 'NOT_STARTED' check (entry_status in ('NOT_STARTED','IN_PROGRESS','ENTERED','PORTAL_VERIFIED','SUBMITTED')),
  row_version bigint not null default 1 check (row_version>0),
  verified_by uuid, verified_at timestamptz,
  entry_started_by uuid, entry_started_at timestamptz,
  entered_by uuid, entered_at timestamptz,
  portal_verified_by uuid, portal_verified_at timestamptz,
  submitted_by uuid, submitted_at timestamptz,
  portal_product_ref text, workflow_notes text,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  constraint eaushadhi_product_workflow_review_check check (review_status <> 'VERIFIED' or (verified_by is not null and verified_at is not null)),
  constraint eaushadhi_product_workflow_entry_shape check (
    entry_status='NOT_STARTED' or
    (entry_status='IN_PROGRESS' and entry_started_at is not null) or
    (entry_status='ENTERED' and entered_at is not null) or
    (entry_status='PORTAL_VERIFIED' and entered_at is not null and portal_verified_at is not null) or
    (entry_status='SUBMITTED' and entered_at is not null and portal_verified_at is not null and submitted_at is not null))
);

create or replace function regulatory.trg_validate_eaushadhi_line_review_options() returns trigger
language plpgsql set search_path=regulatory,pg_temp as $$
declare v_domain text; v_id bigint;
begin
  foreach v_id in array array[new.suggested_ingredient_type_option_id,new.selected_ingredient_type_option_id] loop
    if v_id is not null then select domain_code into v_domain from regulatory.portal_option where id=v_id; if v_domain is distinct from 'INGREDIENT_TYPE' then raise exception 'Portal option % is not INGREDIENT_TYPE',v_id; end if; end if;
  end loop;
  foreach v_id in array array[new.suggested_ingredient_form_option_id,new.selected_ingredient_form_option_id] loop
    if v_id is not null then select domain_code into v_domain from regulatory.portal_option where id=v_id; if v_domain is distinct from 'INGREDIENT_FORM' then raise exception 'Portal option % is not INGREDIENT_FORM',v_id; end if; end if;
  end loop;
  foreach v_id in array array[new.suggested_part_used_option_id,new.selected_part_used_option_id] loop
    if v_id is not null then select domain_code into v_domain from regulatory.portal_option where id=v_id; if v_domain is distinct from 'PART_USED' then raise exception 'Portal option % is not PART_USED',v_id; end if; end if;
  end loop;
  foreach v_id in array array[new.suggested_measurement_option_id,new.selected_measurement_option_id] loop
    if v_id is not null then select domain_code into v_domain from regulatory.portal_option where id=v_id; if v_domain is distinct from 'MEASUREMENT_UNIT' then raise exception 'Portal option % is not MEASUREMENT_UNIT',v_id; end if; end if;
  end loop;
  return new;
end; $$;
create trigger eaushadhi_line_review_validate_options before insert or update on regulatory.eaushadhi_line_review for each row execute function regulatory.trg_validate_eaushadhi_line_review_options();
create trigger eaushadhi_line_review_set_updated_at before update on regulatory.eaushadhi_line_review for each row execute function regulatory.trg_set_updated_at();
create trigger eaushadhi_line_review_audit after insert or update or delete on regulatory.eaushadhi_line_review for each row execute function regulatory.trg_audit_row();
create trigger eaushadhi_product_workflow_set_updated_at before update on regulatory.eaushadhi_product_workflow for each row execute function regulatory.trg_set_updated_at();
create trigger eaushadhi_product_workflow_audit after insert or update or delete on regulatory.eaushadhi_product_workflow for each row execute function regulatory.trg_audit_row();

alter table regulatory.eaushadhi_line_review enable row level security; alter table regulatory.eaushadhi_line_review force row level security;
create policy deny_direct_client_access on regulatory.eaushadhi_line_review for all to anon,authenticated using(false) with check(false);
alter table regulatory.eaushadhi_product_workflow enable row level security; alter table regulatory.eaushadhi_product_workflow force row level security;
create policy deny_direct_client_access on regulatory.eaushadhi_product_workflow for all to anon,authenticated using(false) with check(false);

with latest as (
  select lr.* from regulatory.latest_source_line_resolution lr join regulatory.product_dossier pd on pd.product_id=lr.product_id and pd.scope_decision='IN_SCOPE'
  where lr.resolution_status in ('CANDIDATE','VERIFIED')
), suggested as (
  select l.source_composition_line_id,l.product_id,
    (select tpm.portal_option_id from regulatory.term_portal_mapping tpm join regulatory.portal_option po on po.id=tpm.portal_option_id where tpm.controlled_term_id=l.ingredient_type_term_id and tpm.mapping_status in ('VERIFIED','DRAFT') and po.domain_code='INGREDIENT_TYPE' order by (tpm.mapping_status='VERIFIED') desc,tpm.id limit 1) type_opt,
    (select tpm.portal_option_id from regulatory.term_portal_mapping tpm join regulatory.portal_option po on po.id=tpm.portal_option_id where tpm.controlled_term_id=l.ingredient_form_term_id and tpm.mapping_status in ('VERIFIED','DRAFT') and po.domain_code='INGREDIENT_FORM' order by (tpm.mapping_status='VERIFIED') desc,tpm.id limit 1) form_opt,
    (select tpm.portal_option_id from regulatory.term_portal_mapping tpm join regulatory.portal_option po on po.id=tpm.portal_option_id where tpm.controlled_term_id=l.part_used_term_id and tpm.mapping_status in ('VERIFIED','DRAFT') and po.domain_code='PART_USED' order by (tpm.mapping_status='VERIFIED') desc,tpm.id limit 1) part_opt,
    case trim(coalesce(s.raw_unit_text,''))
      when 'mg' then (select id from regulatory.portal_option where portal_code='E_AUSHADHI' and domain_code='MEASUREMENT_UNIT' and external_id='1' limit 1)
      when 'g' then (select id from regulatory.portal_option where portal_code='E_AUSHADHI' and domain_code='MEASUREMENT_UNIT' and external_id='2' limit 1)
      when 'mL' then (select id from regulatory.portal_option where portal_code='E_AUSHADHI' and domain_code='MEASUREMENT_UNIT' and external_id='9' limit 1)
      when 'µg' then (select id from regulatory.portal_option where portal_code='E_AUSHADHI' and domain_code='MEASUREMENT_UNIT' and external_id='10' limit 1)
      when 'q.s.' then (select id from regulatory.portal_option where portal_code='E_AUSHADHI' and domain_code='MEASUREMENT_UNIT' and external_id='11' limit 1)
      else null end unit_opt
  from latest l join regulatory.source_composition_line s on s.id=l.source_composition_line_id
)
insert into regulatory.eaushadhi_line_review(source_composition_line_id,product_id,suggested_ingredient_type_option_id,suggested_ingredient_form_option_id,suggested_part_used_option_id,suggested_measurement_option_id,review_status,suggestion_basis)
select source_composition_line_id,product_id,type_opt,form_opt,part_opt,unit_opt,'PENDING',jsonb_build_object('basis','latest_resolution_plus_historical_portal_mapping','seeded_at',now()) from suggested;

insert into regulatory.eaushadhi_product_workflow(product_id,review_status,entry_status)
select distinct product_id,'PENDING','NOT_STARTED' from regulatory.eaushadhi_line_review;

create view regulatory.v_eaushadhi_product_readiness with (security_invoker=true) as
with lr as (
  select product_id,count(*)::int composition_lines,count(*) filter(where review_status='VERIFIED')::int verified_lines,count(*) filter(where review_status<>'VERIFIED')::int pending_lines
  from regulatory.eaushadhi_line_review group by product_id
), issues as (
  select product_id,count(*) filter(where status in ('OPEN','IN_REVIEW') and severity='BLOCKER')::int open_blockers,count(*) filter(where status in ('OPEN','IN_REVIEW') and issue_code like 'PORTAL_%')::int open_portal_issues
  from regulatory.reconciliation_issue group by product_id
)
select w.product_id,p.item product_name,w.review_status,w.entry_status,coalesce(lr.composition_lines,0) composition_lines,coalesce(lr.verified_lines,0) verified_lines,coalesce(lr.pending_lines,0) pending_lines,
       coalesce(i.open_blockers,0) open_blockers,coalesce(i.open_portal_issues,0) open_portal_issues,coalesce(dr.is_ready_for_product_entry,false) dossier_ready,
       (coalesce(lr.composition_lines,0)>0 and coalesce(lr.pending_lines,0)=0) composition_review_complete,
       (w.review_status='VERIFIED' and coalesce(lr.composition_lines,0)>0 and coalesce(lr.pending_lines,0)=0 and coalesce(i.open_blockers,0)=0 and coalesce(dr.is_ready_for_product_entry,false) and w.entry_status='NOT_STARTED') is_ready_for_entry
from regulatory.eaushadhi_product_workflow w join public.products p on p.id=w.product_id
left join lr on lr.product_id=w.product_id left join issues i on i.product_id=w.product_id left join regulatory.v_product_dossier_readiness dr on dr.product_id=w.product_id;

create or replace function public.rpc_eaushadhi_require_permission(p_edit boolean default false) returns uuid
language plpgsql security definer set search_path=public,pg_temp as $$
declare v_user uuid:=auth.uid();
begin
  if v_user is null then raise exception using errcode='42501',message='Not authenticated'; end if;
  if not exists (select 1 from public.user_permissions_canonical up where up.user_id=v_user and up.target='module:e-aushadhi-automation' and ((not p_edit and (up.can_view=true or up.can_edit=true)) or (p_edit and up.can_edit=true))) then
    raise exception using errcode='42501',message='e-Aushadhi Automation permission is required';
  end if;
  return v_user;
end; $$;

create or replace function public.rpc_eaushadhi_review_queue(p_product_id integer default null)
returns table(source_composition_line_id bigint,product_id integer,source_product_name text,source_row_no integer,raw_ingredient_name text,raw_scientific_name text,raw_part_used text,raw_quantity_text text,raw_unit_text text,
  suggested_ingredient_type_option_id bigint,suggested_ingredient_form_option_id bigint,suggested_part_used_option_id bigint,suggested_measurement_option_id bigint,
  selected_ingredient_type_option_id bigint,selected_ingredient_form_option_id bigint,selected_part_used_option_id bigint,selected_measurement_option_id bigint,review_status text,row_version bigint,review_notes text)
language plpgsql security definer set search_path=public,regulatory,pg_temp as $$
begin
  perform public.rpc_eaushadhi_require_permission(false);
  return query select r.source_composition_line_id,r.product_id,s.source_product_name,s.source_row_no,s.raw_ingredient_name,s.raw_scientific_name,s.raw_part_used,s.raw_quantity_text,s.raw_unit_text,
    r.suggested_ingredient_type_option_id,r.suggested_ingredient_form_option_id,r.suggested_part_used_option_id,r.suggested_measurement_option_id,
    r.selected_ingredient_type_option_id,r.selected_ingredient_form_option_id,r.selected_part_used_option_id,r.selected_measurement_option_id,r.review_status,r.row_version,r.review_notes
  from regulatory.eaushadhi_line_review r join regulatory.source_composition_line s on s.id=r.source_composition_line_id
  where p_product_id is null or r.product_id=p_product_id order by r.product_id,s.source_row_no nulls last,r.source_composition_line_id;
end; $$;

create or replace function public.rpc_eaushadhi_save_line_review(p_source_composition_line_id bigint,p_expected_row_version bigint,p_ingredient_type_option_id bigint,p_ingredient_form_option_id bigint,p_part_used_option_id bigint,p_measurement_option_id bigint,p_verify boolean default false,p_review_notes text default null)
returns table(source_composition_line_id bigint,product_id integer,review_status text,row_version bigint,reviewed_at timestamptz)
language plpgsql security definer set search_path=public,regulatory,pg_temp as $$
declare v_user uuid; v_row regulatory.eaushadhi_line_review%rowtype; v_domain text;
begin
  v_user:=public.rpc_eaushadhi_require_permission(true);
  select * into v_row from regulatory.eaushadhi_line_review where eaushadhi_line_review.source_composition_line_id=p_source_composition_line_id for update;
  if not found then raise exception 'Review line not found: %',p_source_composition_line_id; end if;
  if v_row.row_version<>p_expected_row_version then raise exception using errcode='40001',message=format('Review row changed; expected version %s, current version %s',p_expected_row_version,v_row.row_version); end if;
  select domain_code into v_domain from regulatory.portal_option where id=p_ingredient_type_option_id; if v_domain is distinct from 'INGREDIENT_TYPE' then raise exception 'Invalid Ingredient Type option'; end if;
  select domain_code into v_domain from regulatory.portal_option where id=p_ingredient_form_option_id; if v_domain is distinct from 'INGREDIENT_FORM' then raise exception 'Invalid Ingredient Form option'; end if;
  select domain_code into v_domain from regulatory.portal_option where id=p_part_used_option_id; if v_domain is distinct from 'PART_USED' then raise exception 'Invalid Part Used option'; end if;
  select domain_code into v_domain from regulatory.portal_option where id=p_measurement_option_id; if v_domain is distinct from 'MEASUREMENT_UNIT' then raise exception 'Invalid Measurement Unit option'; end if;
  if p_verify and (p_ingredient_type_option_id is null or p_ingredient_form_option_id is null or p_part_used_option_id is null or p_measurement_option_id is null) then raise exception 'All four portal dropdown selections are required before line verification'; end if;
  update regulatory.eaushadhi_line_review set selected_ingredient_type_option_id=p_ingredient_type_option_id,selected_ingredient_form_option_id=p_ingredient_form_option_id,selected_part_used_option_id=p_part_used_option_id,selected_measurement_option_id=p_measurement_option_id,
    review_status=case when p_verify then 'VERIFIED' else 'IN_REVIEW' end,review_notes=nullif(btrim(p_review_notes),''),reviewed_by=case when p_verify then v_user else reviewed_by end,reviewed_at=case when p_verify then now() else reviewed_at end,row_version=row_version+1,updated_by=v_user
  where eaushadhi_line_review.source_composition_line_id=p_source_composition_line_id returning * into v_row;
  return query select v_row.source_composition_line_id,v_row.product_id,v_row.review_status,v_row.row_version,v_row.reviewed_at;
end; $$;

create or replace function public.rpc_eaushadhi_verify_product(p_product_id integer,p_expected_row_version bigint,p_notes text default null)
returns table(product_id integer,review_status text,row_version bigint,verified_at timestamptz)
language plpgsql security definer set search_path=public,regulatory,pg_temp as $$
declare v_user uuid; v_w regulatory.eaushadhi_product_workflow%rowtype; v_total int; v_pending int; v_blockers int;
begin
  v_user:=public.rpc_eaushadhi_require_permission(true);
  select * into v_w from regulatory.eaushadhi_product_workflow where eaushadhi_product_workflow.product_id=p_product_id for update;
  if not found then raise exception 'e-Aushadhi workflow product not found: %',p_product_id; end if;
  if v_w.row_version<>p_expected_row_version then raise exception using errcode='40001',message=format('Product workflow changed; expected version %s, current version %s',p_expected_row_version,v_w.row_version); end if;
  select count(*)::int,count(*) filter(where review_status<>'VERIFIED')::int into v_total,v_pending from regulatory.eaushadhi_line_review where product_id=p_product_id;
  if v_total=0 then raise exception 'Product has no composition review lines'; end if;
  if v_pending>0 then raise exception 'Product still has % unverified composition line(s)',v_pending; end if;
  select count(*)::int into v_blockers from regulatory.reconciliation_issue where product_id=p_product_id and status in ('OPEN','IN_REVIEW') and severity='BLOCKER';
  if v_blockers>0 then raise exception 'Product still has % open blocker issue(s)',v_blockers; end if;
  update regulatory.eaushadhi_product_workflow set review_status='VERIFIED',verified_by=v_user,verified_at=now(),workflow_notes=nullif(btrim(p_notes),''),row_version=row_version+1,updated_by=v_user where eaushadhi_product_workflow.product_id=p_product_id returning * into v_w;
  return query select v_w.product_id,v_w.review_status,v_w.row_version,v_w.verified_at;
end; $$;

revoke all on function public.rpc_eaushadhi_require_permission(boolean) from public,anon; grant execute on function public.rpc_eaushadhi_require_permission(boolean) to authenticated;
revoke all on function public.rpc_eaushadhi_review_queue(integer) from public,anon; grant execute on function public.rpc_eaushadhi_review_queue(integer) to authenticated;
revoke all on function public.rpc_eaushadhi_save_line_review(bigint,bigint,bigint,bigint,bigint,bigint,boolean,text) from public,anon; grant execute on function public.rpc_eaushadhi_save_line_review(bigint,bigint,bigint,bigint,bigint,bigint,boolean,text) to authenticated;
revoke all on function public.rpc_eaushadhi_verify_product(integer,bigint,text) from public,anon; grant execute on function public.rpc_eaushadhi_verify_product(integer,bigint,text) to authenticated;

comment on table regulatory.eaushadhi_line_review is 'Portal-facing human review queue. Suggested portal options are distinct from selected/verified options.';
comment on table regulatory.eaushadhi_product_workflow is 'Auditable product workflow from data review through future e-Aushadhi entry, retained-state verification and submission.';