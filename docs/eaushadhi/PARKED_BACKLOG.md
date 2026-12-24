# E-AUSHADHI AUTOMATION — PARKED BACKLOG

This file is the scope sink for useful but non-blocking discoveries. Items stay parked unless formally promoted into an active work pack because they become acceptance blockers.

## Current parked items
- Composition regulatory-table RLS hardening audit for `regulatory.eaushadhi_composition_stage`, `regulatory.eaushadhi_composition_run`, and `regulatory.source_ingestion_register`; current WP-06 execution proved no direct anon/authenticated/public table grants, and this non-blocking security hardening remains outside the closed WP-06 scope.
- Rebase→Resume hydration UX improvements.
- True pageno>0 pagination if catalogue exceeds current practical bounds.
- Broader renderer candidateId/runId/requestedId/loadedHiddenId cleanup in unrelated historical failure paths.
- Attachment reread-unavailability semantic refinement.
- Capture-engine refinement for page-specific static-JS priority/cap.
- Isolated old feature/hotfix worktree cleanup where untracked smoke userdata prevents safe normal removal; no force clean.
- Potential reduction of repeated shared Reference presentation where audit clarity is already sufficient.
- Additional dashboard/analytics polish not required for pipeline operation.
- Future Therapeutic Guide functionality and richer canonical-data reuse.
- Non-blocking keyboard/productivity refinements after the core operator workflows are usable.
- Post-entry reconciliation modal vertical-spacing/visual-rhythm polish; functional authority and validation are already correct.
- Verified-state force-disable parity outside Composition: Product Details, Portal Classification, Pharmacological Actions and portal dossier fields showed related lifecycle-lock risks. These are not part of the current WP-05/WP-06 Composition gate; promote them into their owning WP (WP-03/WP-04 or WP-10 acceptance hardening) before those surfaces are declared operationally accepted if the issue remains reproducible.

## Promotion rule
An item may leave this backlog only when ChatGPT documents:
1. the work pack it belongs to;
2. why it has become required for that work-pack acceptance;
3. dependency/contract impact;
4. updated MASTER_PROGRAMME gate if material.

- Database maintenance (not part of any work pack, no remediation authorised yet): 143 production migration-ledger versions have no repository file, which blocks `supabase db push --dry-run`. See [NATIVE_PREPARATION_LEDGER_DISCREPANCY_MAINTENANCE_ISSUE_20261224.md](NATIVE_PREPARATION_LEDGER_DISCREPANCY_MAINTENANCE_ISSUE_20261224.md). Do not repair, revert, pull or add placeholder migrations as a shortcut.
