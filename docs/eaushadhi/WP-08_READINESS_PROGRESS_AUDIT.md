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


## Final client dependency — 21 December 2026

2026-12-21 — Architect approved one additive read-only supporting-document current-asset RPC after independent client PR #665 review (docs head c5ffc53f, tested code e8e784bb). Live project latest migration 20261221120100; current RPC absent; supporting-document mappings and registration audit events both zero. Existing verifier v2/CORS/JWT boundary preserved. Exact contract, permissions, history/audit semantics, allowed paths and acceptance gates: [SUPPORT_DOCUMENT_READ_SERVER_CLOSURE_PACKAGE_20261221.md](SUPPORT_DOCUMENT_READ_SERVER_CLOSURE_PACKAGE_20261221.md). Implementation and isolated regression pending; no production deployment, client merge, live evidence mutation, portal Save/Submit or rollout authorized. Final client integration and S4 pins deferred until read contract passes server acceptance; 46% programme baseline remains.
