-- PREPARED: not registered or deployed. Requires fixture and production parity gates.
create table public.ei_debtor_state (
 id bigint generated always as identity primary key,
 region_id integer not null references public.regions(id),
 state_name text not null unique check (state_name=btrim(state_name) and state_name<>''),
 is_active boolean not null default true,
 revision bigint not null default 1 check(revision>0),
 unique(id,region_id,state_name),
 check ((region_id=1 and state_name='Kerala') or (region_id=2 and lower(state_name)<>'kerala'))
);
create unique index ei_debtor_state_normalized_name on public.ei_debtor_state(lower(state_name));
alter table public.ei_debtor_state enable row level security;
revoke all on public.ei_debtor_state from public,anon,authenticated,service_role;
grant select on public.ei_debtor_state to authenticated,service_role;
create policy ei_debtor_finance_read on public.ei_debtor_state for select to authenticated using ((select public.ei_can_read_executive()));
revoke all on sequence public.ei_debtor_state_id_seq from public,anon,authenticated,service_role;
insert into public.ei_debtor_state(region_id,state_name) values
(2,'Andhra Pradesh'),
(2,'Arunachal Pradesh'),
(2,'Assam'),
(2,'Bihar'),
(2,'Chhattisgarh'),
(2,'Goa'),
(2,'Gujarat'),
(2,'Haryana'),
(2,'Himachal Pradesh'),
(2,'Jharkhand'),
(2,'Karnataka'),
(1,'Kerala'),
(2,'Madhya Pradesh'),
(2,'Maharashtra'),
(2,'Manipur'),
(2,'Meghalaya'),
(2,'Mizoram'),
(2,'Nagaland'),
(2,'Odisha'),
(2,'Punjab'),
(2,'Rajasthan'),
(2,'Sikkim'),
(2,'Tamil Nadu'),
(2,'Telangana'),
(2,'Tripura'),
(2,'Uttar Pradesh'),
(2,'Uttarakhand'),
(2,'West Bengal'),
(2,'Andaman and Nicobar Islands'),
(2,'Chandigarh'),
(2,'Dadra and Nagar Haveli and Daman and Diu'),
(2,'Delhi'),
(2,'Jammu and Kashmir'),
(2,'Ladakh'),
(2,'Lakshadweep'),
(2,'Puducherry');
alter table public.ei_debtor_district add column state_id bigint;
update public.ei_debtor_district d set state_id=s.id from public.ei_debtor_state s where s.region_id=d.region_id and lower(s.state_name)=lower(btrim(d.state_name));
alter table public.ei_debtor_district alter column state_id set not null;
alter table public.ei_debtor_district add constraint ei_debtor_district_state_fk foreign key(state_id,region_id,state_name) references public.ei_debtor_state(id,region_id,state_name);
create index ei_debtor_district_state_idx on public.ei_debtor_district(state_id);
create trigger ei_debtor_audit after insert or update or delete on public.ei_debtor_state for each row execute function app_private.ei_debtor_audit_write();
create or replace view app_private.ei_debtor_classification_effective
with (security_invoker=true) as
select c.*,
  g.id is not null and d.id is not null and gd.godown_id is not null
    and a.id is not null and t.id is not null and st.id is not null as is_valid, d.state_id
from public.ei_debtor_classification c
left join public.godowns g on g.id=c.godown_id and g.region_id=c.region_id
left join public.ei_debtor_district d on d.id=c.district_id and d.region_id=c.region_id and d.is_active
left join public.ei_debtor_state st on st.id=d.state_id and st.is_active
left join public.ei_debtor_godown_district gd on gd.godown_id=g.id and gd.district_id=d.id and gd.is_active
left join public.ei_debtor_area a on a.id=c.area_id and a.district_id=d.id and a.is_active
left join public.ei_debtor_type t on t.id=c.type_id and t.is_active;
revoke all on app_private.ei_debtor_classification_effective from public,anon,authenticated,service_role;
grant select on app_private.ei_debtor_classification_effective to authenticated,service_role;
create or replace function app_private.ei_debtor_lock_hierarchy(c public.ei_debtor_classification)
returns void language plpgsql set search_path = pg_catalog, public as $$
begin
  if c.godown_id is not null then
    perform 1 from public.godowns where id=c.godown_id and region_id=c.region_id for share;
    if not found then raise exception 'Godown region mismatch' using errcode='23514'; end if;
  end if;
  if c.district_id is not null then
    perform 1 from public.ei_debtor_district where id=c.district_id and region_id=c.region_id and is_active for share;
    if not found then raise exception 'District is invalid or inactive' using errcode='23514'; end if;
    perform 1 from public.ei_debtor_state st join public.ei_debtor_district d on d.state_id=st.id where d.id=c.district_id and st.is_active for share of st;
    if not found then raise exception 'State inactive' using errcode='23514'; end if;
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
    if p_class?'state_id' and p_class->>'state_id' is not null and not exists (
      select 1 from public.ei_debtor_state st where st.id=(p_class->>'state_id')::bigint and st.is_active
        and st.region_id=(p_class->>'region_id')::int
        and ((p_class->>'district_id') is null or exists (select 1 from public.ei_debtor_district d where d.id=(p_class->>'district_id')::bigint and d.state_id=st.id))
    ) then raise exception 'State does not match region or district' using errcode='23514'; end if;
    c := jsonb_populate_record(null::public.ei_debtor_classification,p_class);
  end if;
  if p_action='ACTIVATE' then v_next := 'ACTIVE';
  elsif p_action='INACTIVATE' then v_next := 'INACTIVE'; end if;
  if p_class is not null or v_next='ACTIVE' then
    perform app_private.ei_debtor_lock_hierarchy(c);
  end if;
  if p_class is not null then
    insert into public.ei_debtor_classification(debtor_id,region_id,godown_id,district_id,area_id,type_id,reason,updated_by)
    values(p_id,c.region_id,c.godown_id,c.district_id,c.area_id,c.type_id,btrim(p_reason),v_actor)
    on conflict(debtor_id) do update
      set region_id=excluded.region_id,godown_id=excluded.godown_id,district_id=excluded.district_id,
          area_id=excluded.area_id,type_id=excluded.type_id,reason=excluded.reason,
          updated_by=v_actor,updated_at=now(),revision=ei_debtor_classification.revision+1;
  end if;
  select is_valid into v_valid from app_private.ei_debtor_classification_effective where debtor_id=p_id;
  if v_next='ACTIVE' and not coalesce(v_valid,false) then
    raise exception 'Complete valid region, godown, district, area and debtor type required' using errcode='23514';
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
      perform app_private.ei_debtor_validate_keys(p_data,case when p_revision=0 then array['region_id','state_name','is_active'] else array['is_active'] end);
      if p_revision=0 then
        insert into public.ei_debtor_state as st(region_id,state_name,is_active)
        values((p_data->>'region_id')::int,btrim(p_data->>'state_name'),coalesce(v_active,true)) returning to_jsonb(st) into v_result;
      else
        update public.ei_debtor_state st set is_active=coalesce(v_active,st.is_active),revision=st.revision+1
        where id=p_id and revision=p_revision returning to_jsonb(st) into v_result;
      end if;
    when 'district' then
      perform app_private.ei_debtor_validate_keys(p_data,
        case when p_revision=0 then array['region_id','state_id','state_name','district_name','is_active']
             else array['state_name','state_id','district_name','is_active'] end);
      if p_revision=0 then
        select * into v_state from public.ei_debtor_state st where st.region_id=(p_data->>'region_id')::int and st.is_active
          and (case when p_data->>'state_id' is not null then st.id=(p_data->>'state_id')::bigint else lower(st.state_name)=lower(btrim(p_data->>'state_name')) end) for share;
        if not found or (p_data->>'state_name' is not null and lower(v_state.state_name)<>lower(btrim(p_data->>'state_name'))) then raise exception 'Invalid state' using errcode='23514'; end if;
        insert into public.ei_debtor_district as d(region_id,state_id,state_name,district_name,is_active)
        values ((p_data->>'region_id')::int,v_state.id,v_state.state_name,
                btrim(p_data->>'district_name'),coalesce(v_active,true))
        returning to_jsonb(d) into v_result;
      else
        if exists(select 1 from public.ei_debtor_district d where d.id=p_id and ((p_data?'state_id' and (p_data->>'state_id')::bigint is distinct from d.state_id) or (p_data?'state_name' and lower(btrim(p_data->>'state_name')) is distinct from lower(d.state_name)))) then raise exception 'District state is immutable' using errcode='23514'; end if;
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
        perform 1 from public.godowns g join public.ei_debtor_district d on d.region_id=g.region_id
        where g.id=p_godown_id and d.id=p_id and d.is_active for share of g,d;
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
        perform 1 from public.ei_debtor_district where id=v_parent and is_active for share;
        if not found then raise exception 'Active district required' using errcode='23514'; end if;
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

drop function public.ei_debtor_register_page(text,integer,integer);
create function public.ei_debtor_register_page(
  p_search text default '',p_limit integer default 50,p_offset integer default 0,p_sort text default 'name_asc'
) returns jsonb language plpgsql stable set search_path = pg_catalog, public as $$
declare
  v_result jsonb;
begin
  perform app_private.ei_debtor_require('role:ei-debtor-kyc','view');
  if p_sort is null or p_sort not in ('name_asc','name_desc','balance_asc','balance_desc') then raise exception 'Invalid sort' using errcode='22023'; end if;
  perform app_private.ei_debtor_page_check(p_limit,p_offset,200);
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
      app_private.ei_debtor_effective_status(k.lifecycle_status,c.is_valid) as kyc_status
    from public.ei_debtor e
    left join registered r on r.debtor_id=e.id
    left join app_private.ei_debtor_classification_effective c on c.debtor_id=e.id
    left join public.ei_debtor_kyc k on k.debtor_id=e.id
    union all
    select null,min(o.party_name),o.party_key,max(o.report_date),sum(o.bill_count)::bigint,
      coalesce(sum(o.signed_outstanding_tally_value),0),'UNMAPPED'
    from outstanding o where o.debtor_id is null and nullif(o.party_key,'') is not null group by o.party_key
  ), scoped as materialized (
    select * from candidates e where e.ledger_name ilike '%'||coalesce(btrim(p_search),'')||'%'
      or exists (select 1 from public.ei_debtor_alias a where a.debtor_id=e.debtor_id
                 and a.source_name ilike '%'||coalesce(btrim(p_search),'')||'%')
  ), page as (
    select * from scoped order by case when p_sort='name_desc' then party_key end desc,case when p_sort='balance_asc' then abs(signed_amount) end asc,case when p_sort='balance_desc' then abs(signed_amount) end desc,party_key,debtor_id limit p_limit offset p_offset
  )
  select jsonb_build_object('total_rows',(select count(*) from scoped),
    'rows',coalesce(jsonb_agg(to_jsonb(page) order by case when p_sort='name_desc' then party_key end desc,case when p_sort='balance_asc' then abs(signed_amount) end asc,case when p_sort='balance_desc' then abs(signed_amount) end desc,party_key,debtor_id),'[]')) into v_result from page;
  return v_result;
end;
$$;
revoke all on function public.ei_debtor_register_page(text,integer,integer,text) from public,anon,authenticated,service_role;
grant execute on function public.ei_debtor_register_page(text,integer,integer,text) to authenticated;
drop function public.get_mis_finance_party_page(text,text,integer,integer,integer,integer,bigint,bigint,bigint,text);
create function public.get_mis_finance_party_page(
  p_group_filter text default 'payables',p_search text default '',p_limit integer default 25,p_offset integer default 0,
  p_region_id integer default null,p_godown_id integer default null,p_district_id bigint default null,
  p_area_id bigint default null,p_type_id bigint default null,p_partition text default 'all',p_sort text default 'default'
) returns table(report_date date,mis_group_name text,party_name text,bill_count bigint,
  signed_outstanding_tally_value numeric,outstanding_amount_mis_value numeric,absolute_bill_line_total numeric,total_rows bigint,
  debtor_id bigint,region_id integer,godown_id integer,district_id bigint,area_id bigint,type_id bigint,kyc_status text)
language plpgsql stable set search_path = pg_catalog, public as $$
begin
  if p_sort is null or p_sort not in ('default','name_asc','name_desc','balance_asc','balance_desc') then raise exception 'Invalid sort' using errcode='22023'; end if;
  perform app_private.ei_debtor_partition_check(p_partition,p_region_id,p_godown_id,p_district_id,p_area_id,p_type_id);
  return query
    select s.report_date,s.mis_group_name,s.party_name,s.bill_count,s.signed_outstanding_tally_value,
      s.outstanding_amount_mis_value,s.absolute_bill_line_total,count(*) over (),
      s.debtor_id,s.region_id,s.godown_id,s.district_id,s.area_id,s.type_id,s.kyc_status
    from public.v_mis_finance_outstanding_party_summary s
    where (select public.ei_can_read_executive())
      and (p_group_filter='all' or (p_group_filter='payables' and s.group_name='Sundry Creditors')
           or (p_group_filter='receivables' and s.group_name='Sundry Debtors'))
      and (coalesce(trim(p_search),'')='' or s.party_name ilike '%'||trim(p_search)||'%'
           or s.mis_group_name ilike '%'||trim(p_search)||'%')
      and app_private.ei_debtor_filter(s.kyc_status,s.region_id,s.godown_id,s.district_id,s.area_id,s.type_id,
        p_region_id,p_godown_id,p_district_id,p_area_id,p_type_id,p_partition)
    order by case when p_sort in ('default','balance_desc') then s.outstanding_amount_mis_value end desc,case when p_sort='balance_asc' then s.outstanding_amount_mis_value end asc,case when p_sort='name_desc' then lower(btrim(s.party_name)) end desc,case when p_sort='name_asc' then lower(btrim(s.party_name)) end asc,s.party_name,s.mis_group_name
    limit greatest(1,least(coalesce(p_limit,25),100)) offset greatest(0,coalesce(p_offset,0));
end;
$$;

revoke all on function public.get_mis_finance_party_page(text,text,integer,integer,integer,integer,bigint,bigint,bigint,text,text) from public,anon,authenticated,service_role;
grant execute on function public.get_mis_finance_party_page(text,text,integer,integer,integer,integer,bigint,bigint,bigint,text,text) to authenticated,service_role;

-- Remaining: propagate state selector through canonical Finance and ageing chain, verify all functions and old call parity.
notify pgrst,'reload schema';
