create table app_private.sasv_opening_evidence_source (
  summary_sha256 text primary key check (summary_sha256 ~ '^[0-9a-f]{64}$'),
  master_sha256 text not null unique check (master_sha256 ~ '^[0-9a-f]{64}$'),
  summary_file text not null,
  master_file text not null,
  company text not null references public.inv_movement_company(company),
  opening_as_of date not null,
  report_cutoff date not null check (report_cutoff >= opening_as_of),
  stock_scope text not null check (stock_scope = 'COMPANY'),
  admitted_at timestamptz not null default now()
);

create table app_private.sasv_opening_evidence (
  summary_sha256 text not null references app_private.sasv_opening_evidence_source,
  summary_row integer not null check (summary_row >= 11),
  item_name text not null,
  master_row integer check (master_row >= 8),
  source_uom text,
  summary_opening numeric,
  master_opening numeric,
  status text not null,
  primary key (summary_sha256, summary_row),
  unique (summary_sha256, item_name),
  check (
    (status = 'OPENING_MATCH' and master_row is not null and source_uom is not null
      and summary_opening is not distinct from master_opening)
    or (status = 'MISSING_OR_AMBIGUOUS_NAME' and master_row is null
      and source_uom is null and master_opening is null)
  )
);

alter table app_private.sasv_opening_evidence_source enable row level security;
alter table app_private.sasv_opening_evidence enable row level security;
revoke all on app_private.sasv_opening_evidence_source, app_private.sasv_opening_evidence
  from public, anon, authenticated, service_role;
grant select on app_private.sasv_opening_evidence_source, app_private.sasv_opening_evidence
  to service_role;

create function app_private.reject_sasv_opening_evidence_mutation()
returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  raise exception 'Opening evidence is append-only';
end;
$$;

create trigger retain_sasv_opening_evidence_source
before update or delete on app_private.sasv_opening_evidence_source
for each row execute function app_private.reject_sasv_opening_evidence_mutation();

create trigger retain_sasv_opening_evidence
before update or delete on app_private.sasv_opening_evidence
for each row execute function app_private.reject_sasv_opening_evidence_mutation();
