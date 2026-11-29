-- Canonical two-address-line contract and permanent structured-field validation.
DO $guard$
BEGIN
 IF EXISTS(SELECT 1 FROM public.ei_debtor_kyc WHERE address_line_3 IS NOT NULL) THEN
   RAISE EXCEPTION 'Third address line still contains data; reconcile before removal';
 END IF;
END;
$guard$;
CREATE OR REPLACE FUNCTION app_private.ei_debtor_gstin_valid(p_value text)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE STRICT SET search_path=pg_catalog AS $gst$
DECLARE
  v_chars constant text:='0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  v_i int; v_factor int:=2; v_digit int; v_sum int:=0;
BEGIN
  IF p_value !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' THEN RETURN false; END IF;
  FOR v_i IN REVERSE 14..1 LOOP
    v_digit:=(strpos(v_chars,substr(p_value,v_i,1))-1)*v_factor;
    v_sum:=v_sum+v_digit/36+mod(v_digit,36);
    v_factor:=3-v_factor;
  END LOOP;
  RETURN substr(v_chars,mod(36-mod(v_sum,36),36)+1,1)=right(p_value,1);
END;
$gst$;
CREATE OR REPLACE FUNCTION app_private.ei_debtor_email_valid(p_value text)
RETURNS boolean LANGUAGE sql IMMUTABLE STRICT SET search_path=pg_catalog AS $email$
SELECT length(p_value)<=254 AND length(split_part(p_value,'@',1))<=64
 AND p_value ~ '^[A-Za-z0-9.!#$%&''*+/=?^_`{|}~-]+@[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)+$'
 AND split_part(p_value,'@',1) !~ '(^\.|\.$|\.\.)'
 AND split_part(p_value,'@',2)=lower(split_part(p_value,'@',2));
$email$;
CREATE OR REPLACE FUNCTION app_private.ei_debtor_normalize_profile(p_profile jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path=pg_catalog,public AS $norm$
DECLARE
  r record; v text; v_result jsonb:='{}'::jsonb; v_state text;
BEGIN
  FOR r IN SELECT key,value FROM jsonb_each_text(p_profile) LOOP
    v:=nullif(btrim(r.value),'');
    IF r.key IN ('phone','alternate_phone','email','postal_code','gstin','state_name','country_name','locality','contact_person')
       AND upper(v) IN ('NIL','NA','N/A','NULL','NONE','-') THEN v:=NULL; END IF;
    IF v IS NOT NULL THEN
      CASE r.key
        WHEN 'postal_code' THEN
          v:=regexp_replace(v,'[[:space:]-]','','g');
          IF v !~ '^[1-9][0-9]{5}$' THEN RAISE EXCEPTION 'Postal code must contain six digits without spaces' USING ERRCODE='22023'; END IF;
        WHEN 'phone','alternate_phone' THEN
          v:=regexp_replace(v,'[[:space:]().-]','','g');
          IF v !~ '^\+?[0-9]{7,15}$' OR v ~ '^([0-9])\1+$' THEN
            RAISE EXCEPTION '% must contain a valid-length phone number, optionally prefixed by +', r.key USING ERRCODE='22023';
          END IF;
        WHEN 'email' THEN
          v:=split_part(v,'@',1)||'@'||lower(substr(v,strpos(v,'@')+1));
          IF NOT app_private.ei_debtor_email_valid(v) THEN RAISE EXCEPTION 'Email address has invalid format' USING ERRCODE='22023'; END IF;
        WHEN 'gstin' THEN
          v:=upper(regexp_replace(v,'[[:space:]]','','g'));
          IF NOT app_private.ei_debtor_gstin_valid(v) THEN RAISE EXCEPTION 'GSTIN has invalid format or checksum' USING ERRCODE='22023'; END IF;
        WHEN 'state_name' THEN
          SELECT s.state_name INTO v_state FROM public.ei_debtor_state s WHERE lower(btrim(s.state_name))=lower(v) AND s.is_active;
          IF FOUND THEN v:=v_state; END IF;
        WHEN 'country_name' THEN
          IF lower(v)='india' THEN v:='India'; END IF;
        ELSE NULL;
      END CASE;
    END IF;
    v_result:=v_result||jsonb_build_object(r.key,v);
  END LOOP;
  RETURN v_result;
END;
$norm$;
REVOKE ALL ON FUNCTION app_private.ei_debtor_gstin_valid(text),app_private.ei_debtor_email_valid(text),app_private.ei_debtor_normalize_profile(jsonb) FROM PUBLIC,anon,authenticated,service_role;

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
      'business_name','contact_person','phone','alternate_phone','email','address_line_1','address_line_2',
      'locality','postal_code','state_name','country_name','gstin','notes','verification_status']);
    if exists (select 1 from jsonb_each(p_profile) q where jsonb_typeof(q.value) not in ('string','null')) then
      raise exception 'Profile values must be strings or null' using errcode='22023';
    end if;
    k := jsonb_populate_record(k,app_private.ei_debtor_normalize_profile(p_profile));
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
$function$;
ALTER TABLE public.ei_debtor_kyc DROP COLUMN address_line_3;
ALTER TABLE public.ei_debtor_kyc
 ADD CONSTRAINT ei_debtor_kyc_postal_format CHECK(postal_code IS NULL OR postal_code ~ '^[1-9][0-9]{5}$'),
 ADD CONSTRAINT ei_debtor_kyc_phone_format CHECK(phone IS NULL OR (phone ~ '^\+?[0-9]{7,15}$' AND phone !~ '^([0-9])\1+$')),
 ADD CONSTRAINT ei_debtor_kyc_alternate_phone_format CHECK(alternate_phone IS NULL OR (alternate_phone ~ '^\+?[0-9]{7,15}$' AND alternate_phone !~ '^([0-9])\1+$')),
 ADD CONSTRAINT ei_debtor_kyc_email_format CHECK(email IS NULL OR app_private.ei_debtor_email_valid(email)),
 ADD CONSTRAINT ei_debtor_kyc_gstin_format CHECK(gstin IS NULL OR app_private.ei_debtor_gstin_valid(gstin));
NOTIFY pgrst,'reload schema';
