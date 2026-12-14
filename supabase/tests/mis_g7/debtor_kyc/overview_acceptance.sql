-- Execute as a privileged test operator against a migrated database, preferably isolated.
-- The outer transaction rolls back all synthetic permissions. No debtor data is mutated.
BEGIN;
DO $suite$
DECLARE actor uuid:=gen_random_uuid(); o jsonb; other jsonb; r jsonb; g record; f jsonb; k text; n bigint; checks int:=0; started timestamptz; elapsed numeric; sample jsonb; id bigint; selector text; arg text; total bigint; status text; perm text;
BEGIN
IF has_function_privilege('anon','public.ei_debtor_kyc_overview()','EXECUTE') OR NOT has_function_privilege('authenticated','public.ei_debtor_kyc_overview()','EXECUTE') THEN RAISE EXCEPTION 'ACL mismatch'; END IF; checks:=checks+2;
PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
SET LOCAL ROLE authenticated;
BEGIN PERFORM public.ei_debtor_kyc_overview(); RAISE EXCEPTION 'No access accepted'; EXCEPTION WHEN insufficient_privilege THEN checks:=checks+1; END;
RESET ROLE;
INSERT INTO public.user_permissions_canonical(user_id,target,can_view,can_edit) VALUES(actor,'module:executive-mis-dashboard',true,false),(actor,'role:ei-lens-finance',true,false),(actor,'role:ei-debtor-master',true,false);
SET LOCAL ROLE authenticated;
BEGIN PERFORM public.ei_debtor_kyc_overview(); RAISE EXCEPTION 'Finance or master alone accepted'; EXCEPTION WHEN insufficient_privilege THEN checks:=checks+1; END;
RESET ROLE;
DELETE FROM public.user_permissions_canonical WHERE user_id=actor;
INSERT INTO public.user_permissions_canonical(user_id,target,can_view,can_edit) VALUES(actor,'module:debtor-kyc',true,false);
SET LOCAL ROLE authenticated;
started:=clock_timestamp(); o:=public.ei_debtor_kyc_overview(); elapsed:=extract(epoch from clock_timestamp()-started)*1000;
r:=public.ei_debtor_kyc_register_page(p_limit=>1);
FOREACH k IN ARRAY ARRAY['registered','active_verified','pending','draft','review','no_profile','inactive','invalid_active'] LOOP
IF o->'summary'->k IS DISTINCT FROM r->'summary'->k THEN RAISE EXCEPTION 'summary mismatch %',k; END IF; checks:=checks+1; END LOOP;
IF o->'summary'->'classification_incomplete' IS DISTINCT FROM r->'summary'->'incomplete_classification' THEN RAISE EXCEPTION 'invalid mismatch'; END IF; checks:=checks+1;
total:=(o#>>'{summary,registered}')::bigint;
IF total<>(o#>>'{summary,active}')::bigint+(o#>>'{summary,draft}')::bigint+(o#>>'{summary,inactive}')::bigint+(o#>>'{summary,no_profile}')::bigint THEN RAISE EXCEPTION 'lifecycle arithmetic'; END IF; checks:=checks+1;
IF total<>(o#>>'{summary,classification_valid}')::bigint+(o#>>'{summary,classification_incomplete}')::bigint OR total<>(o#>>'{summary,all_fields_populated}')::bigint+(o#>>'{summary,mandatory_missing}')::bigint THEN RAISE EXCEPTION 'classification arithmetic'; END IF; checks:=checks+2;
IF total<>(o#>>'{summary,verified}')::bigint+(o#>>'{summary,unverified}')::bigint+(o#>>'{summary,review}')::bigint+(o#>>'{summary,no_profile}')::bigint THEN RAISE EXCEPTION 'verification arithmetic'; END IF; checks:=checks+1;
FOR g IN SELECT * FROM jsonb_each(o->'groups') LOOP
FOREACH k IN ARRAY ARRAY['registered','active','active_verified','pending','active_agencies','active_star_agencies','active_agency_network'] LOOP
SELECT coalesce(sum((x->>k)::bigint),0) INTO n FROM jsonb_array_elements(g.value) x;
IF n<>(o->'summary'->>k)::bigint THEN RAISE EXCEPTION 'group mismatch % %',g.key,k; END IF; checks:=checks+1; END LOOP;
arg:=CASE WHEN g.key='debtor_type' THEN 'type' ELSE g.key END;
selector:=g.key;
-- Every type plus one populated and the unassigned bucket per other dimension.
FOR sample IN SELECT value FROM jsonb_array_elements(g.value) WHERE g.key='debtor_type' OR value->>'id' IS NULL OR value->>'id'=(SELECT v->>'id' FROM jsonb_array_elements(g.value) v WHERE v->>'id' IS NOT NULL ORDER BY (v->>'registered')::bigint DESC LIMIT 1) LOOP
 id:=(sample->>'id')::bigint;
 FOREACH k IN ARRAY ARRAY['registered','active','active_verified','pending'] LOOP
 status:=CASE k WHEN 'active' THEN 'ACTIVE' WHEN 'active_verified' THEN 'ACTIVE' WHEN 'pending' THEN 'PENDING' ELSE 'all' END;
 IF id IS NULL THEN
 r:=public.ei_debtor_kyc_register_page(p_limit=>1,p_missing_fields=>ARRAY[selector],p_lifecycle=>status,p_verification=>CASE WHEN k='active_verified' THEN 'VERIFIED' ELSE 'all' END,p_completeness=>CASE WHEN k='active_verified' THEN 'complete' ELSE 'all' END);
 ELSE
 EXECUTE format('SELECT public.ei_debtor_kyc_register_page(p_limit=>1,%I=>%s,p_lifecycle=>%L,p_verification=>%L,p_completeness=>%L)','p_'||arg||'_id',id,status,CASE WHEN k='active_verified' THEN 'VERIFIED' ELSE 'all' END,CASE WHEN k='active_verified' THEN 'complete' ELSE 'all' END) INTO r;
 END IF;
 IF r->'total_rows' IS DISTINCT FROM sample->k THEN RAISE EXCEPTION 'drilldown mismatch % % %',g.key,id,k; END IF; checks:=checks+1;
 END LOOP;
END LOOP;
END LOOP;
FOR f IN SELECT value FROM jsonb_array_elements((o->'mandatory')||(o->'optional')) LOOP
r:=public.ei_debtor_kyc_register_page(p_limit=>1,p_missing_fields=>ARRAY[f->>'field']);
IF r->'total_rows' IS DISTINCT FROM f->'register_missing' THEN RAISE EXCEPTION 'missing field mismatch %',f->>'field'; END IF;
IF (f->>'recorded')::bigint+(f->>'missing')::bigint<>(f->>'denominator')::bigint THEN RAISE EXCEPTION 'coverage arithmetic'; END IF; checks:=checks+2; END LOOP;
IF public.ei_debtor_kyc_register_page(p_limit=>1,p_missing_fields=>ARRAY['region','godown','state','district','area','debtor_type'])->'total_rows' IS DISTINCT FROM o#>'{summary,mandatory_missing}' THEN RAISE EXCEPTION 'mandatory missing filter'; END IF; checks:=checks+1;
IF public.ei_debtor_kyc_register_page(p_limit=>1,p_missing_fields=>ARRAY['region','godown','state','district','area'])->'total_rows' IS DISTINCT FROM o#>'{summary,unassigned_geography}' THEN RAISE EXCEPTION 'geographic missing filter'; END IF; checks:=checks+1;
IF public.ei_debtor_kyc_register_page(p_limit=>1,p_lifecycle=>'ACTIVE',p_completeness=>'incomplete')->'total_rows' IS DISTINCT FROM o#>'{summary,invalid_active}' THEN RAISE EXCEPTION 'invalid active filter'; END IF; checks:=checks+1;
RESET ROLE;
INSERT INTO public.user_permissions_canonical(user_id,target,can_view,can_edit) VALUES(actor,'module:executive-mis-dashboard',true,false),(actor,'role:ei-debtor-kyc',true,false),(actor,'role:ei-lens-finance',true,false);
SET LOCAL ROLE authenticated;
IF NOT app_private.ei_has_capability('role:ei-lens-finance') THEN RAISE EXCEPTION 'Finance fixture absent'; END IF;
other:=public.ei_debtor_kyc_overview();
IF (other-'as_of') IS DISTINCT FROM (o-'as_of') THEN RAISE EXCEPTION 'Finance altered overview'; END IF; checks:=checks+1;
RESET ROLE;
DELETE FROM public.user_permissions_canonical WHERE user_id=actor AND target='module:debtor-kyc';
SET LOCAL ROLE authenticated;
IF (public.ei_debtor_kyc_overview()-'as_of') IS DISTINCT FROM (o-'as_of') THEN RAISE EXCEPTION 'EI entry parity failed'; END IF; checks:=checks+1;
PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated','is_anonymous',true)::text,true);
BEGIN PERFORM public.ei_debtor_kyc_overview(); RAISE EXCEPTION 'Anonymous JWT accepted'; EXCEPTION WHEN insufficient_privilege THEN checks:=checks+1; END;
RESET ROLE;
PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
DELETE FROM public.user_permissions_canonical WHERE user_id=actor AND target='role:ei-debtor-kyc';
SET LOCAL ROLE authenticated;
BEGIN PERFORM public.ei_debtor_kyc_overview(); RAISE EXCEPTION 'Revoked access accepted'; EXCEPTION WHEN insufficient_privilege THEN checks:=checks+1; END;
RESET ROLE;
PERFORM set_config('kyc.overview_receipt',jsonb_build_object('checks',checks,'overview_ms',elapsed,'summary',o->'summary','types',o#>'{groups,debtor_type}','godowns',o#>'{groups,godown}')::text,true);
END $suite$;
SELECT current_setting('kyc.overview_receipt')::jsonb AS receipt;
ROLLBACK;
