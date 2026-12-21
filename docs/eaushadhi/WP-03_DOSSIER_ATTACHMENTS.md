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


## Final client dependency — 21 December 2026

2026-12-21 — Architect approved one additive read-only supporting-document current-asset RPC after independent client PR #665 review (docs head c5ffc53f, tested code e8e784bb). Live project latest migration 20261221120100; current RPC absent; supporting-document mappings and registration audit events both zero. Existing verifier v2/CORS/JWT boundary preserved. Exact contract, permissions, history/audit semantics, allowed paths and acceptance gates: [SUPPORT_DOCUMENT_READ_SERVER_CLOSURE_PACKAGE_20261221.md](SUPPORT_DOCUMENT_READ_SERVER_CLOSURE_PACKAGE_20261221.md). Implementation and isolated regression pending; no production deployment, client merge, live evidence mutation, portal Save/Submit or rollout authorized. Final client integration and S4 pins deferred until read contract passes server acceptance; 46% programme baseline remains.
