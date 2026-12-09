set local lock_timeout='4s';

with resolved as materialized (
  select s.*,l.inv_stock_item_id,l.tally_item_name,
    public.inv_movement_scope_master_hash(l.tally_item_name,array[l.inv_stock_item_id],null,null) new_hash
  from public.inv_movement_demand_scope s
  join public.inv_movement_line l using(company,voucher_guid,line_key)
  join public.inv_movement_derivation_receipt r
    on (r.company,r.voucher_guid,r.line_key,r.line_hash)=(l.company,l.voucher_guid,l.line_key,l.line_hash)
   and r.correction='sasv-owner-receipt-29-material-replay'
  where s.scope_kind='CATEGORY' and l.inv_stock_item_id is not null
    and s.line_hash=l.line_hash and s.voucher_date=l.voucher_date
    and r.after_fields->>'inv_stock_item_id'=l.inv_stock_item_id::text
), audited as (
  insert into public.inv_movement_demand_scope_fingerprint_audit
    (company,voucher_guid,line_key,old_version,old_hash,new_version,new_hash,basis)
  select company,voucher_guid,line_key,fingerprint_version,master_hash,2,new_hash,
    'Receipt 29 exact mapping supersedes category. Previous disposition: ' || to_jsonb(resolved)::text
  from resolved returning company,voucher_guid,line_key
)
update public.inv_movement_demand_scope s
set scope_kind='ITEM',affected_items=array[r.inv_stock_item_id],category_code=null,group_code=null,
    evidence_item_ids='{}',fingerprint_version=2,master_hash=r.new_hash,reviewed_at=now(),
    evidence='Receipt 29 exact mapping supersedes category. ' || r.evidence
from resolved r join audited a using(company,voucher_guid,line_key)
where (s.company,s.voucher_guid,s.line_key,s.line_hash)=(r.company,r.voucher_guid,r.line_key,r.line_hash);
