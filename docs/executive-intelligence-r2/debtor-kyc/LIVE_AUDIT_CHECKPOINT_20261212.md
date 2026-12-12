# Debtor KYC — live read-only audit checkpoint (12 December 2026)

Status: **Phase 1 read-only audit; Phase 2 evidence-source assessment preliminary. No backfill, production DDL, production edits, or activation authorized or executed.** Follows closed Supply Batch Plan PR #603 (`4a3ee97630f87f206f211edfd051ea2b92f10c77`). Canonical source is existing `public.ei_debtor*`, Finance views and installed RPCs. This is a checkpoint, not a second KYC register or deployable migration.

## Current population and control

| Live object/measure | Result |
|---|---:|
| Canonical identities / primary active aliases | 1,900 / 1,900 |
| Additional aliases / inactive aliases | 0 / 0 |
| KYC profiles | 1,858 |
| ACTIVE / DRAFT / no profile | 1,422 / 436 / 42 |
| Classifications / identities without classification | 1,633 / 267 |
| Area records / coverage records / audit events | 806 / 790 / 9,605 |
| VERIFIED profiles | 0 |
| REVIEW profiles | 493 (389 ACTIVE, 104 DRAFT) |
| UNVERIFIED profiles | 1,365 (1,033 ACTIVE, 332 DRAFT) |

A lifecycle ACTIVE profile is **not** evidence that optional profile data has independent VERIFIED status. The current approved server activation contract requires valid Region, Godown, State (district-derived for completed records), District, Area and Debtor Type. Optional contact, address, GSTIN and commercial terms do not block activation. Discount and scheme must not be guessed or set to zero by default.

## Live receivable exposure — Finance report date 2026-12-12

Source: `v_mis_finance_outstanding_party_summary`, `mis_group_name='Receivables — Sundry Debtors'`.

| Effective KYC status | Parties | MIS party amount, INR | Signed ledger amount, INR |
|---|---:|---:|---:|
| ACTIVE | 951 | 11,516,498.00 | -11,072,542.00 |
| DRAFT | 325 | 15,494,025.54 | -11,401,860.10 |
| UNMAPPED | 2 | 21,413.00 | -21,413.00 |
| Total | 1,278 | 27,031,936.54 | -22,495,815.10 |

The Finance company receivables summary is INR 22,495,815.10, consistent with the signed total after polarity. Do **not** compare or combine party MIS magnitudes and signed company receivables as though they were equivalent. Outstanding detail comprises 2,888 ACTIVE bills, 1,622 DRAFT bills and 2 UNMAPPED bills, total 4,512. Prior November counts are not current.

## Current-FY sales attribution — preliminary, source-native

Source: `tally_sales_vreg_snapshot.customer_breakdown`, voucher dates 2026-04-01 through 2026-12-11 inclusive; `jsonb_array_elements`, grouped by `lower(btrim(party))` and exact `ei_debtor_alias.party_key`. It is customer-attributed Tally billed amount, **not yet certified parity** with EI Sales Performance aggregates, net sales, returns, or fiscal reporting exclusions.

| KYC lifecycle | Distinct party keys | Attributed sales, INR |
|---|---:|---:|
| ACTIVE | 970 | 58,322,818.20 |
| DRAFT | 219 | 82,669,225.93 |
| UNMAPPED | 17 | 835,581.32 |
| Total | 1,206 | 141,827,625.45 |

Sample December 1–11: ACTIVE 315 parties / INR 2,226,922.08; DRAFT 72 / INR 3,050,154.08; UNMAPPED 8 / INR 37,679.34. This simple exact matching has not yet been proven identical to the production report's canonical party normalization; investigate alias and historical identity mismatch before asserting eligible new mappings.

## Mandatory-field blockers and geography

Classification counts: Region populated 1,632 / Godown 1,632 / District 1,535 / Area 1,532 / Type 1,426; 97 outside-Kerala draft State selections have no district and no area. These missing-field counts **overlap**.

| DRAFT cohort | Count | Missing Type | Missing District | Missing Area | Missing Godown |
|---|---:|---:|---:|---:|---:|
| No region | 226 | 225 | 226 | 226 | 226 |
| Kerala | 87 | 84 | 0 | 3 | 0 |
| Outside Kerala | 123 | 123 | 97 | 97 | 0 |
| Total | 436 | 432 | 323 | 326 | 226 |

No current draft has all mandatory classification IDs simultaneously; consequently **zero drafts are presently demonstrably activation-ready without additional evidence or classification changes**.

Existing Kerala classification splits on district exactly as approved: 1,509 records across Thiruvananthapuram–Ernakulam use Godown ID 1, and Thrissur–Kasaragod use Godown ID 3, with no observed cross-assigned Kerala district in this read. Outside-Kerala classifications: 123 use Region ID 2 / Godown ID 2; 26 have a Tamil Nadu district and area, 97 lack district and area. Before publishing human-readable godown name claims, re-read current canonical godown catalogue labels.

## Optional profile fields and commercial terms

Among 1,858 KYC profiles: business name 1,858; first address line 1,851; phone 1,381; postal code 1,498; email 308; GSTIN 323; contact person **0**. Stored presence is not independent correctness or master provenance. Verify and respect NULL; no synthetic fill. Both `ei_debtor_type_terms` and `ei_debtor_terms_override` contain zero live records. No discount/scheme backfill is justified by missing commercial records.

## Source assessment

- **Authoritative existing operational relationships:** current Finance outstanding source with names, signed balances and report date; canonical debtor identity/alias/classification/KYC/audit; district, area, type, State and godown coverage; sales voucher `customer_breakdown` party labels and billed amounts. `tally_group_outstanding_snapshot` exposes historical group, bill, party and amount data, latest reporting date 2026-12-12.
- **Not proven to exist in the inspected Tally snapshots:** debtor-specific master addresses, contact persons, GSTIN, debtor-type classifications or agreed commercial terms. Sales customer breakdown holds party, quantities and amounts, not verified location/master data. Do not treat debtor name as evidence of location, dealer type, address or tax ID.
- **Possible additional sources subject to source ownership verification:** original Tally ledger-master XML/export and internal sales/marketing/finance customer master or sanctioned KYC documents. No assumption that such authoritative source is available in Supabase.
- `proc_vendor` contains vendor GSTIN and address fields; it is a supplier source, **not** a debtor identity-matching authority simply because a name happens to match.

## Deterministic recovery and dry-run contract (not executed)

1. Freeze watermarks and counts for the same source reporting date. Retain a read-only, immutable candidate evidence manifest with source, source row key, timestamps, normalized literal party name, unique exact alias resolution, target debtor ID, current profile revision, proposed field patches, per-field provenance and confidence category. Store no second canonical debtor register.
2. Prioritize (a) non-ACTIVE outstanding debtors sorted by actual signed exposure and party amounts with credits identified, (b) sales-active debtors sorted by attributed source sales, then (c) remaining historical identities. Deduplicate candidates across priorities.
3. Automatically propose only **unique, exact, provably authoritative** source-to-canonical identity matches, with field-level evidence and no conflict with existing verified values. Normalize only whitespace/case as permitted by existing party-key contract, not fuzzy name, locality substring or assumed postal-code geography. New alias decisions require explicit evidence and governance. Distinguish a source carrying a name from a source actually proving a geography or debtor type.
4. Validate Region → Godown → State → District → Area and Debtor Type using live active masters and coverage (no guessed area; area must be an existing or separately authorized valid master). Preserve all existing ACTIVE records. Missing optional fields and commercial terms remain NULL.
5. Produce mutually exclusive package categories: automatic verified field patches, review-required evidence, conflicting candidates, activation-ready after verified completion, and necessarily remaining DRAFT. **At this checkpoint the automatic and activation-ready counts are not yet quantified by supported per-field evidence; do not infer them from existing profile completeness.**
6. Stage a **non-production-write** dry-run SQL/manifest and independent reconciliation: snapshots and before/after field hashes, identity and alias uniqueness, financial signed totals, party-magnitude totals, bill count and sales attributed totals; exact-source watermarks; optimistic revisions; idempotency; protected changes to verified rows. Proposed production batches, rollback and activation require a new explicit owner approval. Rollback design must avoid deleting existing audit history and must use compensating audited corrections if production application eventually occurs.
7. Acceptance after authorized execution: canonical server activation validation, IAM/RLS and revision checks, KYC/Finance report partition reconciliation, geographical filters, ageing and bill exports, sales attribution and Management Alerts residual exceptions, before marking full closure.

## Outstanding investigations

1. Compare current `ei_debtor_lookups()` labels and master rows with approved IK/OK godown policy, including all relevant outside-Kerala district coverage and State assignments.
2. Obtain authoritative debtor ledger-master/address/GSTIN/terms sources; inspect availability and exact provenance before candidate counts can be labeled automatic.
3. Reconcile sales totals and customer party matching against canonical EI Sales attribution and decide reporting-window semantics; examine unmapped keys without guessing aliases.
4. Produce financial exposure by individual missing mandatory field and overlapping defect class without double counting; identify high-priority review queues.
5. Read the current implementation tests and production permissions, then independently dry-run the proposed read-only candidate package. No client work unless a genuine UI defect is found.

Current gate: **Phase 1 partially completed; Phase 2 source evidence pending; Phase 3 candidate package not approved. No production writes.** Subsequent EI integrity/reporting and Electron roadmap not initiated.

## Owner-directed administrative verification update — 12 December 2026

Subsequent explicit owner instruction: mark all existing ACTIVE KYC profiles VERIFIED because independent field verification cannot be completed now; subsequent authorized changes must remain possible. The live canonical save function permits subsequent edits and verification-status changes with the existing role and revision controls. Administrative acceptance is not a claim of independent field-by-field evidence verification.

Production executed a narrowly scoped, atomic data-only update using the existing audited system cleanup path, recording the exact reason as owner-directed administrative acceptance, explicitly disclaiming independent address, contact, GSTIN or commercial evidence verification. No actor impersonation, schema/permission/trigger changes or draft activation. All 1,422 stored ACTIVE profiles first passed the effective classification validity check. Updated verification status, revision and standard audit metadata only. Transaction guarded exact population, protected-field hash (including all draft fields), and 1,422 matching system audit rows; rollback on any failure. Independent readback: ACTIVE VERIFIED 1,422; DRAFT REVIEW 104; DRAFT UNVERIFIED 332; all 1,422 ACTIVE valid. Audit old/new comparisons confirm 389 REVIEW and 1,033 UNVERIFIED changed, each revision increased by one and other profile fields unchanged. Finance company receivables still INR 22,495,815.10 (2026-12-12). The old verification dispositions remain in immutable audit history. This owner instruction does not authorize backfill or activation of any draft, nor establish additional evidence for them. Phase 2/3 candidate and approval gates remain unchanged. The preceding population table is the pre-update baseline, not the current verification count.

## Stage 1A owner execution and independent readback — 12 December 2026

Owner ran the supplied transactional SQL package in Supabase SQL Editor, and ChatGPT independently read back production. ACTIVE VERIFIED 1,505, all effective classification valid; DRAFT REVIEW 73, DRAFT UNVERIFIED 280; NO_PROFILE 42; total 1,900. Stage 1A source classification 84/84 and activation/administrative verification 83/84. Audit: 84 distinct classification UPDATEs, 83 distinct KYC UPDATEs, three type INSERTs (TOTAL_SHOPPY, INTER_UNIT_PRICE, CONSUMERFED) and two type UPDATEs (SPECIAL, STAR_AGENCY now active). Live audit function definition matches the previously inspected original definition. Company receivables remain INR 22,495,815.10. Finance party magnitude ACTIVE 16,480,128.00 (1,025 parties), DRAFT 10,530,395.54 (251), UNMAPPED 21,413.00 (2), sum 27,031,936.54; signed totals -16,033,522.00 / -6,440,880.10 / -21,413.00 reconcile. Remaining 395 identities: 4 Kerala drafts (3 missing area: IDs 318,491,975; 1 valid classified CLOSED ledger ID 1045 deliberately not activated), 123 outside-Kerala drafts, 226 no-region drafts, 42 without profiles. Next stage: inspect existing area masters and source evidence for three Kerala drafts and obtain lifecycle treatment for closed ledger; no further writes in independent readback. This checkpoint does not certify independent optional KYC evidence or full EI source coverage.
