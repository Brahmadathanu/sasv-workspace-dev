alter table public.inv_movement_demand_scope
    add column evidence_item_ids bigint[] not null default '{}'
    check(array_position(evidence_item_ids,null) is null);
create or replace view public.v_inv_movement_demand_scope_shadow with (security_invoker=true) as
select l.id, l.company, l.voucher_guid, l.line_key, l.voucher_date, l.line_hash,
       l.tally_item_name, l.voucher_type,
       case when f.id is not null then 'FINISHED_GOODS'
            else coalesce(s.scope_kind,'GLOBAL') end as scope_kind,
       s.affected_items, s.category_code, s.group_code, coalesce(f.evidence,s.evidence) evidence
from public.inv_movement_line l
left join public.v_inv_movement_fg_line_shadow f on f.id=l.id
left join public.inv_movement_demand_scope s
  on (s.company,s.voucher_guid,s.line_key,s.voucher_date,s.line_hash)
   = (l.company,l.voucher_guid,l.line_key,l.voucher_date,l.line_hash)
 and s.master_hash = public.inv_movement_scope_master_hash(
     l.tally_item_name,s.affected_items || s.evidence_item_ids,s.category_code,s.group_code)
where l.inv_stock_item_id is null
  and l.movement_class not in ('production_stub','order_no_stock_effect')
  and (l.consumption_sign<>0 or l.replenishment_sign<>0 or l.classification_status='UNCLASSIFIED');


with approved(source_hash,source_name,evidence_items,description) as (values
    ('afca4006d2daafc6bc068469b99f9826ef357941b1355c27eabaed2fefd1c0cb','Bulk Stock - Murukkanvithai Mathirai',array[2186]::bigint[],'Counted bulk tablets issued by the ready-to-use warehouse. Formulation-specific 12-count retail labeling corroborates the product family. The bulk identity remains open.'),
    ('a18460080554b4657c72386f59d5c703f90454072795d158b0589f498b43aead','Bulk Stock - Murukkanvithai Mathirai',array[2186]::bigint[],'Counted bulk tablets issued by the ready-to-use warehouse. Formulation-specific 12-count retail labeling corroborates the product family. The bulk identity remains open.'),
    ('57a1a5fe3549ae06364addfa4939402f29ee906799b2b748478ddc6b91676bfa','RM - Vazhaipoo Vatakam Podimarunnu',array[1214,2192]::bigint[],'Batched Kg production issue from the ready-to-use warehouse. The semi-finished powder master and retail label corroborate the RM category. Spelling variant is not accepted as an alias.'),
    ('a38c87050630ae11aeeaf1b9f20ec13331a0c2ed16d5bae25601e15730842226','Bulk Stock - Murukkanvithai Mathirai',array[2186]::bigint[],'Counted bulk tablets issued by the ready-to-use warehouse. Formulation-specific 12-count retail labeling corroborates the product family. The bulk identity remains open.'),
    ('378f9c65cab886edfb617e910547d17cb0b63c7de02031f40fd0f12371f8f8ae','Bulk Stock - Venkara Podi',array[2203]::bigint[],'Batched bulk powder mass issue from the ready-to-use warehouse. The formulation-specific 50 G retail label confirms the product family. The bulk identity remains open.'),
    ('ff5dcac9b77633d613412f0611db84d78345f341ddb92a667b76ea7bc4f70aa8','Bulk Stock - Murukkanvithai Mathirai',array[2186]::bigint[],'Counted bulk tablets issued by the ready-to-use warehouse. Formulation-specific 12-count retail labeling corroborates the product family. The bulk identity remains open.'),
    ('b38e7e23b374efb7f4d189a4f7c85d17d0f6821294d4dd817cc7b12c7c6985bf','RM - Bhavana Kadukkai',array[1149,2042]::bigint[],'Mass production issue with batch 4991. Existing Kg finished bulk material and formulation-specific tablet label corroborate the RM category. Source identity remains unconfirmed.'),
    ('26452eabe5e112283522e12744114fc10e411a73287e8ad4943c2977f4db366e','Bulk Stock - Ananda Bhairava Mathirai',array[2180]::bigint[],'Counted bulk tablets issued by the ready-to-use warehouse. Exact formulation-specific 20-count retail labeling corroborates the product family. The bulk identity remains open.'),
    ('807e62bfb32d361c8ba6e7457f848fb78b689ae670a9f4e040e1c341f8cb57ad','RM - Vazhaipoo Vatakam Podimarunnu',array[1214,2192]::bigint[],'Batched Kg production issue from the ready-to-use warehouse. The semi-finished powder master and retail label corroborate the RM category. Spelling variant is not accepted as an alias.'),
    ('d18bb85da3d2f330d2a1000c47096cf7e74a3f6711792d7c58afbeb6df4b36f7','Kurunthotti - Pulverizer',array[528,529,530]::bigint[],'Batched Kg production issue for pulverizing the plant. The fresh and dried raw material masters corroborate the RM category. Location and processing grade do not identify a unique material.')
)
insert into public.inv_movement_demand_scope (
    company,voucher_guid,line_key,voucher_date,line_hash,scope_kind,category_code,
    evidence_item_ids,master_hash,evidence
)
select l.company,l.voucher_guid,l.line_key,l.voucher_date,l.line_hash,'CATEGORY','RM',
       a.evidence_items,public.inv_movement_scope_master_hash(l.tally_item_name,a.evidence_items,'RM',null),
       a.description
from approved a join public.inv_movement_line l on l.line_hash=a.source_hash and l.tally_item_name=a.source_name
where l.inv_stock_item_id is null and l.voucher_date >= date '2025-12-01' and l.voucher_date < date '2026-12-01'
  and l.voucher_type='RM - Issue' and l.direction='OUT' and l.godown='Warehouse No.2 (Ready to Use)'
  and (select count(*) from public.inv_stock_item i where i.id=any(a.evidence_items))=cardinality(a.evidence_items);
