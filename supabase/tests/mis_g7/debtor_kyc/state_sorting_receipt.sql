-- Run unchanged before and after deployment against the same snapshot.
-- Fingerprints cover previous fields and return aggregates only.
with bills as materialized (
  select * from public.v_mis_finance_outstanding_detail
), parties as materialized (
  select * from public.v_mis_finance_outstanding_party_summary
)
select jsonb_build_object(
  'snapshot',(select max(report_date) from bills),
  'company',(select to_jsonb(f) from public.v_mis_finance_tab_summary f),
  'district_ids',(select array_agg(id order by id) from public.ei_debtor_district),
  'district_digest',(select md5(jsonb_agg(to_jsonb(d)-'state_id' order by id)::text) from public.ei_debtor_district d),
  'permission_digest',(select md5(jsonb_agg(to_jsonb(p) order by p.user_id,p.target)::text)
    from public.user_permissions_canonical p where p.target in
      ('module:executive-mis-dashboard','role:ei-debtor-kyc','role:ei-debtor-commercial')),
  'counts',(select jsonb_build_object(
    'classifications',(select count(*) from public.ei_debtor_classification),
    'coverage',(select count(*) from public.ei_debtor_godown_district),
    'areas',(select count(*) from public.ei_debtor_area),
    'audit',(select count(*) from public.ei_debtor_audit))),
  'default_ageing',md5(public.get_mis_finance_ageing_summary()::text),
  'custom_ageing',md5(public.get_mis_finance_ageing_summary(
    p_bounds=>array[15,30,60,90,180],p_age_min=>31,p_age_max=>90)::text),
  'unclassified',md5(public.get_mis_finance_ageing_summary(p_partition=>'unclassified')::text),
  'detail_rows',(select jsonb_build_object('rows',count(*),'unique',count(distinct bill_id),
    'digest',md5(jsonb_agg(to_jsonb(b)-array['state_id','state_name'] order by bill_id)::text)) from bills b),
  'party_rows',(select jsonb_build_object('rows',count(*),'unique',count(distinct (group_name,party_name)),
    'digest',md5(jsonb_agg(to_jsonb(p)-array['state_id','state_name'] order by group_name,party_name)::text)) from parties p)
) as reconciliation;
