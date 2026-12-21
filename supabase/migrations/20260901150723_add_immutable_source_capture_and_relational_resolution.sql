
create table regulatory.source_capture_batch (
  id bigint generated always as identity primary key,
  capture_key text not null unique,
  source_system text not null default 'GOOGLE_DRIVE',
  purpose text not null,
  capture_scope jsonb not null default '{}'::jsonb,
  status text not null default 'IN_PROGRESS'
    check (status in ('IN_PROGRESS','CAPTURED','VALIDATED','FAILED')),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  created_by uuid,
  notes text
);

create table regulatory.source_file_snapshot (
  id bigint generated always as identity primary key,
  capture_batch_id bigint not null references regulatory.source_capture_batch(id),
  source_family text not null
    check (source_family in ('PROD_ING','MEDICINE_14_COLUMN','OTHER')),
  external_file_id text not null,
  file_name text not null,
  mime_type text,
  source_url text,
  source_modified_at timestamptz,
  source_size_bytes bigint,
  content_sha256 text,
  workbook_metadata jsonb not null default '{}'::jsonb,
  captured_at timestamptz not null default now(),
  unique (capture_batch_id, external_file_id)
);

create table regulatory.source_sheet_snapshot (
  id bigint generated always as identity primary key,
  source_file_snapshot_id bigint not null references regulatory.source_file_snapshot(id),
  external_sheet_id bigint,
  sheet_name text not null,
  sheet_index integer,
  row_count integer,
  column_count integer,
  sheet_role text not null default 'UNCLASSIFIED'
    check (sheet_role in (
      'INDIVIDUAL_PRODUCT','PREPARATION','DERIVED_POOL','MASTER_DATA',
      'REFERENCE_CATALOGUE','PRODUCT_CATALOGUE','LOOKUP','UNCLASSIFIED'
    )),
  is_authoritative_provenance boolean not null default true,
  metadata_json jsonb not null default '{}'::jsonb,
  captured_at timestamptz not null default now(),
  unique (source_file_snapshot_id, external_sheet_id),
  unique (source_file_snapshot_id, sheet_name)
);

create table regulatory.source_row_snapshot (
  id bigint generated always as identity primary key,
  source_sheet_snapshot_id bigint not null references regulatory.source_sheet_snapshot(id),
  source_row_no integer not null check (source_row_no > 0),
  formatted_values jsonb not null default '[]'::jsonb,
  effective_values jsonb not null default '[]'::jsonb,
  formulas jsonb not null default '[]'::jsonb,
  row_metadata jsonb not null default '{}'::jsonb,
  row_sha256 text,
  captured_at timestamptz not null default now(),
  unique (source_sheet_snapshot_id, source_row_no)
);

create table regulatory.source_cell_snapshot (
  id bigint generated always as identity primary key,
  source_sheet_snapshot_id bigint not null references regulatory.source_sheet_snapshot(id),
  source_row_no integer not null check (source_row_no > 0),
  source_column_no integer not null check (source_column_no > 0),
  a1_reference text not null,
  formatted_value text,
  user_entered_value jsonb,
  effective_value jsonb,
  formula text,
  note text,
  hyperlink text,
  number_format jsonb,
  data_validation jsonb,
  cell_metadata jsonb not null default '{}'::jsonb,
  captured_at timestamptz not null default now(),
  unique (source_sheet_snapshot_id, source_row_no, source_column_no)
);

create table regulatory.source_product_record (
  id bigint generated always as identity primary key,
  source_sheet_snapshot_id bigint not null references regulatory.source_sheet_snapshot(id),
  source_row_snapshot_id bigint references regulatory.source_row_snapshot(id),
  source_product_name text not null,
  source_record_kind text not null
    check (source_record_kind in ('PRODUCT_SHEET','PRODUCT_MASTER_ROW','REFERENCE_ROW')),
  source_fields jsonb not null default '{}'::jsonb,
  record_sha256 text,
  created_at timestamptz not null default now()
);

create table regulatory.source_product_resolution (
  id bigint generated always as identity primary key,
  source_product_record_id bigint not null references regulatory.source_product_record(id),
  product_id integer references public.products(id),
  resolution_status text not null
    check (resolution_status in ('UNMATCHED','CANDIDATE','REVIEW_REQUIRED','VERIFIED','REJECTED')),
  match_method text,
  confidence numeric(5,4) check (confidence between 0 and 1),
  rationale text,
  supersedes_id bigint references regulatory.source_product_resolution(id),
  resolved_by uuid,
  resolved_at timestamptz not null default now()
);

alter table regulatory.source_import
  add column capture_batch_id bigint references regulatory.source_capture_batch(id),
  add column source_file_snapshot_id bigint references regulatory.source_file_snapshot(id),
  add column source_sheet_snapshot_id bigint references regulatory.source_sheet_snapshot(id);

alter table regulatory.source_composition_line
  add column source_sheet_snapshot_id bigint references regulatory.source_sheet_snapshot(id),
  add column source_row_snapshot_id bigint references regulatory.source_row_snapshot(id);

create table regulatory.source_line_resolution (
  id bigint generated always as identity primary key,
  source_composition_line_id bigint not null references regulatory.source_composition_line(id),
  product_id integer references public.products(id),
  ingredient_identity_id bigint references regulatory.ingredient_identity(id),
  inv_stock_item_id integer references public.inv_stock_item(id),
  inv_uom_id bigint references public.inv_uom(id),
  ingredient_type_term_id bigint references regulatory.controlled_term(id),
  ingredient_form_term_id bigint references regulatory.controlled_term(id),
  part_used_term_id bigint references regulatory.controlled_term(id),
  reference_publication_id integer references public.publication_details(id),
  resolution_status text not null
    check (resolution_status in ('UNMAPPED','CANDIDATE','REVIEW_REQUIRED','VERIFIED','REJECTED')),
  match_method text,
  confidence numeric(5,4) check (confidence between 0 and 1),
  rationale text,
  supersedes_id bigint references regulatory.source_line_resolution(id),
  resolved_by uuid,
  resolved_at timestamptz not null default now()
);

comment on table regulatory.source_file_snapshot is
'Immutable file-level evidence. A new capture creates a new row; canonical public tables are never updated from this table.';
comment on table regulatory.source_row_snapshot is
'Immutable exact row capture. Typed extraction and canonical resolution occur in separate tables.';
comment on table regulatory.source_cell_snapshot is
'Optional high-fidelity cell capture for values, formulas, notes, hyperlinks, validation and number formats when the source connector exposes them.';
comment on table regulatory.source_product_resolution is
'Append-only reviewed link from source product evidence to public.products; later decisions supersede earlier rows.';
comment on table regulatory.source_line_resolution is
'Append-only reviewed links from source composition evidence to existing canonical product, stock item, UOM, controlled-term and publication masters.';
comment on column regulatory.source_composition_line.matched_product_id is
'Legacy convenience field. New imports must use source_product_resolution/source_line_resolution for reviewed product linkage.';
comment on column regulatory.source_composition_line.normalized_ingredient_id is
'Legacy convenience field. New imports must use source_line_resolution for reviewed canonical linkage.';

create index source_file_snapshot_batch_idx
  on regulatory.source_file_snapshot(capture_batch_id);
create index source_sheet_snapshot_file_idx
  on regulatory.source_sheet_snapshot(source_file_snapshot_id);
create index source_sheet_snapshot_role_idx
  on regulatory.source_sheet_snapshot(sheet_role);
create index source_row_snapshot_sheet_idx
  on regulatory.source_row_snapshot(source_sheet_snapshot_id, source_row_no);
create index source_cell_snapshot_sheet_cell_idx
  on regulatory.source_cell_snapshot(source_sheet_snapshot_id, source_row_no, source_column_no);
create index source_product_record_sheet_idx
  on regulatory.source_product_record(source_sheet_snapshot_id);
create index source_product_resolution_record_idx
  on regulatory.source_product_resolution(source_product_record_id, resolved_at desc);
create index source_product_resolution_product_idx
  on regulatory.source_product_resolution(product_id) where product_id is not null;
create index source_line_resolution_line_idx
  on regulatory.source_line_resolution(source_composition_line_id, resolved_at desc);
create index source_line_resolution_product_idx
  on regulatory.source_line_resolution(product_id) where product_id is not null;
create index source_line_resolution_stock_idx
  on regulatory.source_line_resolution(inv_stock_item_id) where inv_stock_item_id is not null;
create index source_line_resolution_uom_idx
  on regulatory.source_line_resolution(inv_uom_id) where inv_uom_id is not null;
create index source_line_resolution_ingredient_idx
  on regulatory.source_line_resolution(ingredient_identity_id) where ingredient_identity_id is not null;
create index source_line_resolution_type_term_idx
  on regulatory.source_line_resolution(ingredient_type_term_id) where ingredient_type_term_id is not null;
create index source_line_resolution_form_term_idx
  on regulatory.source_line_resolution(ingredient_form_term_id) where ingredient_form_term_id is not null;
create index source_line_resolution_part_term_idx
  on regulatory.source_line_resolution(part_used_term_id) where part_used_term_id is not null;
create index source_line_resolution_publication_idx
  on regulatory.source_line_resolution(reference_publication_id) where reference_publication_id is not null;
create index source_product_resolution_supersedes_idx
  on regulatory.source_product_resolution(supersedes_id) where supersedes_id is not null;
create index source_line_resolution_supersedes_idx
  on regulatory.source_line_resolution(supersedes_id) where supersedes_id is not null;
create index source_import_capture_idx
  on regulatory.source_import(capture_batch_id) where capture_batch_id is not null;
create index source_import_file_snapshot_idx
  on regulatory.source_import(source_file_snapshot_id) where source_file_snapshot_id is not null;
create index source_import_sheet_snapshot_idx
  on regulatory.source_import(source_sheet_snapshot_id) where source_sheet_snapshot_id is not null;
create index source_composition_sheet_snapshot_idx
  on regulatory.source_composition_line(source_sheet_snapshot_id) where source_sheet_snapshot_id is not null;
create index source_composition_row_snapshot_idx
  on regulatory.source_composition_line(source_row_snapshot_id) where source_row_snapshot_id is not null;

create or replace function regulatory.reject_source_evidence_mutation()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  raise exception 'Source evidence is append-only: %.% cannot be updated or deleted',
    tg_table_schema, tg_table_name;
end;
$$;

create trigger source_file_snapshot_append_only
before update or delete on regulatory.source_file_snapshot
for each row execute function regulatory.reject_source_evidence_mutation();
create trigger source_sheet_snapshot_append_only
before update or delete on regulatory.source_sheet_snapshot
for each row execute function regulatory.reject_source_evidence_mutation();
create trigger source_row_snapshot_append_only
before update or delete on regulatory.source_row_snapshot
for each row execute function regulatory.reject_source_evidence_mutation();
create trigger source_cell_snapshot_append_only
before update or delete on regulatory.source_cell_snapshot
for each row execute function regulatory.reject_source_evidence_mutation();
create trigger source_product_record_append_only
before update or delete on regulatory.source_product_record
for each row execute function regulatory.reject_source_evidence_mutation();
create trigger source_product_resolution_append_only
before update or delete on regulatory.source_product_resolution
for each row execute function regulatory.reject_source_evidence_mutation();
create trigger source_line_resolution_append_only
before update or delete on regulatory.source_line_resolution
for each row execute function regulatory.reject_source_evidence_mutation();

alter table regulatory.source_capture_batch enable row level security;
alter table regulatory.source_capture_batch force row level security;
alter table regulatory.source_file_snapshot enable row level security;
alter table regulatory.source_file_snapshot force row level security;
alter table regulatory.source_sheet_snapshot enable row level security;
alter table regulatory.source_sheet_snapshot force row level security;
alter table regulatory.source_row_snapshot enable row level security;
alter table regulatory.source_row_snapshot force row level security;
alter table regulatory.source_cell_snapshot enable row level security;
alter table regulatory.source_cell_snapshot force row level security;
alter table regulatory.source_product_record enable row level security;
alter table regulatory.source_product_record force row level security;
alter table regulatory.source_product_resolution enable row level security;
alter table regulatory.source_product_resolution force row level security;
alter table regulatory.source_line_resolution enable row level security;
alter table regulatory.source_line_resolution force row level security;

revoke all on all tables in schema regulatory from anon, authenticated;
grant usage on schema regulatory to service_role;
grant select, insert, update on regulatory.source_capture_batch to service_role;
grant select, insert on regulatory.source_file_snapshot,
 regulatory.source_sheet_snapshot,
 regulatory.source_row_snapshot,
 regulatory.source_cell_snapshot,
 regulatory.source_product_record,
 regulatory.source_product_resolution,
 regulatory.source_line_resolution to service_role;
grant usage, select on all sequences in schema regulatory to service_role;

create or replace view regulatory.latest_source_product_resolution as
select distinct on (source_product_record_id)
  *
from regulatory.source_product_resolution
order by source_product_record_id, resolved_at desc, id desc;

create or replace view regulatory.latest_source_line_resolution as
select distinct on (source_composition_line_id)
  *
from regulatory.source_line_resolution
order by source_composition_line_id, resolved_at desc, id desc;

revoke all on regulatory.latest_source_product_resolution,
 regulatory.latest_source_line_resolution from anon, authenticated;
grant select on regulatory.latest_source_product_resolution,
 regulatory.latest_source_line_resolution to service_role;
