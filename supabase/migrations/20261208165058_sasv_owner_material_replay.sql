set local lock_timeout = '4s';
set local statement_timeout = '110s';
alter table public.inv_movement_demand_scope
  drop constraint inv_movement_demand_scope_check,
  add constraint inv_movement_demand_scope_check check (
    (scope_kind = 'ITEM' and cardinality(affected_items) = 1 and category_code is null and group_code is null)
    or (scope_kind = 'CANDIDATES' and cardinality(affected_items) >= 2 and category_code is null and group_code is null)
    or (scope_kind = 'CATEGORY' and cardinality(affected_items) = 0 and category_code in ('RM','PM','IND') and category_code is not null)
    or (scope_kind in ('FINISHED_GOODS','GLOBAL','NON_STOCK') and cardinality(affected_items) = 0 and category_code is null and group_code is null)
  );

create temporary table sasv_owner_decision (
  source_name text primary key, domain text not null, disposition text not null,
  uom text, target_name text, class_subcategory text, class_group text, evidence text not null
) on commit drop;

insert into sasv_owner_decision values
('20 Kg LDPE Cover - Natural','PM','CREATE_HISTORICAL_PM','Kg',null,'foil_film_pouch',null,'stock-item-master-2025-2026.xlsx#53 (Foil / Film / Pouch)'),
('Aattinpaal with Velichenna','RM','CREATE_SEMIPROCESSED_RM','Kg',null,'semifinished_goods',null,'stock-item-master-2026-2027.xlsx#133 (Raw Materials: Semi-Processed)'),
('Bulk Stock - Ananda Bhairava Mathirai','RM','OUTSIDE_INVENTORY_DEMAND',null,null,null,null,'stock-item-master-2026-2027.xlsx#422 (Siddha FG Bulk Stock)'),
('Bulk Stock - Murukkanvithai Mathirai','RM','OUTSIDE_INVENTORY_DEMAND',null,null,null,null,'stock-item-master-2025-2026.xlsx#442 (Siddha FG Bulk Stock) | stock-item-master-2026-2027.xlsx#451 (Siddha FG Bulk Stock)'),
('Bulk Stock - Venkara Podi','RM','OUTSIDE_INVENTORY_DEMAND',null,null,null,null,'stock-item-master-2026-2027.xlsx#483 (Siddha FG Bulk Stock)'),
('Carton - NL 1 Santhigiri Printed 5 Ply','PM','CREATE_HISTORICAL_PM','Nos',null,'corrugated_carton_box',null,'stock-item-master-2025-2026.xlsx#500 (Corrugated Carton Box)'),
('Cartons [Corrugated 450l 5 Ply]','PM','CREATE_HISTORICAL_PM','Nos',null,'corrugated_carton_box',null,'stock-item-master-2025-2026.xlsx#502 (OUT OF USE)'),
('Hridayarenjini 30 G - Monocarton Metallic Finish','PM','CREATE_HISTORICAL_PM','Nos',null,'monocarton',null,'stock-item-master-2025-2026.xlsx#898 (Monocarton - Lepam)'),
('Kurunthotti - Pulverizer','RM','MAP_EXISTING','Kg','Kurunthotti (D)',null,null,'stock-item-master-2026-2027.xlsx#1454 (Raw Materials: Semi-Processed)'),
('LDPE Tube - Hridayarenjini Lepam 30 G (115 mm)','PM','CREATE_HISTORICAL_PM','Nos',null,'ldpe_tube',null,'stock-item-master-2025-2026.xlsx#2179 (LDPE Tube)'),
('Label - Bala Thailam 450 ML','PM','CREATE_HISTORICAL_PM','Nos',null,'label',null,'stock-item-master-2025-2026.xlsx#1520 (Label - Enna / Thailam (Ayurveda))'),
('Label - Balasarvangam Mukkoottu (Sample) 10 ML','PM','CREATE_HISTORICAL_PM','Nos',null,'label',null,'stock-item-master-2026-2027.xlsx#1550 (Label - Enna / Thailam Internal (Ayurveda))'),
('Label - Eladi Enna 450 ML','PM','CREATE_HISTORICAL_PM','Nos',null,'label',null,'stock-item-master-2025-2026.xlsx#1609 (Label - Enna / Thailam (Ayurveda))'),
('Label - Karingali 1000 G','PM','CREATE_HISTORICAL_PM','Nos',null,'label',null,'stock-item-master-2025-2026.xlsx#1696 (Label - RM Sales)'),
('Label - Karkkidaka Kanji (Carry Bag Sticker) 1000 G','PM','CREATE_HISTORICAL_PM','Nos',null,'label',null,'stock-item-master-2026-2027.xlsx#1742 (Label - FSSAI Products)'),
('Label - Karkkidaka Kanji (Carry Bag Sticker) 500 G','PM','CREATE_HISTORICAL_PM','Nos',null,'label',null,'stock-item-master-2026-2027.xlsx#1743 (Label - FSSAI Products)'),
('Label - Kumkumadi Lepam 200 G','PM','CREATE_HISTORICAL_PM','Nos',null,'label',null,'stock-item-master-2026-2027.xlsx#1817 (Label - Lepam & Others (Ayurveda))'),
('Label - Lakshadi Thailam 450 ML','PM','CREATE_HISTORICAL_PM','Nos',null,'label',null,'stock-item-master-2025-2026.xlsx#1789 (Label - Enna / Thailam (Ayurveda)) | stock-item-master-2026-2027.xlsx#1828 (Label - Enna / Thailam (Ayurveda))'),
('Label - Mahamashadi Thailam (Enna) 450 ML','PM','CREATE_HISTORICAL_PM','Nos',null,'label',null,'stock-item-master-2025-2026.xlsx#1805 (Label - Enna / Thailam (Ayurveda))'),
('Label - Manjishtadi Thailam 450 ML','PM','CREATE_HISTORICAL_PM','Nos',null,'label',null,'stock-item-master-2025-2026.xlsx#1832 (Label - Enna / Thailam (Ayurveda))'),
('Label - Prabhanjanavimardanam Thailam 100 ML','PM','CREATE_HISTORICAL_PM','Nos',null,'label',null,'stock-item-master-2026-2027.xlsx#2003 (Label - Enna / Thailam (Ayurveda))'),
('Label - Prabhanjanavimardanam Thailam 450 ML','PM','CREATE_HISTORICAL_PM','Nos',null,'label',null,'stock-item-master-2025-2026.xlsx#1965 (Label - Enna / Thailam (Ayurveda))'),
('Label - Prasarani Kuzhambu 100 ML','PM','CREATE_HISTORICAL_PM','Nos',null,'label',null,'stock-item-master-2026-2027.xlsx#2008 (Label - Enna / Thailam (Ayurveda))'),
('Label - Prasarani Kuzhambu 450 ML','PM','CREATE_HISTORICAL_PM','Nos',null,'label',null,'stock-item-master-2025-2026.xlsx#1971 (Label - Enna / Thailam (Ayurveda))'),
('Precious Woods (Srilakshmi Perfumers)','RM','CREATE_EXCIPIENT_RM','Kg',null,'excipients_additives','excipients','stock-item-master-2026-2027.xlsx#2922 (Excipients and Additives)'),
('RM - Bhavana Kadukkai','RM','OUTSIDE_INVENTORY_DEMAND',null,null,null,null,'stock-item-master-2026-2027.xlsx#3144 (Raw Materials: Semi-Processed)'),
('RM - Chandraprabha Gulika','RM','OUTSIDE_INVENTORY_DEMAND',null,null,null,null,'stock-item-master-2026-2027.xlsx#3155 (Dosage Forms - Ayurveda)'),
('RM - Kalyanaka Ghritham','RM','OUTSIDE_INVENTORY_DEMAND',null,null,null,null,'stock-item-master-2025-2026.xlsx#3214 (Ghritham - Ayurveda)'),
('RM - Mahathikthaka Ghritham','RM','OUTSIDE_INVENTORY_DEMAND',null,null,null,null,'stock-item-master-2026-2027.xlsx#3357 (Ghritham - Ayurveda)'),
('RM - Meninokki Choornam','RM','OUTSIDE_INVENTORY_DEMAND',null,null,null,null,'stock-item-master-2026-2027.xlsx#3384 (Powder Formulations - Ayurveda)'),
('RM - Panchagavya Ghritham','RM','OUTSIDE_INVENTORY_DEMAND',null,null,null,null,'stock-item-master-2026-2027.xlsx#3438 (Ghritham - Ayurveda)'),
('RM - Thippili Rasayanam','RM','OUTSIDE_INVENTORY_DEMAND',null,null,null,null,'stock-item-master-2025-2026.xlsx#3515 (Lehyam - Siddha)'),
('RM - Vazhaipoo Vatakam Podimarunnu','RM','OUTSIDE_INVENTORY_DEMAND',null,null,null,null,'stock-item-master-2026-2027.xlsx#3625 (Other Items - RM)'),
('Sandal Fragrance FS (Srilakshmi Perfumers)','RM','MAP_IDENTITY_HOLD_QUANTITY','L','Sandal FS (Srilakshmi Perfumers)',null,null,'stock-item-master-2026-2027.xlsx#3676 (Excipients and Additives)'),
('Uzhunnu Maavu','RM','CREATE_PURCHASED_DRIED_PLANT_RM','Kg',null,'plant_based','dried','stock-item-master-2026-2027.xlsx#4043 (Grocery Items)'),
('Wip Nirgundyadi Erandam','RM','OUTSIDE_INVENTORY_DEMAND',null,null,null,null,'stock-item-master-2025-2026.xlsx#4502 (WIP - FG)');

-- Serialize with the same date lock used by canonical ingestion.
do $locks$
declare d record;
begin
  for d in select distinct l.company,l.voucher_date from public.inv_movement_line l
    join sasv_owner_decision s on s.source_name=l.tally_item_name
    order by 1,2
  loop
    perform pg_advisory_xact_lock(hashtextextended(d.company || '|' || d.voucher_date::text,0));
  end loop;
end
$locks$;

do $masters$
declare
  d record;
  material_id bigint;
  unit_id bigint;
  kind text;
begin
  for d in select * from sasv_owner_decision where disposition <> 'OUTSIDE_INVENTORY_DEMAND' order by source_name
  loop
    select id into strict unit_id from public.inv_uom where code = d.uom;
    if d.target_name is not null then
      select id into strict material_id from public.inv_stock_item
      where name=d.target_name and active and default_uom_id=unit_id;
    else
      if exists (select 1 from public.inv_stock_item
        where public.normalise_alias_key(name)=public.normalise_alias_key(d.source_name)) then
        raise exception 'Existing material identity conflicts with %',d.source_name;
      end if;
      insert into public.inv_stock_item(name,default_uom_id,active,notes)
        values(d.source_name,unit_id,d.disposition<>'CREATE_HISTORICAL_PM',
          'Owner-approved receipt 29. ' || d.disposition || '. ' || d.evidence)
        returning id into strict material_id;
      insert into public.inv_stock_item_class_map(stock_item_id,category_id,subcategory_id,group_id)
      select material_id,c.id,s.id,g.id
      from public.inv_class_category c
      join public.inv_class_subcategory s on s.category_id=c.id and s.code=d.class_subcategory
      left join public.inv_class_group g on g.subcategory_id=s.id and g.code=d.class_group
      where c.code=d.domain and (d.class_group is null or g.id is not null);
      if not found then raise exception 'Invalid classification for %',d.source_name; end if;
    end if;
    if exists (select 1 from public.inv_stock_item_alias a
      where a.source_system='tally' and a.alias_key=public.normalise_alias_key(d.source_name)
        and (a.tally_item_name<>d.source_name or a.status not in ('unmapped','mapped')
          or (a.inv_stock_item_id is not null and a.inv_stock_item_id<>material_id))) then
      raise exception 'Conflicting alias for %',d.source_name;
    end if;
    update public.inv_stock_item_alias a set inv_stock_item_id=material_id,status='mapped',
      note='Owner-approved receipt 29. ' || d.evidence
    where a.tally_item_name=d.source_name and a.source_system='tally';
    if not found then
      kind := lower(d.domain);
      insert into public.inv_stock_item_alias
        (tally_item_name,source_kind,source_system,alias_key,inv_stock_item_id,status,note)
      values(d.source_name,kind,'tally',public.normalise_alias_key(d.source_name),
        material_id,'mapped','Owner-approved receipt 29. ' || d.evidence);
    end if;
  end loop;
end
$masters$;

-- Ensure that the installed resolver will preserve Sandal identity without a quantity.
do $uom$
begin
  if exists (
    select 1 from public.inv_movement_line l
    join sasv_owner_decision d on d.source_name=l.tally_item_name
    cross join lateral public.inv_movement_resolve_line(l.tally_item_name,l.voucher_type,
      l.entry_mode,l.direction,l.voucher_shape,l.narration,l.godown,l.dest_godown,l.qty_orig,l.uom_orig) r
    where d.disposition='MAP_IDENTITY_HOLD_QUANTITY'
      and (r.inv_stock_item_id is null or r.qty_norm_signed is not null or r.norm_status='OK')
  ) then raise exception 'Sandal quantity hold failed'; end if;
end
$uom$;

with candidates as materialized (
  select l.id,l.company,l.voucher_date,l.voucher_guid,l.line_key,l.line_hash,
         to_jsonb(r) after_fields,
         (select jsonb_object_agg(k,to_jsonb(l)->k) from jsonb_object_keys(to_jsonb(r)) k) before_fields,
         r.*
  from public.inv_movement_line l join sasv_owner_decision d on d.source_name=l.tally_item_name
  cross join lateral public.inv_movement_resolve_line(l.tally_item_name,l.voucher_type,
    l.entry_mode,l.direction,l.voucher_shape,l.narration,l.godown,l.dest_godown,l.qty_orig,l.uom_orig) r
  where d.disposition<>'OUTSIDE_INVENTORY_DEMAND'
), audit as (
  insert into public.inv_movement_derivation_receipt
    (company,voucher_date,voucher_guid,line_key,line_hash,correction,before_fields,after_fields)
  select company,voucher_date,voucher_guid,line_key,line_hash,
    'sasv-owner-receipt-29-material-replay',before_fields,after_fields
  from candidates where before_fields is distinct from after_fields
  returning company,voucher_date,voucher_guid,line_key
)
update public.inv_movement_line l
set qty_norm_signed=c.qty_norm_signed,uom_norm_id=c.uom_norm_id,uom_factor=c.uom_factor,
    norm_status=c.norm_status,inv_stock_item_id=c.inv_stock_item_id,
    item_category_code=c.item_category_code,item_group_code=c.item_group_code,
    rule_id=c.rule_id,movement_class=c.movement_class,consumption_sign=c.consumption_sign,
    replenishment_sign=c.replenishment_sign,wastage_sign=c.wastage_sign,
    in_stock_equation=c.in_stock_equation,classification_status=c.classification_status
from candidates c join audit using(company,voucher_date,voucher_guid,line_key)
where l.id=c.id and l.line_hash=c.line_hash;

-- Preserve previous dispositions when replacing them with the approved decision.
insert into public.inv_movement_demand_scope_fingerprint_audit
  (company,voucher_guid,line_key,old_version,old_hash,new_version,new_hash,basis)
select s.company,s.voucher_guid,s.line_key,s.fingerprint_version,s.master_hash,2,
    public.inv_movement_scope_master_hash(l.tally_item_name,'{}',null,null),
    'Receipt 29 NON_STOCK disposition. Previous disposition: ' || to_jsonb(s)::text
from public.inv_movement_demand_scope s
join public.inv_movement_line l using(company,voucher_guid,line_key)
join sasv_owner_decision d on d.source_name=l.tally_item_name
where d.disposition='OUTSIDE_INVENTORY_DEMAND' and l.inv_stock_item_id is null
  and l.movement_class not in ('production_stub','order_no_stock_effect')
  and (l.consumption_sign<>0 or l.replenishment_sign<>0 or l.classification_status='UNCLASSIFIED');

insert into public.inv_movement_demand_scope
(company,voucher_guid,line_key,voucher_date,line_hash,scope_kind,affected_items,
 category_code,group_code,master_hash,evidence,evidence_item_ids,fingerprint_version)
select l.company,l.voucher_guid,l.line_key,l.voucher_date,l.line_hash,'NON_STOCK','{}',
  null,null,public.inv_movement_scope_master_hash(l.tally_item_name,'{}',null,null),
  'Owner-approved receipt 29. Outside inventory replenishment. ' || d.evidence,'{}',2
from public.inv_movement_line l join sasv_owner_decision d on d.source_name=l.tally_item_name
where d.disposition='OUTSIDE_INVENTORY_DEMAND' and l.inv_stock_item_id is null
  and l.movement_class not in ('production_stub','order_no_stock_effect')
  and (l.consumption_sign<>0 or l.replenishment_sign<>0 or l.classification_status='UNCLASSIFIED')
on conflict(company,voucher_guid,line_key) do update
set voucher_date=excluded.voucher_date,line_hash=excluded.line_hash,scope_kind=excluded.scope_kind,
    affected_items=excluded.affected_items,category_code=null,group_code=null,
    master_hash=excluded.master_hash,evidence=excluded.evidence,evidence_item_ids='{}',
    fingerprint_version=2,reviewed_at=now();
