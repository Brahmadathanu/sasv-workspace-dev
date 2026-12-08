set local lock_timeout='3s';
-- Cover the view's base relations and classification/unit dependencies.
do $ddl$
declare
  rel text;
  event text;
  transition text;
begin
  foreach rel in array array[
    'inv_movement_line','inv_movement_receipt','inv_movement_extract_batch',
    'inv_movement_unmapped_evidence','tally_sales_vreg_snapshot','tally_purchases_vreg_snapshot',
    'inv_movement_demand_scope','inv_movement_issue_return_link',
    'inv_movement_issue_return_voucher_link','inv_movement_company',
    'inv_stock_item','inv_stock_item_alias','inv_stock_item_class_map','sku_aliases',
    'inv_class_category','inv_class_subcategory','inv_class_group','inv_class_subgroup',
    'inv_uom','inv_uom_conversion','inv_movement_class_rule'
  ] loop
    foreach event in array array['INSERT','UPDATE','DELETE','TRUNCATE'] loop
      transition := case event
        when 'INSERT' then 'referencing new table as new_rows'
        when 'UPDATE' then 'referencing old table as old_rows new table as new_rows'
        when 'DELETE' then 'referencing old table as old_rows'
        else ''
      end;
      execute format('create trigger %I after %s on public.%I %s for each statement execute function app_private.capture_inv_month_dependencies()',
        'inv_projection_'||lower(event),event,rel,transition);
    end loop;
  end loop;
end;
$ddl$;

select cron.schedule('inv_preview_material_month_refresh','*/5 * * * *',
  $job$select app_private.refresh_inv_month_projection()$job$);
