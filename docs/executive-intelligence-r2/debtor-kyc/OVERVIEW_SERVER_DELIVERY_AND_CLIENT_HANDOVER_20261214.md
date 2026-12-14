# Debtor KYC — Management Overview server delivery and client contract
14 December 2026. Additive, read-only enhancement to the accepted v6.7.0 baseline (main aa11eccd). No existing client, RPC, classification, authorization, migration history, or business records modified.

## Deployment and acceptance
Production project qhmoqtxpeasamtlxaoak: migration `20261214175407_debtor_kyc_management_overview.sql` applied through Supabase migration tooling. Stored migration statement compared byte-for-byte with repository SQL. Function is STABLE, uses a fixed pg_catalog search_path and qualified relations, and returns aggregate JSON only. No Finance/outstanding/sales/stock sources are queried. It reuses app_private.ei_debtor_require('role:ei-debtor-kyc','view'), app_private.ei_debtor_classification_effective and app_private.ei_debtor_effective_status. Missing-field predicates match the existing register. No new permission targets. No anon/PUBLIC execution; authenticated execution intentionally exposed, with canonical capability check before any data access. Supabase default service_role ACL remains, but the same auth/capability check applies. Security advisor reports the intentional authenticated SECURITY DEFINER exposure, also present on the existing guarded KYC register; this is not a claim of zero project-wide advisor warnings. No direct storage access is granted.

`supabase/tests/mis_g7/debtor_kyc/overview_acceptance.sql`: 198 assertions passed in rollback-only transaction before deployment (96.523 ms single overview call) and after deployment (114.899 ms single overview call). Earlier initial candidate sample 64.139 ms, before zero-count master rows were included. These are SQL timings, not browser or p95 measurements. Tests cover ACL, unauthorized/Finance-and-master-only denial, standalone View Only, EI KYC parity, Finance parity, anonymous JWT denial, revoked access, existing-register summary parity, lifecycle/verification/classification arithmetic, all six grouped reconciliation totals, all type rows and representative/null geography buckets with exact register-filter parity, all 14 field missing counts, invalid-active and missing-field selectors. Synthetic permission changes rolled back; no debtor records modified. Canonical count remained 1,900. No zero-population database fixture or authenticated browser session executed in this server package.

## RPC
Call Supabase RPC `ei_debtor_kyc_overview` with `{}` (no arguments), through the existing shared authenticated workbench read wrapper. Accessible to standalone Debtor KYC View Only / Full Use, or EI entry with KYC view. Not accessible on Finance, commercial, master, identity or audit permission alone without KYC view. No extra overview permission. Both KYC entry points receive identical aggregate data, even with Finance. Handle 42501 through existing permission refresh/denial path. An unavailable/missing RPC must not disable other sections.

Response: one JSON object:
- contract_version: 1
- as_of: statement_timestamp(), ISO timestamp (retrieval, NOT historical reporting date)
- summary: numeric counts listed below
- groups: object containing region, godown, state, district, area, debtor_type arrays
- mandatory: 6 coverage objects
- optional: 8 coverage objects
No identities, names of debtors, contact details, balances, sales, ageing or detailed transactions in response. Master names are classification labels only. No historical trend contract. All counts belong to one statement snapshot.

### Summary keys and definitions
registered = canonical identities, all lifecycles including inactive.
active, draft, inactive, no_profile = mutually exclusive lifecycle counts (raw KYC status, not purchasing activity).
profiles = existing KYC profile rows.
verified, unverified, review = profile verification counts, no_profile excluded.
active_verified = ACTIVE + VERIFIED + canonical valid classification.
pending = non-INACTIVE and (effective KYC status != ACTIVE or verification != VERIFIED), same as register PENDING filter; includes invalid active, drafts, missing profiles and active nonverified records when present.
classification_valid = effective classification valid; classification_incomplete = NOT valid (same as existing register 'incomplete').
all_fields_populated = all six mandatory values populated; mandatory_missing = any of six missing; invalid_populated = populated but not valid.
invalid_active = raw ACTIVE and classification invalid.
active_not_verified = raw ACTIVE with verification other than VERIFIED.
open_amendments = actual profile amendment_open boolean, never inferred from REVIEW.
unassigned_type = type_id null.
unassigned_geography = any null among region/godown/state/district/area.
active_agencies = raw ACTIVE and canonical type code AGENCY.
active_star_agencies = raw ACTIVE and code STAR_AGENCY.
active_agency_network = sum of the two previous counts, not dealers/distributors/other categories.
Percentages derived from counts by client: active verified / registered; verification coverage can be verified / profiles or / registered with denominator explicitly labelled; classification valid / registered; mandatory coverage / registered. For denominator zero use no-data or dash, not invented 100%.

### Groups
Each of the six arrays contains:
id (numeric or null), name, code (nullable), parent_id (nullable canonical master parent), master_active (boolean/null), registered, active, active_verified, pending, active_agencies, active_star_agencies, active_agency_network, represented_districts, represented_areas.
All configured masters, including zero-count and inactive masters, are included. An unassigned null-id bucket is present where records have null dimension values; a missing null bucket means zero unassigned for that dimension. If a non-null assigned ID cannot resolve, name is Unresolved master and master_active null. Region/godown have no active flag in catalogue; true means existing configured master. Inactive types/masters with zero records may be visually muted or collapsed, not treated as missing. Preserve any assigned inactive/unresolved rows.
parent_id relationships: godown->region, state->region, district->state, area->district; region/type null. District/area distinct counts represent assigned non-null IDs among all debtors in that group, not only active debtors, and are not additive across groups. Group counts are independent single-dimension partitions; catalogue parent is not a guarantee that invalid debtor rows obey parent relationships. Do not imply intersected parent-filter totals unless verified. For nested display use catalogue relationships as labels/navigation only; exact drill-down uses the single group ID plus metric filter. Do not add parent restrictions silently. All registered/active/active_verified/pending/agency-network metrics sum to their summary across each dimension.

### Coverage
Each mandatory/optional item is {field,denominator,recorded,missing,register_missing}.
Mandatory field selectors: region, godown, state, district, area, debtor_type. denominator = registered; missing = register_missing; recorded + missing = denominator.
Optional selectors: business_name, contact_person, phone, alternate_phone, email, address, postal_code, gstin. Address uses existing address_line_1 missing rule. denominator = existing profiles only; recorded + missing = denominator. register_missing = matching existing register missing-field filter across ALL identities, including those without a profile. Do not label optional fields mandatory, or missing GSTIN/alternate phone as invalid. If presenting optional missing count among profiles, do not drill through to an all-identity count without explicitly labelling the different scope; exact link can be "All missing including no profile" using register_missing. No current register filter represents existing profiles only across all lifecycle states.

## Exact drill-down mapping
Use defaultState() plus existing register state, not accumulated hidden filters. Reuse registerArgs(), setGeo()/equivalent state mapping and existing missing selectors. For group non-null id use one geo key region_id/godown_id/state_id/district_id/area_id/type_id. For null group use matching missing selector (debtor_type for type), missingMode any. Then apply lifecycle/verification/completeness:
- registered: all/all/all
- active: ACTIVE/all/all
- active_verified: ACTIVE/VERIFIED/complete
- pending: PENDING/all/all
- draft: DRAFT; inactive: INACTIVE; no_profile: NO_PROFILE
- verified: verification VERIFIED; unverified: UNVERIFIED; review: REVIEW
- classification_valid: completeness complete; classification_incomplete: completeness incomplete (canonical validity, NOT just filled fields)
- mandatory_missing: missing ANY six mandatory fields
- invalid_active: lifecycle ACTIVE + completeness incomplete
- unassigned_type: missing debtor_type
- unassigned_geography: missing ANY region/godown/state/district/area
- individual missing coverage: matching field; use register_missing for exact all-register total
- agency and star agency: use actual returned debtor_type row id + ACTIVE; group-specific single agency subtype can combine one geography id and type id only if supported by filter UI without implicit parent filters.
No exact existing single-filter drill-down for all_fields_populated, invalid_populated, open_amendments, active_not_verified (multiple verification states), combined active_agency_network (two types), existing-profiles-only optional missing, or represented distinct district/area counts. Keep informational, or offer separate exact constituent links. Never use REVIEW as amendment proxy or combine overlapping attention counts into a unique total.

## Live acceptance reference (not client constants)
registered 1900; profiles 1858; active 1505; active_verified 1505; pending 395; draft 353; review 73; unverified 280; no_profile 42; inactive 0; classification_valid/all_fields_populated 1506; classification_incomplete/mandatory_missing 394; invalid_populated/invalid_active/active_not_verified/open_amendments 0; unassigned_type 390; unassigned_geography 368. Active Agency 1; Star Agency 30; combined 31. Active Dealer 706, Doctor 635, Distributor 68, Total Shoppy 25, Special Scheme 17. Godown counts (registered/active/pending): HO_IK 889/887/2; HO_OK 123/0/123; KKD 620/618/2; null 268/0/268. The 123 Outside Kerala assigned identities are pending KYC, not evidence of no commercial activity.

## Client-only handover
Build a separate feature branch and draft PR from latest main after server PR is merged. Read this document, SERVER_FINAL_20261213.md, WORKBENCH_DESIGN_REFINEMENT_20261214.md, WORKFLOW_CLOSURE_20261214.md, current workbench/model/access/UI/style and actual EI Overview rendering/style. New Overview before Debtors in existing shared rail; normal first landing for KYC view, preserve explicit initial section, deep links, prior register state, specialized-only access and navigation. One isolated component/model with scoped style. EI Overview is visual reference only; do not import EI business data or alter EI overview/lenses.
Implement compact Executive Summary and card board: headline network/lifecycle/verification; debtor-type distribution with separate agency/Star Agency and combined context; territorial level selector Region/State/District/Area; godown network; mandatory and optional coverage; actionable attention checks. Display exact counts, denominators and as-of time. Existing styles and responsive scroll/rail behavior must remain. No decorative oversized KPI designs; no new dependencies. Use read wrapper and current permission model. Handle loading/empty/error/retry, missing endpoint, stale requests, disposal, re-entry and successful mutation invalidation; no permanent data storage. Keep read-only and strictly non-financial. Preserve accepted Debtors/Masters/Commercial/Tally/Audit/Export functionality and controls, unsaved changes and filter state. No server work or deployment, no new migration, no grants, no Tally activation, no production debtor writes. Do not use export or fetch all debtor rows for dashboard counts. Use only exact drill-down mappings above. For unsupported counts use informational display, not approximate links.
Test both entry points, view-only/full-use/no-access/specialist-only/Finance-authorized, network isolation, deterministic aggregate display, empty/zero-denominator, null/zero/inactive groups, all coverage semantics, exact filter parity, mutation refresh, errors/retry, stale/disposed responses, deep links, desktop/tablet/phone, cache upgrade from kyc6. Existing workbench/reporting/WP10 suites must remain green. Refresh exact client safeguard pins only if required, never weaken assertions. Coherent version-busting references. No service-worker change without demonstrated need. Produce fixture-labelled evidence screenshots and consolidated delivery receipt with scope, tests, known limits and Netlify preview. Do not merge or release Electron until owner PWA acceptance.
