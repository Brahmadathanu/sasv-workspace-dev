# e-Aushadhi owner-guided UI fine-tuning — status, 27 December 2026

The owner is not a developer: explain in plain words, show a mock-up or sample before building anything large, and publish only when asked.

## Done and published
- Licensed Products list; product window up to the Composition tab; Overview cards.
- Composition: full-width table and side panel, per-line source reference by Ref. yoga, Add line / Remove line, Correct source, approval window.
- Add line and Correct source suggestions from the item master (`rpc_eaushadhi_ingredient_lookup_v1`, read only).

## Next
1. QC Register tab.
2. Then Documents, History and Readiness tabs, and the Overview, Terminology and Activity rail views.

## Open items
- The next desktop release must carry the new screens; desktop v6.9.0 lacks them and its "Set source reference" no longer works.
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
