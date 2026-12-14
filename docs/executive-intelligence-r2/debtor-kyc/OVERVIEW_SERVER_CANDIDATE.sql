-- Additive read-only debtor KYC management aggregates. Existing RPCs unchanged.
CREATE FUNCTION public.ei_debtor_kyc_overview()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog'
AS $function$
DECLARE result jsonb;
BEGIN
  PERFORM app_private.ei_debtor_require('role:ei-debtor-kyc','view');
  WITH base AS MATERIALIZED (
    SELECT e.id, c.region_id,c.godown_id,c.state_id,c.district_id,c.area_id,c.type_id,t.code AS type_code,
      coalesce(k.lifecycle_status,'NO_PROFILE') AS lifecycle,
      coalesce(k.verification_status,'NONE') AS verification,
      app_private.ei_debtor_effective_status(k.lifecycle_status,c.is_valid) AS effective_status,
      coalesce(c.is_valid,false) AS valid, k.debtor_id IS NOT NULL AS has_profile,
      coalesce(k.amendment_open,false) AS amendment_open,
      array_remove(ARRAY[CASE WHEN c.region_id IS NULL THEN 'region' END,CASE WHEN c.godown_id IS NULL THEN 'godown' END,CASE WHEN c.state_id IS NULL THEN 'state' END,CASE WHEN c.district_id IS NULL THEN 'district' END,CASE WHEN c.area_id IS NULL THEN 'area' END,CASE WHEN c.type_id IS NULL THEN 'debtor_type' END ]::text[],NULL) AS missing_mandatory,
      array_remove(ARRAY[CASE WHEN nullif(btrim(k.business_name),'') IS NULL THEN 'business_name' END,CASE WHEN nullif(btrim(k.contact_person),'') IS NULL THEN 'contact_person' END,CASE WHEN nullif(btrim(k.phone),'') IS NULL THEN 'phone' END,CASE WHEN nullif(btrim(k.alternate_phone),'') IS NULL THEN 'alternate_phone' END,CASE WHEN nullif(btrim(k.email),'') IS NULL THEN 'email' END,CASE WHEN nullif(btrim(k.address_line_1),'') IS NULL THEN 'address' END,CASE WHEN nullif(btrim(k.postal_code),'') IS NULL THEN 'postal_code' END,CASE WHEN nullif(btrim(k.gstin),'') IS NULL THEN 'gstin' END ]::text[],NULL) AS missing_optional
    FROM public.ei_debtor e
    LEFT JOIN app_private.ei_debtor_classification_effective c ON c.debtor_id=e.id
    LEFT JOIN public.ei_debtor_kyc k ON k.debtor_id=e.id
    LEFT JOIN public.ei_debtor_type t ON t.id=c.type_id
  )
  SELECT jsonb_build_object('contract_version',1,'as_of',statement_timestamp(),
    'summary',(SELECT jsonb_build_object('registered',count(*) FILTER (WHERE true),
'active',count(*) FILTER (WHERE lifecycle='ACTIVE'),
'active_verified',count(*) FILTER (WHERE lifecycle='ACTIVE' AND valid AND verification='VERIFIED'),
'pending',count(*) FILTER (WHERE lifecycle<>'INACTIVE' AND (effective_status<>'ACTIVE' OR verification<>'VERIFIED')),
'draft',count(*) FILTER (WHERE lifecycle='DRAFT'),
'inactive',count(*) FILTER (WHERE lifecycle='INACTIVE'),
'no_profile',count(*) FILTER (WHERE lifecycle='NO_PROFILE'),
'verified',count(*) FILTER (WHERE verification='VERIFIED'),
'unverified',count(*) FILTER (WHERE verification='UNVERIFIED'),
'review',count(*) FILTER (WHERE verification='REVIEW'),
'profiles',count(*) FILTER (WHERE has_profile),
'classification_valid',count(*) FILTER (WHERE valid),
'classification_incomplete',count(*) FILTER (WHERE NOT valid),
'all_fields_populated',count(*) FILTER (WHERE cardinality(missing_mandatory)=0),
'mandatory_missing',count(*) FILTER (WHERE cardinality(missing_mandatory)>0),
'invalid_populated',count(*) FILTER (WHERE NOT valid AND cardinality(missing_mandatory)=0),
'invalid_active',count(*) FILTER (WHERE lifecycle='ACTIVE' AND NOT valid),
'active_not_verified',count(*) FILTER (WHERE lifecycle='ACTIVE' AND verification<>'VERIFIED'),
'open_amendments',count(*) FILTER (WHERE amendment_open),
'unassigned_type',count(*) FILTER (WHERE type_id IS NULL),
'unassigned_geography',count(*) FILTER (WHERE region_id IS NULL OR godown_id IS NULL OR state_id IS NULL OR district_id IS NULL OR area_id IS NULL),
'active_agencies',count(*) FILTER (WHERE lifecycle='ACTIVE' AND type_code='AGENCY'),
'active_star_agencies',count(*) FILTER (WHERE lifecycle='ACTIVE' AND type_code='STAR_AGENCY'),
'active_agency_network',count(*) FILTER (WHERE lifecycle='ACTIVE' AND type_code IN ('AGENCY','STAR_AGENCY'))) FROM base),
    'groups',jsonb_build_object('region', (SELECT coalesce(jsonb_agg(jsonb_build_object('id',coalesce(g.id,m.id),'name',CASE WHEN coalesce(g.id,m.id) IS NULL THEN 'Unassigned' ELSE coalesce(m.name,'Unresolved master') END,'code',m.code,'parent_id',NULL::bigint,'master_active',CASE WHEN m.id IS NULL THEN NULL ELSE true END)||coalesce(g.metrics,'{"registered":0,"active":0,"active_verified":0,"pending":0,"active_agencies":0,"active_star_agencies":0,"active_agency_network":0,"represented_districts":0,"represented_areas":0}'::jsonb) ORDER BY coalesce(g.id,m.id) NULLS LAST),'[]'::jsonb) FROM (SELECT region_id AS id, jsonb_build_object('registered',count(*) FILTER (WHERE true),
'active',count(*) FILTER (WHERE lifecycle='ACTIVE'),
'active_verified',count(*) FILTER (WHERE lifecycle='ACTIVE' AND valid AND verification='VERIFIED'),
'pending',count(*) FILTER (WHERE lifecycle<>'INACTIVE' AND (effective_status<>'ACTIVE' OR verification<>'VERIFIED')),
'active_agencies',count(*) FILTER (WHERE lifecycle='ACTIVE' AND type_code='AGENCY'),
'active_star_agencies',count(*) FILTER (WHERE lifecycle='ACTIVE' AND type_code='STAR_AGENCY'),
'active_agency_network',count(*) FILTER (WHERE lifecycle='ACTIVE' AND type_code IN ('AGENCY','STAR_AGENCY')),
'represented_districts',count(DISTINCT district_id),
'represented_areas',count(DISTINCT area_id)) AS metrics FROM base GROUP BY region_id) g FULL JOIN public.regions m ON m.id=g.id),
'godown', (SELECT coalesce(jsonb_agg(jsonb_build_object('id',coalesce(g.id,m.id),'name',CASE WHEN coalesce(g.id,m.id) IS NULL THEN 'Unassigned' ELSE coalesce(m.name,'Unresolved master') END,'code',m.code,'parent_id',m.region_id,'master_active',CASE WHEN m.id IS NULL THEN NULL ELSE true END)||coalesce(g.metrics,'{"registered":0,"active":0,"active_verified":0,"pending":0,"active_agencies":0,"active_star_agencies":0,"active_agency_network":0,"represented_districts":0,"represented_areas":0}'::jsonb) ORDER BY coalesce(g.id,m.id) NULLS LAST),'[]'::jsonb) FROM (SELECT godown_id AS id, jsonb_build_object('registered',count(*) FILTER (WHERE true),
'active',count(*) FILTER (WHERE lifecycle='ACTIVE'),
'active_verified',count(*) FILTER (WHERE lifecycle='ACTIVE' AND valid AND verification='VERIFIED'),
'pending',count(*) FILTER (WHERE lifecycle<>'INACTIVE' AND (effective_status<>'ACTIVE' OR verification<>'VERIFIED')),
'active_agencies',count(*) FILTER (WHERE lifecycle='ACTIVE' AND type_code='AGENCY'),
'active_star_agencies',count(*) FILTER (WHERE lifecycle='ACTIVE' AND type_code='STAR_AGENCY'),
'active_agency_network',count(*) FILTER (WHERE lifecycle='ACTIVE' AND type_code IN ('AGENCY','STAR_AGENCY')),
'represented_districts',count(DISTINCT district_id),
'represented_areas',count(DISTINCT area_id)) AS metrics FROM base GROUP BY godown_id) g FULL JOIN public.godowns m ON m.id=g.id),
'state', (SELECT coalesce(jsonb_agg(jsonb_build_object('id',coalesce(g.id,m.id),'name',CASE WHEN coalesce(g.id,m.id) IS NULL THEN 'Unassigned' ELSE coalesce(m.state_name,'Unresolved master') END,'code',NULL::text,'parent_id',m.region_id,'master_active',CASE WHEN m.id IS NULL THEN NULL ELSE m.is_active END)||coalesce(g.metrics,'{"registered":0,"active":0,"active_verified":0,"pending":0,"active_agencies":0,"active_star_agencies":0,"active_agency_network":0,"represented_districts":0,"represented_areas":0}'::jsonb) ORDER BY coalesce(g.id,m.id) NULLS LAST),'[]'::jsonb) FROM (SELECT state_id AS id, jsonb_build_object('registered',count(*) FILTER (WHERE true),
'active',count(*) FILTER (WHERE lifecycle='ACTIVE'),
'active_verified',count(*) FILTER (WHERE lifecycle='ACTIVE' AND valid AND verification='VERIFIED'),
'pending',count(*) FILTER (WHERE lifecycle<>'INACTIVE' AND (effective_status<>'ACTIVE' OR verification<>'VERIFIED')),
'active_agencies',count(*) FILTER (WHERE lifecycle='ACTIVE' AND type_code='AGENCY'),
'active_star_agencies',count(*) FILTER (WHERE lifecycle='ACTIVE' AND type_code='STAR_AGENCY'),
'active_agency_network',count(*) FILTER (WHERE lifecycle='ACTIVE' AND type_code IN ('AGENCY','STAR_AGENCY')),
'represented_districts',count(DISTINCT district_id),
'represented_areas',count(DISTINCT area_id)) AS metrics FROM base GROUP BY state_id) g FULL JOIN public.ei_debtor_state m ON m.id=g.id),
'district', (SELECT coalesce(jsonb_agg(jsonb_build_object('id',coalesce(g.id,m.id),'name',CASE WHEN coalesce(g.id,m.id) IS NULL THEN 'Unassigned' ELSE coalesce(m.district_name,'Unresolved master') END,'code',NULL::text,'parent_id',m.state_id,'master_active',CASE WHEN m.id IS NULL THEN NULL ELSE m.is_active END)||coalesce(g.metrics,'{"registered":0,"active":0,"active_verified":0,"pending":0,"active_agencies":0,"active_star_agencies":0,"active_agency_network":0,"represented_districts":0,"represented_areas":0}'::jsonb) ORDER BY coalesce(g.id,m.id) NULLS LAST),'[]'::jsonb) FROM (SELECT district_id AS id, jsonb_build_object('registered',count(*) FILTER (WHERE true),
'active',count(*) FILTER (WHERE lifecycle='ACTIVE'),
'active_verified',count(*) FILTER (WHERE lifecycle='ACTIVE' AND valid AND verification='VERIFIED'),
'pending',count(*) FILTER (WHERE lifecycle<>'INACTIVE' AND (effective_status<>'ACTIVE' OR verification<>'VERIFIED')),
'active_agencies',count(*) FILTER (WHERE lifecycle='ACTIVE' AND type_code='AGENCY'),
'active_star_agencies',count(*) FILTER (WHERE lifecycle='ACTIVE' AND type_code='STAR_AGENCY'),
'active_agency_network',count(*) FILTER (WHERE lifecycle='ACTIVE' AND type_code IN ('AGENCY','STAR_AGENCY')),
'represented_districts',count(DISTINCT district_id),
'represented_areas',count(DISTINCT area_id)) AS metrics FROM base GROUP BY district_id) g FULL JOIN public.ei_debtor_district m ON m.id=g.id),
'area', (SELECT coalesce(jsonb_agg(jsonb_build_object('id',coalesce(g.id,m.id),'name',CASE WHEN coalesce(g.id,m.id) IS NULL THEN 'Unassigned' ELSE coalesce(m.area_name,'Unresolved master') END,'code',NULL::text,'parent_id',m.district_id,'master_active',CASE WHEN m.id IS NULL THEN NULL ELSE m.is_active END)||coalesce(g.metrics,'{"registered":0,"active":0,"active_verified":0,"pending":0,"active_agencies":0,"active_star_agencies":0,"active_agency_network":0,"represented_districts":0,"represented_areas":0}'::jsonb) ORDER BY coalesce(g.id,m.id) NULLS LAST),'[]'::jsonb) FROM (SELECT area_id AS id, jsonb_build_object('registered',count(*) FILTER (WHERE true),
'active',count(*) FILTER (WHERE lifecycle='ACTIVE'),
'active_verified',count(*) FILTER (WHERE lifecycle='ACTIVE' AND valid AND verification='VERIFIED'),
'pending',count(*) FILTER (WHERE lifecycle<>'INACTIVE' AND (effective_status<>'ACTIVE' OR verification<>'VERIFIED')),
'active_agencies',count(*) FILTER (WHERE lifecycle='ACTIVE' AND type_code='AGENCY'),
'active_star_agencies',count(*) FILTER (WHERE lifecycle='ACTIVE' AND type_code='STAR_AGENCY'),
'active_agency_network',count(*) FILTER (WHERE lifecycle='ACTIVE' AND type_code IN ('AGENCY','STAR_AGENCY')),
'represented_districts',count(DISTINCT district_id),
'represented_areas',count(DISTINCT area_id)) AS metrics FROM base GROUP BY area_id) g FULL JOIN public.ei_debtor_area m ON m.id=g.id),
'debtor_type', (SELECT coalesce(jsonb_agg(jsonb_build_object('id',coalesce(g.id,m.id),'name',CASE WHEN coalesce(g.id,m.id) IS NULL THEN 'Unassigned' ELSE coalesce(m.name,'Unresolved master') END,'code',m.code,'parent_id',NULL::bigint,'master_active',CASE WHEN m.id IS NULL THEN NULL ELSE m.is_active END)||coalesce(g.metrics,'{"registered":0,"active":0,"active_verified":0,"pending":0,"active_agencies":0,"active_star_agencies":0,"active_agency_network":0,"represented_districts":0,"represented_areas":0}'::jsonb) ORDER BY coalesce(g.id,m.id) NULLS LAST),'[]'::jsonb) FROM (SELECT type_id AS id, jsonb_build_object('registered',count(*) FILTER (WHERE true),
'active',count(*) FILTER (WHERE lifecycle='ACTIVE'),
'active_verified',count(*) FILTER (WHERE lifecycle='ACTIVE' AND valid AND verification='VERIFIED'),
'pending',count(*) FILTER (WHERE lifecycle<>'INACTIVE' AND (effective_status<>'ACTIVE' OR verification<>'VERIFIED')),
'active_agencies',count(*) FILTER (WHERE lifecycle='ACTIVE' AND type_code='AGENCY'),
'active_star_agencies',count(*) FILTER (WHERE lifecycle='ACTIVE' AND type_code='STAR_AGENCY'),
'active_agency_network',count(*) FILTER (WHERE lifecycle='ACTIVE' AND type_code IN ('AGENCY','STAR_AGENCY')),
'represented_districts',count(DISTINCT district_id),
'represented_areas',count(DISTINCT area_id)) AS metrics FROM base GROUP BY type_id) g FULL JOIN public.ei_debtor_type m ON m.id=g.id)),
    'mandatory',(SELECT coalesce(jsonb_agg(jsonb_build_object('field',f.field,'denominator',q.denominator,'recorded',q.denominator-q.missing,'missing',q.missing,'register_missing',q.register_missing) ORDER BY f.ord),'[]'::jsonb) FROM unnest(ARRAY['region','godown','state','district','area','debtor_type']::text[]) WITH ORDINALITY f(field,ord) CROSS JOIN LATERAL (SELECT count(*)  AS denominator,count(*) FILTER (WHERE f.field=ANY(missing_mandatory)) AS missing,count(*) FILTER (WHERE f.field=ANY(missing_mandatory)) AS register_missing FROM base) q),
    'optional',(SELECT coalesce(jsonb_agg(jsonb_build_object('field',f.field,'denominator',q.denominator,'recorded',q.denominator-q.missing,'missing',q.missing,'register_missing',q.register_missing) ORDER BY f.ord),'[]'::jsonb) FROM unnest(ARRAY['business_name','contact_person','phone','alternate_phone','email','address','postal_code','gstin']::text[]) WITH ORDINALITY f(field,ord) CROSS JOIN LATERAL (SELECT count(*) FILTER (WHERE has_profile) AS denominator,count(*) FILTER (WHERE has_profile AND f.field=ANY(missing_optional)) AS missing,count(*) FILTER (WHERE f.field=ANY(missing_optional)) AS register_missing FROM base) q)
  ) INTO result;
  RETURN result;
END;
$function$;
REVOKE ALL ON FUNCTION public.ei_debtor_kyc_overview() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ei_debtor_kyc_overview() TO authenticated;
COMMENT ON FUNCTION public.ei_debtor_kyc_overview() IS 'Non-financial management aggregates; same KYC view capability and effective classification as canonical register. Optional coverage denominator is existing profiles; register_missing includes missing profiles.';
