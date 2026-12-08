-- Scope only the reviewed historical voucher lines. No movement quantities or aliases change.
do $$
declare changed integer;
begin
  with reviewed(line_hash, source_name, scope_kind, category_code, evidence_items, evidence) as (values
    ('0c3a421ddf30152c247566cabd01fdde3b56f206e715593cdcf694a114a4c7b8', 'VIDARYADI KASAHAYAM 200 ML', 'FINISHED_GOODS', null, array[1930]::bigint[], 'Retail medicine damage return PR/107, six 200 ml bottles at the depot; matching same-day inbound TN/D/KKD/022 with the same name, unit, quantity, depot and return reference. Product family corroborated by the 200 ml label and catalogued sales. Retail disposition only.'),
    ('1c3b455f13ff2bc3a8e00e29f0ef4f5fa4555c85b5ad506fa70fb3516d20ca7c', 'Wip Nirgundyadi Erandam', 'CATEGORY', 'RM', array[1121]::bigint[], 'Kg WIP for encapsulation at Filling Section, paired 31.1 Kg in/out. The governed outsourced bulk-material master corroborates RM; exact WIP identity stays open.'),
    ('d90fe34edc41fc1680bb8d8074b2436a1af145be5eee1c63a768047ccd42d384', 'Wip Nirgundyadi Erandam', 'CATEGORY', 'RM', array[1121]::bigint[], 'Kg WIP for encapsulation at Filling Section, paired 31.1 Kg in/out. The governed outsourced bulk-material master corroborates RM; exact WIP identity stays open.'),
    ('4ce90d0cdc8b6224df2128afeebe27384b27647cec9d05cfab57b4989daeba67', 'RM - Thippili Rasayanam', 'CATEGORY', 'RM', array[2786]::bigint[], 'Batched Kg bulk formulation inward at the ready-to-use RM warehouse. Formulation-specific retail label corroborates product family; no return quantity admitted.'),
    ('36eaf5bba497c18363497feda11399c31333162d5b37dbda37408e25834c18c7', 'RM - Kalyanaka Ghritham', 'CATEGORY', 'RM', array[1861]::bigint[], 'Batched Kg bulk formulation inward at the ready-to-use RM warehouse. Formulation-specific retail label corroborates product family; no return quantity admitted.'),
    ('270bcdf71ec4c795bee0ef4c87dd48a8fa20f5ac91b157767f45e4a4b2432de2', 'RM - Meninokki Choornam', 'CATEGORY', 'RM', array[1283,569]::bigint[], 'Batched Kg Meninokki bulk powder inward at the ready-to-use RM warehouse. Product leaflet and formulation ingredient corroborate the family; no return quantity admitted.'),
    ('82efd5fccaeb6eec8b73d6c68928cf335ccd91b7250a12978326a25583055799', 'RM - Meninokki Choornam', 'CATEGORY', 'RM', array[1283,569]::bigint[], 'Batched Kg Meninokki bulk powder inward at the ready-to-use RM warehouse. Product leaflet and formulation ingredient corroborate the family; no return quantity admitted.'),
    ('e02c3b5f1342abf92db2fdbd3bc77bcf1dfffff7efd342b811c8aac01105f12d', 'RM - Meninokki Choornam', 'CATEGORY', 'RM', array[1283,569]::bigint[], 'Batched Kg Meninokki bulk powder inward at the ready-to-use RM warehouse. Product leaflet and formulation ingredient corroborate the family; no return quantity admitted.'),
    ('d30edef3a016f6bf73314d415ef181db0c5551259044da55f236cb9358b70ce2', 'RM - Meninokki Choornam', 'CATEGORY', 'RM', array[1283,569]::bigint[], 'Batched Kg Meninokki bulk powder inward at the ready-to-use RM warehouse. Product leaflet and formulation ingredient corroborate the family; no return quantity admitted.'),
    ('3adc714653b765cf7b7c932c3da991a97d9c3731a3e7047bc6697b983a8f976a', 'RM - Panchagavya Ghritham', 'CATEGORY', 'RM', array[1866]::bigint[], 'Batched Kg bulk formulation inward at the ready-to-use RM warehouse. Formulation-specific retail label corroborates product family; no return quantity admitted.'),
    ('8b35f4cc253c96e613a773097f6b7210e18e9ec8b94a41face3cbb4b0bf40cea', 'RM - Mahathikthaka Ghritham', 'CATEGORY', 'RM', array[1863]::bigint[], 'Batched Kg bulk formulation inward at the ready-to-use RM warehouse. Formulation-specific retail label corroborates product family; no return quantity admitted.'),
    ('fe058f9b0425fe2a508b6638b0184226c73f3136cb460796505255c5e7f5f349', 'RM - Chandraprabha Gulika', 'CATEGORY', 'RM', array[1874]::bigint[], 'Batched loose bulk tablets inward at the ready-to-use RM warehouse. Formulation-specific retail label corroborates the product family; no return quantity admitted.'),
    ('ff5cdbaa74912481f3672a1199626a5d2ed2837d5be9f142a99e5bd09c04a9bc', 'RM - Chandraprabha Gulika', 'CATEGORY', 'RM', array[1874]::bigint[], 'Batched loose bulk tablets inward at the ready-to-use RM warehouse. Formulation-specific retail label corroborates the product family; no return quantity admitted.'),
    ('44968f54a375e59fd0e805ffbe568b4171a08ed3c4fdd043bd7f6b60210b4d09', 'Uzhunnu Maavu', 'CATEGORY', 'RM', array[972]::bigint[], 'Kg ground pulse issued for Siddham from the ready-to-use RM warehouse; raw pulse master corroborates RM, but processing grade is unresolved.'),
    ('29d1b0dad0a683281f6410d207c7bca69645cc3f1f061617118b47c9fc4c0b30', 'Aattinpaal with Velichenna', 'CATEGORY', 'RM', array[39,40]::bigint[], 'Kg production issue with batch 6342 from the ready-to-use RM warehouse. Related ingredient masters corroborate RM without resolving the source variant.'),
    ('6d30b9b255379d175cad6f91e171d75fd717852d9e3d7a4ad78ec62e2f9d1c16', 'Sandal Fragrance FS (Srilakshmi Perfumers)', 'CATEGORY', 'RM', array[852,2828]::bigint[], 'Kg fragrance ingredient issued for R&D from the ready-to-use RM warehouse. Existing fragrance masters corroborate RM; exact identity and group remain open.'),
    ('e208105ec55edef3614d1d49682d28c425248486b2e8c5a801f03bedb9a0980f', 'Precious Woods (Srilakshmi Perfumers)', 'CATEGORY', 'RM', array[56,2828]::bigint[], 'Kg fragrance ingredient issued for R&D from the ready-to-use RM warehouse. Existing fragrance masters corroborate RM; exact identity and group remain open.')
  )
  insert into public.inv_movement_demand_scope (
    company, voucher_guid, line_key, voucher_date, line_hash, scope_kind, category_code,
    evidence_item_ids, master_hash, evidence
  )
  select l.company,l.voucher_guid,l.line_key,l.voucher_date,l.line_hash,r.scope_kind,r.category_code,
    r.evidence_items,public.inv_movement_scope_master_hash(l.tally_item_name,r.evidence_items,r.category_code,null),r.evidence
  from reviewed r
  join public.inv_movement_line l
    on l.line_hash=r.line_hash and l.tally_item_name=r.source_name
  where l.inv_stock_item_id is null and l.voucher_date >= date '2025-12-01' and l.voucher_date < date '2026-12-01'
    and (select count(*) from public.inv_stock_item where id=any(r.evidence_items))=cardinality(r.evidence_items)
    and (r.scope_kind <> 'FINISHED_GOODS' or exists (
      select 1 from public.inv_movement_line p where p.company=l.company and p.voucher_date=l.voucher_date
        and p.line_hash='c3989c69c243488ba937391979bdf09da15fd8f685ef13aec1c9c94acae9fe69'
        and p.tally_item_name=l.tally_item_name and p.inv_stock_item_id is null
    ));
  get diagnostics changed = row_count;
  if changed <> 17 then
    raise exception 'Expected 17 current global lines for this evidence package, found %', changed;
  end if;
end
$$;
