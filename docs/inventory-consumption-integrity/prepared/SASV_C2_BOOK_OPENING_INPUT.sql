-- Read-only input to the isolated C2 book-stock gate. Each source row carries
-- its provenance and eligibility status. Company-wide openings cannot satisfy
-- any requested godown-specific stock balance.
with names as (
  select distinct e.summary_sha256,e.summary_row,i.id item_id
  from app_private.sasv_opening_evidence_effective e
  join public.inv_stock_item i on i.name=e.item_name
  where e.status='OPENING_MATCH' and e.override_item_id is null
  union
  select distinct e.summary_sha256,e.summary_row,a.inv_stock_item_id
  from app_private.sasv_opening_evidence_effective e
  join public.inv_stock_item_alias a on a.tally_item_name=e.item_name
    and a.source_system='tally' and a.status='mapped' and a.inv_stock_item_id is not null
  where e.status='OPENING_MATCH' and e.override_item_id is null
  union
  select summary_sha256,summary_row,override_item_id
  from app_private.sasv_opening_evidence_effective where override_item_id is not null
), identity as (
  select summary_sha256,summary_row,count(*) candidate_count,min(item_id) item_id
  from names group by 1,2
), resolved as (
  select e.*,d.candidate_count,
    case when d.candidate_count=1 then d.item_id end item_id
  from app_private.sasv_opening_evidence_effective e left join identity d using(summary_sha256,summary_row)
), collisions as (
  select summary_sha256,item_id,count(*) source_rows
  from resolved where item_id is not null group by 1,2
)
select s.company,s.opening_as_of,s.report_cutoff,s.stock_scope,e.item_name,e.item_id,
  e.source_uom,e.summary_sha256,e.summary_row,s.master_sha256,e.master_row,
  case when e.status='OUTSIDE_RM_PM_IND_DOMAIN' then 'OUTSIDE_STOCK_DOMAIN'
    when e.status<>'OPENING_MATCH' then 'SOURCE_NAME_REVIEW'
    when e.candidate_count is distinct from 1::bigint then 'IDENTITY_REVIEW'
    when c.source_rows<>1 then 'OVERLAPPING_SOURCE_IDENTITIES'
    when not exists (select from public.inv_tally_uom_alias a
      where a.tally_uom=e.source_uom and a.inv_uom_id=i.default_uom_id)
      then 'BASE_UOM_REVIEW'
    when e.master_opening is null then 'BLANK_OPENING'
    else 'OPENING_EVIDENCE_READY' end opening_status,
  e.master_opening as source_opening
from resolved e join app_private.sasv_opening_evidence_source s using(summary_sha256)
left join public.inv_stock_item i on i.id=e.item_id
left join collisions c on (c.summary_sha256,c.item_id)=(e.summary_sha256,e.item_id);
