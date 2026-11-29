CREATE OR REPLACE FUNCTION public.ei_debtor_register_page(p_search text DEFAULT ''::text, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0, p_sort text DEFAULT 'name_asc'::text, p_region_id integer DEFAULT NULL::integer, p_godown_id integer DEFAULT NULL::integer, p_district_id bigint DEFAULT NULL::bigint, p_area_id bigint DEFAULT NULL::bigint, p_type_id bigint DEFAULT NULL::bigint, p_partition text DEFAULT 'all'::text, p_state_id bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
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
REVOKE ALL ON FUNCTION public.ei_debtor_register_page(text,integer,integer,text,integer,integer,bigint,bigint,bigint,text,bigint) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.ei_debtor_register_page(text,integer,integer,text,integer,integer,bigint,bigint,bigint,text,bigint) TO authenticated;
