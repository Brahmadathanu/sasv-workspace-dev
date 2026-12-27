# e-Aushadhi owner-guided UI fine-tuning — status, 27 December 2026

The owner is not a developer: explain in plain words, show a mock-up or sample before building anything large, and publish only when asked.

## Done and published
- Licensed Products list; product window up to the Composition tab; Overview cards.
- Composition: full-width table and side panel, per-line source reference by Ref. yoga, Add line / Remove line, Correct source, approval window.
- Add line and Correct source suggestions from the item master (`rpc_eaushadhi_ingredient_lookup_v1`, read only).
- QC Register tab and its Overview card (2026-12-27): one study per product, cards with auto-save after the first Save study, New Udaya defaults, "Cross Sectional Approach" sent to the portal as Others plus text, the Study card last with Save / Approve / Reopen and a list of what is missing before approval, explanations behind info icons.
- Product Details: the declaration answer and the review notes box line up.
- Owner's reopen rule on every tab: approved records are locked in the database; reopening needs a different Approver, a reason and the typed word REOPEN. Documents has no approval of its own; the stability report of an approved study is locked.

## Next
1. Documents tab.
2. Then History and Readiness tabs, and the Overview, Terminology and Activity rail views.

## Open items
- The next desktop release must carry the new screens; desktop v6.9.0 lacks them, its "Set source reference" no longer works, and it cannot reopen approved records (it does not send the confirmation word).
- Product 262: portal entry has started, so its QC study cannot be reopened until that is reconciled.
- Approve on the QC Register is not greyed out for the person who saved the study; the server refuses with a plain message.
- Adding a missing part to an item from the composition screens is not built. Some items have no recorded part, or none that suits an oil or similar preparation.
- Some existing lines word a part differently from the item master (for example "Dried Rhizome" and "Rhizome").
- Some reference books have no portal name yet, and one reference record is faulty.
- Import of page and chapter details from the owner's sheet is deferred.
- Manage Stock Items materials work is deferred until e-Aushadhi is finished.

## Working notes
- Local preview runs on **live production data**: never press Save, Approve, Add line, Remove, Apply or "Save record" while checking. The owner signs in themselves.
- Preview: launch configuration `ea-live-preview` (tool `ea-live-preview.mjs` in the owner's local tools folder, outside this repository), page `shared/e-aushadhi-review-control.html#products`. Check which worktree the tool serves before trusting what you see.
- A pull request that touches `public/shared` must not contain SQL; migrations go in a separate pull request.
- The server regression check admits only `_eaushadhi_` / `_wp07_` migration files.
- `eaushadhi` client files are served network-first by the service worker; no cache name change is needed.
- Tests: `scripts/eaushadhi-ux*-smoke.mjs`, the `eaushadhi-review-*` and `eaushadhi-client-*` tests. `eaushadhi-review-helpers-smoke.mjs` belongs in the run.
- Writing `public.inv_uom` or `inv_uom_conversion` rebuilds the inventory projection: off-hours, and ask first.

## QC Register package, built 2026-12-27 (local only, not published, database not changed)

- New QC Register screen (one study per product, cards, auto-save after the first Save study, New Udaya defaults), Overview list follows the same cards.
- Reopening on Product Details, Composition and QC Register: prefilled reason, typed REOPEN. Documents has no approval of its own; a stability report of an approved study is locked.
- Database changes APPLIED to production 2026-12-27 (owner approved), not published: `20261227045947_eaushadhi_approved_lock_and_reopen.sql`, `20261227045951_eaushadhi_qc_laboratory_new_udaya.sql`. SQL goes in its own pull request.
- Until the screens are published, the live web and desktop apps cannot reopen anything (they do not send `p_confirm`).
- QC Register has a whole-study bar (Save study, Approve, Reopen) and lists what is missing before approval. Saving needs nothing filled in.
- Product 262: portal entry has started, so its study cannot be reopened until that is reconciled.
- QC Register database records: `20261227045947_eaushadhi_approved_lock_and_reopen.sql`, `20261227045951_eaushadhi_qc_laboratory_new_udaya.sql` (applied 2026-12-27); local lock tests in `supabase/tests/eaushadhi/approved_lock_reopen_*.sql` (run the stub, then the migration, then the test, on a throwaway Postgres).

## Documents round, 27 December 2026

- Documents tab: two cards (approved product copy, stability report); a report can be uploaded before a study exists (upload saves the starting study). New Documents list in the left rail: built, not yet reviewed across its functions.
- Reopening is at product level from Overview (Reopen product, Finish changes). Portal Submit and Refer Back are recorded with a confirmation.
- QC approval is a pop-up showing the values, with one tick per fact.
- New file names carry no version or study number. Files stored earlier keep their names.
- Database changes applied with the owner's approval: `20261227073023`, `20261227092211`, `20261227103238`, `20261227113233`, `20261227130606`, `20261227135612`.
- Open: one shared copy per classical heading; removal of a replaced file from storage; storage rules for that; the desktop app must accept the new names in its next release (deferred).
- Portal QC Register edit form adds one day to the three dates on load: retype them before pressing Update.
