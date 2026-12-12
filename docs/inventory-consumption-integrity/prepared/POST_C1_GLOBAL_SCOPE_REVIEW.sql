-- Read-only preflight. A row is a proposed demand disposition, never an
-- identity mapping, stock posting, return allocation, or production approval.
-- The five hashes were observed as GLOBAL in the live demand-scope view.
-- Reconfirm that view at approval time to rule out a new FG counterpart.
with reviewed(id, source_name, line_hash, evidence_item_ids, evidence) as (
  values
    (131569::bigint, 'Kakka', 'd89664de25ff25890dd5faeb6e687e7049b340ad36a792daf5eb87231b8ceea4', array[668]::bigint[],
     'RM issue 2187 for Siddham, 24.7 Kg OUT. Credit Purchase 139/23 has the same Tally name, date, location and quantity IN. Neettu Kakka corroborates the category only.'),
    (84870, 'RM - Udarasudha', '5d4044a71064a5ca899aa9cca769f29fa92176cc9c4ae420f5ea8dc33ff8b560', array[1628,1629]::bigint[],
     'RM issue 2240, batch 6156, 2000 Ltr IN at ready-to-use warehouse. Prior Stock Journal : RMS 2 records the same Tally name and unit. The two packaging BOM lines corroborate the product family only. Original-issue capacity is unverified.'),
    (89028, 'Wip Ksheerabala 101', '2bcbf7f23f3602cb2171b9e093a7460a1ca2fa5efd64ae1c89d6cd572980343e', array[1068]::bigint[],
     'Material Out 8, 30 Kg at Filling Section for encapsulation. Material Out 3 records the same name and scope in the prior FY. Item 1068 has a semi-processed BOM and corroborates the category. Pre-encapsulation identity is open.'),
    (189156, 'Bulk Stock - Murukkanvithai Mathirai', '844dc4ac4cf4e04a5417ed0eb35a0cd58cace5389918839722cf4ddc2e11132a', array[2186]::bigint[],
     'Stock Journal : RMS 176, 4800 Nos IN. Same-day RM Issue 2531 records the same name, quantity, unit and godown OUT. Four approved historical lines use RM category under the same source name. Label BOM corroborates product family only.'),
    (189157, 'Bulk Stock - Murukkanvithai Mathirai', '4fd164b839b01d3a28fb299b9f8ce699c8294405b4ee5c3c286f8eb152780d8a', array[2186]::bigint[],
     'RM Issue 2531, batch 5179, 4800 Nos OUT. Same-day Stock Journal : RMS 176 records the same name, quantity, unit and godown IN. Four approved historical lines use RM category under the same source name. Label BOM corroborates product family only.')
)
select l.company,l.voucher_guid,l.line_key,l.voucher_date,l.line_hash,
       'CATEGORY' as scope_kind,'RM' as category_code,r.evidence_item_ids,
       public.inv_movement_scope_master_hash(l.tally_item_name,r.evidence_item_ids,'RM',null) as master_hash,
       r.evidence,2 as fingerprint_version
from reviewed r
join public.inv_movement_line l
  on (l.id,l.tally_item_name,l.line_hash)=(r.id,r.source_name,r.line_hash)
where l.inv_stock_item_id is null
  and l.movement_class not in ('production_stub','order_no_stock_effect')
  and (l.consumption_sign<>0 or l.replenishment_sign<>0 or l.classification_status='UNCLASSIFIED')
  and l.voucher_date not between date '2025-12-01' and date '2026-11-30'
  and (select count(*) from public.inv_stock_item i where i.active and i.id=any(r.evidence_item_ids))
      = cardinality(r.evidence_item_ids)
  and not exists (
    select 1 from public.inv_movement_demand_scope d
    where (d.company,d.voucher_guid,d.line_key)=(l.company,l.voucher_guid,l.line_key)
  )
order by l.voucher_date,l.id;
