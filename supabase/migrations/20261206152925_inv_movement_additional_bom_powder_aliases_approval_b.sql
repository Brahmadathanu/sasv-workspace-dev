set local lock_timeout='2s';

do $seed$
declare n int;
begin
  insert into public.inv_stock_item_alias
    (tally_item_name,source_kind,source_system,alias_key,inv_stock_item_id,status,note)
  select 'RM - '||i.name,'rm','tally',public.normalise_alias_key('RM - '||i.name),i.stock_item_id,'mapped','Approval B: BOM-supported exact Podimarunnu identity with documented RM source prefix'
  from public.v_inv_stock_item_with_class i join public.inv_uom u on u.id=i.default_uom_id
  where i.name in ('Thriphala Choornam Tablet Podimarunnu','Jumbolene Podimarunnu','Vathamarmakan Podimarunnu','Pramehakalpam Podimarunnu','Regas Podimarunnu','Balavardhini Capsule Podimarunnu','M3 Capsule Podimarunnu','Kapada Mathirai Podimarunnu')
    and i.active and i.category_code='RM' and u.code='Kg'
    and exists (select 1 from public.rm_bom_line b where b.stock_item_id=i.stock_item_id and b.uom_id=i.default_uom_id)
    and not exists (
      select 1 from public.sku_aliases s
      where public.normalise_alias_key(s.alias_text)=public.normalise_alias_key('RM - '||i.name)
    )
    and not exists (
      select 1 from public.inv_stock_item_alias a
      where a.source_system='tally' and a.alias_key=public.normalise_alias_key('RM - '||i.name)
        and (a.status<>'unmapped' or a.inv_stock_item_id is not null)
    )
  on conflict (alias_key,source_system,source_kind) do update
    set inv_stock_item_id=excluded.inv_stock_item_id,status=excluded.status,note=excluded.note
    where inv_stock_item_alias.tally_item_name=excluded.tally_item_name
      and inv_stock_item_alias.status='unmapped' and inv_stock_item_alias.inv_stock_item_id is null;
  get diagnostics n=row_count;
  if n<>8 then raise exception 'Expected eight BOM-supported source aliases, got %',n; end if;
end
$seed$;

