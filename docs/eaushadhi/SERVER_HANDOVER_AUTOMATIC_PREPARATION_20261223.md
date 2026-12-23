# E-Aushadhi: automatic creation of preparation records — handover for server review

Date: 2026-12-23. Branch: `claude/eaushadhi-live-finetune`. Status: **proposal for separate server review; nothing here has been applied.**
All database evidence below was read with SELECT only against project `qhmoqtxpeasamtlxaoak`. No production write was made.

## 1. Problem

The E-Aushadhi module is meant for ordinary Production, QC and Regulatory staff. Before a product can be reviewed, four kinds of
working records must exist for it: a workflow row, a Product Details review row, a classification review row and one review row per
source composition line (`regulatory.eaushadhi_product_workflow`, `..._product_review`, `..._product_classification_review`,
`..._line_review`). Today these are created only by calling `rpc_eaushadhi_prepare_stage_rows_v1`, which the client exposes as a manual
"select products, give a reason, prepare review rows" action on the Licensed Products list. Staff do not understand it, and it is a
setup step that has nothing to do with filling the portal.

## 2. Evidence (read-only, 2026-12-23)

| Fact | Value |
|---|---|
| Licensed products, all `IN_SCOPE` in `regulatory.product_dossier` | 931 |
| Products with a `VERIFIED` row in `regulatory.source_product_resolution` | 491 |
| Products with a workflow row and a Product Details review row | 491 |
| In-scope products with a verified source but **no** workflow row | **0** |
| Workflow rows for products without a verified source | 0 |
| In-scope products with **no** verified source | 440 |
| Of those 440: with any resolution row at all (CANDIDATE, REVIEW_REQUIRED, REJECTED) | 0 |
| Of those 440: with any `source_composition_line` match | 0 |
| Source imports: composition sheets (`MEDICINE_14_COLUMN`, `PROD_ING_INDIVIDUAL`) | 449 (314 STAGED, 135 VALIDATED) |
| Products with at least one matched composition line | 446 |
| Triggers on `source_product_resolution` | append-only guard, scope guard, external-reviewer DML guard. **None creates workflow rows.** |

What "source" means: the company's own composition workbooks, one sheet per product, imported from Google Drive into
`regulatory.source_import` / `source_composition_line`, then matched to a licensed product through `source_product_resolution`.
`rpc_eaushadhi_prepare_stage_rows_v1` only seeds a product when such a resolution is `VERIFIED` (otherwise it reports
`NO_VERIFIED_SOURCE` in `skipped`). The 440 products have no composition sheet imported or linked at all, so they cannot be prepared by
any button.

## 3. Gap

1. **Nothing connects verification of a source to creation of the records.** The records were seeded once (migration
   `20261027135522_wp07_ux3_bulk_seed_review_rows`, 358 products) and later by manual calls. Any product whose source is verified
   from now on will have no records until a person remembers to call the RPC. Today the number waiting is zero, which is why the
   client button currently has nothing to do.
2. **A person must decide to start the work** for something that is purely a consequence of data being ready.
3. **The next-step wording is misleading for the 440 products.** `PREPARE_SOURCE_DATA` ("Prepare the source data") tells staff to act in
   the module, but the real blocker is that no composition sheet has been imported and linked. Nobody in the module can fix that.
4. Composition line rows are seeded only for lines that are `AUTO_MATCHED` at the time of the call. A line matched later is never
   seeded unless the RPC is called again.

## 4. Proposed solution (one bounded server change)

**4.1 Seed automatically as a consequence of data readiness (recommended).**
Add an internal function, not exposed as an RPC and not granted to `anon`/`authenticated`:

`regulatory.eaushadhi_seed_stage_rows_for_product_v1(p_product_id int, p_actor uuid, p_reason text)`

with the same four `INSERT ... ON CONFLICT DO NOTHING` statements that `rpc_eaushadhi_prepare_stage_rows_v1` runs today, restricted to one
product, and the same eligibility test (`product_dossier.scope_decision = 'IN_SCOPE'` and a `VERIFIED` resolution). It never updates or
deletes, never verifies, never maps terminology. It writes one audit event per seeded product with the reason
`"Created automatically when the source was verified"` and `seeded_from = 'eaushadhi_seed_stage_rows_for_product_v1'`.

Call it from two triggers:

- `AFTER INSERT ON regulatory.source_product_resolution` when `NEW.resolution_status = 'VERIFIED'`, with `p_actor = NEW.resolved_by`.
- `AFTER INSERT OR UPDATE OF match_status, matched_product_id ON regulatory.source_composition_line` when the row is `AUTO_MATCHED` and
  its product already has a workflow row, so that lines matched later also get their line review row.

`rpc_eaushadhi_prepare_stage_rows_v1` is left exactly as it is: it becomes the repair and backfill path for administrators and the
function above can be reused by it. Its signature, grants, idempotency behaviour and tests do not change.

**4.2 Backfill.** Not required: 0 eligible products are missing records. Run the function once for all verified products inside the migration
as a self-check (expected `0` rows created) so the change proves the gap is closed.

**4.3 Alternatives considered and rejected**
- *Create on first open from the client.* Turns a read into a silent production write, fails for view-only users, races between two
  editors, and spreads the rule into the client. Rejected.
- *Create at read time inside `rpc_eaushadhi_product_readiness_v1`.* Readiness RPCs must stay read-only. Rejected.
- *Leave it manual.* Keeps a hidden prerequisite that staff cannot understand. Rejected.

## 5. Acceptance tests to add (server)

1. Insert a `VERIFIED` resolution for an in-scope product with no records: exactly one workflow, one review and one classification row exist
   afterwards, and one `line_review` row per `AUTO_MATCHED` source line; the audit trail names the automatic reason.
2. Same insert for a product that already has rows: nothing changes (`ON CONFLICT DO NOTHING`), including a `VERIFIED` review row.
3. Insert a `CANDIDATE`, `REVIEW_REQUIRED` or `REJECTED` resolution: no rows are created.
4. Resolution for a product that is not `IN_SCOPE`: no rows are created (the existing scope guard still fires first).
5. A source line becomes `AUTO_MATCHED` later for a product with a workflow row: its line review row appears; for a product without a
   workflow row: nothing.
6. A failure inside the seeding must not hide or roll back the resolution silently. Decide explicitly whether the seeding error aborts the
   resolution insert (recommended: it should not corrupt evidence, so keep the seeding exception-safe and log it).
7. `rpc_eaushadhi_prepare_stage_rows_v1` regression: all existing acceptance cases in `supabase/tests/eaushadhi/03_*` and `04_*` still pass,
   including idempotent replay and skipped-reason reporting.
8. Grants fingerprint unchanged except for the new internal function, which is not executable by `anon`, `authenticated` or `PUBLIC`.
9. Permissions: seeding performed by the trigger is attributed to the resolving user; the external-reviewer DML guard on the workflow
   table must not reject it for legitimate staff and must still reject external reviewers.

## 6. Client change that follows (not part of the server review)

- Remove the "Bulk prepare" action from the Licensed Products list. Keep the per-product repair in the status dialog, visible only to
  editors, and describe it as a repair action.
- Reword the next step for products with no source: for `NO_SOURCE` the message should say that the composition sheet has not been
  imported and linked yet and that Regulatory data owners act on it, instead of "Prepare the source data".
- No client change depends on the order of the server change; the client works unchanged before and after it.

## 7. Not a server problem: the 440 products without a source

These need data work outside the module: import the remaining composition sheets from Drive into `source_import`, match them to the
licensed product, and verify the resolution through the existing governed path. Once that happens, section 4.1 makes their working
records appear without anyone pressing a button. The number is a data-entry backlog for the regulatory data owners to size; the module
should show it plainly (a filterable "No source composition sheet yet" state), not ask production or QC staff to resolve it.

Observation for the server team: 491 products have a verified source but only 446 have matched composition lines, so about 45 verified
products may have an empty composition. This was not investigated further.

## 8. Open questions for the server reviewer

1. Should seeding failures abort the resolution insert, or be recorded and left for the repair RPC?
2. Which actor is recorded when a resolution is created by a system process and `resolved_by` is null?
3. Should the second trigger (late-matched composition lines) be in scope for this change, or handled by calling the repair RPC after
   each composition import?
4. Is a short administrator-only maintenance entry point for the repair RPC wanted, tied to the responsibility rules still to be approved?
