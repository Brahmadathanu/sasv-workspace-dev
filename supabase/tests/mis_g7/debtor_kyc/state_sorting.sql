-- Run after the existing KYC regression. Roll back these additional fixtures.
begin;
select fixture.check('canonical backfill preserves every old district field',
  (select jsonb_agg(to_jsonb(d)-'state_id' order by id) from public.ei_debtor_district d
   where d.id in (select id from fixture.districts_before)) =
  (select jsonb_agg(to_jsonb(d) order by id) from fixture.districts_before d));
select fixture.check('State and Union Territory catalogue is complete and mapped by region code',
  (select count(*) from public.ei_debtor_state where state_kind='STATE')=28
  and (select count(*) from public.ei_debtor_state where state_kind='UNION_TERRITORY')=8
  and not exists (select from public.ei_debtor_state s join public.regions r on r.id=s.region_id
    where r.code is distinct from case when s.state_name='Kerala' then 'IK' else 'OK' end));
insert into public.tally_group_outstanding_snapshot
  (id,as_of_date,group_name,bill_date_text,bill_ref,vendor_name,outstanding_amount_value,source_key)
values (90,'2026-11-28','Sundry Debtors','14-Oct-26','AA','alpha',-2,'case-tie'),
       (91,'2026-11-28','Sundry Debtors','14-Oct-26','AB','Credit unmapped',2,'balance-tie'),
       (92,'2026-11-28','Sundry Debtors','14-Oct-26','AC','Zero unmapped',0,'zero-tie');
select fixture.claim(1);
set local role authenticated;
select id from public.ei_debtor_state where state_name='Kerala' \gset kl_
select id from public.ei_debtor_state where state_name='Tamil Nadu' \gset tn_
select id from public.ei_debtor_state where state_name='Karnataka' \gset ka_
select id from public.ei_debtor where ledger_name='Historical only' \gset history_
select id from public.ei_debtor where ledger_name='Bravo' \gset bravo_
select id from public.ei_debtor where ledger_name='Alpha' \gset alpha_
select public.ei_debtor_alias_set(:alpha_id,'Unregistered',true,2,'synthetic alias');
select fixture.check('lookups expose States and district FK',
  jsonb_array_length(public.ei_debtor_lookups()->'states')=36
  and public.ei_debtor_lookups() @> jsonb_build_object('districts',jsonb_build_array(jsonb_build_object('state_id',:kl_id))));
select fixture.denied('district rejects invented State',
  $$select public.ei_debtor_master_set('district',null,null,0,'{"region_id":2,"state_name":"Invented","district_name":"Example"}','fixture')$$,'23514');
select (public.ei_debtor_master_set('district',null,null,0,
  jsonb_build_object('region_id',2,'state_id',:ka_id,'district_name','Synthetic KA'),'fixture')->>'id')::bigint as id \gset ka_district_
select public.ei_debtor_master_set('coverage',:ka_district_id,20,0,'{}','fixture');
select fixture.check('same godown covers districts in more than one State',
  (select count(distinct d.state_id)=2 from public.ei_debtor_district d
    join public.ei_debtor_godown_district c on c.district_id=d.id
    where c.godown_id=20 and c.is_active));
select fixture.denied('district cannot reparent by submitting a new State',
  format($$select public.ei_debtor_master_set('district',%s,null,1,jsonb_build_object('state_id',%s),'fixture')$$,
    :ka_district_id,:tn_id),'23514');
select fixture.denied('district classification requires a covering godown',
  format($$select public.ei_debtor_save(%s,0,jsonb_build_object('region_id',2,'state_id',%s,'district_id',%s),null,'SAVE','fixture')$$,
    :history_id,:ka_id,:ka_district_id),'23514');
select fixture.denied('Kerala cannot be deactivated',
  format($$select public.ei_debtor_master_set('state',%s,null,1,'{"is_active":false}','fixture')$$,:kl_id),'23514');
select fixture.denied('State name is immutable',
  format($$select public.ei_debtor_master_set('state',%s,null,1,'{"state_name":"Other"}','fixture')$$,:tn_id),'22023');
select fixture.denied('OK rejects Kerala',
  format($$select public.ei_debtor_save(%s,0,jsonb_build_object('region_id',2,'state_id',%s),null,'SAVE','fixture')$$,:history_id,:kl_id),'23514');
select fixture.denied('State requires region',
  format($$select public.ei_debtor_save(%s,0,jsonb_build_object('state_id',%s),null,'SAVE','fixture')$$,:history_id,:tn_id),'23514');
select fixture.denied('IK rejects explicit null State',
  format($$select public.ei_debtor_save(%s,0,'{"region_id":1,"state_id":null}',null,'SAVE','fixture')$$,:history_id),'23514');
select public.ei_debtor_save(:history_id,0,'{"region_id":1}',null,'SAVE','IK draft');
select fixture.check('IK draft derives Kerala before godown or district',
  (public.ei_debtor_profile(:history_id)#>>'{classification,state_id}')::bigint=:kl_id);
select public.ei_debtor_save(:history_id,1,jsonb_build_object('region_id',2,'state_id',:tn_id),null,'SAVE','OK draft');
select fixture.check('OK State-only intent survives reload and is incomplete',
  public.ei_debtor_profile(:history_id) @> jsonb_build_object('classification_valid',false,
    'classification',jsonb_build_object('state_id',:tn_id,'district_id',null,'state_name','Tamil Nadu')));
select fixture.denied('State-only draft cannot activate',
  format($$select public.ei_debtor_save(%s,2,null,null,'ACTIVATE','fixture')$$,:history_id),'23514');
select fixture.denied('explicit null conflicts with completed district',
  format($$select public.ei_debtor_save(%s,1,%L,null,'SAVE','fixture')$$,:bravo_id,
    (public.ei_debtor_profile(:bravo_id)->'classification')-
     array['debtor_id','revision','reason','updated_at','updated_by','state_name'] || '{"state_id":null}'),'23514');
select fixture.denied('wrong State conflicts with completed district',
  format($$select public.ei_debtor_save(%s,1,%L,null,'SAVE','fixture')$$,:bravo_id,
    (public.ei_debtor_profile(:bravo_id)->'classification')-
     array['debtor_id','revision','reason','updated_at','updated_by','state_name'] || jsonb_build_object('state_id',:ka_id)),'23514');
select public.ei_debtor_save(:history_id,2,'{"region_id":2,"state_id":null}',null,'SAVE','clear draft');
select fixture.check('explicit null clears unbound OK draft selection',
  public.ei_debtor_profile(:history_id)#>'{classification,state_id}'='null'::jsonb);

with states as (
  select public.get_mis_finance_ageing_summary(p_state_id=>:kl_id,p_age_min=>31,p_age_max=>90) a,
         public.get_mis_finance_ageing_summary(p_state_id=>:tn_id,p_age_min=>31,p_age_max=>90) b,
         public.get_mis_finance_ageing_summary(p_partition=>'unclassified',p_age_min=>31,p_age_max=>90) u
)
select fixture.check('State ageing is additive with opposing balance and undated bills',
  a->'groups'=b->'groups' and a->'groups'=u->'groups'
  and (b#>>'{filtered_receivables,total_amount}')::numeric=-30
  and (a#>>'{filtered_receivables,undated_bill_count}')::int=1
  and not exists (select from generate_series(0,3) i where
    (a#>>array['groups','1','bucket_amounts',i::text])::numeric is distinct from
      (a#>>array['filtered_receivables','bucket_amounts',i::text])::numeric+
      (b#>>array['filtered_receivables','bucket_amounts',i::text])::numeric+
      (u#>>array['filtered_receivables','bucket_amounts',i::text])::numeric))
from states;
select fixture.check('State filter uses the same active scope in all endpoints',
  (select array_agg(party_name) from public.get_mis_finance_party_page(p_group_filter=>'all',p_state_id=>:tn_id))=array['Bravo']
  and (select array_agg(state_name) from public.get_mis_finance_ageing_party_page(p_group_filter=>'all',p_state_id=>:tn_id))=array['Tamil Nadu']
  and (public.get_mis_finance_bill_page(p_state_id=>:tn_id)#>>'{rows,0,state_id}')::bigint=:tn_id
  and public.get_mis_finance_bill_page(p_state_id=>:tn_id,p_age_min=>31,p_age_max=>90) @> '{"total_rows":1,"groups":[{"signed_amount":30,"company_amount":-30,"party_amount":30}]}'
  and public.ei_debtor_register_page(p_state_id=>:tn_id) @> '{"total_rows":1,"rows":[{"ledger_name":"Bravo"}]}');
select fixture.check('legacy positional contracts and new named defaults agree',
  public.ei_debtor_register_page('',5,0)=public.ei_debtor_register_page(p_limit=>5)
  and public.get_mis_finance_ageing_summary(null,'bill_date',array[30,60,90],null,null,null,null,null,null,null,'all')=
      public.get_mis_finance_ageing_summary()
  and public.get_mis_finance_bill_page('all',null,null,'bill_date',array[30,60,90],null,null,3,0,null,null,null,null,null,'all')=
      public.get_mis_finance_bill_page(p_limit=>3)
  and (select array_agg(party_name) from public.get_mis_finance_party_page('all','',100,0,null,null,null,null,null,'all'))=
      (select array_agg(party_name) from public.get_mis_finance_party_page(p_group_filter=>'all',p_limit=>100)));
select fixture.denied('unclassified plus State is conflicting',
  format('select public.get_mis_finance_bill_page(p_partition=>%L,p_state_id=>%s)','unclassified',:tn_id),'22023');
select fixture.denied('invalid current sort rejected','select public.get_mis_finance_party_page(p_sort=>''bogus'')','22023');
select fixture.denied('invalid historical sort rejected','select public.ei_debtor_register_page(p_sort=>null)','22023');

-- Expected balances and raw display names come from the fixture ledger/alias
-- rows. Compare one-row pages in all four orders, including empty final pages.
with expected(ledger,amount) as (values
  ('Alpha',92),('Bravo',30),('Credit unmapped',2),('Draft',18),
  ('Historical only',0),('New account',3),('Zero unmapped',0)),
sorts(sort) as (values ('name_asc'),('name_desc'),('balance_asc'),('balance_desc')),
reference as (
  select sort,array_agg(ledger order by
    case when sort='name_desc' then lower(ledger) end desc,
    case when sort='balance_asc' then amount end,
    case when sort='balance_desc' then amount end desc,lower(ledger)) names
  from expected cross join sorts group by sort
), actual as (
  select sort,array_agg(p#>>'{rows,0,ledger_name}' order by n) filter(where n<7) names,
    bool_and((p->>'total_rows')::int=7 and (n<7 or p->'rows'='[]')) counts
  from sorts cross join generate_series(0,7) n
  cross join lateral (select public.ei_debtor_register_page('',1,n,sort) p) page group by sort
)
select fixture.check('historical sorting matches independent complete ledger order and counts',
  bool_and(actual.names=reference.names and counts))
from actual join reference using(sort);

with sorts(sort) as (values ('name_asc'),('name_desc'),('balance_asc'),('balance_desc')),
reference as (
  select sort,array_agg(party_name || ':' || group_name order by
    case when sort='name_desc' then lower(btrim(party_name)) end desc,
    case when sort='balance_asc' then abs(sum_signed) end,
    case when sort='balance_desc' then abs(sum_signed) end desc,
    lower(btrim(party_name)),party_name,group_name) names
  from sorts cross join (
    select vendor_name party_name,group_name,sum(outstanding_amount_value) sum_signed
    from public.tally_group_outstanding_snapshot where as_of_date='2026-11-28'
      group by vendor_name,group_name
  ) ledger group by sort
), actual as (
  select sort,array_agg(party_name || ':' || split_part(mis_group_name,' — ',2) order by n) names,
    min(total_rows) min_count,max(total_rows) max_count
  from sorts cross join generate_series(0,20) n
  cross join lateral public.get_mis_finance_party_page('all','',1,n,p_sort=>sort) group by sort
)
select fixture.check('current sorting matches independent ledger order with name and balance ties',
  bool_and(actual.names=reference.names and min_count=cardinality(reference.names) and min_count=max_count))
from actual join reference using(sort);

select fixture.claim(2);
select fixture.denied('KYC viewer cannot change State',
  format($$select public.ei_debtor_master_set('state',%s,null,1,'{"is_active":false}','fixture')$$,:tn_id));
select fixture.claim(1);
select public.ei_debtor_master_set('state',:tn_id,null,1,'{"is_active":false}','temporarily inactive');
select fixture.check('State invalidation keeps State labels, accounting and alert',
  public.ei_debtor_profile(:bravo_id) @> '{"classification_valid":false,"classification":{"state_name":"Tamil Nadu"}}'
  and exists(select from public.get_mis_finance_party_page(p_partition=>'unclassified',p_group_filter=>'receivables')
    where debtor_id=:bravo_id and state_id=:tn_id and kyc_status='INVALID')
  and not exists(select from public.get_mis_finance_party_page(p_state_id=>:tn_id,p_group_filter=>'receivables'))
  and exists(select from jsonb_array_elements(public.ei_management_alerts()->'rows') r
    where r->>'key'='finance.debtor_kyc_incomplete' and (r->>'findings')::int=5));
select fixture.check('State audit carries reason and before/after revision',
  public.ei_debtor_audit_page('ei_debtor_state',:tn_id) @> '{"total_rows":1,"rows":[{
    "reason":"temporarily inactive","actor_user_id":"00000000-0000-0000-0000-000000000001",
    "old_record":{"is_active":true,"revision":1},"new_record":{"is_active":false,"revision":2}}]}');
select fixture.denied('inactive State rejects a new draft selection',
  format($$select public.ei_debtor_save(%s,3,jsonb_build_object('region_id',2,'state_id',%s),null,'SAVE','fixture')$$,:history_id,:tn_id),'23514');
select fixture.denied('inactive State rejects district activation',
  format($$select public.ei_debtor_master_set('district',%s,null,1,'{"is_active":true}','fixture')$$,
    (public.ei_debtor_profile(:bravo_id)#>>'{classification,district_id}')::bigint),'23514');
select fixture.denied('inactive State rejects coverage activation',
  format($$select public.ei_debtor_master_set('coverage',%s,20,1,'{"is_active":true}','fixture')$$,
    (public.ei_debtor_profile(:bravo_id)#>>'{classification,district_id}')::bigint),'23514');
select fixture.denied('inactive State rejects area activation',
  format($$select public.ei_debtor_master_set('area',%s,null,1,'{"is_active":true}','fixture')$$,
    (public.ei_debtor_profile(:bravo_id)#>>'{classification,area_id}')::bigint),'23514');
rollback;
