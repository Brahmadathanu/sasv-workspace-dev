-- Receipt 35. Audited, append-only supersession of opening-evidence name differences.
-- NOT YET APPLIED to production. app_private.sasv_opening_evidence stays immutable (receipt 30); this adds a
-- separate append-only record that may reference a row still at MISSING_OR_AMBIGUOUS_NAME and either
--  (a) NAME_CORRECTED: binds it to exactly one inventory item and a master row whose normalised name equals the
--      Summary name and whose opening equals the Summary opening, or
--  (b) OUTSIDE_RM_PM_IND_DOMAIN: records that the name is not an RM/PM/IND inventory item.
-- No payload row is created here: row values come from workbook comparison and are inserted separately,
-- after review, from a local file that is not kept in Git. No inventory item is created or altered.
-- Rollback: drop view app_private.sasv_opening_evidence_effective; drop table app_private.sasv_opening_evidence_supersession.

begin;

create table app_private.sasv_opening_evidence_supersession (
  summary_sha256 text not null,
  summary_row integer not null,
  disposition text not null check (disposition in ('NAME_CORRECTED','OUTSIDE_RM_PM_IND_DOMAIN')),
  inv_stock_item_id bigint references public.inv_stock_item(id),
  master_name text,
  master_row integer check (master_row >= 8),
  source_uom text,
  master_opening numeric,
  basis text not null check (length(btrim(basis)) > 0),
  recorded_by text not null default current_user,
  recorded_at timestamptz not null default now(),
  primary key (summary_sha256, summary_row),
  foreign key (summary_sha256, summary_row) references app_private.sasv_opening_evidence (summary_sha256, summary_row),
  check (
    (disposition = 'NAME_CORRECTED' and inv_stock_item_id is not null and master_name is not null
      and master_row is not null and source_uom is not null)
    or (disposition = 'OUTSIDE_RM_PM_IND_DOMAIN' and inv_stock_item_id is null and master_name is null
      and master_row is null and source_uom is null and master_opening is null)
  )
);
create unique index sasv_opening_evidence_supersession_item
  on app_private.sasv_opening_evidence_supersession (summary_sha256, inv_stock_item_id)
  where disposition = 'NAME_CORRECTED';

create function app_private.check_sasv_opening_evidence_supersession()
returns trigger language plpgsql set search_path = pg_catalog, app_private as $$
declare base app_private.sasv_opening_evidence;
begin
  select * into base from app_private.sasv_opening_evidence
    where summary_sha256 = new.summary_sha256 and summary_row = new.summary_row;
  if base.status is distinct from 'MISSING_OR_AMBIGUOUS_NAME' then
    raise exception 'Only a MISSING_OR_AMBIGUOUS_NAME evidence row can be superseded';
  end if;
  if new.disposition = 'NAME_CORRECTED' then
    if regexp_replace(lower(new.master_name), '[^a-z0-9]', '', 'g')
       is distinct from regexp_replace(lower(base.item_name), '[^a-z0-9]', '', 'g') then
      raise exception 'Master name must equal the Summary name after removing case, spaces and punctuation';
    end if;
    if new.master_opening is distinct from base.summary_opening then
      raise exception 'Master opening must equal the Summary opening';
    end if;
  end if;
  return new;
end;
$$;
create trigger check_sasv_opening_evidence_supersession
before insert on app_private.sasv_opening_evidence_supersession
for each row execute function app_private.check_sasv_opening_evidence_supersession();

create trigger retain_sasv_opening_evidence_supersession
before update or delete on app_private.sasv_opening_evidence_supersession
for each row execute function app_private.reject_sasv_opening_evidence_mutation();

alter table app_private.sasv_opening_evidence_supersession enable row level security;
revoke all on app_private.sasv_opening_evidence_supersession from public, anon, authenticated, service_role;
grant select on app_private.sasv_opening_evidence_supersession to service_role;

create view app_private.sasv_opening_evidence_effective with (security_invoker = true) as
select e.summary_sha256, e.summary_row, e.item_name,
       coalesce(s.master_row, e.master_row) master_row,
       coalesce(s.source_uom, e.source_uom) source_uom,
       e.summary_opening,
       coalesce(s.master_opening, e.master_opening) master_opening,
       case s.disposition when 'NAME_CORRECTED' then 'OPENING_MATCH'
                          when 'OUTSIDE_RM_PM_IND_DOMAIN' then 'OUTSIDE_RM_PM_IND_DOMAIN'
                          else e.status end status,
       s.inv_stock_item_id override_item_id,
       s.disposition supersession
from app_private.sasv_opening_evidence e
left join app_private.sasv_opening_evidence_supersession s using (summary_sha256, summary_row);
revoke all on app_private.sasv_opening_evidence_effective from public, anon, authenticated, service_role;
grant select on app_private.sasv_opening_evidence_effective to service_role;

commit;
