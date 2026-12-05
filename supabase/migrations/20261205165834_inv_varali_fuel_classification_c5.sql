-- Applied to production 2026-12-05 (registered version 20261205165834). Source of truth: docs/inventory-consumption-integrity/prepared/PREPARED_C5_varali_fuel_classification.sql
-- PREPARED (NOT APPLIED) — Package C5: Varali -> existing IND / Fuel group (owner-confirmed 2026-12-05).
-- Corrects ONE class-map row; no new item, alias or classification is created. Guarded: aborts unless the row is
-- exactly as observed (IND category 5, subcategory 19, group NULL).

do $$
declare v_item bigint; v_fuel bigint; n int;
begin
  select a.inv_stock_item_id into v_item from public.inv_stock_item_alias a
   where a.source_system = 'tally' and a.tally_item_name = 'Varali' and a.inv_stock_item_id is not null;
  select g.id into v_fuel from public.inv_class_group g where g.code = 'fuel' and g.subcategory_id = 19;
  if v_item is null or v_fuel is null then raise exception 'C5 precondition: Varali alias or IND/fuel group not found'; end if;
  update public.inv_stock_item_class_map cm set group_id = v_fuel
   where cm.stock_item_id = v_item and cm.category_id = 5 and cm.subcategory_id = 19 and cm.group_id is null and cm.subgroup_id is null;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'C5 precondition failed: expected exactly 1 unclassified Varali map row, updated %', n; end if;
end $$;

-- rollback: update public.inv_stock_item_class_map set group_id = null where stock_item_id = 978 and group_id = 40;
