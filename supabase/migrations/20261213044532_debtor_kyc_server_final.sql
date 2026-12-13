-- Independent canonical identities and protected profile amendments.
ALTER TABLE public.ei_debtor
  ALTER COLUMN ledger_name DROP NOT NULL,
  ADD COLUMN canonical_name text,
  ADD COLUMN identity_source text NOT NULL DEFAULT 'TALLY',
  ADD CONSTRAINT ei_debtor_identity_source_check CHECK (
    (identity_source = 'TALLY' AND ledger_name IS NOT NULL AND canonical_name IS NULL)
    OR (identity_source = 'APPLICATION' AND ledger_name IS NULL AND nullif(btrim(canonical_name),'') IS NOT NULL)
  );
CREATE UNIQUE INDEX ei_debtor_application_name_key
  ON public.ei_debtor (lower(btrim(canonical_name))) WHERE identity_source = 'APPLICATION';

ALTER TABLE public.ei_debtor_kyc ADD COLUMN amendment_open boolean NOT NULL DEFAULT false;
ALTER TABLE public.ei_debtor_kyc ADD CONSTRAINT ei_debtor_amendment_status_check
  CHECK (NOT amendment_open OR verification_status = 'REVIEW');

INSERT INTO public.permission_targets(key,kind,label,is_assignable,meta) VALUES
 ('role:ei-debtor-amendment','role','Debtor KYC — Verified Profile Amendment',true,
  '{"confidential":true,"module_key":"executive-mis-dashboard","ei_group":"specialized","ei_key":"amendment"}'),
 ('role:ei-debtor-export','role','Debtor KYC — Export',true,
  '{"confidential":true,"module_key":"executive-mis-dashboard","ei_group":"specialized","ei_key":"kyc_export"}');

CREATE OR REPLACE FUNCTION app_private.ei_has_capability(p_target text, p_mode text DEFAULT 'view'::text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$

    WITH access_flags AS (
        SELECT

            COALESCE(
                public.app_has_permission(
                    'module:executive-mis-dashboard',
                    'view'
                ), false
            )
            OR COALESCE(
                public.app_has_permission(
                    'module:executive-mis-dashboard',
                    'edit'
                ), false
            ) AS ei_entry,

            COALESCE(
                public.app_has_permission(
                    'module:debtor-kyc',
                    'view'
                ), false
            )
            OR COALESCE(
                public.app_has_permission(
                    'module:debtor-kyc',
                    'edit'
                ), false
            ) AS kyc_entry,

            COALESCE(
                public.app_has_permission(
                    'module:debtor-kyc',
                    'edit'
                ), false
            ) AS kyc_edit,

            CASE
                WHEN p_target IS NULL THEN false
                ELSE
                    COALESCE(
                        public.app_has_permission(
                            p_target, p_mode
                        ), false
                    )
                    OR (
                        p_mode = 'view'
                        AND COALESCE(
                            public.app_has_permission(
                                p_target, 'edit'
                            ), false
                        )
                    )
            END AS target_allowed
    )

    SELECT COALESCE(

        auth.uid() IS NOT NULL

        AND COALESCE(
            auth.jwt()->>'is_anonymous',
            'false'
        ) <> 'true'

        AND p_mode IN ('view', 'edit')

        AND CASE

            -- EI entry is independent of KYC entry.
            WHEN p_target IS NULL
                THEN ei_entry

            -- KYC may be accessed through either module.
            WHEN p_target = 'role:ei-debtor-kyc'
                THEN
                    (ei_entry AND target_allowed)
                    OR CASE
                        WHEN p_mode = 'edit'
                            THEN kyc_edit
                        ELSE kyc_entry
                    END

            -- Specialist permissions remain independently
            -- assignable and require an authorized entry.
            WHEN p_target IN (
                'role:ei-debtor-lifecycle',
                'role:ei-debtor-master',
                'role:ei-debtor-identity',
                'role:ei-debtor-commercial',
                'role:ei-debtor-audit'
            )
                THEN
                    (ei_entry OR kyc_entry)
                    AND target_allowed

            WHEN p_target = 'role:ei-debtor-amendment'
                THEN target_allowed AND app_private.ei_has_capability('role:ei-debtor-kyc', p_mode)
            WHEN p_target = 'role:ei-debtor-export'
                THEN target_allowed AND app_private.ei_has_capability('role:ei-debtor-kyc', 'view')

            -- All other EI permissions retain their
            -- existing EI entry requirement.
            ELSE
                ei_entry AND target_allowed

        END,

        false

    )

    FROM access_flags;

$function$;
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
  v_profile jsonb;
  v_reopen boolean := p_action = 'REOPEN';
  v_material boolean;
begin
  perform app_private.ei_debtor_require('role:ei-debtor-kyc','edit');
  perform app_private.ei_debtor_set_reason(p_reason);
  if p_action is null or p_action not in ('SAVE','ACTIVATE','INACTIVATE','REOPEN') then
    raise exception 'Invalid lifecycle action' using errcode='22023';
  end if;
  if p_action in ('ACTIVATE','INACTIVATE') then
    perform app_private.ei_debtor_require('role:ei-debtor-lifecycle','edit');
  end if;
  perform 1 from public.ei_debtor where id=p_id for update;
  if not found then raise exception 'Unknown debtor' using errcode='22023'; end if;
  select * into k from public.ei_debtor_kyc where debtor_id=p_id;
  perform app_private.ei_debtor_check_revision(coalesce(k.revision,0),p_revision);
  IF v_reopen AND (k.verification_status IS DISTINCT FROM 'VERIFIED'
                   OR p_class IS NOT NULL OR p_profile IS NOT NULL) THEN
    RAISE EXCEPTION 'REOPEN requires a verified profile and no field changes' USING ERRCODE='22023';
  END IF;
  v_material := p_class IS NOT NULL OR coalesce(p_profile - 'verification_status','{}'::jsonb) <> '{}'::jsonb;
  IF v_reopen OR ((k.verification_status = 'VERIFIED' OR k.amendment_open) AND v_material) THEN
    PERFORM app_private.ei_debtor_require('role:ei-debtor-amendment','edit');
    IF coalesce(p_profile ? 'verification_status',false) THEN
      RAISE EXCEPTION 'Verify in a separate operation' USING ERRCODE='22023';
    END IF;
    k.verification_status := 'REVIEW';
    k.amendment_open := true;
  ELSIF (k.verification_status = 'VERIFIED' OR k.amendment_open)
        AND coalesce(p_profile ? 'verification_status',false)
        AND p_profile->>'verification_status' IS DISTINCT FROM 'VERIFIED' THEN
    RAISE EXCEPTION 'Use REOPEN to reopen a verified profile' USING ERRCODE='42501';
  END IF;
  IF p_action = 'SAVE' AND (k.verification_status = 'VERIFIED' OR k.amendment_open)
     AND NOT v_reopen AND NOT v_material
     AND coalesce(p_profile->>'verification_status','') <> 'VERIFIED' THEN
    PERFORM app_private.ei_debtor_require('role:ei-debtor-amendment','edit');
  END IF;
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
    v_profile := app_private.ei_debtor_normalize_profile(p_profile);
    if v_profile ? 'verification_status'
       and coalesce(v_profile->>'verification_status','UNVERIFIED')
           is distinct from coalesce(k.verification_status,'UNVERIFIED') then
      perform app_private.ei_debtor_require('role:ei-debtor-lifecycle','edit');
    end if;
    k := jsonb_populate_record(k,v_profile);
  end if;
  insert into public.ei_debtor_kyc(
    debtor_id,business_name,contact_person,phone,alternate_phone,email,address_line_1,address_line_2,
    locality,postal_code,state_name,country_name,gstin,notes,verification_status,lifecycle_status,revision,
    status_reason,activated_at,activated_by,inactivated_at,inactivated_by,updated_by,amendment_open)
  values(p_id,k.business_name,k.contact_person,k.phone,k.alternate_phone,k.email,k.address_line_1,k.address_line_2,
    k.locality,k.postal_code,k.state_name,k.country_name,k.gstin,k.notes,coalesce(k.verification_status,'UNVERIFIED'),
    v_next,p_revision+1,btrim(p_reason),
    case when p_action='ACTIVATE' then now() else k.activated_at end,
    case when p_action='ACTIVATE' then v_actor else k.activated_by end,
    case p_action when 'INACTIVATE' then now() when 'ACTIVATE' then null else k.inactivated_at end,
    case p_action when 'INACTIVATE' then v_actor when 'ACTIVATE' then null else k.inactivated_by end,v_actor,coalesce(k.amendment_open,false) AND k.verification_status <> 'VERIFIED')
  on conflict(debtor_id) do update set
    business_name=excluded.business_name,contact_person=excluded.contact_person,phone=excluded.phone,
    alternate_phone=excluded.alternate_phone,email=excluded.email,address_line_1=excluded.address_line_1,
    address_line_2=excluded.address_line_2,locality=excluded.locality,postal_code=excluded.postal_code,
    state_name=excluded.state_name,country_name=excluded.country_name,gstin=excluded.gstin,notes=excluded.notes,
    verification_status=excluded.verification_status,lifecycle_status=excluded.lifecycle_status,
    revision=excluded.revision,status_reason=excluded.status_reason,activated_at=excluded.activated_at,
    activated_by=excluded.activated_by,inactivated_at=excluded.inactivated_at,inactivated_by=excluded.inactivated_by,
    amendment_open=excluded.amendment_open, updated_by=v_actor,updated_at=now();
  return jsonb_build_object('debtor_id',p_id,'revision',p_revision+1,'status',v_next,
                            'verification_status', coalesce(k.verification_status,'UNVERIFIED'),
                            'amendment_open', coalesce(k.amendment_open,false) AND k.verification_status <> 'VERIFIED',
                            'classification_valid',coalesce(v_valid,false));
end;
$function$;

CREATE FUNCTION app_private.ei_debtor_exact_candidates(p_key text)
RETURNS TABLE(debtor_id bigint, display_name text)
LANGUAGE sql STABLE SET search_path TO pg_catalog
AS $function$
  SELECT d.id, coalesce(nullif(btrim(k.business_name),''),d.canonical_name,d.ledger_name)
  FROM public.ei_debtor d
  LEFT JOIN public.ei_debtor_kyc k ON k.debtor_id=d.id
  WHERE p_key IN (lower(btrim(d.ledger_name)),lower(btrim(d.canonical_name)),lower(btrim(k.business_name)))
     OR EXISTS (SELECT 1 FROM public.ei_debtor_alias a WHERE a.debtor_id=d.id AND a.party_key=p_key)
  ORDER BY d.id;
$function$;
REVOKE ALL ON FUNCTION app_private.ei_debtor_exact_candidates(text) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION app_private.ei_debtor_register(p_party text, p_reason text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_key text := lower(btrim(p_party));
  v_alias public.ei_debtor_alias%rowtype;
  v_name text;
  v_id bigint;
begin
  perform app_private.ei_debtor_require('role:ei-debtor-kyc','edit');
  PERFORM app_private.ei_debtor_require('role:ei-debtor-identity','edit');
  perform app_private.ei_debtor_set_reason(p_reason);
  if nullif(v_key,'') is null then raise exception 'Ledger name required' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('ei-debtor-alias:'||v_key,0));
  PERFORM pg_advisory_xact_lock(hashtextextended('ei-debtor-create',0));
  select * into v_alias from public.ei_debtor_alias where party_key=v_key;
  if found then
    if not v_alias.is_active then raise exception 'Ledger alias is reserved and inactive' using errcode='23505'; end if;
    return v_alias.debtor_id;
  end if;
  PERFORM app_private.ei_debtor_require('role:ei-lens-finance','view');
  v_name := app_private.ei_debtor_observed_name(v_key);
  if v_name is null then raise exception 'Unknown Tally debtor ledger' using errcode='22023'; end if;
  IF EXISTS (SELECT 1 FROM app_private.ei_debtor_exact_candidates(v_key)) THEN
    RAISE EXCEPTION 'Existing debtor candidate requires reconciliation' USING ERRCODE='23505';
  END IF;
  insert into public.ei_debtor(ledger_name) values(v_name) returning id into v_id;
  insert into public.ei_debtor_alias(party_key,debtor_id,source_name,is_primary)
  values(v_key,v_id,v_name,true);
  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION app_private.ei_debtor_alias_set(p_id bigint, p_party text, p_active boolean, p_revision bigint, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_key text := lower(btrim(p_party));
  v_alias public.ei_debtor_alias%rowtype;
  v_name text;
begin
  perform app_private.ei_debtor_require('role:ei-debtor-identity','edit');
  perform app_private.ei_debtor_set_reason(p_reason);
  if nullif(v_key,'') is null or p_active is null then
    raise exception 'Ledger alias and active flag required' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('ei-debtor-alias:'||v_key,0));
  perform 1 from public.ei_debtor where id=p_id for key share;
  if not found then raise exception 'Unknown debtor' using errcode='22023'; end if;
  select * into v_alias from public.ei_debtor_alias where party_key=v_key;
  if found and v_alias.debtor_id<>p_id then
    raise exception 'Ledger alias already belongs to another debtor' using errcode='23505';
  end if;
  perform app_private.ei_debtor_check_revision(coalesce(v_alias.revision,0),p_revision);
  if v_alias.is_primary or p_active is not distinct from v_alias.is_active or (p_revision=0 and not p_active) then
    raise exception 'Invalid alias transition' using errcode='22023';
  end if;
  if p_revision=0 then
    PERFORM app_private.ei_debtor_require('role:ei-lens-finance','view');
    v_name := app_private.ei_debtor_observed_name(v_key);
    if v_name is null then raise exception 'Unknown Tally debtor ledger' using errcode='22023'; end if;
    insert into public.ei_debtor_alias(party_key,debtor_id,source_name) values(v_key,p_id,v_name) returning * into v_alias;
  else
    update public.ei_debtor_alias set is_active=p_active,revision=revision+1
    where party_key=v_key returning * into v_alias;
  end if;
  return to_jsonb(v_alias);
end;
$function$;


CREATE FUNCTION public.ei_debtor_create(p_name text, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog
AS $function$
DECLARE
  v_name text := btrim(p_name);
  v_candidates jsonb;
  v_id bigint;
BEGIN
  PERFORM app_private.ei_debtor_require('role:ei-debtor-kyc','edit');
  PERFORM app_private.ei_debtor_require('role:ei-debtor-identity','edit');
  PERFORM app_private.ei_debtor_set_reason(p_reason);
  IF v_name IS NULL OR length(v_name) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'Debtor name must contain 1 to 200 characters' USING ERRCODE='22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ei-debtor-create',0));
  SELECT jsonb_agg(to_jsonb(c) ORDER BY c.debtor_id) INTO v_candidates
    FROM app_private.ei_debtor_exact_candidates(lower(v_name)) c;
  IF v_candidates IS NOT NULL THEN
    RETURN jsonb_build_object('status','duplicate','candidates',v_candidates);
  END IF;
  INSERT INTO public.ei_debtor(canonical_name,identity_source)
    VALUES(v_name,'APPLICATION') RETURNING id INTO v_id;
  PERFORM app_private.ei_debtor_save(v_id,0,NULL,jsonb_build_object('business_name',v_name),'SAVE',p_reason);
  RETURN jsonb_build_object('status','created','debtor_id',v_id,'revision',1);
END;
$function$;
REVOKE ALL ON FUNCTION public.ei_debtor_create(text,text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.ei_debtor_create(text,text) TO authenticated;


-- A separate function gates even execution of the Finance query. A KYC call
-- reaches the shared filters with an empty analytical input.
CREATE FUNCTION app_private.ei_debtor_register_finance_input(p_enabled boolean)
RETURNS SETOF public.v_mis_finance_outstanding_party_summary
LANGUAGE plpgsql STABLE SET search_path TO pg_catalog
AS $function$
BEGIN
  IF p_enabled IS TRUE THEN
    RETURN QUERY SELECT d.* FROM public.v_mis_finance_outstanding_party_summary d
      WHERE d.group_name='Sundry Debtors';
  END IF;
END;
$function$;
REVOKE ALL ON FUNCTION app_private.ei_debtor_register_finance_input(boolean)
  FROM PUBLIC, anon, authenticated, service_role;

-- Shared register filters with a dedicated non-financial KYC entry point.
CREATE OR REPLACE FUNCTION app_private.ei_debtor_register_result(p_scope text, p_search text DEFAULT ''::text, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0, p_sort text DEFAULT 'name_asc'::text, p_region_id integer DEFAULT NULL::integer, p_godown_id integer DEFAULT NULL::integer, p_district_id bigint DEFAULT NULL::bigint, p_area_id bigint DEFAULT NULL::bigint, p_type_id bigint DEFAULT NULL::bigint, p_partition text DEFAULT 'all'::text, p_state_id bigint DEFAULT NULL::bigint, p_lifecycle text DEFAULT 'all'::text, p_verification text DEFAULT 'all'::text, p_completeness text DEFAULT 'all'::text, p_missing_fields text[] DEFAULT '{}'::text[], p_missing_mode text DEFAULT 'any'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$

DECLARE
    v_result jsonb;

    v_finance boolean := p_scope = 'analytics' AND
        app_private.ei_has_capability(
            'role:ei-lens-finance'
        );

    v_allowed_fields text[] := ARRAY[
        'region',
        'godown',
        'state',
        'district',
        'area',
        'debtor_type',
        'business_name',
        'contact_person',
        'phone',
        'alternate_phone',
        'email',
        'address',
        'postal_code',
        'gstin'
    ];

BEGIN

    -- Existing authorization boundary.

    PERFORM app_private.ei_debtor_require(
        'role:ei-debtor-kyc', 'view'
    );

    IF p_scope = 'export' THEN
        PERFORM app_private.ei_debtor_require('role:ei-debtor-export', 'view');
    ELSE
        PERFORM app_private.ei_debtor_page_check(p_limit, p_offset, 200);
    END IF;
    IF p_scope <> 'analytics' AND (p_sort IN ('balance_asc', 'balance_desc')
                                  OR p_lifecycle = 'UNMAPPED') THEN
        RAISE EXCEPTION 'Unsupported KYC filter or sort' USING ERRCODE = '22023';
    END IF;

    -- Validate requested filters.

    IF p_sort IS NULL OR p_sort NOT IN (
        'name_asc', 'name_desc',
        'balance_asc', 'balance_desc',
        'completeness_asc', 'completeness_desc',
        'updated_asc', 'updated_desc'
    ) THEN
        RAISE EXCEPTION 'Invalid sort'
            USING ERRCODE = '22023';
    END IF;

    IF NOT v_finance
        AND p_sort IN ('balance_asc', 'balance_desc')
    THEN
        RAISE EXCEPTION
            'Finance permission required for balance sorting'
            USING ERRCODE = '42501';
    END IF;

    IF p_partition IS NULL OR p_partition NOT IN (
        'all', 'classified', 'unclassified'
    ) THEN
        RAISE EXCEPTION 'Invalid partition'
            USING ERRCODE = '22023';
    END IF;

    IF p_lifecycle IS NULL OR p_lifecycle NOT IN (
        'all', 'ACTIVE', 'DRAFT', 'INACTIVE',
        'NO_PROFILE', 'UNMAPPED', 'PENDING'
    ) THEN
        RAISE EXCEPTION 'Invalid lifecycle filter'
            USING ERRCODE = '22023';
    END IF;

    IF p_verification IS NULL
        OR p_verification NOT IN (
            'all', 'VERIFIED', 'UNVERIFIED',
            'REVIEW', 'NONE'
        )
    THEN
        RAISE EXCEPTION 'Invalid verification filter'
            USING ERRCODE = '22023';
    END IF;

    IF p_completeness IS NULL
        OR p_completeness NOT IN (
            'all', 'complete', 'incomplete'
        )
    THEN
        RAISE EXCEPTION 'Invalid completeness filter'
            USING ERRCODE = '22023';
    END IF;

    IF p_missing_mode IS NULL
        OR p_missing_mode NOT IN ('any', 'all')
    THEN
        RAISE EXCEPTION 'Invalid missing-field mode'
            USING ERRCODE = '22023';
    END IF;

    IF p_missing_fields IS NULL
        OR array_position(p_missing_fields, NULL) IS NOT NULL
        OR NOT (p_missing_fields <@ v_allowed_fields)
    THEN
        RAISE EXCEPTION 'Unknown missing-field selector'
            USING ERRCODE = '22023';
    END IF;

    -- Retain existing governed Finance projection.

    WITH outstanding AS MATERIALIZED (
        SELECT
            COALESCE(d.debtor_id, matched.debtor_id)
                AS debtor_id,
            lower(btrim(d.party_name)) AS party_key,
            d.party_name,
            d.report_date,
            d.bill_count,
            d.signed_outstanding_tally_value,
            d.kyc_status
        FROM app_private.ei_debtor_register_finance_input(v_finance) d
        LEFT JOIN public.ei_debtor_alias matched
            ON matched.party_key =
                lower(btrim(d.party_name))
    ),

    registered AS (
        SELECT
            a.debtor_id,
            MAX(o.report_date) AS report_date,
            SUM(o.bill_count)::bigint AS bill_count,
            COALESCE(
                SUM(o.signed_outstanding_tally_value), 0
            ) AS signed_amount
        FROM public.ei_debtor_alias a
        JOIN outstanding o
            ON o.party_key = a.party_key
           AND a.is_active
        GROUP BY a.debtor_id
    ),

    candidates AS (

        SELECT
            e.id AS debtor_id,
            e.ledger_name,
            lower(btrim(coalesce(e.ledger_name,e.canonical_name))) AS party_key,
            r.report_date,

            CASE WHEN v_finance
                THEN COALESCE(r.bill_count, 0)
            END AS bill_count,

            CASE WHEN v_finance
                THEN COALESCE(r.signed_amount, 0)
            END AS signed_amount,

            app_private.ei_debtor_effective_status(
                k.lifecycle_status, c.is_valid
            ) AS kyc_status,

            c.region_id,
            c.godown_id,
            c.district_id,
            c.area_id,
            c.type_id,
            c.state_id,
            c.state_name,

            COALESCE(
                NULLIF(btrim(k.business_name), ''),
                e.canonical_name, e.ledger_name
            ) AS display_name,

            COALESCE(
                k.lifecycle_status, 'NO_PROFILE'
            ) AS lifecycle_status,

            COALESCE(
                k.verification_status, 'NONE'
            ) AS verification_status,

            k.debtor_id IS NOT NULL AS has_profile,

            COALESCE(c.is_valid, false)
                AS classification_valid,

            GREATEST(k.updated_at, c.updated_at)
                AS updated_at,

            array_remove(ARRAY[
                CASE WHEN c.region_id IS NULL
                    THEN 'region' END,
                CASE WHEN c.godown_id IS NULL
                    THEN 'godown' END,
                CASE WHEN c.state_id IS NULL
                    THEN 'state' END,
                CASE WHEN c.district_id IS NULL
                    THEN 'district' END,
                CASE WHEN c.area_id IS NULL
                    THEN 'area' END,
                CASE WHEN c.type_id IS NULL
                    THEN 'debtor_type' END
            ]::text[], NULL) AS missing_mandatory,

            array_remove(ARRAY[
                CASE WHEN NULLIF(btrim(k.business_name), '')
                    IS NULL THEN 'business_name' END,
                CASE WHEN NULLIF(btrim(k.contact_person), '')
                    IS NULL THEN 'contact_person' END,
                CASE WHEN NULLIF(btrim(k.phone), '')
                    IS NULL THEN 'phone' END,
                CASE WHEN NULLIF(btrim(k.alternate_phone), '')
                    IS NULL THEN 'alternate_phone' END,
                CASE WHEN NULLIF(btrim(k.email), '')
                    IS NULL THEN 'email' END,
                CASE WHEN NULLIF(btrim(k.address_line_1), '')
                    IS NULL THEN 'address' END,
                CASE WHEN NULLIF(btrim(k.postal_code), '')
                    IS NULL THEN 'postal_code' END,
                CASE WHEN NULLIF(btrim(k.gstin), '')
                    IS NULL THEN 'gstin' END
            ]::text[], NULL) AS missing_optional

        FROM public.ei_debtor e

        LEFT JOIN registered r
            ON r.debtor_id = e.id

        LEFT JOIN app_private.ei_debtor_classification_effective c
            ON c.debtor_id = e.id

        LEFT JOIN public.ei_debtor_kyc k
            ON k.debtor_id = e.id

        UNION ALL

        -- Finance-derived unmapped identities.
        -- Available only when Finance permission exists.

        SELECT
            NULL::bigint,
            MIN(o.party_name),
            o.party_key,
            MAX(o.report_date),
            SUM(o.bill_count)::bigint,
            COALESCE(
                SUM(o.signed_outstanding_tally_value), 0
            ),
            'UNMAPPED',
            NULL, NULL, NULL, NULL, NULL, NULL, NULL,
            MIN(o.party_name),
            'UNMAPPED',
            'NONE',
            false,
            false,
            NULL::timestamptz,
            ARRAY[
                'region', 'godown', 'state',
                'district', 'area', 'debtor_type'
            ]::text[],
            ARRAY[
                'business_name', 'contact_person',
                'phone', 'alternate_phone', 'email',
                'address', 'postal_code', 'gstin'
            ]::text[]

        FROM outstanding o
        WHERE o.debtor_id IS NULL
          AND NULLIF(o.party_key, '') IS NOT NULL
        GROUP BY o.party_key
    ),

    enriched AS MATERIALIZED (
        SELECT
            c.*,

            c.missing_mandatory || c.missing_optional
                AS missing_fields,

            cardinality(c.missing_mandatory)
                AS missing_mandatory_count,

            cardinality(c.missing_optional)
                AS missing_optional_count,

            ROUND(
                (
                    6 - cardinality(c.missing_mandatory)
                ) * 100.0 / 6,
                2
            ) AS classification_completion_pct

        FROM candidates c
    ),

    scoped AS MATERIALIZED (

        SELECT *
        FROM enriched e

        WHERE (
            e.ledger_name ILIKE
                '%' || COALESCE(btrim(p_search), '') || '%'

            OR e.display_name ILIKE
                '%' || COALESCE(btrim(p_search), '') || '%'

            OR EXISTS (
                SELECT 1
                FROM public.ei_debtor_alias a
                WHERE a.debtor_id = e.debtor_id
                  AND a.source_name ILIKE
                    '%' || COALESCE(btrim(p_search), '') || '%'
            )
        )

        -- Geographical filtering applies to drafts too.

        AND (p_region_id IS NULL
             OR e.region_id = p_region_id)

        AND (p_godown_id IS NULL
             OR e.godown_id = p_godown_id)

        AND (p_state_id IS NULL
             OR e.state_id = p_state_id)

        AND (p_district_id IS NULL
             OR e.district_id = p_district_id)

        AND (p_area_id IS NULL
             OR e.area_id = p_area_id)

        AND (p_type_id IS NULL
             OR e.type_id = p_type_id)

        AND (
            p_partition = 'all'
            OR (
                p_partition = 'classified'
                AND e.kyc_status = 'ACTIVE'
            )
            OR (
                p_partition = 'unclassified'
                AND e.kyc_status <> 'ACTIVE'
            )
        )

        AND (
            p_lifecycle = 'all'
            OR e.lifecycle_status = p_lifecycle
            OR (
                p_lifecycle = 'PENDING'
                AND e.debtor_id IS NOT NULL
                AND (
                    e.kyc_status <> 'ACTIVE'
                    OR e.verification_status <> 'VERIFIED'
                )
                AND e.lifecycle_status <> 'INACTIVE'
            )
        )

        AND (
            p_verification = 'all'
            OR e.verification_status = p_verification
        )

        AND (
            p_completeness = 'all'
            OR (
                p_completeness = 'complete'
                AND e.classification_valid
            )
            OR (
                p_completeness = 'incomplete'
                AND NOT e.classification_valid
            )
        )

        AND (
            cardinality(p_missing_fields) = 0
            OR (
                p_missing_mode = 'any'
                AND e.missing_fields && p_missing_fields
            )
            OR (
                p_missing_mode = 'all'
                AND e.missing_fields @> p_missing_fields
            )
        )
    ),

    ordered AS (

        SELECT
            scoped.*,

            row_number() OVER (
                ORDER BY

                    CASE WHEN p_sort = 'name_desc'
                        THEN party_key
                    END DESC,

                    CASE WHEN p_sort = 'balance_asc'
                        THEN abs(signed_amount)
                    END ASC NULLS LAST,

                    CASE WHEN p_sort = 'balance_desc'
                        THEN abs(signed_amount)
                    END DESC NULLS LAST,

                    CASE WHEN p_sort = 'completeness_asc'
                        THEN classification_completion_pct
                    END ASC NULLS LAST,

                    CASE WHEN p_sort = 'completeness_desc'
                        THEN classification_completion_pct
                    END DESC NULLS LAST,

                    CASE WHEN p_sort = 'updated_asc'
                        THEN updated_at
                    END ASC NULLS LAST,

                    CASE WHEN p_sort = 'updated_desc'
                        THEN updated_at
                    END DESC NULLS LAST,

                    party_key,
                    debtor_id
            ) AS sort_position

        FROM scoped
    ),

    page AS (
        SELECT *
        FROM ordered
        ORDER BY sort_position
        LIMIT CASE WHEN p_scope = 'export' THEN 10001 ELSE p_limit END
        OFFSET p_offset
    ),

    summary AS (

        SELECT

            COUNT(*) FILTER (
                WHERE debtor_id IS NOT NULL
            ) AS registered,

            COUNT(*) FILTER (
                WHERE lifecycle_status = 'ACTIVE'
                  AND classification_valid
                  AND verification_status = 'VERIFIED'
            ) AS active_verified,

            COUNT(*) FILTER (
                WHERE debtor_id IS NOT NULL
                  AND lifecycle_status <> 'INACTIVE'
                  AND (
                      kyc_status <> 'ACTIVE'
                      OR verification_status <> 'VERIFIED'
                  )
            ) AS pending,

            COUNT(*) FILTER (
                WHERE lifecycle_status = 'DRAFT'
            ) AS draft,

            COUNT(*) FILTER (
                WHERE verification_status = 'REVIEW'
            ) AS review,

            COUNT(*) FILTER (
                WHERE lifecycle_status = 'NO_PROFILE'
            ) AS no_profile,

            COUNT(*) FILTER (
                WHERE lifecycle_status = 'INACTIVE'
            ) AS inactive,

            COUNT(*) FILTER (
                WHERE lifecycle_status = 'ACTIVE'
                  AND NOT classification_valid
            ) AS invalid_active,

            COUNT(*) FILTER (
                WHERE NOT classification_valid
                  AND debtor_id IS NOT NULL
            ) AS incomplete_classification,

            COUNT(*) FILTER (
                WHERE lifecycle_status = 'UNMAPPED'
            ) AS unmapped

        FROM enriched
    )

    SELECT jsonb_build_object(

        'total_rows',
            (SELECT COUNT(*) FROM scoped),

        'rows',
            COALESCE(
                (
                    SELECT jsonb_agg(
                        CASE WHEN p_scope = 'analytics'
                             THEN to_jsonb(page) - 'sort_position'
                             ELSE to_jsonb(page) - ARRAY['sort_position','bill_count','signed_amount','report_date']
                        END
                        ORDER BY sort_position
                    )
                    FROM page
                ),
                '[]'::jsonb
            ),

        'summary',
            (SELECT to_jsonb(s) FROM summary s),

        'filtered_summary',
            (
                SELECT jsonb_build_object(
                    'total', COUNT(*),
                    'classification_valid',
                        COUNT(*) FILTER (
                            WHERE classification_valid
                        ),
                    'classification_incomplete',
                        COUNT(*) FILTER (
                            WHERE NOT classification_valid
                        ),
                    'draft',
                        COUNT(*) FILTER (
                            WHERE lifecycle_status = 'DRAFT'
                        ),
                    'no_profile',
                        COUNT(*) FILTER (
                            WHERE lifecycle_status = 'NO_PROFILE'
                        )
                )
                FROM scoped
            ),

        'permissions',
            jsonb_build_object(
                'finance', v_finance,
                'edit',
                    app_private.ei_has_capability(
                        'role:ei-debtor-kyc', 'edit'
                    ),
                'lifecycle',
                    app_private.ei_has_capability(
                        'role:ei-debtor-kyc', 'edit'
                    )
                    AND app_private.ei_has_capability(
                        'role:ei-debtor-lifecycle', 'edit'
                    )
            )

    ) INTO v_result;

    RETURN v_result;

END;
$function$;
REVOKE ALL ON FUNCTION app_private.ei_debtor_register_result(text, text, integer, integer, text, integer, integer, bigint, bigint, bigint, text, bigint, text, text, text, text[], text) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.ei_debtor_register_page(p_search text DEFAULT ''::text, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0, p_sort text DEFAULT 'name_asc'::text, p_region_id integer DEFAULT NULL::integer, p_godown_id integer DEFAULT NULL::integer, p_district_id bigint DEFAULT NULL::bigint, p_area_id bigint DEFAULT NULL::bigint, p_type_id bigint DEFAULT NULL::bigint, p_partition text DEFAULT 'all'::text, p_state_id bigint DEFAULT NULL::bigint, p_lifecycle text DEFAULT 'all'::text, p_verification text DEFAULT 'all'::text, p_completeness text DEFAULT 'all'::text, p_missing_fields text[] DEFAULT '{}'::text[], p_missing_mode text DEFAULT 'any'::text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO pg_catalog
AS $function$
  SELECT app_private.ei_debtor_register_result('analytics', p_search, p_limit, p_offset, p_sort, p_region_id, p_godown_id, p_district_id, p_area_id, p_type_id, p_partition, p_state_id, p_lifecycle, p_verification, p_completeness, p_missing_fields, p_missing_mode);
$function$;
REVOKE ALL ON FUNCTION public.ei_debtor_register_page(text, integer, integer, text, integer, integer, bigint, bigint, bigint, text, bigint, text, text, text, text[], text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.ei_debtor_register_page(text, integer, integer, text, integer, integer, bigint, bigint, bigint, text, bigint, text, text, text, text[], text) TO authenticated;

CREATE OR REPLACE FUNCTION public.ei_debtor_kyc_register_page(p_search text DEFAULT ''::text, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0, p_sort text DEFAULT 'name_asc'::text, p_region_id integer DEFAULT NULL::integer, p_godown_id integer DEFAULT NULL::integer, p_district_id bigint DEFAULT NULL::bigint, p_area_id bigint DEFAULT NULL::bigint, p_type_id bigint DEFAULT NULL::bigint, p_partition text DEFAULT 'all'::text, p_state_id bigint DEFAULT NULL::bigint, p_lifecycle text DEFAULT 'all'::text, p_verification text DEFAULT 'all'::text, p_completeness text DEFAULT 'all'::text, p_missing_fields text[] DEFAULT '{}'::text[], p_missing_mode text DEFAULT 'any'::text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO pg_catalog
AS $function$
  SELECT app_private.ei_debtor_register_result('kyc', p_search, p_limit, p_offset, p_sort, p_region_id, p_godown_id, p_district_id, p_area_id, p_type_id, p_partition, p_state_id, p_lifecycle, p_verification, p_completeness, p_missing_fields, p_missing_mode);
$function$;
REVOKE ALL ON FUNCTION public.ei_debtor_kyc_register_page(text, integer, integer, text, integer, integer, bigint, bigint, bigint, text, bigint, text, text, text, text[], text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.ei_debtor_kyc_register_page(text, integer, integer, text, integer, integer, bigint, bigint, bigint, text, bigint, text, text, text, text[], text) TO authenticated;



CREATE FUNCTION public.ei_debtor_commercial_lookup(p_search text, p_limit integer DEFAULT 25)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO pg_catalog
AS $function$
DECLARE
  v_query text := lower(btrim(p_search));
  v_result jsonb;
BEGIN
  PERFORM app_private.ei_debtor_require('role:ei-debtor-commercial','view');
  IF v_query IS NULL OR length(v_query) NOT BETWEEN 2 AND 200 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION 'Search requires 2 to 200 characters and limit 1 to 50' USING ERRCODE='22023';
  END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY lower(q.display_name),q.debtor_id),'[]')
  INTO v_result FROM (
    SELECT d.id AS debtor_id, coalesce(nullif(btrim(k.business_name),''),d.canonical_name,d.ledger_name) AS display_name
    FROM public.ei_debtor d
    LEFT JOIN public.ei_debtor_kyc k ON k.debtor_id=d.id
    WHERE d.id::text = v_query
       OR strpos(lower(coalesce(k.business_name,'')),v_query)>0
       OR strpos(lower(coalesce(d.canonical_name,d.ledger_name)),v_query)>0
    ORDER BY lower(coalesce(nullif(btrim(k.business_name),''),d.canonical_name,d.ledger_name)), d.id
    LIMIT p_limit
  ) q;
  RETURN v_result;
END;
$function$;
REVOKE ALL ON FUNCTION public.ei_debtor_commercial_lookup(text,integer) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.ei_debtor_commercial_lookup(text,integer) TO authenticated;

CREATE FUNCTION app_private.ei_debtor_csv_cell(p_value text, p_excel_text boolean DEFAULT false)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO pg_catalog
AS $function$
  SELECT '"' || replace(
    CASE WHEN nullif(p_value,'') IS NULL THEN ''
         WHEN p_excel_text OR p_value ~ '^[[:space:][:cntrl:]]*[=+@-]' OR p_value ~ '^[[:cntrl:]]'
         THEN chr(39) || p_value
         ELSE p_value
    END, '"', '""') || '"';
$function$;
REVOKE ALL ON FUNCTION app_private.ei_debtor_csv_cell(text,boolean) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.ei_debtor_kyc_export(
  p_search text DEFAULT '', p_sort text DEFAULT 'name_asc', p_region_id integer DEFAULT NULL,
  p_godown_id integer DEFAULT NULL, p_district_id bigint DEFAULT NULL, p_area_id bigint DEFAULT NULL,
  p_type_id bigint DEFAULT NULL, p_partition text DEFAULT 'all', p_state_id bigint DEFAULT NULL,
  p_lifecycle text DEFAULT 'all', p_verification text DEFAULT 'all', p_completeness text DEFAULT 'all',
  p_missing_fields text[] DEFAULT '{}', p_missing_mode text DEFAULT 'any'
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog, public SET timezone TO 'UTC'
AS $function$
DECLARE
  v_count integer;
  v_rows text;
  v_newline text := chr(13)||chr(10);
  v_header constant text := 'debtor_id,debtor_name,region,godown,state,district,area,debtor_type,lifecycle_status,verification_status,classification_valid,contact_person,phone,alternate_phone,email,address,postal_code,gstin,missing_fields,updated_at';
BEGIN
  WITH result AS MATERIALIZED (
    SELECT app_private.ei_debtor_register_result('export',
      p_search,10001,0,p_sort,p_region_id,p_godown_id,p_district_id,p_area_id,p_type_id,p_partition,
      p_state_id,p_lifecycle,p_verification,p_completeness,p_missing_fields,p_missing_mode) AS body
  ), cells AS (
    SELECT x.position,
      ARRAY[x.row->>'debtor_id',x.row->>'display_name',r.name,g.name,x.row->>'state_name',
        d.district_name,a.area_name,t.name,x.row->>'lifecycle_status',x.row->>'verification_status',
        x.row->>'classification_valid',k.contact_person,k.phone,k.alternate_phone,k.email,
        nullif(concat_ws(', ',nullif(k.address_line_1,''),nullif(k.address_line_2,''),nullif(k.locality,'')),''),
        k.postal_code,k.gstin,
        (SELECT string_agg(m, '; ' ORDER BY n) FROM jsonb_array_elements_text(x.row->'missing_fields') WITH ORDINALITY AS f(m,n)),
        x.row->>'updated_at'] AS fields
    FROM result
    CROSS JOIN LATERAL jsonb_array_elements(result.body->'rows') WITH ORDINALITY x(row,position)
    LEFT JOIN public.ei_debtor_kyc k ON k.debtor_id=(x.row->>'debtor_id')::bigint
    LEFT JOIN public.regions r ON r.id=(x.row->>'region_id')::integer
    LEFT JOIN public.godowns g ON g.id=(x.row->>'godown_id')::integer
    LEFT JOIN public.ei_debtor_district d ON d.id=(x.row->>'district_id')::bigint
    LEFT JOIN public.ei_debtor_area a ON a.id=(x.row->>'area_id')::bigint
    LEFT JOIN public.ei_debtor_type t ON t.id=(x.row->>'type_id')::bigint
    WHERE (result.body->>'total_rows')::integer <= 10000
  )
  SELECT (result.body->>'total_rows')::integer, (
    SELECT string_agg((SELECT string_agg(app_private.ei_debtor_csv_cell(val, ord IN (1,13,14,17,18)),
                                        ',' ORDER BY ord)
                       FROM unnest(fields) WITH ORDINALITY AS f(val,ord)),v_newline ORDER BY position)
    FROM cells
  ) INTO v_count,v_rows FROM result;

  IF v_count > 10000 THEN
    RAISE EXCEPTION 'Export exceeds 10000 rows. Narrow the filters.' USING ERRCODE='54000';
  END IF;

  INSERT INTO public.ei_debtor_audit(entity_name,operation,actor_user_id,reason,new_record)
    VALUES ('ei_debtor_export','EXPORT',auth.uid(),'KYC CSV export',jsonb_build_object('row_count',v_count));
  RETURN jsonb_build_object('row_count',v_count,'csv',chr(65279)||v_header||v_newline
      || CASE WHEN v_rows IS NULL THEN '' ELSE v_rows||v_newline END);
END;
$function$;
REVOKE ALL ON FUNCTION public.ei_debtor_kyc_export(text,text,integer,integer,bigint,bigint,bigint,text,bigint,text,text,text,text[],text)
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.ei_debtor_kyc_export(text,text,integer,integer,bigint,bigint,bigint,text,bigint,text,text,text,text[],text)
  TO authenticated;


-- The authoritative master intake accepts stable company and ledger identifiers.
-- The outstanding snapshot never populates this queue.
CREATE TABLE app_private.ei_debtor_tally_master_observation (
  company_key text NOT NULL,
  ledger_key text NOT NULL,
  ledger_name text NOT NULL,
  revision bigint NOT NULL DEFAULT 1,
  debtor_id bigint REFERENCES public.ei_debtor(id),
  reviewed_name text,
  PRIMARY KEY (company_key, ledger_key),
  CHECK ((debtor_id IS NULL) = (reviewed_name IS NULL))
);
ALTER TABLE app_private.ei_debtor_tally_master_observation ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_private.ei_debtor_tally_master_observation FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.ei_debtor_tally_master_observe(p_company_key text, p_ledger_key text, p_ledger_name text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog
AS $function$
BEGIN
  IF nullif(btrim(p_company_key),'') IS NULL OR length(p_company_key)>150
     OR nullif(btrim(p_ledger_key),'') IS NULL OR length(p_ledger_key)>150
     OR nullif(btrim(p_ledger_name),'') IS NULL OR length(p_ledger_name)>200 THEN
    RAISE EXCEPTION 'Stable master identifiers and ledger name required' USING ERRCODE='22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ei-debtor-tally-master',0));
  INSERT INTO app_private.ei_debtor_tally_master_observation AS ledger(company_key,ledger_key,ledger_name)
  VALUES (btrim(p_company_key),btrim(p_ledger_key),btrim(p_ledger_name))
  ON CONFLICT (company_key,ledger_key) DO UPDATE
    SET ledger_name=excluded.ledger_name,revision=ledger.revision+1
    WHERE ledger.ledger_name IS DISTINCT FROM excluded.ledger_name;
END;
$function$;
REVOKE ALL ON FUNCTION public.ei_debtor_tally_master_observe(text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ei_debtor_tally_master_observe(text,text,text) TO service_role;

CREATE FUNCTION public.ei_debtor_tally_master_pending(
  p_search text DEFAULT '', p_limit integer DEFAULT 50, p_offset integer DEFAULT 0
)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO pg_catalog
AS $function$
DECLARE
  v_result jsonb;
BEGIN
  PERFORM app_private.ei_debtor_require('role:ei-debtor-kyc','view');
  PERFORM app_private.ei_debtor_require('role:ei-debtor-identity','view');
  PERFORM app_private.ei_debtor_page_check(p_limit,p_offset,200);
  WITH pending AS MATERIALIZED (
    SELECT company_key,ledger_key,ledger_name,revision,debtor_id
    FROM app_private.ei_debtor_tally_master_observation
    WHERE reviewed_name IS DISTINCT FROM ledger_name
      AND (nullif(btrim(p_search),'') IS NULL OR strpos(lower(ledger_name),lower(btrim(p_search)))>0)
  ), page AS (
    SELECT * FROM pending ORDER BY lower(ledger_name),company_key,ledger_key LIMIT p_limit OFFSET p_offset
  )
  SELECT jsonb_build_object('total_rows',(SELECT count(*) FROM pending),'rows',
    coalesce(jsonb_agg(to_jsonb(page)||jsonb_build_object('candidates',(
      SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY c.debtor_id),'[]')
      FROM app_private.ei_debtor_exact_candidates(lower(btrim(page.ledger_name))) c
    )) ORDER BY lower(ledger_name),company_key,ledger_key),'[]'))
  INTO v_result FROM page;
  RETURN v_result;
END;
$function$;
REVOKE ALL ON FUNCTION public.ei_debtor_tally_master_pending(text,integer,integer) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.ei_debtor_tally_master_pending(text,integer,integer) TO authenticated;

CREATE FUNCTION public.ei_debtor_tally_master_reconcile(
  p_company_key text, p_ledger_key text, p_revision bigint, p_debtor_id bigint, p_reason text
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog
AS $function$
DECLARE
  v_entry app_private.ei_debtor_tally_master_observation%rowtype;
  v_alias public.ei_debtor_alias%rowtype;
  v_id bigint := p_debtor_id;
  v_party text;
  v_before jsonb;
BEGIN
  PERFORM app_private.ei_debtor_require('role:ei-debtor-kyc','edit');
  PERFORM app_private.ei_debtor_require('role:ei-debtor-identity','edit');
  PERFORM app_private.ei_debtor_set_reason(p_reason);
  PERFORM pg_advisory_xact_lock(hashtextextended('ei-debtor-tally-master',0));
  SELECT * INTO v_entry FROM app_private.ei_debtor_tally_master_observation
    WHERE company_key=p_company_key AND ledger_key=p_ledger_key FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unknown master ledger' USING ERRCODE='22023';
  END IF;
  PERFORM app_private.ei_debtor_check_revision(v_entry.revision,p_revision);
  IF v_entry.reviewed_name IS NOT DISTINCT FROM v_entry.ledger_name THEN
    RAISE EXCEPTION 'Ledger already reconciled' USING ERRCODE='22023';
  END IF;
  IF v_entry.debtor_id IS NOT NULL AND v_id IS DISTINCT FROM v_entry.debtor_id THEN
    RAISE EXCEPTION 'Stable ledger identity cannot be reassigned' USING ERRCODE='23505';
  END IF;
  v_before := to_jsonb(v_entry);
  v_party := lower(btrim(v_entry.ledger_name));
  PERFORM pg_advisory_xact_lock(hashtextextended('ei-debtor-alias:'||v_party,0));
  PERFORM pg_advisory_xact_lock(hashtextextended('ei-debtor-create',0));
  -- Existing attribution has a global name key. Refuse ambiguous source names
  -- rather than attributing two ledger IDs or two companies to the same alias.
  IF EXISTS (
    SELECT 1 FROM app_private.ei_debtor_tally_master_observation
    WHERE lower(btrim(ledger_name))=v_party AND (company_key,ledger_key)<>(p_company_key,p_ledger_key)
  ) THEN
    RAISE EXCEPTION 'Ledger name is ambiguous across authoritative source rows' USING ERRCODE='23505';
  END IF;
  SELECT * INTO v_alias FROM public.ei_debtor_alias WHERE party_key=v_party;
  IF v_id IS NULL THEN
    IF EXISTS (SELECT 1 FROM app_private.ei_debtor_exact_candidates(v_party)) THEN
      RAISE EXCEPTION 'Existing debtor candidate requires explicit linking' USING ERRCODE='23505';
    END IF;
    INSERT INTO public.ei_debtor(ledger_name) VALUES(v_entry.ledger_name) RETURNING id INTO v_id;
    INSERT INTO public.ei_debtor_alias(party_key,debtor_id,source_name,is_primary)
      VALUES(v_party,v_id,v_entry.ledger_name,true);
    PERFORM app_private.ei_debtor_save(v_id,0,NULL,NULL,'SAVE',p_reason);
  ELSE
    PERFORM 1 FROM public.ei_debtor WHERE id=v_id FOR KEY SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Unknown debtor' USING ERRCODE='22023';
    END IF;
    IF v_alias.party_key IS NULL THEN
      INSERT INTO public.ei_debtor_alias(party_key,debtor_id,source_name)
        VALUES(v_party,v_id,v_entry.ledger_name);
    ELSIF v_alias.debtor_id<>v_id OR NOT v_alias.is_active THEN
      RAISE EXCEPTION 'Ledger alias already reserved' USING ERRCODE='23505';
    END IF;
  END IF;
  UPDATE app_private.ei_debtor_tally_master_observation
  SET debtor_id=v_id,reviewed_name=ledger_name,revision=revision+1
  WHERE company_key=p_company_key AND ledger_key=p_ledger_key RETURNING * INTO v_entry;
  INSERT INTO public.ei_debtor_audit(entity_name,entity_id,operation,actor_user_id,reason,old_record,new_record)
  VALUES ('ei_debtor_tally_master_observation',v_id,'RECONCILE',auth.uid(),btrim(p_reason),v_before,to_jsonb(v_entry));
  RETURN jsonb_build_object('debtor_id',v_id,'revision',v_entry.revision);
END;
$function$;
REVOKE ALL ON FUNCTION public.ei_debtor_tally_master_reconcile(text,text,bigint,bigint,text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.ei_debtor_tally_master_reconcile(text,text,bigint,bigint,text) TO authenticated;

CREATE OR REPLACE FUNCTION app_private.ei_debtor_audit_page(
  p_entity text,p_id bigint,p_limit integer,p_offset integer
) returns jsonb language plpgsql stable security definer set search_path = pg_catalog, public as $$
declare
  v_result jsonb;
begin
  perform app_private.ei_debtor_require('role:ei-debtor-audit','view');
  if p_entity in ('ei_debtor_type_terms','ei_debtor_terms_override') then
    perform app_private.ei_debtor_require('role:ei-debtor-commercial','view');
  elsif p_entity in ('ei_debtor','ei_debtor_alias','ei_debtor_tally_master_observation') then
    perform app_private.ei_debtor_require('role:ei-debtor-identity','view');
  elsif p_entity in ('ei_debtor_state','ei_debtor_district','ei_debtor_godown_district','ei_debtor_area','ei_debtor_type') then
    perform app_private.ei_debtor_require('role:ei-debtor-master','view');
  elsif p_entity in ('ei_debtor_classification','ei_debtor_kyc') then
    perform app_private.ei_debtor_require('role:ei-debtor-kyc','view');
  elsif p_entity = 'ei_debtor_export' then
    perform app_private.ei_debtor_require('role:ei-debtor-export','view');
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

NOTIFY pgrst, 'reload schema';
