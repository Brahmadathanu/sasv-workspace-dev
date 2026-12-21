# WP-03 — Product Dossier & Attachment Readiness

**Architecture state:** YELLOW  
**Progress:** 20%

## Objective
Represent, upload, verify, and audit every document required before a product can truthfully be overall-ready for portal execution.

## Known requirements to formalize
- License approval PDF/document.
- Proprietary products: additional shelf-life supporting document(s) as required by the e-Aushadhi workflow.
- Product-class/system-specific requirements discovered from licences/portal contract.

## Karpooradi correction
Karpooradi Thailam Product Details portal verification remains valid, but overall product readiness must not be considered complete until the proprietary-document requirement is satisfied. Existing one-document status must be reconciled in this WP.

## Milestones
- [x] Approved product-copy/evidence upload foundation exists.
- [ ] Enumerate required document types by classical/proprietary and Ayurveda/Siddha.
- [ ] Define server document requirement matrix.
- [ ] Define missing/received/verified document lifecycle.
- [ ] Ensure attachment storage, hash/provenance and product association.
- [ ] Add shelf-life support contract for proprietary products.
- [ ] Reconcile Karpooradi against two-document requirement.
- [ ] Client operator UX for document readiness.
- [ ] Overall readiness integration contract for WP-08.
- [ ] WP closure audit.

## Current gate
Investigate actual current dossier/evidence schema and portal/document requirements before implementing.

## EA-SERVER-FINAL update (2026-12-20) — candidate
Progress 20% → 45%. Class-specific requirements modelled in the projection: APPROVED_PRODUCT_COPY (all) plus one current SUPPORTING_DOCUMENT for Proprietary products (**assumption A1, owner to confirm**). New `rpc_eaushadhi_register_supporting_document_v1` (governed path, PDF, SHA-256, optimistic expected-asset check, idempotent, audited). Integrity: an asset without a digest or inactive is `ATTACHMENT_INTEGRITY_UNVERIFIED`, never complete. No documents were uploaded; live: 1 product with an approved copy.


## Final client dependency — 21 December 2026 (superseding owner directive)

Owner directs ONE canonical source of truth, no parallel paths or alternative live versions. The earlier proposed standalone supporting-document read RPC is WITHDRAWN before implementation. Extend existing public.rpc_eaushadhi_product_readiness_v1 in place with one nested document detail projection; keep existing name, signature, permission, readiness fields and behavior, inventory/summary contracts and existing registration/verification paths. Current mapping, asset and audit remain existing single canonical data authority; no duplicative state, new public RPC, fallback, session identity cache or alternate pipeline. Retain superseded document evidence for audit only and existing concurrency/version/hash protections. Exact superseding contract: [SUPPORT_DOCUMENT_READ_SERVER_CLOSURE_PACKAGE_20261221.md](SUPPORT_DOCUMENT_READ_SERVER_CLOSURE_PACKAGE_20261221.md). Live project latest migration 20261221120100; standalone proposed RPC absent, supporting-document mappings and registration audit events zero as independently observed. Client PR #665 untouched; final client integration and exact S4 pins deferred until server acceptance. Detached baseline 23/23 safety/verifier checks passed; isolated new server regression and deployment pending. No merge, live mutation, native Save/Submit or rollout approved. Programme baseline 46% retained.

## Server closure implemented (candidate) — 21 December 2026

`supabase/migrations/20261221150000_eaushadhi_extend_product_readiness_document_detail.sql` extends the existing `public.rpc_eaushadhi_product_readiness_v1(integer)` in place with `attachment_status.supporting_document_detail` (identity and provenance only; the sole current state stays `attachment_status.shelf_life_support_document`). No new RPC, table, view, grant or index; inventory and summary unchanged. Disposable PG16: 365 historical + 92 new assertions pass. NOT applied to production, NOT merged. Receipt: [SUPPORT_DOCUMENT_READ_SERVER_RECEIPT_20261221.md](SUPPORT_DOCUMENT_READ_SERVER_RECEIPT_20261221.md). Programme baseline 46% retained.
