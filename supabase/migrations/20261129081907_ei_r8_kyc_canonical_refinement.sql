-- Reconcile owner SQL Editor audit function and extend canonical KYC contract.
ALTER TABLE public.ei_debtor_kyc ADD COLUMN address_line_3 text;
CREATE OR REPLACE FUNCTION app_private.ei_debtor_save(p_id bigint, p_revision bigint, p_class jsonb, p_profile jsonb, p_action text, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
      'business_name','contact_person','phone','alternate_phone','email','address_line_1','address_line_2','address_line_3',
      'locality','postal_code','state_name','country_name','gstin','notes','verification_status']);
    if exists (select 1 from jsonb_each(p_profile) q where jsonb_typeof(q.value) not in ('string','null')) then
      raise exception 'Profile values must be strings or null' using errcode='22023';
    end if;
    k := jsonb_populate_record(k,(select coalesce(jsonb_object_agg(key,nullif(btrim(value),'')),'{}')
                                  from jsonb_each_text(p_profile)));
  end if;
  insert into public.ei_debtor_kyc(
    debtor_id,business_name,contact_person,phone,alternate_phone,email,address_line_1,address_line_2,address_line_3,
    locality,postal_code,state_name,country_name,gstin,notes,verification_status,lifecycle_status,revision,
    status_reason,activated_at,activated_by,inactivated_at,inactivated_by,updated_by)
  values(p_id,k.business_name,k.contact_person,k.phone,k.alternate_phone,k.email,k.address_line_1,k.address_line_2,k.address_line_3,
    k.locality,k.postal_code,k.state_name,k.country_name,k.gstin,k.notes,coalesce(k.verification_status,'UNVERIFIED'),
    v_next,p_revision+1,btrim(p_reason),
    case when p_action='ACTIVATE' then now() else k.activated_at end,
    case when p_action='ACTIVATE' then v_actor else k.activated_by end,
    case p_action when 'INACTIVATE' then now() when 'ACTIVATE' then null else k.inactivated_at end,
    case p_action when 'INACTIVATE' then v_actor when 'ACTIVATE' then null else k.inactivated_by end,v_actor)
  on conflict(debtor_id) do update set
    business_name=excluded.business_name,contact_person=excluded.contact_person,phone=excluded.phone,
    alternate_phone=excluded.alternate_phone,email=excluded.email,address_line_1=excluded.address_line_1,
    address_line_2=excluded.address_line_2,address_line_3=excluded.address_line_3,locality=excluded.locality,postal_code=excluded.postal_code,
    state_name=excluded.state_name,country_name=excluded.country_name,gstin=excluded.gstin,notes=excluded.notes,
    verification_status=excluded.verification_status,lifecycle_status=excluded.lifecycle_status,
    revision=excluded.revision,status_reason=excluded.status_reason,activated_at=excluded.activated_at,
    activated_by=excluded.activated_by,inactivated_at=excluded.inactivated_at,inactivated_by=excluded.inactivated_by,
    updated_by=v_actor,updated_at=now();
  return jsonb_build_object('debtor_id',p_id,'revision',p_revision+1,'status',v_next,
                            'classification_valid',coalesce(v_valid,false));
end;
$function$;
CREATE OR REPLACE FUNCTION public.ei_debtor_register_page(p_search text DEFAULT ''::text, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0, p_sort text DEFAULT 'name_asc'::text, p_region_id integer DEFAULT NULL::integer, p_godown_id integer DEFAULT NULL::integer, p_district_id bigint DEFAULT NULL::bigint, p_area_id bigint DEFAULT NULL::bigint, p_type_id bigint DEFAULT NULL::bigint, p_partition text DEFAULT 'all'::text, p_state_id bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
      c.region_id,c.godown_id,c.district_id,c.area_id,c.type_id,c.state_id,c.state_name,coalesce(nullif(btrim(k.business_name),''),e.ledger_name) as display_name
    from public.ei_debtor e
    left join registered r on r.debtor_id=e.id
    left join app_private.ei_debtor_classification_effective c on c.debtor_id=e.id
    left join public.ei_debtor_kyc k on k.debtor_id=e.id
    union all
    select null,min(o.party_name),o.party_key,max(o.report_date),sum(o.bill_count)::bigint,
      coalesce(sum(o.signed_outstanding_tally_value),0),'UNMAPPED',null,null,null,null,null,null,null,min(o.party_name)
    from outstanding o where o.debtor_id is null and nullif(o.party_key,'') is not null group by o.party_key
  ), scoped as materialized (
    select * from candidates e where (e.ledger_name ilike '%'||coalesce(btrim(p_search),'')||'%' or e.display_name ilike '%'||coalesce(btrim(p_search),'')||'%'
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
$function$;
CREATE OR REPLACE FUNCTION app_private.ei_debtor_audit_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
 v_old jsonb := case when tg_op<>'INSERT' then to_jsonb(old) end;
 v_new jsonb := case when tg_op<>'DELETE' then to_jsonb(new) end;
 v_row jsonb := coalesce(v_new,v_old);
 v_actor uuid := auth.uid();
 v_reason text := current_setting('ei.debtor_audit_reason',true);
BEGIN
 IF v_actor IS NULL AND session_user='postgres' AND current_setting('role',true)='none'
    AND TG_TABLE_SCHEMA='public'
    AND ((TG_OP='INSERT' AND TG_TABLE_NAME='ei_debtor_district' AND v_reason LIKE 'SYSTEM: owner-authorized LGD district seed; %')
      OR (TG_OP='INSERT' AND TG_TABLE_NAME='ei_debtor_godown_district' AND v_reason LIKE 'SYSTEM: owner-authorized godown district coverage; %')
      OR (TG_OP='INSERT' AND TG_TABLE_NAME='ei_debtor_area' AND v_reason LIKE 'SYSTEM: owner-authorized marketing area seed; %')
      OR (TG_OP='INSERT' AND TG_TABLE_NAME='ei_debtor_classification' AND v_reason LIKE 'SYSTEM: owner-authorized Tally ledger classification; %')
 OR (TG_OP='INSERT' AND TG_TABLE_NAME='ei_debtor_kyc' AND v_reason LIKE 'SYSTEM: owner-authorized Tally KYC profile; %')
 OR (TG_OP='UPDATE' AND TG_TABLE_NAME='ei_debtor_kyc' AND v_reason LIKE 'SYSTEM: owner-authorized Tally KYC canonical cleanup; %')
 OR (TG_OP IN ('INSERT','UPDATE') AND TG_TABLE_NAME='ei_debtor_classification' AND v_reason LIKE 'SYSTEM: owner-authorized Tally classification refinement; %')) THEN
   v_actor := '00000000-0000-0000-0000-000000000000'::uuid;
 END IF;
 INSERT INTO public.ei_debtor_audit(entity_name,entity_id,operation,actor_user_id,reason,old_record,new_record)
 VALUES(tg_table_name,coalesce(v_row->>'debtor_id',v_row->>'id',v_row->>'district_id')::bigint,tg_op,v_actor,v_reason,v_old,v_new);
 RETURN NULL;
END;
$function$;
