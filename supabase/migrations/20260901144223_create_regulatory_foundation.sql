
create schema regulatory;

comment on schema regulatory is
'Canonical regulatory dossier, formulation, provenance, document, QC and portal-state domain for SASV. Internal by default; client access must use governed API functions.';

create table regulatory.controlled_term (
  id bigint generated always as identity primary key,
  domain_code text not null,
  code text not null,
  label text not null,
  description text,
  linked_inv_uom_id bigint references public.inv_uom(id) on delete restrict,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint controlled_term_domain_nonblank check (btrim(domain_code) <> ''),
  constraint controlled_term_code_nonblank check (btrim(code) <> ''),
  constraint controlled_term_label_nonblank check (btrim(label) <> ''),
  constraint controlled_term_domain_upper check (domain_code = upper(domain_code)),
  constraint controlled_term_code_upper check (code = upper(code)),
  constraint controlled_term_domain_code_key unique (domain_code, code),
  constraint controlled_term_id_domain_key unique (id, domain_code)
);

create unique index controlled_term_domain_inv_uom_uidx
on regulatory.controlled_term(domain_code, linked_inv_uom_id)
where linked_inv_uom_id is not null;

create index controlled_term_active_domain_idx
on regulatory.controlled_term(domain_code, label)
where is_active;

create table regulatory.portal_vocabulary_snapshot (
  id bigint generated always as identity primary key,
  portal_code text not null default 'EAUSHADHI',
  domain_code text not null,
  context_json jsonb not null default '{}'::jsonb,
  source_endpoint text,
  captured_at timestamptz not null default now(),
  payload_json jsonb not null,
  payload_sha256 text,
  captured_by uuid,
  notes text,
  constraint portal_snapshot_portal_nonblank check (btrim(portal_code) <> ''),
  constraint portal_snapshot_domain_nonblank check (btrim(domain_code) <> ''),
  constraint portal_snapshot_sha256_format check (
    payload_sha256 is null or payload_sha256 ~ '^[0-9a-fA-F]{64}$'
  )
);

create unique index portal_vocabulary_snapshot_hash_uidx
on regulatory.portal_vocabulary_snapshot(portal_code, domain_code, payload_sha256)
where payload_sha256 is not null;

create index portal_vocabulary_snapshot_lookup_idx
on regulatory.portal_vocabulary_snapshot(portal_code, domain_code, captured_at desc);

create table regulatory.portal_option (
  id bigint generated always as identity primary key,
  portal_code text not null default 'EAUSHADHI',
  domain_code text not null,
  external_id text,
  label text not null,
  snapshot_id bigint references regulatory.portal_vocabulary_snapshot(id) on delete set null,
  source_context jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  notes text,
  constraint portal_option_label_nonblank check (btrim(label) <> ''),
  constraint portal_option_seen_order check (last_seen_at >= first_seen_at),
  constraint portal_option_id_portal_key unique (id, portal_code)
);

create unique index portal_option_external_id_uidx
on regulatory.portal_option(portal_code, domain_code, external_id)
where external_id is not null;

create unique index portal_option_label_uidx
on regulatory.portal_option(portal_code, domain_code, lower(btrim(label)));

create index portal_option_snapshot_idx
on regulatory.portal_option(snapshot_id);

create index portal_option_active_domain_idx
on regulatory.portal_option(portal_code, domain_code, label)
where is_active;

create table regulatory.portal_option_relation (
  id bigint generated always as identity primary key,
  parent_option_id bigint not null references regulatory.portal_option(id) on delete cascade,
  child_option_id bigint not null references regulatory.portal_option(id) on delete cascade,
  relation_type text not null default 'ALLOWED_CHILD',
  context_json jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint portal_option_relation_distinct check (parent_option_id <> child_option_id),
  constraint portal_option_relation_type_check check (
    relation_type in ('ALLOWED_CHILD','REQUIRES','EXCLUDES')
  ),
  constraint portal_option_relation_key unique (parent_option_id, child_option_id, relation_type)
);

create index portal_option_relation_child_idx
on regulatory.portal_option_relation(child_option_id);

create table regulatory.term_portal_mapping (
  id bigint generated always as identity primary key,
  controlled_term_id bigint not null references regulatory.controlled_term(id) on delete restrict,
  portal_code text not null default 'EAUSHADHI',
  portal_option_id bigint not null,
  mapping_status text not null default 'DRAFT',
  effective_from date,
  effective_to date,
  mapping_reason text,
  verified_by uuid,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  constraint term_portal_mapping_option_fk
    foreign key (portal_option_id, portal_code)
    references regulatory.portal_option(id, portal_code) on delete restrict,
  constraint term_portal_mapping_status_check check (
    mapping_status in ('DRAFT','VERIFIED','REJECTED','SUPERSEDED')
  ),
  constraint term_portal_mapping_dates_check check (
    effective_to is null or effective_from is null or effective_to >= effective_from
  ),
  constraint term_portal_mapping_verification_check check (
    mapping_status <> 'VERIFIED' or (verified_by is not null and verified_at is not null)
  ),
  constraint term_portal_mapping_pair_key unique (controlled_term_id, portal_option_id)
);

create unique index term_portal_mapping_current_verified_uidx
on regulatory.term_portal_mapping(controlled_term_id, portal_code)
where mapping_status = 'VERIFIED' and effective_to is null;

create index term_portal_mapping_option_idx
on regulatory.term_portal_mapping(portal_option_id);

create table regulatory.product_dossier (
  product_id integer primary key references public.products(id) on delete restrict,
  scope_decision text not null default 'HOLD',
  scope_reason text,
  system_term_id bigint references regulatory.controlled_term(id) on delete restrict,
  medicine_class_term_id bigint references regulatory.controlled_term(id) on delete restrict,
  dosage_form_term_id bigint references regulatory.controlled_term(id) on delete restrict,
  subtype_term_id bigint references regulatory.controlled_term(id) on delete restrict,
  permission_purpose_term_id bigint references regulatory.controlled_term(id) on delete restrict,
  portal_product_name text,
  remarks text,
  composition_title text,
  diseases_conditions_text text,
  classical_shelf_life_route text,
  dossier_status text not null default 'DISCOVERED',
  row_version bigint not null default 1,
  reviewed_by uuid,
  reviewed_at timestamptz,
  approved_by uuid,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint product_dossier_scope_check check (
    scope_decision in ('IN_SCOPE','OUT_OF_SCOPE','HOLD')
  ),
  constraint product_dossier_status_check check (
    dossier_status in (
      'DISCOVERED','SOURCE_MATCH_PENDING','RECONCILIATION_PENDING',
      'ENRICHMENT_PENDING','DOCUMENTS_PENDING','READY','BLOCKED','RETIRED'
    )
  ),
  constraint product_dossier_shelf_route_check check (
    classical_shelf_life_route is null or classical_shelf_life_route in (
      'REGULAR_AS_PER_CLAUSE','APPLY_FOR_EXCESS_OF_SHELF_LIFE','NOT_APPLICABLE'
    )
  ),
  constraint product_dossier_row_version_positive check (row_version > 0),
  constraint product_dossier_approval_check check (
    approved_at is null or approved_by is not null
  )
);

create index product_dossier_scope_status_idx
on regulatory.product_dossier(scope_decision, dossier_status);

create index product_dossier_system_idx on regulatory.product_dossier(system_term_id);
create index product_dossier_medicine_class_idx on regulatory.product_dossier(medicine_class_term_id);
create index product_dossier_dosage_form_idx on regulatory.product_dossier(dosage_form_term_id);
create index product_dossier_subtype_idx on regulatory.product_dossier(subtype_term_id);
create index product_dossier_permission_idx on regulatory.product_dossier(permission_purpose_term_id);

create table regulatory.product_pharmacological_action (
  product_id integer not null references regulatory.product_dossier(product_id) on delete cascade,
  action_term_id bigint not null references regulatory.controlled_term(id) on delete restrict,
  sequence_no integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid,
  primary key (product_id, action_term_id),
  constraint product_pharmacological_action_sequence_positive check (sequence_no > 0),
  constraint product_pharmacological_action_sequence_key unique (product_id, sequence_no)
);

create index product_pharmacological_action_term_idx
on regulatory.product_pharmacological_action(action_term_id);

create table regulatory.product_controlled_declaration (
  product_id integer primary key references regulatory.product_dossier(product_id) on delete cascade,
  contains_bhang boolean,
  contains_opium boolean,
  contains_other_narcotic boolean,
  contains_schedule_e1 boolean,
  contains_self_generated_alcohol boolean,
  verification_status text not null default 'UNVERIFIED',
  evidence_notes text,
  verified_by uuid,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint product_controlled_declaration_status_check check (
    verification_status in ('UNVERIFIED','VERIFIED','REJECTED')
  ),
  constraint product_controlled_declaration_verified_check check (
    verification_status <> 'VERIFIED'
    or (
      contains_bhang is not null
      and contains_opium is not null
      and contains_other_narcotic is not null
      and contains_schedule_e1 is not null
      and contains_self_generated_alcohol is not null
      and verified_by is not null
      and verified_at is not null
    )
  )
);

create table regulatory.ingredient_identity (
  id bigint generated always as identity primary key,
  canonical_name text not null,
  scientific_name text,
  sanskrit_name text,
  tamil_name text,
  malayalam_name text,
  ingredient_kind text not null default 'UNKNOWN',
  identity_notes text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint ingredient_identity_name_nonblank check (btrim(canonical_name) <> ''),
  constraint ingredient_identity_kind_check check (
    ingredient_kind in (
      'PLANT','MINERAL','ANIMAL','CHEMICAL','TRADE_MATERIAL','MIXED','OTHER','UNKNOWN'
    )
  )
);

create index ingredient_identity_name_idx
on regulatory.ingredient_identity(lower(btrim(canonical_name)));

create index ingredient_identity_scientific_name_idx
on regulatory.ingredient_identity(lower(btrim(scientific_name)))
where scientific_name is not null;

create table regulatory.ingredient_stock_item_map (
  ingredient_id bigint not null references regulatory.ingredient_identity(id) on delete cascade,
  stock_item_id bigint not null references public.inv_stock_item(id) on delete restrict,
  mapping_status text not null default 'DRAFT',
  is_primary boolean not null default false,
  mapping_notes text,
  verified_by uuid,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  primary key (ingredient_id, stock_item_id),
  constraint ingredient_stock_item_map_status_check check (
    mapping_status in ('DRAFT','VERIFIED','REJECTED','SUPERSEDED')
  ),
  constraint ingredient_stock_item_map_verified_check check (
    mapping_status <> 'VERIFIED' or (verified_by is not null and verified_at is not null)
  )
);

create unique index ingredient_stock_item_verified_uidx
on regulatory.ingredient_stock_item_map(stock_item_id)
where mapping_status = 'VERIFIED';

create unique index ingredient_stock_item_primary_uidx
on regulatory.ingredient_stock_item_map(ingredient_id)
where is_primary and mapping_status = 'VERIFIED';

create index ingredient_stock_item_stock_idx
on regulatory.ingredient_stock_item_map(stock_item_id);

create table regulatory.source_import (
  id bigint generated always as identity primary key,
  source_type text not null,
  source_system text not null,
  external_file_id text,
  file_name text not null,
  sheet_name text,
  content_sha256 text,
  imported_at timestamptz not null default now(),
  imported_by uuid,
  import_status text not null default 'STAGED',
  metadata_json jsonb not null default '{}'::jsonb,
  notes text,
  constraint source_import_type_check check (
    source_type in (
      'PROD_ING_INDIVIDUAL','MEDICINE_14_COLUMN','CLASSICAL_REFERENCE',
      'PORTAL_CAPTURE','OPERATIONAL_BOM','OTHER'
    )
  ),
  constraint source_import_system_nonblank check (btrim(source_system) <> ''),
  constraint source_import_file_nonblank check (btrim(file_name) <> ''),
  constraint source_import_sha256_format check (
    content_sha256 is null or content_sha256 ~ '^[0-9a-fA-F]{64}$'
  ),
  constraint source_import_status_check check (
    import_status in ('STAGED','VALIDATED','IMPORTED','REJECTED','SUPERSEDED')
  )
);

create unique index source_import_hash_uidx
on regulatory.source_import(source_system, external_file_id, coalesce(sheet_name,''), content_sha256)
where external_file_id is not null and content_sha256 is not null;

create index source_import_type_status_idx
on regulatory.source_import(source_type, import_status, imported_at desc);

create table regulatory.source_composition_line (
  id bigint generated always as identity primary key,
  source_import_id bigint not null references regulatory.source_import(id) on delete cascade,
  source_row_no integer,
  source_product_name text not null,
  matched_product_id integer references public.products(id) on delete restrict,
  match_status text not null default 'UNMATCHED',
  raw_ingredient_name text,
  raw_scientific_name text,
  raw_part_used text,
  raw_ingredient_form text,
  raw_ingredient_role text,
  raw_reference_text text,
  raw_quantity_text text,
  raw_quantity_value numeric,
  raw_unit_text text,
  raw_for_each_text text,
  normalized_ingredient_id bigint references regulatory.ingredient_identity(id) on delete restrict,
  raw_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  created_by uuid,
  constraint source_composition_line_row_positive check (
    source_row_no is null or source_row_no > 0
  ),
  constraint source_composition_line_product_nonblank check (
    btrim(source_product_name) <> ''
  ),
  constraint source_composition_line_match_status_check check (
    match_status in ('UNMATCHED','AUTO_MATCHED','REVIEW_REQUIRED','VERIFIED','REJECTED')
  ),
  constraint source_composition_line_qty_nonnegative check (
    raw_quantity_value is null or raw_quantity_value >= 0
  ),
  constraint source_composition_line_source_row_key unique (source_import_id, source_row_no)
);

create index source_composition_line_product_idx
on regulatory.source_composition_line(matched_product_id);

create index source_composition_line_match_queue_idx
on regulatory.source_composition_line(match_status, source_import_id)
where match_status in ('UNMATCHED','REVIEW_REQUIRED');

create index source_composition_line_ingredient_idx
on regulatory.source_composition_line(normalized_ingredient_id);

create table regulatory.formulation_version (
  id bigint generated always as identity primary key,
  product_id integer not null references regulatory.product_dossier(product_id) on delete restrict,
  version_no integer not null,
  composition_title text not null,
  basis_text text,
  basis_value numeric,
  basis_uom_id bigint references public.inv_uom(id) on delete restrict,
  authority_type text not null,
  status text not null default 'DRAFT',
  effective_from date,
  effective_to date,
  approved_by uuid,
  approved_at timestamptz,
  approval_notes text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint formulation_version_version_positive check (version_no > 0),
  constraint formulation_version_title_nonblank check (btrim(composition_title) <> ''),
  constraint formulation_version_basis_positive check (basis_value is null or basis_value > 0),
  constraint formulation_version_basis_pair check (
    (basis_value is null and basis_uom_id is null)
    or (basis_value is not null and basis_uom_id is not null)
  ),
  constraint formulation_version_authority_check check (
    authority_type in (
      'PROPRIETARY_APPROVED_14_COLUMN','CLASSICAL_ACCEPTED_REFERENCE',
      'WORKING_DRAFT','OTHER_APPROVED_AUTHORITY'
    )
  ),
  constraint formulation_version_status_check check (
    status in ('DRAFT','RECONCILED','VERIFIED','APPROVED','RETIRED')
  ),
  constraint formulation_version_dates_check check (
    effective_to is null or effective_from is null or effective_to >= effective_from
  ),
  constraint formulation_version_approval_check check (
    status <> 'APPROVED' or (approved_by is not null and approved_at is not null)
  ),
  constraint formulation_version_product_version_key unique (product_id, version_no)
);

create unique index formulation_version_current_approved_uidx
on regulatory.formulation_version(product_id)
where status = 'APPROVED' and effective_to is null;

create index formulation_version_product_status_idx
on regulatory.formulation_version(product_id, status, version_no desc);

create index formulation_version_basis_uom_idx
on regulatory.formulation_version(basis_uom_id)
where basis_uom_id is not null;

create table regulatory.formulation_line (
  id bigint generated always as identity primary key,
  formulation_version_id bigint not null references regulatory.formulation_version(id) on delete cascade,
  line_no integer not null,
  ingredient_id bigint not null references regulatory.ingredient_identity(id) on delete restrict,
  ingredient_type_term_id bigint not null references regulatory.controlled_term(id) on delete restrict,
  ingredient_form_term_id bigint references regulatory.controlled_term(id) on delete restrict,
  part_used_term_id bigint references regulatory.controlled_term(id) on delete restrict,
  reference_publication_id integer references public.publication_details(id) on delete restrict,
  reference_text text,
  quantity_mode text not null,
  quantity_value numeric,
  measurement_term_id bigint references regulatory.controlled_term(id) on delete restrict,
  declared_quantity_text text,
  line_notes text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint formulation_line_line_positive check (line_no > 0),
  constraint formulation_line_quantity_mode_check check (
    quantity_mode in ('EXACT','QS','UP_TO_100_PERCENT','TEXTUAL_OR_SPECIAL')
  ),
  constraint formulation_line_quantity_nonnegative check (
    quantity_value is null or quantity_value > 0
  ),
  constraint formulation_line_quantity_shape_check check (
    (
      quantity_mode = 'EXACT'
      and quantity_value is not null
      and measurement_term_id is not null
    )
    or (
      quantity_mode in ('QS','UP_TO_100_PERCENT')
      and quantity_value is null
      and measurement_term_id is not null
    )
    or (
      quantity_mode = 'TEXTUAL_OR_SPECIAL'
      and nullif(btrim(declared_quantity_text),'') is not null
    )
  ),
  constraint formulation_line_version_line_key unique (formulation_version_id, line_no)
);

create index formulation_line_ingredient_idx
on regulatory.formulation_line(ingredient_id);

create index formulation_line_type_idx
on regulatory.formulation_line(ingredient_type_term_id);

create index formulation_line_form_idx
on regulatory.formulation_line(ingredient_form_term_id)
where ingredient_form_term_id is not null;

create index formulation_line_part_idx
on regulatory.formulation_line(part_used_term_id)
where part_used_term_id is not null;

create index formulation_line_reference_idx
on regulatory.formulation_line(reference_publication_id)
where reference_publication_id is not null;

create index formulation_line_measurement_idx
on regulatory.formulation_line(measurement_term_id)
where measurement_term_id is not null;

create table regulatory.formulation_line_evidence (
  formulation_line_id bigint not null references regulatory.formulation_line(id) on delete cascade,
  source_line_id bigint not null references regulatory.source_composition_line(id) on delete restrict,
  evidence_role text not null,
  comparison_result text not null default 'NOT_COMPARED',
  is_authoritative boolean not null default false,
  comparison_notes text,
  created_at timestamptz not null default now(),
  created_by uuid,
  primary key (formulation_line_id, source_line_id, evidence_role),
  constraint formulation_line_evidence_role_check check (
    evidence_role in (
      'STRUCTURED_SOURCE','APPROVED_AUTHORITY',
      'REFERENCE_AUTHORITY','OPERATIONAL_CROSSCHECK'
    )
  ),
  constraint formulation_line_evidence_result_check check (
    comparison_result in (
      'NOT_COMPARED','MATCH','NORMALIZED_MATCH','QUANTITY_MISMATCH',
      'UNIT_MISMATCH','INGREDIENT_MISMATCH','MISSING_IN_14_COLUMN',
      'MISSING_IN_PROD_ING','REVIEW_REQUIRED'
    )
  )
);

create index formulation_line_evidence_source_idx
on regulatory.formulation_line_evidence(source_line_id);

create table regulatory.reconciliation_issue (
  id bigint generated always as identity primary key,
  product_id integer not null references regulatory.product_dossier(product_id) on delete cascade,
  formulation_line_id bigint references regulatory.formulation_line(id) on delete set null,
  left_source_line_id bigint references regulatory.source_composition_line(id) on delete restrict,
  right_source_line_id bigint references regulatory.source_composition_line(id) on delete restrict,
  issue_code text not null,
  severity text not null default 'ERROR',
  status text not null default 'OPEN',
  details_json jsonb not null default '{}'::jsonb,
  resolution_text text,
  assigned_to uuid,
  resolved_by uuid,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint reconciliation_issue_code_nonblank check (btrim(issue_code) <> ''),
  constraint reconciliation_issue_severity_check check (
    severity in ('INFO','WARNING','ERROR','BLOCKER')
  ),
  constraint reconciliation_issue_status_check check (
    status in ('OPEN','IN_REVIEW','RESOLVED','WAIVED')
  ),
  constraint reconciliation_issue_resolution_check check (
    status not in ('RESOLVED','WAIVED')
    or (resolved_by is not null and resolved_at is not null and nullif(btrim(resolution_text),'') is not null)
  )
);

create index reconciliation_issue_open_queue_idx
on regulatory.reconciliation_issue(status, severity, product_id, created_at)
where status in ('OPEN','IN_REVIEW');

create index reconciliation_issue_formulation_line_idx
on regulatory.reconciliation_issue(formulation_line_id)
where formulation_line_id is not null;

create index reconciliation_issue_left_source_idx
on regulatory.reconciliation_issue(left_source_line_id)
where left_source_line_id is not null;

create index reconciliation_issue_right_source_idx
on regulatory.reconciliation_issue(right_source_line_id)
where right_source_line_id is not null;

create table regulatory.approved_laboratory (
  id bigint generated always as identity primary key,
  canonical_name text not null,
  proc_vendor_id bigint references public.proc_vendor(vendor_id) on delete set null,
  form48_license_no text,
  valid_from date,
  valid_to date,
  is_active boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint approved_laboratory_name_nonblank check (btrim(canonical_name) <> ''),
  constraint approved_laboratory_dates_check check (
    valid_to is null or valid_from is null or valid_to >= valid_from
  )
);

create unique index approved_laboratory_name_uidx
on regulatory.approved_laboratory(lower(btrim(canonical_name)));

create index approved_laboratory_vendor_idx
on regulatory.approved_laboratory(proc_vendor_id)
where proc_vendor_id is not null;

create table regulatory.stability_study (
  id bigint generated always as identity primary key,
  product_id integer not null references regulatory.product_dossier(product_id) on delete restrict,
  testing_protocol_term_id bigint not null references regulatory.controlled_term(id) on delete restrict,
  study_start_date date not null,
  study_end_date date not null,
  shelf_life_months integer not null,
  report_date date not null,
  quality_control_mode text not null,
  approved_laboratory_id bigint references regulatory.approved_laboratory(id) on delete restrict,
  portal_batch_text text,
  status text not null default 'DRAFT',
  notes text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint stability_study_dates_check check (study_end_date >= study_start_date),
  constraint stability_study_report_date_check check (report_date >= study_start_date),
  constraint stability_study_shelf_life_positive check (shelf_life_months > 0),
  constraint stability_study_qc_mode_check check (quality_control_mode in ('IN','OUT')),
  constraint stability_study_lab_condition check (
    (quality_control_mode = 'OUT' and approved_laboratory_id is not null)
    or (quality_control_mode = 'IN' and approved_laboratory_id is null)
  ),
  constraint stability_study_status_check check (
    status in ('DRAFT','VERIFIED','READY','PORTAL_ENTERED','RETIRED')
  ),
  constraint stability_study_natural_key unique (
    product_id, testing_protocol_term_id, study_start_date, study_end_date
  )
);

create index stability_study_product_status_idx
on regulatory.stability_study(product_id, status, report_date desc);

create index stability_study_protocol_idx
on regulatory.stability_study(testing_protocol_term_id);

create index stability_study_laboratory_idx
on regulatory.stability_study(approved_laboratory_id)
where approved_laboratory_id is not null;

create table regulatory.stability_study_batch (
  study_id bigint not null references regulatory.stability_study(id) on delete cascade,
  sequence_no integer not null,
  bmr_id integer references public.bmr_details(id) on delete restrict,
  batch_no text not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  primary key (study_id, sequence_no),
  constraint stability_study_batch_sequence_positive check (sequence_no > 0),
  constraint stability_study_batch_no_nonblank check (btrim(batch_no) <> ''),
  constraint stability_study_batch_no_key unique (study_id, batch_no)
);

create index stability_study_batch_bmr_idx
on regulatory.stability_study_batch(bmr_id)
where bmr_id is not null;

create table regulatory.document_asset (
  id bigint generated always as identity primary key,
  document_type text not null,
  storage_bucket text not null,
  storage_path text not null,
  original_file_name text not null,
  mime_type text,
  file_size_bytes bigint,
  content_sha256 text,
  source_document_id bigint references regulatory.document_asset(id) on delete restrict,
  source_page_from integer,
  source_page_to integer,
  generation_status text not null default 'SOURCE',
  is_active boolean not null default true,
  metadata_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  created_by uuid,
  constraint document_asset_type_check check (
    document_type in (
      'CONSOLIDATED_LICENSE_SCAN','APPROVED_PRODUCT_COPY',
      'QC_TEST_REPORT','PORTAL_UPLOAD_ARTIFACT','OTHER'
    )
  ),
  constraint document_asset_bucket_nonblank check (btrim(storage_bucket) <> ''),
  constraint document_asset_path_nonblank check (btrim(storage_path) <> ''),
  constraint document_asset_name_nonblank check (btrim(original_file_name) <> ''),
  constraint document_asset_size_nonnegative check (
    file_size_bytes is null or file_size_bytes >= 0
  ),
  constraint document_asset_sha256_format check (
    content_sha256 is null or content_sha256 ~ '^[0-9a-fA-F]{64}$'
  ),
  constraint document_asset_pages_positive check (
    (source_page_from is null or source_page_from > 0)
    and (source_page_to is null or source_page_to > 0)
  ),
  constraint document_asset_page_pair check (
    (source_page_from is null and source_page_to is null)
    or (
      source_document_id is not null
      and source_page_from is not null
      and source_page_to is not null
      and source_page_to >= source_page_from
    )
  ),
  constraint document_asset_generation_status_check check (
    generation_status in ('SOURCE','PENDING','GENERATED','VERIFIED','FAILED')
  ),
  constraint document_asset_storage_key unique (storage_bucket, storage_path)
);

create index document_asset_source_idx
on regulatory.document_asset(source_document_id)
where source_document_id is not null;

create unique index document_asset_hash_uidx
on regulatory.document_asset(content_sha256)
where content_sha256 is not null and generation_status in ('SOURCE','GENERATED','VERIFIED');

create table regulatory.product_document (
  product_id integer not null references regulatory.product_dossier(product_id) on delete cascade,
  document_asset_id bigint not null references regulatory.document_asset(id) on delete restrict,
  document_purpose text not null,
  is_current boolean not null default true,
  mapping_notes text,
  created_at timestamptz not null default now(),
  created_by uuid,
  primary key (product_id, document_asset_id, document_purpose),
  constraint product_document_purpose_check check (
    document_purpose in ('APPROVED_PRODUCT_COPY','LICENSE_SOURCE','SUPPORTING_DOCUMENT')
  )
);

create unique index product_document_current_uidx
on regulatory.product_document(product_id, document_purpose)
where is_current;

create index product_document_asset_idx
on regulatory.product_document(document_asset_id);

create table regulatory.stability_study_document (
  study_id bigint not null references regulatory.stability_study(id) on delete cascade,
  document_asset_id bigint not null references regulatory.document_asset(id) on delete restrict,
  document_purpose text not null default 'TEST_REPORT',
  is_current boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid,
  primary key (study_id, document_asset_id, document_purpose),
  constraint stability_study_document_purpose_check check (
    document_purpose in ('TEST_REPORT','SUPPORTING_DOCUMENT','PORTAL_UPLOAD_ARTIFACT')
  )
);

create unique index stability_study_document_current_uidx
on regulatory.stability_study_document(study_id, document_purpose)
where is_current;

create index stability_study_document_asset_idx
on regulatory.stability_study_document(document_asset_id);

create table regulatory.portal_product_state (
  product_id integer not null references regulatory.product_dossier(product_id) on delete cascade,
  portal_code text not null default 'EAUSHADHI',
  external_product_id text,
  product_entry_status text not null default 'NOT_STARTED',
  composition_status text not null default 'NOT_STARTED',
  submission_status text not null default 'NOT_SUBMITTED',
  qc_status text not null default 'NOT_EVALUATED',
  last_readback_at timestamptz,
  last_verified_at timestamptz,
  last_error_code text,
  last_error_message text,
  row_version bigint not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (product_id, portal_code),
  constraint portal_product_state_entry_check check (
    product_entry_status in ('NOT_STARTED','DRAFT','CREATED','VERIFIED','FAILED','BLOCKED')
  ),
  constraint portal_product_state_composition_check check (
    composition_status in ('NOT_STARTED','PARTIAL','COMPLETE','VERIFIED','FAILED','BLOCKED')
  ),
  constraint portal_product_state_submission_check check (
    submission_status in (
      'NOT_SUBMITTED','SUBMITTED','UNDER_SCRUTINY','REFERRED_BACK',
      'APPROVED','REJECTED','FAILED','BLOCKED'
    )
  ),
  constraint portal_product_state_qc_check check (
    qc_status in (
      'NOT_EVALUATED','NOT_APPLICABLE','PENDING','READY',
      'ENTERED','VERIFIED','FAILED','BLOCKED'
    )
  ),
  constraint portal_product_state_row_version_positive check (row_version > 0),
  constraint portal_product_state_verify_order check (
    last_verified_at is null or last_readback_at is null or last_verified_at >= last_readback_at
  )
);

create unique index portal_product_state_external_uidx
on regulatory.portal_product_state(portal_code, external_product_id)
where external_product_id is not null;

create index portal_product_state_work_queue_idx
on regulatory.portal_product_state(
  portal_code, product_entry_status, composition_status, submission_status, qc_status
);

create table regulatory.portal_operation (
  id bigint generated always as identity primary key,
  product_id integer not null references regulatory.product_dossier(product_id) on delete cascade,
  portal_code text not null default 'EAUSHADHI',
  operation_type text not null,
  idempotency_key text not null,
  status text not null default 'QUEUED',
  attempt_no integer not null default 1,
  payload_sha256 text,
  started_at timestamptz,
  completed_at timestamptz,
  error_code text,
  error_message text,
  response_metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  created_by uuid,
  constraint portal_operation_type_check check (
    operation_type in (
      'CREATE_PRODUCT','UPDATE_PRODUCT','ADD_COMPOSITION','UPDATE_COMPOSITION',
      'SUBMIT_PRODUCT','ENTER_QC','UPDATE_QC','READ_BACK'
    )
  ),
  constraint portal_operation_key_nonblank check (btrim(idempotency_key) <> ''),
  constraint portal_operation_status_check check (
    status in ('QUEUED','RUNNING','SUCCEEDED','FAILED','BLOCKED','CANCELLED')
  ),
  constraint portal_operation_attempt_positive check (attempt_no > 0),
  constraint portal_operation_sha256_format check (
    payload_sha256 is null or payload_sha256 ~ '^[0-9a-fA-F]{64}$'
  ),
  constraint portal_operation_time_order check (
    completed_at is null or started_at is null or completed_at >= started_at
  ),
  constraint portal_operation_terminal_time check (
    status not in ('SUCCEEDED','FAILED','BLOCKED','CANCELLED') or completed_at is not null
  ),
  constraint portal_operation_idempotency_key unique (idempotency_key)
);

create index portal_operation_product_idx
on regulatory.portal_operation(product_id, portal_code, created_at desc);

create index portal_operation_queue_idx
on regulatory.portal_operation(status, created_at, id)
where status in ('QUEUED','RUNNING','BLOCKED');

create table regulatory.audit_event (
  id bigint generated always as identity primary key,
  entity_schema text not null,
  entity_table text not null,
  entity_key text,
  action text not null,
  old_data jsonb,
  new_data jsonb,
  actor_user_id uuid,
  application_name text,
  occurred_at timestamptz not null default now(),
  constraint regulatory_audit_action_check check (
    action in ('INSERT','UPDATE','DELETE')
  )
);

create index regulatory_audit_entity_idx
on regulatory.audit_event(entity_schema, entity_table, entity_key, occurred_at desc);

create index regulatory_audit_actor_idx
on regulatory.audit_event(actor_user_id, occurred_at desc)
where actor_user_id is not null;

create or replace function regulatory.trg_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  if to_jsonb(new) ? 'row_version' and tg_op = 'UPDATE' then
    new := jsonb_populate_record(new, jsonb_build_object(
      'row_version', coalesce((to_jsonb(old)->>'row_version')::bigint, 0) + 1
    ));
  end if;
  return new;
end;
$$;

create or replace function regulatory.assert_term_domain(
  p_term_id bigint,
  p_expected_domain text
)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_term_id is null then
    return;
  end if;

  if not exists (
    select 1
    from regulatory.controlled_term t
    where t.id = p_term_id
      and t.domain_code = p_expected_domain
      and t.is_active
  ) then
    raise exception 'Controlled term % is not an active % term', p_term_id, p_expected_domain;
  end if;
end;
$$;

create or replace function regulatory.trg_validate_product_dossier_terms()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform regulatory.assert_term_domain(new.system_term_id, 'SYSTEM');
  perform regulatory.assert_term_domain(new.medicine_class_term_id, 'MEDICINE_CLASS');
  perform regulatory.assert_term_domain(new.dosage_form_term_id, 'DOSAGE_FORM');
  perform regulatory.assert_term_domain(new.subtype_term_id, 'PRODUCT_SUBTYPE');
  perform regulatory.assert_term_domain(new.permission_purpose_term_id, 'PERMISSION_PURPOSE');
  return new;
end;
$$;

create or replace function regulatory.trg_validate_pharmacological_action_term()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform regulatory.assert_term_domain(new.action_term_id, 'PHARMACOLOGICAL_ACTION');
  return new;
end;
$$;

create or replace function regulatory.trg_validate_formulation_line_terms()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform regulatory.assert_term_domain(new.ingredient_type_term_id, 'INGREDIENT_ROLE');
  perform regulatory.assert_term_domain(new.ingredient_form_term_id, 'INGREDIENT_FORM');
  perform regulatory.assert_term_domain(new.part_used_term_id, 'PART_USED');
  perform regulatory.assert_term_domain(new.measurement_term_id, 'MEASUREMENT_UNIT');
  return new;
end;
$$;

create or replace function regulatory.trg_validate_stability_study_term()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform regulatory.assert_term_domain(new.testing_protocol_term_id, 'QC_PROTOCOL');
  return new;
end;
$$;

create or replace function regulatory.trg_audit_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_key text;
begin
  if tg_op = 'INSERT' then
    v_old := null;
    v_new := to_jsonb(new);
  elsif tg_op = 'UPDATE' then
    v_old := to_jsonb(old);
    v_new := to_jsonb(new);
  else
    v_old := to_jsonb(old);
    v_new := null;
  end if;

  v_key := coalesce(
    v_new->>'id', v_new->>'product_id', v_new->>'study_id',
    v_old->>'id', v_old->>'product_id', v_old->>'study_id'
  );

  insert into regulatory.audit_event(
    entity_schema, entity_table, entity_key, action,
    old_data, new_data, actor_user_id, application_name
  )
  values (
    tg_table_schema, tg_table_name, v_key, tg_op,
    v_old, v_new, auth.uid(), current_setting('application_name', true)
  );

  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create trigger product_dossier_set_updated_at
before update on regulatory.product_dossier
for each row execute function regulatory.trg_set_updated_at();

create trigger product_dossier_validate_terms
before insert or update on regulatory.product_dossier
for each row execute function regulatory.trg_validate_product_dossier_terms();

create trigger product_pharmacological_action_validate_term
before insert or update on regulatory.product_pharmacological_action
for each row execute function regulatory.trg_validate_pharmacological_action_term();

create trigger product_controlled_declaration_set_updated_at
before update on regulatory.product_controlled_declaration
for each row execute function regulatory.trg_set_updated_at();

create trigger ingredient_identity_set_updated_at
before update on regulatory.ingredient_identity
for each row execute function regulatory.trg_set_updated_at();

create trigger formulation_version_set_updated_at
before update on regulatory.formulation_version
for each row execute function regulatory.trg_set_updated_at();

create trigger formulation_line_set_updated_at
before update on regulatory.formulation_line
for each row execute function regulatory.trg_set_updated_at();

create trigger formulation_line_validate_terms
before insert or update on regulatory.formulation_line
for each row execute function regulatory.trg_validate_formulation_line_terms();

create trigger reconciliation_issue_set_updated_at
before update on regulatory.reconciliation_issue
for each row execute function regulatory.trg_set_updated_at();

create trigger approved_laboratory_set_updated_at
before update on regulatory.approved_laboratory
for each row execute function regulatory.trg_set_updated_at();

create trigger stability_study_set_updated_at
before update on regulatory.stability_study
for each row execute function regulatory.trg_set_updated_at();

create trigger stability_study_validate_term
before insert or update on regulatory.stability_study
for each row execute function regulatory.trg_validate_stability_study_term();

create trigger portal_product_state_set_updated_at
before update on regulatory.portal_product_state
for each row execute function regulatory.trg_set_updated_at();

do $$
declare
  v_table text;
begin
  foreach v_table in array array[
    'controlled_term',
    'portal_vocabulary_snapshot',
    'portal_option',
    'portal_option_relation',
    'term_portal_mapping',
    'product_dossier',
    'product_pharmacological_action',
    'product_controlled_declaration',
    'ingredient_identity',
    'ingredient_stock_item_map',
    'source_import',
    'source_composition_line',
    'formulation_version',
    'formulation_line',
    'formulation_line_evidence',
    'reconciliation_issue',
    'approved_laboratory',
    'stability_study',
    'stability_study_batch',
    'document_asset',
    'product_document',
    'stability_study_document',
    'portal_product_state',
    'portal_operation'
  ]
  loop
    execute format(
      'create trigger %I_audit after insert or update or delete on regulatory.%I for each row execute function regulatory.trg_audit_row()',
      v_table, v_table
    );
  end loop;
end
$$;

create or replace view regulatory.v_product_controlled_declaration
with (security_invoker = true)
as
select
  d.product_id,
  d.contains_bhang,
  d.contains_opium,
  d.contains_other_narcotic,
  d.contains_schedule_e1,
  d.contains_self_generated_alcohol,
  d.verification_status,
  case
    when d.verification_status <> 'VERIFIED' then 'UNVERIFIED'
    when d.contains_bhang
      or d.contains_opium
      or d.contains_other_narcotic
      or d.contains_schedule_e1
      or d.contains_self_generated_alcohol
      then 'YES'
    else 'NO'
  end as eaushadhi_combined_answer,
  d.verified_by,
  d.verified_at
from regulatory.product_controlled_declaration d;

create or replace view regulatory.v_product_dossier_readiness
with (security_invoker = true)
as
select
  d.product_id,
  p.item as product_name,
  d.scope_decision,
  d.dossier_status,
  array_remove(array[
    case when d.scope_decision <> 'IN_SCOPE' then 'NOT_IN_SCOPE' end,
    case when d.system_term_id is null then 'SYSTEM_MISSING' end,
    case when d.medicine_class_term_id is null then 'MEDICINE_CLASS_MISSING' end,
    case when d.dosage_form_term_id is null then 'DOSAGE_FORM_MISSING' end,
    case when d.subtype_term_id is null then 'SUBTYPE_MISSING' end,
    case when d.permission_purpose_term_id is null then 'PERMISSION_PURPOSE_MISSING' end,
    case when nullif(btrim(coalesce(d.composition_title,'')),'') is null then 'COMPOSITION_TITLE_MISSING' end,
    case when nullif(btrim(coalesce(d.diseases_conditions_text,'')),'') is null then 'DISEASES_CONDITIONS_MISSING' end,
    case when not exists (
      select 1 from regulatory.product_pharmacological_action a
      where a.product_id = d.product_id
    ) then 'PHARMACOLOGICAL_ACTION_MISSING' end,
    case when not exists (
      select 1 from regulatory.product_controlled_declaration cd
      where cd.product_id = d.product_id
        and cd.verification_status = 'VERIFIED'
    ) then 'CONTROLLED_DECLARATION_UNVERIFIED' end,
    case when not exists (
      select 1 from regulatory.formulation_version f
      where f.product_id = d.product_id
        and f.status = 'APPROVED'
        and f.effective_to is null
    ) then 'APPROVED_FORMULATION_MISSING' end,
    case when not exists (
      select 1 from regulatory.product_document pd
      where pd.product_id = d.product_id
        and pd.document_purpose = 'APPROVED_PRODUCT_COPY'
        and pd.is_current
    ) then 'APPROVED_PRODUCT_COPY_MISSING' end,
    case when exists (
      select 1 from regulatory.reconciliation_issue ri
      where ri.product_id = d.product_id
        and ri.status in ('OPEN','IN_REVIEW')
        and ri.severity in ('ERROR','BLOCKER')
    ) then 'BLOCKING_RECONCILIATION_ISSUE' end
  ], null)::text[] as blocking_reasons,
  (
    d.scope_decision = 'IN_SCOPE'
    and d.system_term_id is not null
    and d.medicine_class_term_id is not null
    and d.dosage_form_term_id is not null
    and d.subtype_term_id is not null
    and d.permission_purpose_term_id is not null
    and nullif(btrim(coalesce(d.composition_title,'')),'') is not null
    and nullif(btrim(coalesce(d.diseases_conditions_text,'')),'') is not null
    and exists (
      select 1 from regulatory.product_pharmacological_action a
      where a.product_id = d.product_id
    )
    and exists (
      select 1 from regulatory.product_controlled_declaration cd
      where cd.product_id = d.product_id
        and cd.verification_status = 'VERIFIED'
    )
    and exists (
      select 1 from regulatory.formulation_version f
      where f.product_id = d.product_id
        and f.status = 'APPROVED'
        and f.effective_to is null
    )
    and exists (
      select 1 from regulatory.product_document pd
      where pd.product_id = d.product_id
        and pd.document_purpose = 'APPROVED_PRODUCT_COPY'
        and pd.is_current
    )
    and not exists (
      select 1 from regulatory.reconciliation_issue ri
      where ri.product_id = d.product_id
        and ri.status in ('OPEN','IN_REVIEW')
        and ri.severity in ('ERROR','BLOCKER')
    )
  ) as is_ready_for_product_entry
from regulatory.product_dossier d
join public.products p on p.id = d.product_id;

insert into regulatory.controlled_term(domain_code, code, label, description)
values
  ('SYSTEM','AYURVEDA','Ayurveda','Canonical system of medicine'),
  ('SYSTEM','SIDDHA','Siddha','Canonical system of medicine'),
  ('MEDICINE_CLASS','CLASSICAL','Classical Medicine','Canonical regulatory medicine class'),
  ('MEDICINE_CLASS','PROPRIETARY','Proprietary Medicine','Canonical regulatory medicine class'),
  ('PERMISSION_PURPOSE','REGULAR','Regular','Current SASV migration default'),
  ('PERMISSION_PURPOSE','EXPORT_ONLY','Export Only','Export-only permission purpose'),
  ('INGREDIENT_ROLE','ACTIVE_INGREDIENT','Active Ingredient','Therapeutically active formulation ingredient'),
  ('INGREDIENT_ROLE','BASE_EXCIPIENT','Base / Excipient','Base or excipient ingredient'),
  ('INGREDIENT_ROLE','PRESERVATIVE','Preservative','Preservative ingredient'),
  ('INGREDIENT_ROLE','PROCESS_MATERIAL','Process Material','Bhavana or other process material'),
  ('QC_PROTOCOL','ACCELERATED_3_MONTH','(3) Month Accelerated Stability','e-Aushadhi QC protocol'),
  ('QC_PROTOCOL','ACCELERATED_6_MONTH','(6) Month Accelerated Stability','e-Aushadhi QC protocol'),
  ('QC_PROTOCOL','REAL_TIME_STABILITY','Real Time Stability','e-Aushadhi QC protocol'),
  ('QC_PROTOCOL','OTHER','Others','Other e-Aushadhi QC protocol'),
  ('MEASUREMENT_UNIT','QS','q.s.','Quantity sufficient'),
  ('MEASUREMENT_UNIT','UP_TO_100_PERCENT','Up to 100%','Portal special quantity unit');

comment on table regulatory.product_dossier is
'One governed regulatory dossier per existing public.products row; also records explicit migration scope.';
comment on table regulatory.source_composition_line is
'Typed staging of individual-sheet source rows. Pooled Apps Script sheets are not authoritative provenance.';
comment on table regulatory.formulation_version is
'Versioned canonical regulatory formulation; approved versions are immutable by workflow and only one may be current.';
comment on table regulatory.formulation_line_evidence is
'Links canonical formulation lines to individual source rows and records comparison result and authority role.';
comment on table regulatory.stability_study is
'e-Aushadhi QC/stability study register model; not a replacement for routine lab.analysis_record.';
comment on table regulatory.portal_operation is
'Idempotent, resumable portal UI operation log. Must never contain credentials, cookies or session tokens.';
comment on table regulatory.audit_event is
'Append-only row-change audit for governed regulatory tables.';

do $$
declare
  v_table text;
begin
  for v_table in
    select c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'regulatory'
      and c.relkind = 'r'
  loop
    execute format('alter table regulatory.%I enable row level security', v_table);
    execute format('alter table regulatory.%I force row level security', v_table);
    execute format(
      'create policy deny_direct_client_access on regulatory.%I for all to anon, authenticated using (false) with check (false)',
      v_table
    );
  end loop;
end
$$;

revoke all on schema regulatory from public, anon, authenticated;
revoke all on all tables in schema regulatory from public, anon, authenticated;
revoke all on all sequences in schema regulatory from public, anon, authenticated;
revoke all on all functions in schema regulatory from public, anon, authenticated;

grant usage on schema regulatory to service_role;
grant select, insert, update, delete on all tables in schema regulatory to service_role;
grant usage, select on all sequences in schema regulatory to service_role;
grant execute on all functions in schema regulatory to service_role;

alter default privileges for role postgres in schema regulatory
  revoke all on tables from public, anon, authenticated;
alter default privileges for role postgres in schema regulatory
  revoke all on sequences from public, anon, authenticated;
alter default privileges for role postgres in schema regulatory
  revoke execute on functions from public, anon, authenticated;
alter default privileges for role postgres in schema regulatory
  grant select, insert, update, delete on tables to service_role;
alter default privileges for role postgres in schema regulatory
  grant usage, select on sequences to service_role;
alter default privileges for role postgres in schema regulatory
  grant execute on functions to service_role;
