-- Canonical R8 State classification and global server sorting.
-- Drop only the replaced signatures. Unexpected dependencies abort the migration.
drop function public.get_mis_finance_ageing_summary(date,text,integer[],integer,integer,integer,integer,bigint,bigint,bigint,text);
drop function public.get_mis_finance_ageing_party_page(text,text,date,text,integer[],integer,integer,integer,integer,integer,integer,bigint,bigint,bigint,text);
drop function public.get_mis_finance_bill_page(text,text,date,text,integer[],integer,integer,integer,integer,integer,integer,bigint,bigint,bigint,text);
drop function app_private.ei_debtor_ageing_totals(date,integer[],integer,integer,boolean,text,text,integer,integer,bigint,bigint,bigint,text);
drop function app_private.ei_debtor_ageing_bills(date,integer[],integer,integer,text,text,text,integer,integer,bigint,bigint,bigint,text);
drop function app_private.ei_debtor_partition_check(text,integer,integer,bigint,bigint,bigint);
drop function app_private.ei_debtor_filter(text,integer,integer,bigint,bigint,bigint,integer,integer,bigint,bigint,bigint,text);

create table public.ei_debtor_state (
 id bigint generated always as identity primary key,
 region_id integer not null references public.regions(id),
 state_name text not null unique check (state_name=btrim(state_name) and state_name<>''),
 state_kind text not null check (state_kind in ('STATE','UNION_TERRITORY')),
 is_active boolean not null default true,
 revision bigint not null default 1 check(revision>0),
 unique(id,region_id,state_name),
 unique(id,region_id),
 check (state_name <> 'Kerala' or is_active)
);
create unique index ei_debtor_state_normalized_name on public.ei_debtor_state(lower(state_name));
alter table public.ei_debtor_state enable row level security;
revoke all on public.ei_debtor_state from public,anon,authenticated,service_role;
grant select on public.ei_debtor_state to authenticated,service_role;
create policy ei_debtor_finance_read on public.ei_debtor_state for select to authenticated using ((select public.ei_can_read_executive()));
revoke all on sequence public.ei_debtor_state_id_seq from public,anon,authenticated,service_role;
-- Resolve deployment-specific region IDs by code.
insert into public.ei_debtor_state(region_id,state_name,state_kind)
select (select r.id from public.regions r where r.code=seed.region_code), seed.state_name,seed.state_kind
from (values
('OK','Andhra Pradesh','STATE'),
('OK','Arunachal Pradesh','STATE'),
('OK','Assam','STATE'),
('OK','Bihar','STATE'),
('OK','Chhattisgarh','STATE'),
('OK','Goa','STATE'),
('OK','Gujarat','STATE'),
('OK','Haryana','STATE'),
('OK','Himachal Pradesh','STATE'),
('OK','Jharkhand','STATE'),
('OK','Karnataka','STATE'),
('IK','Kerala','STATE'),
('OK','Madhya Pradesh','STATE'),
('OK','Maharashtra','STATE'),
('OK','Manipur','STATE'),
('OK','Meghalaya','STATE'),
('OK','Mizoram','STATE'),
('OK','Nagaland','STATE'),
('OK','Odisha','STATE'),
('OK','Punjab','STATE'),
('OK','Rajasthan','STATE'),
('OK','Sikkim','STATE'),
('OK','Tamil Nadu','STATE'),
('OK','Telangana','STATE'),
('OK','Tripura','STATE'),
('OK','Uttar Pradesh','STATE'),
('OK','Uttarakhand','STATE'),
('OK','West Bengal','STATE'),
('OK','Andaman and Nicobar Islands','UNION_TERRITORY'),
('OK','Chandigarh','UNION_TERRITORY'),
('OK','Dadra and Nagar Haveli and Daman and Diu','UNION_TERRITORY'),
('OK','Delhi','UNION_TERRITORY'),
('OK','Jammu and Kashmir','UNION_TERRITORY'),
('OK','Ladakh','UNION_TERRITORY'),
('OK','Lakshadweep','UNION_TERRITORY'),
('OK','Puducherry','UNION_TERRITORY')) seed(region_code,state_name,state_kind);
alter table public.ei_debtor_district add column state_id bigint;
-- This schema backfill preserves all district identities and revisions.
-- Audit rows represent user mutations and require a real actor and reason.
alter table public.ei_debtor_district disable trigger ei_debtor_audit;
update public.ei_debtor_district d set state_id=s.id,state_name=s.state_name from public.ei_debtor_state s where s.region_id=d.region_id and lower(s.state_name)=lower(btrim(d.state_name));
alter table public.ei_debtor_district enable trigger ei_debtor_audit;
alter table public.ei_debtor_district alter column state_id set not null;
alter table public.ei_debtor_classification
  add column draft_state_id bigint,
  add constraint ei_debtor_classification_draft_state_fk
    foreign key(draft_state_id,region_id) references public.ei_debtor_state(id,region_id),
  add constraint ei_debtor_classification_draft_state_check
    check (draft_state_id is null or (region_id is not null and district_id is null));
create index ei_debtor_classification_draft_state_idx
  on public.ei_debtor_classification(draft_state_id) where draft_state_id is not null;
alter table public.ei_debtor_district add constraint ei_debtor_district_state_fk foreign key(state_id,region_id,state_name) references public.ei_debtor_state(id,region_id,state_name);
create index ei_debtor_district_state_idx on public.ei_debtor_district(state_id);
create trigger ei_debtor_audit after insert or update or delete on public.ei_debtor_state for each row execute function app_private.ei_debtor_audit_write();
create or replace view app_private.ei_debtor_classification_effective
with (security_invoker=true) as
select c.debtor_id,c.region_id,c.godown_id,c.district_id,c.area_id,c.type_id,
  c.revision,c.updated_at,c.updated_by,c.reason,
  g.id is not null and coalesce(d.is_active,false) and gd.godown_id is not null
    and a.id is not null and t.id is not null and coalesce(st.is_active,false) as is_valid, st.id as state_id,st.state_name
from public.ei_debtor_classification c
left join public.godowns g on g.id=c.godown_id and g.region_id=c.region_id
left join public.ei_debtor_district d on d.id=c.district_id and d.region_id=c.region_id
left join public.ei_debtor_state st on st.region_id=c.region_id
  and (st.id=coalesce(d.state_id,c.draft_state_id)
       or (coalesce(d.state_id,c.draft_state_id) is null and st.state_name='Kerala'))
left join public.ei_debtor_godown_district gd on gd.godown_id=g.id and gd.district_id=d.id and gd.is_active
left join public.ei_debtor_area a on a.id=c.area_id and a.district_id=d.id and a.is_active
left join public.ei_debtor_type t on t.id=c.type_id and t.is_active;
revoke all on app_private.ei_debtor_classification_effective from public,anon,authenticated,service_role;
grant select on app_private.ei_debtor_classification_effective to authenticated,service_role;
create or replace function app_private.ei_debtor_lock_hierarchy(c public.ei_debtor_classification)
returns void language plpgsql set search_path = pg_catalog, public as $$
declare
  v_state_id bigint;
begin
  if c.godown_id is not null then
    perform 1 from public.godowns where id=c.godown_id and region_id=c.region_id for share;
    if not found then raise exception 'Godown region mismatch' using errcode='23514'; end if;
  end if;
  -- Lock in hierarchy order: godown, state, district, coverage, area, type.
  v_state_id := c.draft_state_id;
  if c.district_id is not null then
    select state_id into v_state_id from public.ei_debtor_district
      where id=c.district_id and region_id=c.region_id;
    if not found then raise exception 'District region mismatch' using errcode='23514'; end if;
  end if;
  if v_state_id is not null then
    perform 1 from public.ei_debtor_state
      where id=v_state_id and region_id=c.region_id and is_active for share;
    if not found then raise exception 'State is invalid or inactive' using errcode='23514'; end if;
  end if;
  if c.district_id is not null then
    perform 1 from public.ei_debtor_district
      where id=c.district_id and state_id=v_state_id and is_active for share;
    if not found then raise exception 'District is invalid or inactive' using errcode='23514'; end if;
    perform 1 from public.ei_debtor_godown_district
      where godown_id=c.godown_id and district_id=c.district_id and is_active for share;
    if not found then raise exception 'Godown does not cover district' using errcode='23514'; end if;
  end if;
  if c.area_id is not null then
    perform 1 from public.ei_debtor_area where id=c.area_id and district_id=c.district_id and is_active for share;
    if not found then raise exception 'Area is invalid or inactive' using errcode='23514'; end if;
  end if;
  if c.type_id is not null then
    perform 1 from public.ei_debtor_type where id=c.type_id and is_active for share;
    if not found then raise exception 'Type is invalid or inactive' using errcode='23514'; end if;
  end if;
end;
$$;

create or replace function app_private.ei_debtor_save(
  p_id bigint,p_revision bigint,p_class jsonb,p_profile jsonb,p_action text,p_reason text
) returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  k public.ei_debtor_kyc%rowtype;
  c public.ei_debtor_classification%rowtype;
  v_actor uuid := auth.uid();
  v_next text;
  v_valid boolean;
  v_state_id bigint;
  v_derived_state_id bigint;
begin
  perform app_private.ei_debtor_require('role:ei-debtor-kyc','edit');
  perform app_private.ei_debtor_set_reason(p_reason);
  if p_action is null or p_action not in ('SAVE','ACTIVATE','INACTIVATE') then
    raise exception 'Invalid lifecycle action' using errcode='22023';
  end if;
  perform 1 from public.ei_debtor where id=p_id for update;
  if not found then raise exception 'Unknown debtor' using errcode='22023'; end if;
  select * into k from public.ei_debtor_kyc where debtor_id=p_id;
  perform app_private.ei_debtor_check_revision(coalesce(k.revision,0),p_revision);
  v_next := coalesce(k.lifecycle_status,'DRAFT');
  if (p_action='ACTIVATE' and v_next='ACTIVE')
     or (p_action='INACTIVATE' and (v_next<>'ACTIVE' or p_class is not null or p_profile is not null)) then
    raise exception 'Invalid lifecycle transition' using errcode='22023';
  end if;

  select * into c from public.ei_debtor_classification where debtor_id=p_id;
  if p_class is not null then
    perform app_private.ei_debtor_validate_keys(p_class,array['region_id','godown_id','district_id','area_id','type_id','state_id']);
    c := jsonb_populate_record(null::public.ei_debtor_classification,p_class);
    if c.district_id is not null then
      select d.state_id into v_derived_state_id from public.ei_debtor_district d
        where d.id=c.district_id;
    else
      select st.id into v_derived_state_id from public.ei_debtor_state st
        where st.region_id=c.region_id and st.state_name='Kerala';
    end if;
    if p_class ? 'state_id' then
      v_state_id := (p_class->>'state_id')::bigint;
      if v_derived_state_id is not null and v_state_id is distinct from v_derived_state_id then
        raise exception 'State does not match region or district' using errcode='23514';
      end if;
      if c.district_id is null and v_derived_state_id is null then
        c.draft_state_id := v_state_id;
      end if;
    end if;
  end if;
  if p_action='ACTIVATE' then v_next := 'ACTIVE';
  elsif p_action='INACTIVATE' then v_next := 'INACTIVE'; end if;
  if p_class is not null or v_next='ACTIVE' then
    perform app_private.ei_debtor_lock_hierarchy(c);
  end if;
  if p_class is not null then
    insert into public.ei_debtor_classification(debtor_id,region_id,godown_id,district_id,area_id,type_id,draft_state_id,reason,updated_by)
    values(p_id,c.region_id,c.godown_id,c.district_id,c.area_id,c.type_id,c.draft_state_id,btrim(p_reason),v_actor)
    on conflict(debtor_id) do update
      set region_id=excluded.region_id,godown_id=excluded.godown_id,district_id=excluded.district_id,
          area_id=excluded.area_id,type_id=excluded.type_id,draft_state_id=excluded.draft_state_id,reason=excluded.reason,
          updated_by=v_actor,updated_at=now(),revision=ei_debtor_classification.revision+1;
  end if;
  select is_valid into v_valid from app_private.ei_debtor_classification_effective where debtor_id=p_id;
  if v_next='ACTIVE' and not coalesce(v_valid,false) then
    raise exception 'Complete valid region, godown, state, district, area and debtor type required' using errcode='23514';
  end if;
  if p_profile is not null then
    perform app_private.ei_debtor_validate_keys(p_profile,array[
      'business_name','contact_person','phone','alternate_phone','email','address_line_1','address_line_2',
      'locality','postal_code','state_name','country_name','gstin','notes','verification_status']);
    if exists (select 1 from jsonb_each(p_profile) q where jsonb_typeof(q.value) not in ('string','null')) then
      raise exception 'Profile values must be strings or null' using errcode='22023';
    end if;
    k := jsonb_populate_record(k,(select coalesce(jsonb_object_agg(key,nullif(btrim(value),'')),'{}')
                                  from jsonb_each_text(p_profile)));
  end if;
  insert into public.ei_debtor_kyc(
    debtor_id,business_name,contact_person,phone,alternate_phone,email,address_line_1,address_line_2,
    locality,postal_code,state_name,country_name,gstin,notes,verification_status,lifecycle_status,revision,
    status_reason,activated_at,activated_by,inactivated_at,inactivated_by,updated_by)
  values(p_id,k.business_name,k.contact_person,k.phone,k.alternate_phone,k.email,k.address_line_1,k.address_line_2,
    k.locality,k.postal_code,k.state_name,k.country_name,k.gstin,k.notes,coalesce(k.verification_status,'UNVERIFIED'),
    v_next,p_revision+1,btrim(p_reason),
    case when p_action='ACTIVATE' then now() else k.activated_at end,
    case when p_action='ACTIVATE' then v_actor else k.activated_by end,
    case p_action when 'INACTIVATE' then now() when 'ACTIVATE' then null else k.inactivated_at end,
    case p_action when 'INACTIVATE' then v_actor when 'ACTIVATE' then null else k.inactivated_by end,v_actor)
  on conflict(debtor_id) do update set
    business_name=excluded.business_name,contact_person=excluded.contact_person,phone=excluded.phone,
    alternate_phone=excluded.alternate_phone,email=excluded.email,address_line_1=excluded.address_line_1,
    address_line_2=excluded.address_line_2,locality=excluded.locality,postal_code=excluded.postal_code,
    state_name=excluded.state_name,country_name=excluded.country_name,gstin=excluded.gstin,notes=excluded.notes,
    verification_status=excluded.verification_status,lifecycle_status=excluded.lifecycle_status,
    revision=excluded.revision,status_reason=excluded.status_reason,activated_at=excluded.activated_at,
    activated_by=excluded.activated_by,inactivated_at=excluded.inactivated_at,inactivated_by=excluded.inactivated_by,
    updated_by=v_actor,updated_at=now();
  return jsonb_build_object('debtor_id',p_id,'revision',p_revision+1,'status',v_next,
                            'classification_valid',coalesce(v_valid,false));
end;
$$;

create or replace function app_private.ei_debtor_master_set(
  p_kind text,p_id bigint,p_godown_id integer,p_revision bigint,p_data jsonb,p_reason text
) returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_result jsonb;
  v_parent bigint;
  v_active boolean;
  v_state public.ei_debtor_state%rowtype;
begin
  perform app_private.ei_debtor_require('role:ei-debtor-kyc','edit');
  perform app_private.ei_debtor_set_reason(p_reason);
  if p_revision is null or p_revision<0 or (p_kind is distinct from 'coverage' and
    (p_godown_id is not null or ((p_id is null)<>(p_revision=0)))) then
    raise exception 'Invalid master identity or revision' using errcode='22023';
  end if;
  if p_data ? 'is_active' and jsonb_typeof(p_data->'is_active')<>'boolean' then
    raise exception 'is_active must be boolean' using errcode='22023';
  end if;
  v_active := (p_data->>'is_active')::boolean;
  case p_kind
    when 'state' then
      perform app_private.ei_debtor_validate_keys(p_data,array['is_active']);
      if p_revision=0 or v_active is null then
        raise exception 'State maintenance requires an existing State and is_active' using errcode='22023';
      end if;
      update public.ei_debtor_state st set is_active=v_active,revision=st.revision+1
      where id=p_id and revision=p_revision returning to_jsonb(st) into v_result;
    when 'district' then
      perform app_private.ei_debtor_validate_keys(p_data,
        case when p_revision=0 then array['region_id','state_id','state_name','district_name','is_active']
             else array['state_name','state_id','district_name','is_active'] end);
      if p_revision=0 then
        select * into v_state from public.ei_debtor_state st where st.region_id=(p_data->>'region_id')::int and st.is_active
          and (case when p_data?'state_id' then st.id=(p_data->>'state_id')::bigint else lower(st.state_name)=lower(btrim(p_data->>'state_name')) end) for share;
        if not found or (p_data->>'state_name' is not null and lower(v_state.state_name)<>lower(btrim(p_data->>'state_name'))) then raise exception 'Invalid state' using errcode='23514'; end if;
        insert into public.ei_debtor_district as d(region_id,state_id,state_name,district_name,is_active)
        values ((p_data->>'region_id')::int,v_state.id,v_state.state_name,
                btrim(p_data->>'district_name'),coalesce(v_active,true))
        returning to_jsonb(d) into v_result;
      else
        if exists(select 1 from public.ei_debtor_district d where d.id=p_id and ((p_data?'state_id' and (p_data->>'state_id')::bigint is distinct from d.state_id) or (p_data?'state_name' and lower(btrim(p_data->>'state_name')) is distinct from lower(d.state_name)))) then raise exception 'District state is immutable' using errcode='23514'; end if;
        if v_active then
          perform 1 from public.ei_debtor_state st join public.ei_debtor_district d on d.state_id=st.id
            where d.id=p_id and st.is_active for share of st;
          if not found then raise exception 'Active State required' using errcode='23514'; end if;
        end if;
        update public.ei_debtor_district d
        set district_name=case when p_data?'district_name' then btrim(p_data->>'district_name') else d.district_name end,
            is_active=coalesce(v_active,d.is_active),revision=d.revision+1
        where id=p_id and revision=p_revision returning to_jsonb(d) into v_result;
      end if;
    when 'coverage' then
      perform app_private.ei_debtor_validate_keys(p_data,array['is_active']);
      if p_id is null or p_godown_id is null then
        raise exception 'District and godown IDs required' using errcode='22023';
      end if;
      if coalesce(v_active,true) then
        perform 1 from public.godowns g where g.id=p_godown_id for share;
        perform 1 from public.ei_debtor_state st join public.ei_debtor_district d on d.state_id=st.id
          where d.id=p_id and st.is_active for share of st;
        if not found then raise exception 'Active State required' using errcode='23514'; end if;
        perform 1 from public.ei_debtor_district d join public.godowns g on g.region_id=d.region_id
          where d.id=p_id and g.id=p_godown_id and d.is_active for share of d;
        if not found then raise exception 'Coverage requires a district in the godown region' using errcode='23514'; end if;
      end if;
      if p_revision=0 then
        insert into public.ei_debtor_godown_district as gd(godown_id,district_id,is_active)
        values (p_godown_id,p_id,coalesce(v_active,true)) returning to_jsonb(gd) into v_result;
      else
        update public.ei_debtor_godown_district gd set is_active=coalesce(v_active,gd.is_active),revision=gd.revision+1
        where godown_id=p_godown_id and district_id=p_id and revision=p_revision returning to_jsonb(gd) into v_result;
      end if;
    when 'area' then
      perform app_private.ei_debtor_validate_keys(p_data,
        case when p_revision=0 then array['district_id','area_name','is_active'] else array['area_name','is_active'] end);
      if p_revision=0 then
        v_parent := (p_data->>'district_id')::bigint;
      elsif v_active then
        select district_id into v_parent from public.ei_debtor_area where id=p_id;
      end if;
      if p_revision=0 or v_active then
        perform 1 from public.ei_debtor_state st join public.ei_debtor_district d on d.state_id=st.id
          where d.id=v_parent and st.is_active for share of st;
        if not found then raise exception 'Active State required' using errcode='23514'; end if;
        perform 1 from public.ei_debtor_district where id=v_parent and is_active for share;
        if not found then raise exception 'Active district required' using errcode='23514'; end if;
      end if;
      if p_revision=0 then
        insert into public.ei_debtor_area as a(district_id,area_name,is_active)
        values(v_parent,btrim(p_data->>'area_name'),coalesce(v_active,true)) returning to_jsonb(a) into v_result;
      else
        update public.ei_debtor_area a
        set area_name=case when p_data?'area_name' then btrim(p_data->>'area_name') else a.area_name end,
            is_active=coalesce(v_active,a.is_active),revision=a.revision+1
        where id=p_id and revision=p_revision returning to_jsonb(a) into v_result;
      end if;
    when 'type' then
      perform app_private.ei_debtor_validate_keys(p_data,
        case when p_revision=0 then array['code','name','definition','is_active'] else array['name','definition','is_active'] end);
      if p_revision=0 then
        insert into public.ei_debtor_type as t(code,name,definition,is_active)
        values(upper(btrim(p_data->>'code')),btrim(p_data->>'name'),btrim(p_data->>'definition'),coalesce(v_active,true))
        returning to_jsonb(t) into v_result;
      else
        update public.ei_debtor_type t
        set name=case when p_data?'name' then btrim(p_data->>'name') else t.name end,
            definition=case when p_data?'definition' then btrim(p_data->>'definition') else t.definition end,
            is_active=coalesce(v_active,t.is_active),revision=t.revision+1
        where id=p_id and revision=p_revision returning to_jsonb(t) into v_result;
      end if;
    else
      raise exception 'Unknown master kind' using errcode='22023';
  end case;
  if v_result is null then raise exception 'Stale master revision' using errcode='40001'; end if;
  return v_result;
end;
$$;
create or replace function app_private.ei_debtor_audit_page(
  p_entity text,p_id bigint,p_limit integer,p_offset integer
) returns jsonb language plpgsql stable security definer set search_path = pg_catalog, public as $$
declare
  v_result jsonb;
begin
  if p_entity in ('ei_debtor_type_terms','ei_debtor_terms_override') then
    perform app_private.ei_debtor_require('role:ei-debtor-commercial','view');
  elsif p_entity in ('ei_debtor','ei_debtor_alias','ei_debtor_classification','ei_debtor_kyc',
                     'ei_debtor_state','ei_debtor_district','ei_debtor_godown_district','ei_debtor_area','ei_debtor_type') then
    perform app_private.ei_debtor_require('role:ei-debtor-kyc','view');
  else
    raise exception 'Unknown audit entity' using errcode='22023';
  end if;
  perform app_private.ei_debtor_page_check(p_limit,p_offset,200);
  with page as (
    select * from public.ei_debtor_audit a where a.entity_name=p_entity and (p_id is null or a.entity_id=p_id)
    order by a.id desc limit p_limit offset p_offset
  )
  select jsonb_build_object('total_rows',(select count(*) from public.ei_debtor_audit a
    where a.entity_name=p_entity and (p_id is null or a.entity_id=p_id)),
    'rows',coalesce(jsonb_agg(to_jsonb(page) order by id desc),'[]')) into v_result from page;
  return v_result;
end;
$$;
create or replace function public.ei_debtor_lookups()
returns jsonb language plpgsql stable set search_path = pg_catalog, public as $$
begin
  perform app_private.ei_debtor_require(null,'view');
  return jsonb_build_object(
    'regions',(select coalesce(jsonb_agg(to_jsonb(r) order by code),'[]') from public.regions r),
    'godowns',(select coalesce(jsonb_agg(to_jsonb(g) order by code),'[]') from public.godowns g),
    'states',(select coalesce(jsonb_agg(to_jsonb(st) order by state_name,id),'[]') from public.ei_debtor_state st),
    'districts',(select coalesce(jsonb_agg(to_jsonb(d) order by state_name,district_name,id),'[]') from public.ei_debtor_district d),
    'coverage',(select coalesce(jsonb_agg(to_jsonb(c) order by godown_id,district_id),'[]') from public.ei_debtor_godown_district c),
    'areas',(select coalesce(jsonb_agg(to_jsonb(a) order by area_name,id),'[]') from public.ei_debtor_area a),
    'types',(select coalesce(jsonb_agg(to_jsonb(t) order by name,id),'[]') from public.ei_debtor_type t));
end;
$$;

create or replace view public.v_mis_finance_outstanding_detail
with (security_invoker=true,security_barrier=true) as
with latest_snapshot as (
  select max(as_of_date) as report_date from public.tally_group_outstanding_snapshot
)
select t.as_of_date as report_date,t.group_name,
  case t.group_name when 'Sundry Creditors' then 'Payables — Sundry Creditors'
                    when 'Sundry Debtors' then 'Receivables — Sundry Debtors' else t.group_name end as mis_group_name,
  t.bill_date_text,t.bill_ref,t.vendor_name as party_name,
  coalesce(t.opening_amount_value,0::numeric) as opening_amount_tally_value,
  coalesce(t.outstanding_amount_value,0::numeric) as outstanding_amount_tally_value,
  abs(coalesce(t.opening_amount_value,0::numeric)) as opening_amount_abs_line_value,
  abs(coalesce(t.outstanding_amount_value,0::numeric)) as outstanding_amount_abs_line_value,
  t.source_key,t.inserted_at,
  a.debtor_id,c.region_id,c.godown_id,c.district_id,c.area_id,c.type_id,
  case when t.group_name<>'Sundry Debtors' then null
       when a.debtor_id is null then 'UNMAPPED'
       else app_private.ei_debtor_effective_status(k.lifecycle_status,c.is_valid) end as kyc_status,
  t.id as bill_id,c.state_id,c.state_name
from public.tally_group_outstanding_snapshot t
join latest_snapshot l on l.report_date=t.as_of_date
left join public.ei_debtor_alias a
  on t.group_name='Sundry Debtors' and a.is_active and a.party_key=lower(btrim(t.vendor_name))
left join app_private.ei_debtor_classification_effective c on c.debtor_id=a.debtor_id
left join public.ei_debtor_kyc k on k.debtor_id=a.debtor_id
where t.group_name in ('Sundry Creditors','Sundry Debtors') and (select public.ei_can_read_executive());

create or replace view public.v_mis_finance_outstanding_party_summary
with (security_invoker=true,security_barrier=true) as
select report_date,group_name,mis_group_name,party_name,count(*) as bill_count,
  sum(outstanding_amount_tally_value) as signed_outstanding_tally_value,
  abs(sum(outstanding_amount_tally_value)) as outstanding_amount_mis_value,
  sum(outstanding_amount_abs_line_value) as absolute_bill_line_total,
  min(bill_date_text) as earliest_bill_date_text,max(bill_date_text) as latest_bill_date_text,
  debtor_id,region_id,godown_id,district_id,area_id,type_id,kyc_status,state_id,state_name
from public.v_mis_finance_outstanding_detail
where (select public.ei_can_read_executive())
group by report_date,group_name,mis_group_name,party_name,debtor_id,region_id,godown_id,district_id,area_id,type_id,kyc_status,state_id,state_name;

create function app_private.ei_debtor_filter(
  p_status text,p_region integer,p_godown integer,p_district bigint,p_area bigint,p_type bigint,
  p_region_id integer,p_godown_id integer,p_district_id bigint,p_area_id bigint,p_type_id bigint,p_partition text,p_state bigint,p_state_id bigint
) returns boolean language sql immutable set search_path = pg_catalog as $$
  select case
    when p_partition='unclassified' then p_status is not null and p_status<>'ACTIVE'
      and p_region_id is null and p_godown_id is null and p_district_id is null and p_area_id is null and p_type_id is null and p_state_id is null
    when p_partition='all' and p_region_id is null and p_godown_id is null and p_district_id is null
      and p_area_id is null and p_type_id is null and p_state_id is null then true
    when p_partition in ('classified','all') then p_status='ACTIVE'
      and (p_region_id is null or p_region=p_region_id)
      and (p_godown_id is null or p_godown=p_godown_id)
      and (p_district_id is null or p_district=p_district_id)
      and (p_area_id is null or p_area=p_area_id)
      and (p_type_id is null or p_type=p_type_id)
      and (p_state_id is null or p_state=p_state_id)
    else false end;
$$;

create function app_private.ei_debtor_partition_check(
  p_partition text,p_region_id integer,p_godown_id integer,p_district_id bigint,p_area_id bigint,p_type_id bigint,p_state_id bigint
) returns void language plpgsql immutable set search_path = pg_catalog as $$
begin
  if p_partition is null or p_partition not in ('all','classified','unclassified')
    or (p_partition='unclassified' and coalesce(p_region_id,p_godown_id,p_district_id,p_area_id,p_type_id,p_state_id) is not null) then
    raise exception 'Invalid classification partition or conflicting selectors' using errcode='22023';
  end if;
end;
$$;

drop function public.ei_debtor_register_page(text,integer,integer);
create function public.ei_debtor_register_page(
  p_search text default '',p_limit integer default 50,p_offset integer default 0,p_sort text default 'name_asc',
  p_region_id integer default null,p_godown_id integer default null,p_district_id bigint default null,
  p_area_id bigint default null,p_type_id bigint default null,p_partition text default 'all',p_state_id bigint default null
) returns jsonb language plpgsql stable set search_path = pg_catalog, public as $$
declare
  v_result jsonb;
begin
  perform app_private.ei_debtor_require('role:ei-debtor-kyc','view');
  if p_sort is null or p_sort not in ('name_asc','name_desc','balance_asc','balance_desc') then raise exception 'Invalid sort' using errcode='22023'; end if;
  perform app_private.ei_debtor_page_check(p_limit,p_offset,200);
  perform app_private.ei_debtor_partition_check(p_partition,p_region_id,p_godown_id,p_district_id,p_area_id,p_type_id,p_state_id);
  with outstanding as materialized (
    select coalesce(d.debtor_id,matched.debtor_id) as debtor_id,
      lower(btrim(d.party_name)) as party_key,d.party_name,d.report_date,d.bill_count,
      d.signed_outstanding_tally_value,d.kyc_status
    from public.v_mis_finance_outstanding_party_summary d
    left join public.ei_debtor_alias matched on matched.party_key=lower(btrim(d.party_name))
    where d.group_name='Sundry Debtors'
  ), registered as (
    select a.debtor_id,max(o.report_date) as report_date,sum(o.bill_count)::bigint as bill_count,
      coalesce(sum(o.signed_outstanding_tally_value),0) as signed_amount
    from public.ei_debtor_alias a join outstanding o on o.party_key=a.party_key and a.is_active
    group by a.debtor_id
  ), candidates as (
    select e.id as debtor_id,e.ledger_name,lower(btrim(e.ledger_name)) as party_key,
      r.report_date,coalesce(r.bill_count,0) as bill_count,coalesce(r.signed_amount,0) as signed_amount,
      app_private.ei_debtor_effective_status(k.lifecycle_status,c.is_valid) as kyc_status,
      c.region_id,c.godown_id,c.district_id,c.area_id,c.type_id,c.state_id,c.state_name
    from public.ei_debtor e
    left join registered r on r.debtor_id=e.id
    left join app_private.ei_debtor_classification_effective c on c.debtor_id=e.id
    left join public.ei_debtor_kyc k on k.debtor_id=e.id
    union all
    select null,min(o.party_name),o.party_key,max(o.report_date),sum(o.bill_count)::bigint,
      coalesce(sum(o.signed_outstanding_tally_value),0),'UNMAPPED',null,null,null,null,null,null,null
    from outstanding o where o.debtor_id is null and nullif(o.party_key,'') is not null group by o.party_key
  ), scoped as materialized (
    select * from candidates e where (e.ledger_name ilike '%'||coalesce(btrim(p_search),'')||'%'
      or exists (select 1 from public.ei_debtor_alias a where a.debtor_id=e.debtor_id
                 and a.source_name ilike '%'||coalesce(btrim(p_search),'')||'%'))
      and app_private.ei_debtor_filter(e.kyc_status,e.region_id,e.godown_id,e.district_id,e.area_id,e.type_id,
        p_region_id,p_godown_id,p_district_id,p_area_id,p_type_id,p_partition,e.state_id,p_state_id)
  ), ordered as (
    select scoped.*,row_number() over (order by
      case when p_sort='name_desc' then party_key end desc,
      case when p_sort='balance_asc' then abs(signed_amount) end,
      case when p_sort='balance_desc' then abs(signed_amount) end desc,
      party_key,debtor_id) as sort_position
    from scoped
  ), page as (
    select * from ordered order by sort_position limit p_limit offset p_offset
  )
  select jsonb_build_object('total_rows',(select count(*) from scoped),
    'rows',coalesce(jsonb_agg(to_jsonb(page)-'sort_position' order by sort_position),'[]')) into v_result from page;
  return v_result;
end;
$$;
revoke all on function public.ei_debtor_register_page(text,integer,integer,text,integer,integer,bigint,bigint,bigint,text,bigint) from public,anon,authenticated,service_role;
grant execute on function public.ei_debtor_register_page(text,integer,integer,text,integer,integer,bigint,bigint,bigint,text,bigint) to authenticated;
drop function public.get_mis_finance_party_page(text,text,integer,integer,integer,integer,bigint,bigint,bigint,text);
create function public.get_mis_finance_party_page(
  p_group_filter text default 'payables',p_search text default '',p_limit integer default 25,p_offset integer default 0,
  p_region_id integer default null,p_godown_id integer default null,p_district_id bigint default null,
  p_area_id bigint default null,p_type_id bigint default null,p_partition text default 'all',p_sort text default 'default',p_state_id bigint default null
) returns table(report_date date,mis_group_name text,party_name text,bill_count bigint,
  signed_outstanding_tally_value numeric,outstanding_amount_mis_value numeric,absolute_bill_line_total numeric,total_rows bigint,
  debtor_id bigint,region_id integer,godown_id integer,district_id bigint,area_id bigint,type_id bigint,kyc_status text,state_id bigint,state_name text)
language plpgsql stable set search_path = pg_catalog, public as $$
begin
  if p_sort is null or p_sort not in ('default','name_asc','name_desc','balance_asc','balance_desc') then raise exception 'Invalid sort' using errcode='22023'; end if;
  perform app_private.ei_debtor_partition_check(p_partition,p_region_id,p_godown_id,p_district_id,p_area_id,p_type_id,p_state_id);
  return query
    select s.report_date,s.mis_group_name,s.party_name,s.bill_count,s.signed_outstanding_tally_value,
      s.outstanding_amount_mis_value,s.absolute_bill_line_total,count(*) over (),
      s.debtor_id,s.region_id,s.godown_id,s.district_id,s.area_id,s.type_id,s.kyc_status,s.state_id,s.state_name
    from public.v_mis_finance_outstanding_party_summary s
    where (select public.ei_can_read_executive())
      and (p_group_filter='all' or (p_group_filter='payables' and s.group_name='Sundry Creditors')
           or (p_group_filter='receivables' and s.group_name='Sundry Debtors'))
      and (coalesce(trim(p_search),'')='' or s.party_name ilike '%'||trim(p_search)||'%'
           or s.mis_group_name ilike '%'||trim(p_search)||'%')
      and app_private.ei_debtor_filter(s.kyc_status,s.region_id,s.godown_id,s.district_id,s.area_id,s.type_id,
        p_region_id,p_godown_id,p_district_id,p_area_id,p_type_id,p_partition,s.state_id,p_state_id)
    order by
      case when p_sort in ('default','balance_desc') then s.outstanding_amount_mis_value end desc,
      case when p_sort='balance_asc' then s.outstanding_amount_mis_value end,
      case when p_sort='name_desc' then lower(btrim(s.party_name)) end desc,
      case when p_sort in ('name_asc','balance_asc','balance_desc') then lower(btrim(s.party_name)) end,
      s.party_name,s.mis_group_name
    limit greatest(1,least(coalesce(p_limit,25),100)) offset greatest(0,coalesce(p_offset,0));
end;
$$;

revoke all on function public.get_mis_finance_party_page(text,text,integer,integer,integer,integer,bigint,bigint,bigint,text,text,bigint) from public,anon,authenticated,service_role;
grant execute on function public.get_mis_finance_party_page(text,text,integer,integer,integer,integer,bigint,bigint,bigint,text,text,bigint) to authenticated,service_role;

create function app_private.ei_debtor_ageing_bills(
  p_as_of date,p_bounds integer[],p_age_min integer,p_age_max integer,
  p_group text,p_search text,p_party text,p_region_id integer,p_godown_id integer,
  p_district_id bigint,p_area_id bigint,p_type_id bigint,p_partition text,p_state_id bigint
) returns table(bill public.v_mis_finance_outstanding_detail,age integer,bucket_no integer,
  company_polarity integer,party_polarity integer,selected boolean)
language sql stable set search_path = pg_catalog, public as $$
  with raw as materialized (
    select d as bill,
      case when nullif(btrim(d.bill_ref),'') is not null and btrim(d.bill_ref) !~* '^on[ -]?account$'
           then regexp_match(lower(btrim(d.bill_date_text)), '^([0-9]{1,2})-([a-z]{3})-([0-9]{2}|[0-9]{4})$') end as m
    from public.v_mis_finance_outstanding_detail d
  ), parts as (
    select bill,case when length(m[3])=2 then 2000+m[3]::int else m[3]::int end as yr,
      array_position(array['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'],m[2]) as mo,
      m[1]::int as dy
    from raw
  ), dates as (
    select bill,mo,case when yr between 1 and 9999 and mo between 1 and 12 and dy between 1 and 31
      then make_date(yr,mo,1)+dy-1 end as candidate from parts
  ), aged as materialized (
    select bill,case when extract(month from candidate)=mo then p_as_of-candidate end as age from dates
  ), scoped as (
    select bill,age,app_private.ei_debtor_filter((bill).kyc_status,(bill).region_id,(bill).godown_id,
      (bill).district_id,(bill).area_id,(bill).type_id,p_region_id,p_godown_id,p_district_id,p_area_id,p_type_id,p_partition,(bill).state_id,p_state_id)
      and (p_group='all' or (p_group='payables' and (bill).group_name='Sundry Creditors')
           or (p_group='receivables' and (bill).group_name='Sundry Debtors'))
      and (coalesce(btrim(p_search),'')='' or (bill).party_name ilike '%'||btrim(p_search)||'%'
           or (bill).mis_group_name ilike '%'||btrim(p_search)||'%')
      and (p_party is null or (bill).party_name=p_party) as selected
    from aged where age is null or ((p_age_min is null or age>=p_age_min) and (p_age_max is null or age<=p_age_max))
  )
  select bill,age,
    case when age is not null then (select count(*)::int from unnest(p_bounds) b where age>b) end,
    case when sum((bill).outstanding_amount_tally_value) over (partition by (bill).group_name)<0 then -1 else 1 end,
    case when sum((bill).outstanding_amount_tally_value) filter(where selected)
      over (partition by (bill).group_name,(bill).party_name)<0 then -1 else 1 end,
    selected
  from scoped;
$$;

-- One aggregation for company groups, selected receivables, and party rows.
create function app_private.ei_debtor_ageing_totals(
  p_as_of date,p_bounds integer[],p_age_min integer,p_age_max integer,p_by_party boolean,
  p_group text,p_search text,p_region_id integer,p_godown_id integer,p_district_id bigint,
  p_area_id bigint,p_type_id bigint,p_partition text,p_state_id bigint
) returns table(scope text,gn text,pn text,bc bigint,pc bigint,signed_total numeric,total numeric,oldest integer,
  avg_age numeric,undated numeric,uc bigint,ba numeric[],bn integer[],debtor_id bigint,
  region_id integer,godown_id integer,district_id bigint,area_id bigint,type_id bigint,kyc_status text,state_id bigint,state_name text)
language sql stable set search_path = pg_catalog, public as $$
  with scoped as materialized (
    select (b.bill).party_name as pn,(b.bill).mis_group_name as gn,(b.bill).group_name as group_name,
      (b.bill).outstanding_amount_tally_value as amt,b.age,b.bucket_no,b.company_polarity,b.party_polarity,
      (b.bill).debtor_id,(b.bill).region_id,(b.bill).godown_id,(b.bill).district_id,
      (b.bill).area_id,(b.bill).type_id,(b.bill).kyc_status,(b.bill).state_id,(b.bill).state_name,
      b.selected
    from app_private.ei_debtor_ageing_bills(p_as_of,p_bounds,p_age_min,p_age_max,
      p_group,p_search,null,p_region_id,p_godown_id,p_district_id,p_area_id,p_type_id,p_partition,p_state_id) b
  ), groupings as (
    select s.*, v.scope, case when p_by_party then s.pn end as party
    from scoped s
    cross join lateral (values
      ('company',not p_by_party),
      ('filtered',not p_by_party and s.group_name='Sundry Debtors' and s.selected and
        (p_partition<>'all' or coalesce(p_region_id,p_godown_id,p_district_id,p_area_id,p_type_id,p_state_id) is not null)),
      ('party',p_by_party and s.selected)
    ) v(scope,include) where v.include
  ), oriented as materialized (
    select *,amt*(case when p_by_party then party_polarity else company_polarity end) as amount
    from groupings
  ), totals as (
    select scope,gn,party,count(*) as bc,count(distinct pn) as pc,sum(amt) as signed_total,sum(amount) as total,
      max(age) as oldest,
      sum(age::numeric*amount) filter(where age is not null and amount>0)
        /nullif(sum(amount) filter(where age is not null and amount>0),0) as avg_age,
      coalesce(sum(amount) filter(where age is null),0) as undated,count(*) filter(where age is null) as uc,
      min(debtor_id) as debtor_id,min(region_id) as region_id,min(godown_id) as godown_id,
      min(district_id) as district_id,min(area_id) as area_id,min(type_id) as type_id,min(kyc_status) as kyc_status,min(state_id) as state_id,min(state_name) as state_name
    from oriented group by scope,gn,party
  ), buckets as (
    select scope,gn,party,bucket_no,sum(amount) as amt,count(*)::int as cnt
    from oriented where bucket_no is not null group by scope,gn,party,bucket_no
  ), bucket_maps as (
    select scope,gn,party,jsonb_object_agg(bucket_no,amt) as amounts,jsonb_object_agg(bucket_no,cnt) as counts
    from buckets group by scope,gn,party
  )
  select t.scope,t.gn,t.party,t.bc,t.pc,t.signed_total,t.total,t.oldest,t.avg_age,t.undated,t.uc,
    array(select coalesce((b.amounts->>i::text)::numeric,0) from generate_series(0,cardinality(p_bounds)) i order by i),
    array(select coalesce((b.counts->>i::text)::integer,0) from generate_series(0,cardinality(p_bounds)) i order by i),
    t.debtor_id,t.region_id,t.godown_id,t.district_id,t.area_id,t.type_id,t.kyc_status,t.state_id,t.state_name
  from totals t
  left join bucket_maps b on b.scope=t.scope and b.gn=t.gn and b.party is not distinct from t.party;
$$;

create function public.get_mis_finance_ageing_summary(
  p_as_of date default null,p_basis text default 'bill_date',p_bounds integer[] default array[30,60,90],
  p_age_min integer default null,p_age_max integer default null,
  p_region_id integer default null,p_godown_id integer default null,p_district_id bigint default null,
  p_area_id bigint default null,p_type_id bigint default null,p_partition text default 'all',p_state_id bigint default null
) returns jsonb language plpgsql stable set search_path = pg_catalog, public as $$
declare
  v_date date := app_private.ei_debtor_ageing_date(p_as_of,p_basis,p_bounds,p_age_min,p_age_max);
  v_result jsonb;
  v_has_filter boolean := p_partition<>'all' or coalesce(p_region_id,p_godown_id,p_district_id,p_area_id,p_type_id,p_state_id) is not null;
begin
  perform app_private.ei_debtor_partition_check(p_partition,p_region_id,p_godown_id,p_district_id,p_area_id,p_type_id,p_state_id);
  with result_rows as (
    select g.scope,g.group_key,jsonb_build_object(
      'group',g.group_key,'label',g.label,
      'bucket_amounts',coalesce(r.ba,array_fill(0::numeric,array[cardinality(p_bounds)+1])),
      'bucket_bill_counts',coalesce(r.bn,array_fill(0::integer,array[cardinality(p_bounds)+1])),
      'total_amount',coalesce(r.total,0),'bill_count',coalesce(r.bc,0),'party_count',coalesce(r.pc,0),
      'oldest_age_days',r.oldest,'weighted_avg_age_days',r.avg_age,'undated_amount',coalesce(r.undated,0),
      'undated_bill_count',coalesce(r.uc,0))
      || case when g.scope='filtered' then jsonb_build_object('signed_amount',coalesce(r.signed_total,0))
              else '{}'::jsonb end as item
    from (values ('company','payables','Payables — Sundry Creditors'),
                 ('company','receivables','Receivables — Sundry Debtors'),
                 ('filtered','receivables','Receivables — Sundry Debtors')) g(scope,group_key,label)
    left join app_private.ei_debtor_ageing_totals(v_date,p_bounds,p_age_min,p_age_max,false,
      'all','',p_region_id,p_godown_id,p_district_id,p_area_id,p_type_id,p_partition,p_state_id) r
      on r.scope=g.scope and r.gn=g.label
  )
  select jsonb_build_object('as_of',v_date,'basis',p_basis,'bounds',p_bounds,
    'groups',jsonb_agg(item order by group_key) filter(where scope='company'))
    || case when v_has_filter then jsonb_build_object('filtered_receivables',
       (select item from result_rows where scope='filtered')) else '{}'::jsonb end
  into v_result from result_rows;
  return v_result;
end;
$$;

create function public.get_mis_finance_ageing_party_page(
  p_group_filter text default 'payables',p_search text default '',p_as_of date default null,
  p_basis text default 'bill_date',p_bounds integer[] default array[30,60,90],
  p_age_min integer default null,p_age_max integer default null,p_limit integer default 25,p_offset integer default 0,
  p_region_id integer default null,p_godown_id integer default null,p_district_id bigint default null,
  p_area_id bigint default null,p_type_id bigint default null,p_partition text default 'all',p_state_id bigint default null
) returns table(party_name text,mis_group_name text,bill_count bigint,outstanding_amount_mis_value numeric,
  signed_outstanding_tally_value numeric,bucket_amounts numeric[],bucket_bill_counts integer[],oldest_age_days integer,
  weighted_avg_age_days numeric,undated_amount numeric,total_rows bigint,
  debtor_id bigint,region_id integer,godown_id integer,district_id bigint,area_id bigint,type_id bigint,kyc_status text,state_id bigint,state_name text)
language plpgsql stable set search_path = pg_catalog, public as $$
declare
  v_date date := app_private.ei_debtor_ageing_date(p_as_of,p_basis,p_bounds,p_age_min,p_age_max);
begin
  if p_group_filter is null or p_group_filter not in ('all','payables','receivables') then
    raise exception 'Invalid finance group' using errcode='22023';
  end if;
  perform app_private.ei_debtor_page_check(p_limit,p_offset,200);
  perform app_private.ei_debtor_partition_check(p_partition,p_region_id,p_godown_id,p_district_id,p_area_id,p_type_id,p_state_id);
  return query select r.pn,r.gn,r.bc,r.total,r.signed_total,r.ba,r.bn,r.oldest,r.avg_age,r.undated,count(*) over (),
    r.debtor_id,r.region_id,r.godown_id,r.district_id,r.area_id,r.type_id,r.kyc_status,r.state_id,r.state_name
  from app_private.ei_debtor_ageing_totals(v_date,p_bounds,p_age_min,p_age_max,true,
    p_group_filter,p_search,p_region_id,p_godown_id,p_district_id,p_area_id,p_type_id,p_partition,p_state_id) r
  order by r.total desc,r.pn,r.gn limit p_limit offset p_offset;
end;
$$;

-- Use the same bounded endpoint for bill drill-down and paged export.
create function public.get_mis_finance_bill_page(
  p_group_filter text default 'all',p_party text default null,p_as_of date default null,
  p_basis text default 'bill_date',p_bounds integer[] default array[30,60,90],
  p_age_min integer default null,p_age_max integer default null,p_limit integer default 100,p_offset integer default 0,
  p_region_id integer default null,p_godown_id integer default null,p_district_id bigint default null,
  p_area_id bigint default null,p_type_id bigint default null,p_partition text default 'all',p_state_id bigint default null
) returns jsonb language plpgsql stable set search_path = pg_catalog, public as $$
declare
  v_date date := app_private.ei_debtor_ageing_date(p_as_of,p_basis,p_bounds,p_age_min,p_age_max);
  v_result jsonb;
begin
  if p_group_filter is null or p_group_filter not in ('all','payables','receivables') then
    raise exception 'Invalid finance group' using errcode='22023';
  end if;
  perform app_private.ei_debtor_page_check(p_limit,p_offset,500);
  perform app_private.ei_debtor_partition_check(p_partition,p_region_id,p_godown_id,p_district_id,p_area_id,p_type_id,p_state_id);
  with scoped as materialized (
    select (b.bill).*,b.age as age_days,b.bucket_no,
      (b.bill).outstanding_amount_tally_value*b.company_polarity as company_amount,
      (b.bill).outstanding_amount_tally_value*b.party_polarity as party_amount
    from app_private.ei_debtor_ageing_bills(v_date,p_bounds,p_age_min,p_age_max,
      p_group_filter,'',p_party,p_region_id,p_godown_id,p_district_id,p_area_id,p_type_id,p_partition,p_state_id) b
    where b.selected
  ), page as (
    select * from scoped
    order by mis_group_name,party_name,age_days desc nulls last,bill_id limit p_limit offset p_offset
  )
  select jsonb_build_object('as_of',v_date,'total_rows',(select count(*) from scoped),
    'groups',(select coalesce(jsonb_agg(to_jsonb(g) order by group_name),'[]') from (
      select group_name,count(*) as bill_count,sum(outstanding_amount_tally_value) as signed_amount,
        sum(company_amount) as company_amount,sum(party_amount) as party_amount
      from scoped group by group_name) g),
    'rows',coalesce(jsonb_agg(to_jsonb(page) order by mis_group_name,party_name,age_days desc nulls last,bill_id),'[]'))
  into v_result from page;
  return v_result;
end;
$$;

revoke all on function public.get_mis_finance_ageing_summary(date,text,integer[],integer,integer,integer,integer,bigint,bigint,bigint,text,bigint) from public,anon,authenticated,service_role;
grant execute on function public.get_mis_finance_ageing_summary(date,text,integer[],integer,integer,integer,integer,bigint,bigint,bigint,text,bigint) to authenticated,service_role;
comment on function public.get_mis_finance_ageing_summary(date,text,integer[],integer,integer,integer,integer,bigint,bigint,bigint,text,bigint)
  is 'Age of latest outstanding snapshot. Filters add an additive receivable subtotal; groups retain company polarity and scope.';

revoke all on function public.get_mis_finance_ageing_party_page(text,text,date,text,integer[],integer,integer,integer,integer,integer,integer,bigint,bigint,bigint,text,bigint) from public,anon,authenticated,service_role;
grant execute on function public.get_mis_finance_ageing_party_page(text,text,date,text,integer[],integer,integer,integer,integer,integer,integer,bigint,bigint,bigint,text,bigint) to authenticated,service_role;
comment on function public.get_mis_finance_ageing_party_page(text,text,date,text,integer[],integer,integer,integer,integer,integer,integer,bigint,bigint,bigint,text,bigint)
  is 'Age of latest outstanding snapshot, with polarity normalized independently per selected party after age range. Undated bills are retained.';

revoke all on function public.get_mis_finance_bill_page(text,text,date,text,integer[],integer,integer,integer,integer,integer,integer,bigint,bigint,bigint,text,bigint) from public,anon,authenticated,service_role;
grant execute on function public.get_mis_finance_bill_page(text,text,date,text,integer[],integer,integer,integer,integer,integer,integer,bigint,bigint,bigint,text,bigint) to authenticated,service_role;
comment on function public.get_mis_finance_bill_page(text,text,date,text,integer[],integer,integer,integer,integer,integer,integer,bigint,bigint,bigint,text,bigint)
  is 'Canonical bill drill-down and export, ordered deterministically with exact full-selection totals.';

revoke all on function app_private.ei_debtor_ageing_totals(date,integer[],integer,integer,boolean,text,text,integer,integer,bigint,bigint,bigint,text,bigint) from public,anon,authenticated,service_role;
grant execute on function app_private.ei_debtor_ageing_totals(date,integer[],integer,integer,boolean,text,text,integer,integer,bigint,bigint,bigint,text,bigint) to authenticated,service_role;

revoke all on function app_private.ei_debtor_ageing_bills(date,integer[],integer,integer,text,text,text,integer,integer,bigint,bigint,bigint,text,bigint) from public,anon,authenticated,service_role;
grant execute on function app_private.ei_debtor_ageing_bills(date,integer[],integer,integer,text,text,text,integer,integer,bigint,bigint,bigint,text,bigint) to authenticated,service_role;

revoke all on function app_private.ei_debtor_partition_check(text,integer,integer,bigint,bigint,bigint,bigint) from public,anon,authenticated,service_role;
grant execute on function app_private.ei_debtor_partition_check(text,integer,integer,bigint,bigint,bigint,bigint) to authenticated,service_role;

revoke all on function app_private.ei_debtor_filter(text,integer,integer,bigint,bigint,bigint,integer,integer,bigint,bigint,bigint,text,bigint,bigint) from public,anon,authenticated,service_role;
grant execute on function app_private.ei_debtor_filter(text,integer,integer,bigint,bigint,bigint,integer,integer,bigint,bigint,bigint,text,bigint,bigint) to authenticated,service_role;

notify pgrst,'reload schema';
