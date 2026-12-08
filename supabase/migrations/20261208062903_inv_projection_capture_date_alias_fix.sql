create or replace function app_private.capture_inv_month_dependencies()
returns trigger language plpgsql security definer
set search_path=pg_catalog,public as $$
declare
  changed text;
  month_query text;
  months date[];
  changed_rows boolean;
begin
  if tg_op='TRUNCATE' then
    perform app_private.invalidate_inv_months(null);
    return null;
  end if;
  changed := case tg_op
    when 'INSERT' then 'select * from new_rows'
    when 'DELETE' then 'select * from old_rows'
    else 'select * from old_rows union all select * from new_rows'
  end;
  case tg_table_name
    when 'inv_movement_line' then
      month_query := $deps$
        select voucher_date as source_date from changed
        union
        select l.voucher_date from changed c
        join public.inv_movement_line l on l.company=c.company and l.voucher_guid=c.voucher_guid
        union
        -- Material name witnesses can change finished-goods treatment in any month.
        select l.voucher_date from (
          select distinct public.normalise_alias_key(tally_item_name) as name_key
          from changed where consumption_sign<>0
            or voucher_type in ('Wastage','Stock Journal : RMS','Receipt Note - WH')
        ) c join public.inv_movement_line l
          on public.normalise_alias_key(l.tally_item_name)=c.name_key
         and l.inv_stock_item_id is null
        union
        -- Issue changes affect every reviewed return competing for that voucher.
        select a.return_date from changed c
        join public.inv_movement_issue_return_link a
          on a.company=c.company and a.issue_guid=c.voucher_guid
        union
        select a.return_date from changed c
        join public.inv_movement_issue_return_voucher_link a
          on a.company=c.company and a.issue_guid=c.voucher_guid
        union
        select other.return_date from changed c
        join (
          select company,return_guid,issue_guid from public.inv_movement_issue_return_link
          union
          select company,return_guid,issue_guid from public.inv_movement_issue_return_voucher_link
        ) linked on linked.company=c.company and linked.return_guid=c.voucher_guid
        join (
          select company,issue_guid,return_date from public.inv_movement_issue_return_link
          union
          select company,issue_guid,return_date from public.inv_movement_issue_return_voucher_link
        ) other on other.company=linked.company and other.issue_guid=linked.issue_guid
      $deps$;
    when 'inv_movement_unmapped_evidence', 'tally_sales_vreg_snapshot', 'tally_purchases_vreg_snapshot' then
      month_query := $deps$
        select voucher_date as source_date from changed
        union
        select l.voucher_date from (select distinct tally_item_name from changed) c
        join public.inv_movement_line l on l.tally_item_name=c.tally_item_name
         and l.inv_stock_item_id is null
      $deps$;
    when 'inv_movement_receipt' then
      month_query := 'select vreg_date as source_date from changed where action=''upsert''';
    when 'inv_movement_extract_batch' then
      month_query := 'select extract_date as source_date from changed';
    when 'inv_movement_demand_scope' then
      month_query := 'select voucher_date as source_date from changed';
    else
      execute 'select exists('||changed||')' into changed_rows;
      if changed_rows then perform app_private.invalidate_inv_months(null); end if;
      return null;
  end case;

  execute 'with changed as materialized ('||changed||'), affected as ('||month_query||
      ') select coalesce(array_agg(distinct date_trunc(''month'',source_date::timestamp)::date)
              filter(where source_date is not null),''{}''::date[]) from affected'
    into months;
  perform app_private.invalidate_inv_months(months);
  return null;
end;
$$;
