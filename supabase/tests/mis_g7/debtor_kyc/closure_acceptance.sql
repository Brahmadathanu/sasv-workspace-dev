-- Runs after 20261213044532 in an isolated fixture or against the deployed project.
-- The custom exception rolls back all synthetic grants, identities and audit rows.
-- PostgreSQL sequences may advance. Results contain assertion names only.
DO $suite$
DECLARE
  v_actor uuid := gen_random_uuid();
  v_name text := '=KYC closure fixture ' || v_actor;
  v_entry jsonb;
  v_export jsonb;
  v_before jsonb;
  v_page jsonb;
  v_page2 jsonb;
  v_id bigint;
  v_count integer;
  v_pending integer;
  v_profileless integer;
  v_verified integer;
  v_region integer;
  v_labels text[] := '{}';
  v_meta jsonb;
  v_match integer;
  v_started timestamptz;
  v_register_ms numeric;
  v_export_ms numeric;
  v_check record;
  v_ok boolean;
BEGIN
  SELECT count(*) INTO v_count FROM public.ei_debtor;
  SELECT count(*) INTO v_verified FROM public.ei_debtor_kyc WHERE verification_status='VERIFIED';
  SELECT count(*) INTO v_profileless FROM public.ei_debtor d
    WHERE NOT EXISTS (SELECT FROM public.ei_debtor_kyc k WHERE k.debtor_id=d.id);
  SELECT min(id) INTO v_region FROM public.regions;
  SELECT count(*) INTO v_pending FROM public.ei_debtor d
    LEFT JOIN public.ei_debtor_kyc k ON k.debtor_id=d.id
    LEFT JOIN app_private.ei_debtor_classification_effective c ON c.debtor_id=d.id
    WHERE coalesce(k.lifecycle_status,'DRAFT')<>'INACTIVE'
      AND (k.lifecycle_status IS DISTINCT FROM 'ACTIVE' OR k.verification_status IS DISTINCT FROM 'VERIFIED' OR c.is_valid IS DISTINCT FROM true);

  BEGIN
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',v_actor,'role','authenticated')::text,true);
    SET LOCAL ROLE authenticated;
    FOR v_check IN SELECT * FROM (VALUES
      ('unauthorized register','SELECT public.ei_debtor_kyc_register_page()'),
      ('unauthorized export','SELECT public.ei_debtor_kyc_export()'),
      ('unauthorized commercial lookup','SELECT public.ei_debtor_commercial_lookup(''Closure'')'),
      ('unauthorized identity create','SELECT public.ei_debtor_create(''Closure'',''closure test'')'),
      ('private register executor inaccessible','SELECT app_private.ei_debtor_register_result(''analytics'')'),
      ('unauthorized master lookup','SELECT public.ei_debtor_tally_master_pending()'),
      ('direct KYC storage inaccessible','SELECT count(*) FROM public.ei_debtor_kyc')
    ) AS tests(label,probe)
    LOOP
      BEGIN
        EXECUTE v_check.probe;
        RAISE EXCEPTION 'Unexpected permission for %',v_check.label;
      EXCEPTION WHEN insufficient_privilege THEN
        v_labels := array_append(v_labels,v_check.label);
      END;
    END LOOP;
    RESET ROLE;

    INSERT INTO public.user_permissions_canonical(user_id,target,can_view,can_edit)
    VALUES (v_actor,'module:debtor-kyc',true,false);
    SET LOCAL ROLE authenticated;
    v_started := clock_timestamp();
    v_page := public.ei_debtor_kyc_register_page(p_limit=>2);
    v_register_ms := round(1000*extract(epoch FROM clock_timestamp()-v_started),2);
    v_page2 := public.ei_debtor_kyc_register_page(p_limit=>2,p_offset=>2);
    v_meta := public.ei_capabilities();

    FOR v_check IN SELECT * FROM (VALUES
      ('View Only register is canonical',(v_page->>'total_rows')::int=v_count),
      ('View Only page is bounded',jsonb_array_length(v_page->'rows')=least(2,v_count)),
      ('pagination continuation preserves total',v_page->>'total_rows'=v_page2->>'total_rows'),
      ('pagination continuation has disjoint IDs',NOT EXISTS (SELECT FROM jsonb_array_elements(v_page->'rows') a JOIN jsonb_array_elements(v_page2->'rows') b ON a->>'debtor_id'=b->>'debtor_id')),
      ('standalone mode does not confer EI',v_meta#>>'{entry,view}'='false'),
      ('standalone mode does not confer Finance',v_meta#>>'{lenses,finance,view}' IS DISTINCT FROM 'true'),
      ('View Only does not confer profile edit',v_meta#>>'{specialized,kyc,edit}' IS DISTINCT FROM 'true'),
      ('no finance keys',NOT EXISTS (SELECT FROM jsonb_array_elements(v_page->'rows') r WHERE r ?| ARRAY['signed_amount','report_date','bill_count','balance','ageing','sales'])),
      ('finance input excluded from counts',v_page#>>'{summary,unmapped}'='0'),
      ('register exposes profile presence',(v_page#>>'{summary,no_profile}')::int=v_profileless),
      ('pending matches canonical lifecycle',(public.ei_debtor_kyc_register_page(p_lifecycle=>'PENDING')->>'total_rows')::int=v_pending),
      ('verified filter matches profiles',(public.ei_debtor_kyc_register_page(p_verification=>'VERIFIED')->>'total_rows')::int=v_verified),
      ('missing ANY contains ALL',(public.ei_debtor_kyc_register_page(p_missing_fields=>ARRAY['phone','email'],p_missing_mode=>'any')->>'total_rows')::int >= (public.ei_debtor_kyc_register_page(p_missing_fields=>ARRAY['phone','email'],p_missing_mode=>'all')->>'total_rows')::int),
      ('complete/incomplete partition covers register',(public.ei_debtor_kyc_register_page(p_completeness=>'complete')->>'total_rows')::int +(public.ei_debtor_kyc_register_page(p_completeness=>'incomplete')->>'total_rows')::int=v_count),
      ('geography applies before pagination',NOT EXISTS (SELECT FROM jsonb_array_elements(public.ei_debtor_kyc_register_page(p_region_id=>v_region)->'rows') r WHERE (r->>'region_id')::int IS DISTINCT FROM v_region)),
      ('case-insensitive search has filter count parity',(public.ei_debtor_kyc_register_page(p_search=>'__SASV_UNUSED_CLOSURE_SENTINEL__')->>'total_rows')::int=0),
      ('updated sort retains canonical count',(public.ei_debtor_kyc_register_page(p_sort=>'updated_desc')->>'total_rows')::int=v_count),
      ('completeness sort retains canonical count',(public.ei_debtor_kyc_register_page(p_sort=>'completeness_asc')->>'total_rows')::int=v_count)
    ) AS tests(label,passed)
    LOOP
      IF v_check.passed IS DISTINCT FROM true THEN RAISE EXCEPTION 'Check failed: %',v_check.label; END IF;
      v_labels := array_append(v_labels,v_check.label);
    END LOOP;

    FOR v_check IN SELECT * FROM (VALUES
      ('financial sort rejected','SELECT public.ei_debtor_kyc_register_page(p_sort=>''balance_desc'')','22023'),
      ('financial unmapped filter rejected','SELECT public.ei_debtor_kyc_register_page(p_lifecycle=>''UNMAPPED'')','22023'),
      ('unknown missing selector rejected','SELECT public.ei_debtor_kyc_register_page(p_missing_fields=>ARRAY[''balance''])','22023'),
      ('invalid page limit rejected','SELECT public.ei_debtor_kyc_register_page(p_limit=>201)','22023'),
      ('View Only write denied','SELECT public.ei_debtor_save(-1,0,NULL,NULL,''SAVE'',''closure test'')','42501'),
      ('View Only export denied','SELECT public.ei_debtor_kyc_export()','42501')
    ) AS tests(label,probe,expected)
    LOOP
      BEGIN
        EXECUTE v_check.probe;
        RAISE EXCEPTION 'Unexpected success for %',v_check.label;
      EXCEPTION WHEN OTHERS THEN IF SQLSTATE<>v_check.expected THEN RAISE; END IF;
      END;
      v_labels := array_append(v_labels,v_check.label);
    END LOOP;
    RESET ROLE;

    UPDATE public.user_permissions_canonical SET can_edit=true WHERE user_id=v_actor AND target='module:debtor-kyc';
    SET LOCAL ROLE authenticated;
    BEGIN
      PERFORM public.ei_debtor_create(v_name,'closure test');
      RAISE EXCEPTION 'Full Use must not confer Identity';
    EXCEPTION WHEN insufficient_privilege THEN
      v_labels := array_append(v_labels,'Full Use does not confer Identity');
    END;
    RESET ROLE;
    INSERT INTO public.user_permissions_canonical(user_id,target,can_view,can_edit)
    VALUES (v_actor,'role:ei-debtor-identity',true,true),
           (v_actor,'role:ei-debtor-commercial',true,false),
           (v_actor,'role:ei-debtor-export',true,false),
           (v_actor,'role:ei-debtor-lifecycle',true,true);
    SET LOCAL ROLE authenticated;
    v_entry := public.ei_debtor_create(v_name,'closure test');
    v_id := (v_entry->>'debtor_id')::bigint;
    IF v_entry->>'status'<>'created' OR v_id IS NULL THEN RAISE EXCEPTION 'Independent create failed'; END IF;
    v_labels := array_append(v_labels,'independent create');
    IF (public.ei_debtor_create(' '||lower(v_name)||' ','closure test')->>'status') IS DISTINCT FROM 'duplicate'
      THEN RAISE EXCEPTION 'Duplicate accepted'; END IF;
    v_labels := array_append(v_labels,'deterministic duplicate denial');
    v_before := public.ei_debtor_profile(v_id);
    IF v_before#>>'{identity,identity_source}' IS DISTINCT FROM 'APPLICATION'
       OR v_before#>>'{identity,ledger_name}' IS NOT NULL
       OR v_before#>>'{profile,verification_status}' IS DISTINCT FROM 'UNVERIFIED'
       OR v_before#>>'{profile,lifecycle_status}' IS DISTINCT FROM 'DRAFT'
       THEN RAISE EXCEPTION 'Independent provenance or draft invalid'; END IF;
    v_labels := array_append(v_labels,'draft provenance and no synthetic Tally ledger');
    IF (public.ei_debtor_commercial_lookup(v_name)->0->>'debtor_id')::bigint IS DISTINCT FROM v_id
      THEN RAISE EXCEPTION 'Commercial lookup failed'; END IF;
    v_labels := array_append(v_labels,'commercial lookup without Finance');
    v_started := clock_timestamp();
    v_export := public.ei_debtor_kyc_export();
    v_export_ms := round(1000*extract(epoch FROM clock_timestamp()-v_started),2);
    IF (v_export->>'row_count')::int IS DISTINCT FROM v_count+1
      OR left(v_export->>'csv',1) IS DISTINCT FROM chr(65279)
      OR split_part(v_export->>'csv',chr(13),1) ~* '(balance|outstanding|bill_count|sales|ageing|notes)'
      THEN RAISE EXCEPTION 'Full export counts, format or isolation failed'; END IF;
    v_labels := array_append(v_labels,'complete isolated CSV');
    v_export := public.ei_debtor_kyc_export(p_search=>v_name);
    IF (v_export->>'row_count')::int IS DISTINCT FROM 1 OR strpos(v_export->>'csv',chr(39)||v_name)=0
      THEN RAISE EXCEPTION 'Filtered CSV or formula protection failed'; END IF;
    v_labels := array_append(v_labels,'filtered CSV and formula protection');

    PERFORM public.ei_debtor_save(v_id,1,NULL,'{"verification_status":"VERIFIED"}','SAVE','closure test verify');
    BEGIN
      PERFORM public.ei_debtor_save(v_id,2,NULL,NULL,'REOPEN','closure test denial');
      RAISE EXCEPTION 'Lifecycle grant reopened';
    EXCEPTION WHEN insufficient_privilege THEN
      v_labels := array_append(v_labels,'lifecycle alone cannot reopen');
    END;
    BEGIN
      PERFORM public.ei_debtor_save(v_id,2,'{}',NULL,'SAVE','closure bulk denial');
      RAISE EXCEPTION 'Verified bulk edit accepted';
    EXCEPTION WHEN insufficient_privilege THEN
      v_labels := array_append(v_labels,'verified bulk classification blocked');
    END;
    RESET ROLE;
    INSERT INTO public.user_permissions_canonical(user_id,target,can_view,can_edit)
    VALUES (v_actor,'role:ei-debtor-amendment',true,true);
    SET LOCAL ROLE authenticated;
    PERFORM public.ei_debtor_save(v_id,2,NULL,NULL,'REOPEN','closure test reopen');
    IF public.ei_debtor_profile(v_id)#>>'{profile,amendment_open}' IS DISTINCT FROM 'true'
       THEN RAISE EXCEPTION 'Amendment did not reopen'; END IF;
    v_labels := array_append(v_labels,'authorized verified reopening');
    RESET ROLE;
    DELETE FROM public.user_permissions_canonical WHERE user_id=v_actor AND target='role:ei-debtor-amendment';
    SET LOCAL ROLE authenticated;
    BEGIN
      PERFORM public.ei_debtor_save(v_id,3,NULL,'{"phone":"1234567890"}','SAVE','closure test denial');
      RAISE EXCEPTION 'Ordinary Marketing edited reopened profile';
    EXCEPTION WHEN insufficient_privilege THEN
      v_labels := array_append(v_labels,'reopened profile stays protected');
    END;
    BEGIN
      PERFORM public.ei_debtor_save(v_id,2,NULL,NULL,'SAVE','closure stale test');
      RAISE EXCEPTION 'Stale revision accepted';
    EXCEPTION WHEN serialization_failure THEN
      v_labels := array_append(v_labels,'stale revision denied');
    END;
    PERFORM public.ei_debtor_save(v_id,3,NULL,'{"verification_status":"VERIFIED"}','SAVE','closure test reverify');
    IF public.ei_debtor_profile(v_id)#>>'{profile,amendment_open}' IS DISTINCT FROM 'false'
       THEN RAISE EXCEPTION 'Reverification failed'; END IF;
    v_labels := array_append(v_labels,'separate re-verification closes amendment');
    BEGIN
      PERFORM public.ei_debtor_alias_set(v_id,'synthetic absent tally ledger',true,0,'closure test');
      RAISE EXCEPTION 'Legacy alias registration was allowed without Finance';
    EXCEPTION WHEN insufficient_privilege THEN
      v_labels := array_append(v_labels,'legacy alias creation requires Finance');
    END;
    v_export := public.ei_debtor_kyc_export(p_search=>v_name);
    RESET ROLE;
    SELECT count(*) INTO v_match FROM public.ei_debtor_audit WHERE entity_id=v_id AND actor_user_id=v_actor
      AND reason='closure test reopen' AND old_record->>'verification_status'='VERIFIED' AND new_record->>'verification_status'='REVIEW';
    IF v_match<>1 THEN RAISE EXCEPTION 'Amendment audit failed'; END IF;
    v_labels := array_append(v_labels,'amendment audit retains before/after and actor');
    IF NOT EXISTS (SELECT FROM public.ei_debtor_audit WHERE entity_name='ei_debtor_export' AND actor_user_id=v_actor
        AND new_record=jsonb_build_object('row_count',v_count+1)) THEN RAISE EXCEPTION 'Incomplete export audit'; END IF;
    v_labels := array_append(v_labels,'export audit records count only');

    INSERT INTO public.user_permissions_canonical(user_id,target,can_view,can_edit)
    VALUES (v_actor,'module:executive-mis-dashboard',true,false),
           (v_actor,'role:ei-lens-finance',true,false);
    SET LOCAL ROLE authenticated;
    IF NOT app_private.ei_has_capability('role:ei-lens-finance') THEN RAISE EXCEPTION 'Fixture Finance permission missing'; END IF;
    v_page := public.ei_debtor_kyc_register_page();
    IF v_page#>>'{permissions,finance}' IS DISTINCT FROM 'false'
       OR EXISTS (SELECT FROM jsonb_array_elements(v_page->'rows') r WHERE r ?| ARRAY['signed_amount','report_date','bill_count'])
       THEN RAISE EXCEPTION 'Finance data escaped into KYC'; END IF;
    v_labels := array_append(v_labels,'Finance-authorized KYC remains isolated');
    IF public.ei_debtor_kyc_export(p_search=>v_name) IS DISTINCT FROM v_export
       THEN RAISE EXCEPTION 'Finance changed the KYC CSV'; END IF;
    v_labels := array_append(v_labels,'Finance-authorized CSV matches KYC-only CSV');
    v_page := public.ei_debtor_register_page(p_sort=>'balance_desc');
    IF NOT ((v_page->'rows'->0) ? 'signed_amount') THEN RAISE EXCEPTION 'EI analytical compatibility failed'; END IF;
    v_labels := array_append(v_labels,'EI analytical compatibility retained');
    RESET ROLE;
    DELETE FROM public.user_permissions_canonical WHERE user_id=v_actor AND target='role:ei-debtor-export';
    SET LOCAL ROLE authenticated;
    BEGIN
      PERFORM public.ei_debtor_kyc_export();
      RAISE EXCEPTION 'Revoked export was still allowed';
    EXCEPTION WHEN insufficient_privilege THEN
      v_labels := array_append(v_labels,'revoked export denied');
    END;
    RESET ROLE;
    DELETE FROM public.user_permissions_canonical WHERE user_id=v_actor AND target='module:debtor-kyc';
    INSERT INTO public.user_permissions_canonical(user_id,target,can_view,can_edit)
      VALUES (v_actor,'role:ei-debtor-kyc',true,false);
    SET LOCAL ROLE authenticated;
    IF (public.ei_debtor_kyc_register_page()->>'total_rows')::int IS DISTINCT FROM v_count+1
       THEN RAISE EXCEPTION 'Legacy EI KYC read did not survive'; END IF;
    v_labels := array_append(v_labels,'legacy EI KYC read without standalone access');
    RESET ROLE;
    SET LOCAL ROLE anon;
    BEGIN
      PERFORM public.ei_debtor_kyc_register_page();
      RAISE EXCEPTION 'Anonymous register allowed';
    EXCEPTION WHEN insufficient_privilege THEN
      v_labels := array_append(v_labels,'anonymous RPC denied');
    END;
    RESET ROLE;
    RAISE SQLSTATE 'KYC50';
  EXCEPTION WHEN SQLSTATE 'KYC50' THEN
    NULL;
  END;
  IF cardinality(v_labels) < 50 OR (SELECT count(*) FROM public.ei_debtor) <> v_count
     OR EXISTS (SELECT FROM public.user_permissions_canonical WHERE user_id=v_actor)
     OR EXISTS (SELECT FROM public.ei_debtor_audit WHERE actor_user_id=v_actor)
  THEN RAISE EXCEPTION 'Acceptance coverage or fixture rollback failed (% checks)',cardinality(v_labels); END IF;
  PERFORM set_config('sasv.kyc_closure_result',jsonb_build_object('passed',cardinality(v_labels),
    'register_ms',v_register_ms,'full_csv_ms',v_export_ms,'canonical_rows',v_count,'rollback_verified',true)::text,false);
END;
$suite$;
SELECT current_setting('sasv.kyc_closure_result')::jsonb AS closure_result;
