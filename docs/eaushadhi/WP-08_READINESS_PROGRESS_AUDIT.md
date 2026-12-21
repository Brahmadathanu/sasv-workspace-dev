# WP-08 — Overall Readiness, Audit & Progress Control

**Architecture state:** YELLOW  
**Progress:** 15%

## Objective
Provide one truthful programme/operator view of what is complete and what remains for every licensed product.

## Derived readiness principle
Overall readiness must be derived, not manually toggled.

Expected high-level components:
- licensed identity/source readiness;
- Product Details preparation/verification/stage;
- Composition preparation/verification/stage;
- QC Register preparation/verification/stage;
- required document readiness;
- terminology governance readiness;
- portal progress/audit evidence.

## Milestones
- [ ] Freeze stage-state vocabulary and derivation rules.
- [ ] Define product-level readiness matrix.
- [ ] Integrate WP-03 document requirements.
- [ ] Integrate Product Details stage evidence.
- [ ] Integrate Composition stage evidence.
- [ ] Integrate QC Register stage evidence.
- [ ] Build operator progress console/queue.
- [ ] Surface blockers and exact next required action.
- [ ] Audit trail/reporting acceptance.
- [ ] Bulk product reconciliation report.
- [ ] WP closure audit.

## Current gate
Architecture can be refined while upstream stage contracts stabilize, but implementation must not outrun them.

## EA-SERVER-FINAL update (2026-12-20) — candidate
Progress 15% → 70%. Truthful derived overall status, exclusive status partition, overlapping counts documented, `rpc_eaushadhi_programme_summary_v1`, product drill-down, blocker taxonomy and error classes are implemented and proven (284 assertions; summary reconciles to the paged drill-down). Outstanding: live apply/acceptance, client display (Client Package, not started), audit-trail reporting UI.


## Final client dependency — 21 December 2026 (superseding owner directive)

Owner directs ONE canonical source of truth, no parallel paths or alternative live versions. The earlier proposed standalone supporting-document read RPC is WITHDRAWN before implementation. Extend existing public.rpc_eaushadhi_product_readiness_v1 in place with one nested document detail projection; keep existing name, signature, permission, readiness fields and behavior, inventory/summary contracts and existing registration/verification paths. Current mapping, asset and audit remain existing single canonical data authority; no duplicative state, new public RPC, fallback, session identity cache or alternate pipeline. Retain superseded document evidence for audit only and existing concurrency/version/hash protections. Exact superseding contract: [SUPPORT_DOCUMENT_READ_SERVER_CLOSURE_PACKAGE_20261221.md](SUPPORT_DOCUMENT_READ_SERVER_CLOSURE_PACKAGE_20261221.md). Live project latest migration 20261221120100; standalone proposed RPC absent, supporting-document mappings and registration audit events zero as independently observed. Client PR #665 untouched; final client integration and exact S4 pins deferred until server acceptance. Detached baseline 23/23 safety/verifier checks passed; isolated new server regression and deployment pending. No merge, live mutation, native Save/Submit or rollout approved. Programme baseline 46% retained.

## Server closure implemented (candidate) — 21 December 2026

`supabase/migrations/20261221150000_eaushadhi_extend_product_readiness_document_detail.sql` extends the existing `public.rpc_eaushadhi_product_readiness_v1(integer)` in place with `attachment_status.supporting_document_detail` (identity and provenance only; the sole current state stays `attachment_status.shelf_life_support_document`). No new RPC, table, view, grant or index; inventory and summary unchanged. Disposable PG16: 365 historical + 92 new assertions pass. NOT applied to production, NOT merged. Receipt: [SUPPORT_DOCUMENT_READ_SERVER_RECEIPT_20261221.md](SUPPORT_DOCUMENT_READ_SERVER_RECEIPT_20261221.md). Programme baseline 46% retained.
