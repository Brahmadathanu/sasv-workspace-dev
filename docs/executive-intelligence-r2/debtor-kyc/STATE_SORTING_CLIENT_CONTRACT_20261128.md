# R8 State classification and global sorting client contract

Production project `qhmoqtxpeasamtlxaoak`. Migration and verification details are recorded below.

## Classification

Load the catalogue with `ei_debtor_lookups()`. Use region `code` and returned IDs. Build Region → Godown → State → District → Area. Debtor Type is independent.

- IK always resolves to active Kerala, including when a draft has only a region. Auto-select Kerala. OK offers the active State and Union Territory records with the selected region ID. Each district belongs to one State. A district is selectable when it is active, belongs to the State and has active coverage for the selected godown. An active godown can cover districts in several States within its region. A State may be selected in an OK draft even when it has no district coverage yet.
- Activation requires Region, Godown, State, District, Area and Type with a valid hierarchy. A district requires a godown, and an area requires a district. An explicitly selected State requires its matching region. State is derived from the district when a district exists. An OK draft without a district can persist its selected State and will return it on reload.
- A non-null classification payload replaces the previous classification. Send the current values for all selected fields. Omit `state_id` for legacy district-derived or IK-derived classification. If present, `state_id` must match the derived value exactly. Explicit null is rejected when a district or IK determines the State. In an unbound OK draft, null or omission clears State intent. A SQL null `p_class` keeps the stored classification. Clear downstream selections when a parent changes and omit blank fields or send null as allowed.
- Deactivation of a master can invalidate an active debtor. Visible State labels remain available on those records. Finance keeps their accounting rows in the unclassified scope, and outstanding debtors with ineffective KYC remain eligible for the Management Alert. Profile `status` is the stored lifecycle. `classification_valid` and report `kyc_status` reflect effective classification. Address `p_profile.state_name` is free-form and optional.

## RPC signatures and defaults

All functions are under `public`. The SQL signatures below give positional order and the exact parameter names for Supabase `rpc()`. Required parameters have no default. Use named arguments in the client.

```sql
ei_debtor_lookups()

ei_debtor_profile(p_id bigint)

ei_debtor_save(p_id bigint, p_revision bigint, p_class jsonb,
  p_profile jsonb, p_action text, p_reason text)

ei_debtor_master_set(p_kind text, p_id bigint, p_godown_id integer,
  p_revision bigint, p_data jsonb, p_reason text)

ei_debtor_audit_page(p_entity text, p_id bigint DEFAULT NULL,
  p_limit integer DEFAULT 50, p_offset integer DEFAULT 0)

ei_debtor_register_page(p_search text DEFAULT '', p_limit integer DEFAULT 50,
  p_offset integer DEFAULT 0, p_sort text DEFAULT 'name_asc',
  p_region_id integer DEFAULT NULL, p_godown_id integer DEFAULT NULL,
  p_district_id bigint DEFAULT NULL, p_area_id bigint DEFAULT NULL,
  p_type_id bigint DEFAULT NULL, p_partition text DEFAULT 'all',
  p_state_id bigint DEFAULT NULL)

get_mis_finance_party_page(p_group_filter text DEFAULT 'payables',
  p_search text DEFAULT '', p_limit integer DEFAULT 25, p_offset integer DEFAULT 0,
  p_region_id integer DEFAULT NULL, p_godown_id integer DEFAULT NULL,
  p_district_id bigint DEFAULT NULL, p_area_id bigint DEFAULT NULL,
  p_type_id bigint DEFAULT NULL, p_partition text DEFAULT 'all',
  p_sort text DEFAULT 'default', p_state_id bigint DEFAULT NULL)

get_mis_finance_ageing_summary(p_as_of date DEFAULT NULL,
  p_basis text DEFAULT 'bill_date', p_bounds integer[] DEFAULT ARRAY[30,60,90],
  p_age_min integer DEFAULT NULL, p_age_max integer DEFAULT NULL,
  p_region_id integer DEFAULT NULL, p_godown_id integer DEFAULT NULL,
  p_district_id bigint DEFAULT NULL, p_area_id bigint DEFAULT NULL,
  p_type_id bigint DEFAULT NULL, p_partition text DEFAULT 'all',
  p_state_id bigint DEFAULT NULL)

get_mis_finance_ageing_party_page(p_group_filter text DEFAULT 'payables',
  p_search text DEFAULT '', p_as_of date DEFAULT NULL, p_basis text DEFAULT 'bill_date',
  p_bounds integer[] DEFAULT ARRAY[30,60,90], p_age_min integer DEFAULT NULL,
  p_age_max integer DEFAULT NULL, p_limit integer DEFAULT 25, p_offset integer DEFAULT 0,
  p_region_id integer DEFAULT NULL, p_godown_id integer DEFAULT NULL,
  p_district_id bigint DEFAULT NULL, p_area_id bigint DEFAULT NULL,
  p_type_id bigint DEFAULT NULL, p_partition text DEFAULT 'all',
  p_state_id bigint DEFAULT NULL)

get_mis_finance_bill_page(p_group_filter text DEFAULT 'all', p_party text DEFAULT NULL,
  p_as_of date DEFAULT NULL, p_basis text DEFAULT 'bill_date',
  p_bounds integer[] DEFAULT ARRAY[30,60,90], p_age_min integer DEFAULT NULL,
  p_age_max integer DEFAULT NULL, p_limit integer DEFAULT 100, p_offset integer DEFAULT 0,
  p_region_id integer DEFAULT NULL, p_godown_id integer DEFAULT NULL,
  p_district_id bigint DEFAULT NULL, p_area_id bigint DEFAULT NULL,
  p_type_id bigint DEFAULT NULL, p_partition text DEFAULT 'all',
  p_state_id bigint DEFAULT NULL)
```

## Lookup, profile, master and audit responses

- Lookups return an object of arrays `regions`, `godowns`, `states`, `districts`, `coverage`, `areas`, `types`. Region and godown rows retain their existing fields. A State row is `{id, region_id, state_name, state_kind, is_active, revision}`, where `state_kind` is `STATE` or `UNION_TERRITORY`. District rows are `{id, region_id, state_id, state_name, district_name, is_active, revision}`. Coverage rows are `{godown_id, district_id, is_active, revision}`. Area rows are `{id, district_id, area_name, is_active, revision}`. Type rows are `{id, code, name, definition, is_active, revision}`. Inactive rows are available for display and audit. Active selectors exclude them.
- Profile returns `{identity, classification, profile, revision, status, classification_valid, aliases}` or null for an unknown debtor. `classification` is null when missing, otherwise it has `debtor_id, region_id, godown_id, district_id, area_id, type_id, revision, updated_at, updated_by, reason, state_id, state_name`. Send only dimensions in `p_class`. A synthetic OK draft example is `{"region_id":2,"godown_id":20,"state_id":28,"district_id":null,"area_id":null,"type_id":null}`. IDs are illustrative. The `identity` keys are `id, ledger_name, created_at`. Each alias has `party_key, debtor_id, source_name, is_primary, is_active, revision`. The nullable `profile` record has the editable profile fields below plus `debtor_id, updated_at, updated_by, lifecycle_status, revision, status_reason, activated_at, activated_by, inactivated_at, inactivated_by`. For saves, the optional profile keys are `business_name, contact_person, phone, alternate_phone, email, address_line_1, address_line_2, locality, postal_code, state_name, country_name, gstin, notes, verification_status`. Profile edits are patches and blank strings become null. Verification status accepts `UNVERIFIED`, `VERIFIED` and `REVIEW`. Commercial terms are independent.
- Save uses the profile revision starting at 0 and requires a reason of 1–2000 characters. `p_action` is `SAVE`, `ACTIVATE` or `INACTIVATE`. Activation also handles reactivation. Inactivation requires stored ACTIVE and null classification/profile payloads. An ACTIVE save must retain valid classification. The response is `{debtor_id, revision, status, classification_valid}`. Reload the profile for the State label and stored dimensions.
- State maintenance uses `p_kind: 'state'`, an existing `p_id`, `p_godown_id: null`, the current positive `p_revision`, `p_data: {is_active: boolean}` and the reason. It returns the updated State row with incremented revision. The catalogue fixes State names, kinds, region and IDs. Creation, renaming, deletion and reparenting are closed. Kerala cannot be deactivated. Re-enabling an eligible State restores validity for previous active debtors whose remaining hierarchy is still valid.
- District creation uses `p_kind: 'district'`, null IDs, revision 0, and `p_data: {region_id, state_id, district_name, is_active?}`. Legacy callers may supply `state_name` in place of `state_id`, with trimmed case-insensitive matching inside the region. If both are provided they must agree. The response contains the canonical name and State ID. District updates retain the existing State, with `state_id` and `state_name` accepted only as matching values. Coverage identifies its district via `p_id` and godown via `p_godown_id`. Adding or enabling effective coverage requires a matching region and active district/State. Area creation uses its district via `p_data.district_id`. New areas and area reactivation require active district and State. Existing type operations are unchanged.
- KYC audit returns `{total_rows, rows}`. Each row has `id, entity_name, entity_id, operation, actor_user_id, reason, event_at, old_record, new_record`. Use `p_entity: 'ei_debtor_state'` and optionally `p_id` to inspect State changes. Classification changes remain under `ei_debtor_classification`. Those audit records expose `draft_state_id` when saved before district selection. For completed records resolve the State through the audited district ID and the immutable district parent. Other existing KYC audit entities are `ei_debtor`, `ei_debtor_alias`, `ei_debtor_kyc`, `ei_debtor_district`, `ei_debtor_godown_district`, `ei_debtor_area`, `ei_debtor_type`. Commercial audit entities `ei_debtor_type_terms` and `ei_debtor_terms_override` retain independent permissions.

## Reporting and pagination

The shared dimensions are `p_region_id, p_godown_id, p_state_id, p_district_id, p_area_id, p_type_id`. Null means no restriction. With `p_partition='all'`, adding a non-null dimension restricts the result to effective ACTIVE classifications that match all supplied dimensions. `classified` also requires effective ACTIVE classification. `unclassified` includes debtor statuses `UNMAPPED`, `DRAFT`, `INACTIVE` and `INVALID`, and conflicts with every non-null dimension. Missing or inactive State IDs produce an empty matching subset. Clear incompatible filters when switching to unclassified.

- **Historical register** returns `{total_rows, rows}`. A row has `debtor_id, ledger_name, party_key, report_date, bill_count, signed_amount, kyc_status, region_id, godown_id, district_id, area_id, type_id, state_id, state_name`. Its default scope includes current, historical, and unreserved unmapped debtors. Search matches ledger and alias names. Historical debtors with no bills have zero amount. Totals remain available on empty pages.
- **Current Finance parties** return an array of rows with `report_date, mis_group_name, party_name, bill_count, signed_outstanding_tally_value, outstanding_amount_mis_value, absolute_bill_line_total, total_rows, debtor_id, region_id, godown_id, district_id, area_id, type_id, kyc_status, state_id, state_name`. Company creditor rows have null debtor classification. `total_rows` is repeated on each returned row.
- **Ageing summary** returns `{as_of, basis, bounds, groups}` with `filtered_receivables` when a partition or dimension restricts the selection. Each group contains `group, label, bucket_amounts, bucket_bill_counts, total_amount, bill_count, party_count, oldest_age_days, weighted_avg_age_days, undated_amount, undated_bill_count`. The filtered object adds `signed_amount`. Company groups retain company-wide scope and the same polarity after the age range. Filtered receivables use that company polarity and can contribute a negative offset. Keep company totals visible beside the subset.
- **Ageing parties** return rows with `party_name, mis_group_name, bill_count, outstanding_amount_mis_value, signed_outstanding_tally_value, bucket_amounts, bucket_bill_counts, oldest_age_days, weighted_avg_age_days, undated_amount, total_rows, debtor_id, region_id, godown_id, district_id, area_id, type_id, kyc_status, state_id, state_name`. They keep their existing descending amount order and party polarity.
- **Drill-down and export** use the same bill RPC. Pass the same group, age, State and classification dimensions on every page. `p_party` is an optional exact ledger label. The response is `{as_of, total_rows, groups, rows}`. Each group has `group_name, bill_count, signed_amount, company_amount, party_amount`. Row fields are `report_date, group_name, mis_group_name, bill_date_text, bill_ref, party_name, opening_amount_tally_value, outstanding_amount_tally_value, opening_amount_abs_line_value, outstanding_amount_abs_line_value, source_key, inserted_at, debtor_id, region_id, godown_id, district_id, area_id, type_id, kyc_status, bill_id, state_id, state_name, age_days, bucket_no, company_amount, party_amount`. Full-selection totals are independent of page boundaries. The endpoint has an existing deterministic bill order and no sort selector. Export only ledger/bill and approved classification fields.
- The canonical Finance detail and party summary views append `state_id, state_name` and preserve their existing columns, types and row security. Ordinary Finance exposes no KYC profile or commercial terms data.

Use `p_sort: 'name_asc' | 'name_desc' | 'balance_asc' | 'balance_desc'` on the register and current Finance party RPCs. Each applies authorization, search and filters then orders the full eligible dataset before pagination. The historical balance is the magnitude of the net signed amount after active alias rollup. The current balance is the existing MIS magnitude per ledger. Both use normalized names and stable identity or ledger/group tie-breaks. Omitting the register sort preserves normalized-name ascending. Omitting the Finance sort, or using `'default'`, preserves magnitude descending with the original party/group tie-break order. Selection or sort changes must reset offset and discard previously loaded rows. Send identical filters and sort on every continuation request.

## Errors and compatibility

- `22023` indicates validation such as an invalid sort, partition conflict, input keys, lifecycle, reason, age range or bounded page. Register, audit and ageing-party limits are 1–200 and bill limits are 1–500. Their offsets must be nonnegative. The current Finance party RPC retains its legacy clamp to 1–100 and nonnegative offset, with null limit and offset treated as 25 and 0. Finance group options are `all`, `payables`, `receivables`. Ageing party and bill calls reject other values. Current Finance returns no rows for other values. Ageing bounds are 1–5 strictly increasing integers in 1–3650. Optional age bounds are nonnegative and inclusive. Undated bills remain in scope. `p_as_of` defaults to the current Finance position date, with basis `bill_date`.
- `23514` indicates a mismatched or inactive hierarchy, a required derived State supplied as null, or an attempt to deactivate Kerala. `40001` indicates a stale revision. Refresh and let the operator reconcile before retrying. PostgreSQL also reports standard unique, foreign key and malformed value errors where applicable.
- `42501` indicates denial. Lookups require Executive Intelligence view. The register, profile and KYC audit also require KYC view or edit. Master and classification changes require KYC edit. Commercial permissions are independent. Finance retains its established executive access and service role grants. Existing named and positional RPC calls keep the same defaults and old fields. Added response fields are additive. Each RPC has one canonical signature.

## Production and test receipt

- Production PostgreSQL 17.4 registered migration `20261128153420_ei_r8_state_sorting` once. The one stored SQL entry and the repository file both have SHA-256 `d0ca12958852c9d1e1bfb222596b4509770d4e4515f07f1b3544aba411aa3f9d`. The server implementation commit is `6d5af50bc22b78bc191c8f9cde922f5796a4f573`. [Migration](../../../supabase/migrations/20261128153420_ei_r8_state_sorting.sql)
- The 28 November 2026 snapshot reconciled 4,502 receivable bills across 1,286 parties and ₹22,553,369.10 receivable. It reconciled 547 payable bills across 194 parties and ₹42,667,959.89 payable. Net sundry position was −₹20,114,590.79. Default and custom ageing, unclassified and regional results, and legacy party/ageing-party fingerprints matched. The authenticated Management Alerts fingerprint matched `6ac03596954bf1082afa400cf1b81093`. The executive-only production smoke still denied the confidential profile and terms RPCs. [Reconciliation SQL](../../../supabase/tests/mis_g7/debtor_kyc/state_sorting_receipt.sql)
- Whole-view reconciliation compared all 5,049 distinct bills and 1,480 distinct group/ledger party rows with zero missing or duplicate rows. Previous-field MD5 fingerprints matched at `58f7749017a95c381b9814bdd915cd3b` for bill detail and `96cc439baf035d23407bb738ab82fb77` for party summary. District and permission fingerprints also matched at `3c415b4f2ebd025a66688e68189f58a3` and `3e8f9854b3d7a1927f9be16adbc1e532`.
- Production has 28 States and 8 Union Territories, all initially active. District IDs 1–14 retain Kerala. Both audit triggers are enabled after the transactional district backfill. Classifications, coverage, areas and audit rows remained at zero, and the one existing KYC/commercial permission assignment was preserved. The State table has RLS and zero client write grants. Each Finance RPC has one signature. Finance service execution is intact and the catalogue reports zero anonymous RPC grants, service-role KYC RPC grants and direct client PII grants. The security and performance advisor responses reported no new findings.
- The registered file replayed in a PostgreSQL 17.12 fixture after the original canonical migration. Debtor regression passed 134 assertions, including four two-session contention cases. R3/R4 PostgreSQL acceptance passed 28 tests. Finance ageing parity passed 7, WP10 passed 30, PEC protected paths passed 228, the PEC static smoke passed, and all 3 mutation checks were rejected and restored. The three PEC R10 hashes matched. [Fixture runner](../../../supabase/tests/mis_g7/debtor_kyc/run.sh)

## Claude client implementation prompt

> Continue the existing Executive Intelligence Debtor KYC client work on PR #555 using this contract and server implementation `6d5af50bc22b78bc191c8f9cde922f5796a4f573`. Production migration `20261128153420` is installed. Use the exact RPCs, enums, named arguments and response fields above. Wire the catalogue-driven Region → Godown → State → District → Area cascade into profile and bulk classification, with independent debtor type, automatic IK Kerala, persisted OK State-only drafts, and downstream resets. Add the State selector to both Debtor KYC and Finance filter drawers, and pass it through ageing, bill drill-down and export. Preserve company totals, age bounds, undated amounts, modal return state and permission boundaries. Add State labels to desktop and mobile rows and profile views, including inactive historical labels. Add the State master toggle and audit entity, revision/reason handling and friendly validation. Implement the four server sorts for current outstanding and historical register, reset paging on sort/filter changes, and send the same arguments on every continuation. Update fixture RPCs and Chromium/WebKit tests for the cascade, master/audit, grouped and filtered totals, export scope, stale revisions, invalid hierarchy, and globally sorted multi-page results. Keep PR #555 scoped to the client and attach its hosted checks and responsive evidence. Preserve the existing PWA acceptance sequence and keep Electron and Sales Viewer on their current release tracks.
