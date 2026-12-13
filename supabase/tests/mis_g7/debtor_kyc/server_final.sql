\set ON_ERROR_STOP on
BEGIN;

INSERT INTO public.user_permissions_canonical (user_id,target,can_view,can_edit)
SELECT ('00000000-0000-0000-0000-'||lpad(actor::text,12,'0'))::uuid,target,true,can_edit
FROM (VALUES
  (11,'module:debtor-kyc',false),
  (12,'module:debtor-kyc',true),
  (13,'module:debtor-kyc',true),
  (13,'role:ei-debtor-identity',true),
  (13,'role:ei-debtor-amendment',true),
  (13,'role:ei-debtor-export',false),
  (14,'module:debtor-kyc',true),
  (14,'role:ei-debtor-lifecycle',true),
  (15,'module:debtor-kyc',false),
  (15,'module:executive-mis-dashboard',false),
  (15,'role:ei-lens-finance',false),
  (16,'module:executive-mis-dashboard',false),
  (16,'role:ei-debtor-commercial',true)
) AS grants(actor,target,can_edit);

SELECT fixture.claim(11);
SET ROLE authenticated;
SELECT fixture.check('standalone View Only can read KYC',
  (public.ei_debtor_kyc_register_page()->>'total_rows')::integer>0);
SELECT fixture.check('standalone access leaves EI entry closed',
  NOT app_private.ei_has_capability(NULL));
SELECT fixture.denied('KYC View Only cannot export',
  $$SELECT public.ei_debtor_kyc_export()$$);
SELECT fixture.denied('KYC register rejects Finance sorting',
  $$SELECT public.ei_debtor_kyc_register_page(p_sort=>'balance_desc')$$,'22023');
SELECT fixture.denied('KYC register rejects Finance-derived unmapped population',
  $$SELECT public.ei_debtor_kyc_register_page(p_lifecycle=>'UNMAPPED')$$,'22023');
SELECT fixture.denied('authenticated cannot invoke register internals',
  $$SELECT app_private.ei_debtor_register_result('analytics')$$);
SELECT fixture.claim(17);
SELECT fixture.denied('no-access user cannot read KYC',$$SELECT public.ei_debtor_kyc_register_page()$$);
SELECT fixture.claim(15);
SELECT fixture.check('Finance user KYC has no amount, date or bill count',
  NOT ((public.ei_debtor_kyc_register_page()->'rows'->0) ?| ARRAY['signed_amount','report_date','bill_count']));
SELECT fixture.check('Finance user keeps analytical projection',
  (public.ei_debtor_register_page(p_sort=>'balance_desc')->'rows'->0) ? 'signed_amount');
SELECT fixture.claim(16);
SELECT fixture.check('commercial-only staff can find a debtor',jsonb_array_length(public.ei_debtor_commercial_lookup('Alpha'))=1);
SELECT fixture.denied('commercial-only query reveals no profile access',
  $$SELECT public.ei_debtor_profile(1) WHERE NOT false$$,'42501');
RESET ROLE;

SELECT fixture.claim(12);
SET ROLE authenticated;
SELECT fixture.denied('Marketing Full Use alone cannot register an identity',
  $$SELECT public.ei_debtor_register('Alpha','test')$$);
SELECT fixture.denied('Marketing Full Use alone cannot create an identity',
  $$SELECT public.ei_debtor_create('Test independent','test')$$);
SELECT fixture.denied('Marketing Full Use alone cannot link an alias',
  $$SELECT public.ei_debtor_alias_set(1,'Alpha',true,0,'test')$$);
SELECT fixture.claim(13);
SELECT fixture.check('independent creation returns a canonical ID',
  (public.ei_debtor_create('=Synthetic Independent','test')->>'status')='created');
SELECT fixture.check('duplicate response returns an existing candidate',
  jsonb_array_length(public.ei_debtor_create(' =synthetic independent ','duplicate test')->'candidates')=1);
SELECT fixture.check('export returns complete filtered dataset and protects formula cells',
  (public.ei_debtor_kyc_export(p_search=>'Synthetic Independent')->>'csv') LIKE '%''=Synthetic Independent%');
SELECT fixture.check('export whole-set count matches unpaged register count',
  (public.ei_debtor_kyc_export()->>'row_count')=(public.ei_debtor_kyc_register_page(p_limit=>1)->>'total_rows'));
RESET ROLE;

SELECT id AS debtor_id FROM public.ei_debtor WHERE canonical_name='=Synthetic Independent' \gset
SELECT fixture.check('independent identity has no Tally ledger or alias',
  (SELECT ledger_name IS NULL AND identity_source='APPLICATION' FROM public.ei_debtor WHERE id=:debtor_id)
  AND NOT EXISTS (SELECT FROM public.ei_debtor_alias WHERE debtor_id=:debtor_id));
SET ROLE service_role;
SELECT public.ei_debtor_tally_master_observe('fixture-company','fixture-ledger','=Synthetic Independent');
SELECT public.ei_debtor_tally_master_observe('fixture-company','fixture-ledger','=Synthetic Independent');
RESET ROLE;
SELECT fixture.claim(13);
SET ROLE authenticated;
SELECT fixture.check('authoritative master is visible without Finance and repeat ingestion is idempotent',
  public.ei_debtor_tally_master_pending()->'rows'->0 @> '{"revision":1}');
SELECT fixture.denied('master reconciliation cannot create an exact duplicate',
  $$SELECT public.ei_debtor_tally_master_reconcile('fixture-company','fixture-ledger',1,NULL,'duplicate test')$$,'23505');
SELECT public.ei_debtor_tally_master_reconcile('fixture-company','fixture-ledger',1,:debtor_id,'test linking');
SELECT fixture.check('reconciled master is removed from pending',
  (public.ei_debtor_tally_master_pending()->>'total_rows')::integer=0);
SELECT fixture.denied('non-service caller cannot inject a master observation',
  $$SELECT public.ei_debtor_tally_master_observe('fixture-company','fixture-ledger','fake')$$);
RESET ROLE;
SELECT fixture.check('external linking retains application provenance and maps the real alias',
  EXISTS (SELECT FROM public.ei_debtor d JOIN public.ei_debtor_alias a ON a.debtor_id=d.id
          WHERE d.id=:debtor_id AND d.identity_source='APPLICATION' AND d.ledger_name IS NULL
          AND a.party_key='=synthetic independent' AND a.is_active));
SELECT fixture.check('export audit records count without personal data',
  (SELECT new_record=jsonb_build_object('row_count',1) FROM public.ei_debtor_audit
   WHERE entity_name='ei_debtor_export' ORDER BY id LIMIT 1));

SELECT fixture.claim(14);
SELECT app_private.ei_debtor_set_reason('synthetic active classification');
SELECT id AS district_id FROM public.ei_debtor_district WHERE district_name='Thrissur' \gset
INSERT INTO public.ei_debtor_godown_district(godown_id,district_id) VALUES (10,:district_id);
INSERT INTO public.ei_debtor_area(district_id,area_name) VALUES (:district_id,'Synthetic Area') RETURNING id AS area_id \gset
SELECT id AS type_id FROM public.ei_debtor_type WHERE code='AGENCY' \gset
SET ROLE authenticated;
SELECT public.ei_debtor_save(:debtor_id,1,
  jsonb_build_object('region_id',1,'godown_id',10,'district_id',:district_id,'area_id',:area_id,'type_id',:type_id),
  '{"verification_status":"VERIFIED"}','ACTIVATE','test verification and activation');
SELECT fixture.denied('lifecycle grant cannot reopen verified records',
  format('SELECT public.ei_debtor_save(%s,2,NULL,NULL,''REOPEN'',''test'')',:debtor_id));
SELECT fixture.claim(12);
SELECT fixture.denied('Marketing cannot amend a verified record',
  format('SELECT public.ei_debtor_save(%s,2,NULL,''{"phone":"1234567890"}'',''SAVE'',''test'')',:debtor_id));
SELECT fixture.denied('bulk classification through Save cannot bypass verified protection',
  format('SELECT public.ei_debtor_save(%s,2,''{}'',NULL,''SAVE'',''bulk test'')',:debtor_id));
SELECT fixture.claim(13);
SELECT public.ei_debtor_save(:debtor_id,2,NULL,NULL,'REOPEN','test reopening');
SELECT fixture.check('reopening preserves valid ACTIVE lifecycle',
  public.ei_debtor_profile(:debtor_id)->>'status'='ACTIVE');
SELECT fixture.claim(12);
SELECT fixture.denied('ordinary Marketing cannot edit a reopened profile',
  format('SELECT public.ei_debtor_save(%s,3,NULL,''{"phone":"1234567890"}'',''SAVE'',''test'')',:debtor_id));
SELECT fixture.claim(13);
SELECT public.ei_debtor_save(:debtor_id,3,NULL,'{"phone":"1234567890"}','SAVE','test amendment');
SELECT fixture.denied('amendment preserves stale-revision rejection',
  format('SELECT public.ei_debtor_save(%s,3,NULL,''{"phone":null}'',''SAVE'',''stale'')',:debtor_id),'40001');
SELECT public.ei_debtor_save(:debtor_id,4,NULL,'{"phone":null}','SAVE','test clearing');
SELECT fixture.check('explicit JSON null clears an optional field',
  public.ei_debtor_profile(:debtor_id)->'profile'->'phone'='null'::jsonb);
SELECT fixture.denied('amendment grant cannot re-verify',
  format('SELECT public.ei_debtor_save(%s,5,NULL,''{"verification_status":"VERIFIED"}'',''SAVE'',''test'')',:debtor_id));
SELECT fixture.claim(14);
SELECT public.ei_debtor_save(:debtor_id,5,NULL,'{"verification_status":"VERIFIED"}','SAVE','test re-verification');
SELECT fixture.check('re-verification closes the protected amendment',
  public.ei_debtor_profile(:debtor_id)->'profile' @> '{"amendment_open":false,"verification_status":"VERIFIED"}');
RESET ROLE;
SELECT fixture.check('reopening records old and new verification states with actor, reason and time',
  EXISTS (SELECT FROM public.ei_debtor_audit
          WHERE entity_name='ei_debtor_kyc' AND entity_id=:debtor_id
            AND old_record->>'verification_status'='VERIFIED' AND new_record->>'verification_status'='REVIEW'
            AND actor_user_id='00000000-0000-0000-0000-000000000013' AND reason='test reopening' AND event_at IS NOT NULL));

SELECT fixture.claim(13);
SET ROLE anon;
SELECT fixture.denied('anon cannot invoke KYC register',$$SELECT public.ei_debtor_kyc_register_page()$$);
SELECT fixture.denied('anon cannot export',$$SELECT public.ei_debtor_kyc_export()$$);
RESET ROLE;
DELETE FROM public.user_permissions_canonical WHERE user_id='00000000-0000-0000-0000-000000000013'
  AND target='role:ei-debtor-export';
SELECT fixture.claim(13);
SET ROLE authenticated;
SELECT fixture.denied('revoked export grant denies next invocation',$$SELECT public.ei_debtor_kyc_export()$$);
RESET ROLE;
SELECT fixture.claim(13);
SELECT app_private.ei_debtor_set_reason('synthetic performance fixture');
INSERT INTO public.ei_debtor(canonical_name,identity_source)
SELECT 'Synthetic performance '||n,'APPLICATION' FROM generate_series(1,1900) n;
INSERT INTO public.user_permissions_canonical VALUES
  ('00000000-0000-0000-0000-000000000013','role:ei-debtor-export',true,false);
SET ROLE authenticated;
\timing on
SELECT fixture.check('1900-row filtered register returns a bounded page',
  (public.ei_debtor_kyc_register_page(p_search=>'Synthetic performance')->>'total_rows')::integer=1900);
SELECT fixture.check('1900-row export completes in one response',
  (public.ei_debtor_kyc_export(p_search=>'Synthetic performance')->>'row_count')::integer=1900);
\timing off
ROLLBACK;
