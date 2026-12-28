# WP-12 — Portal entry beyond the first controlled product (work package)

Status: **work package approved 28 December 2026.** Steps 1 and 2 are built; three database changes made that day were each approved by the owner. No portal entry or release is opened by it.

## Goal

Let the desktop app enter any product that is verified, has portal entry switched on, and is on the pilot list
for that stage. Nothing about a product is written into the app.

## What this package does not open

Portal Save on any product other than the present one, final Submit, and a desktop release. Each needs its own
explicit approval (rule 5). Product Details, Composition and QC Register stay separate gates.

## Where the single-product rule lives (Product Details)

| Rule today | Files | Becomes |
|---|---|---|
| Only one product id may run | `product-lock.js`, `product-details-live-arm.js`, `approved-copy-resolve.js`, field map, executor, trusted | The selected product, allowed only if the server lists it for Product Details |
| Portal name is a constant | field map, `portal-duplicate-guard.js`, executor, trusted | The name in the server payload |
| Sub type must be one fixed option | field map | The verified portal classification in the payload; an internal subtype is still never sent |
| Approved copy must have one fixed file name | field map, resolver, live adapters, executor, trusted | The file the server records as current for this product, checked by its contents (size and SHA-256), not by name. Covers the shared classical copy |
| Recovery paths assume the one product | trusted (ambiguous-save recovery, rebase) | The product of the server's own run record |

## Design

One object, the **entry target**, is built in the main process from server data only: product id, portal name,
portal option values, approved copy name, size and SHA-256. Every place above takes the target instead of a constant.
The screen may send a product id and nothing else; names, paths and values from the screen are still rejected.
If any part of the target is missing or does not match, the run does not start.

## Server

Already in place: the pilot list and the entry-switch checks on all three run tables, and refusal of the switch for
an unverified product.

Needed (not yet written, needs approval): one read-only function so the app can ask which stages a product is
listed for, and confirm that the approved copy record carries size and SHA-256.

## Steps, each reviewable on its own

1. Build the entry target and pass it through Product Details, still armed for the present product only.
   Behaviour for that product must not change; existing offline tests stay green.
2. Replace the fixed arm with the server's pilot list. An empty list means nothing can start.
3. Add a rehearsal: fill the portal form, compare, and stop before Save.
4. Composition: any number of lines, one at a time, resumable.
5. QC Register: any product and its own report.
6. Remove the product-specific wording on screens. Then, separately, a release.

## Progress

**Step 1 built (offline tests only, not committed or released).** `entry-target.js` holds the values; Product Details
reads them from it and is still armed for the first product only. One added refusal for that product: the downloaded
approved copy must match the recorded fingerprint and size. The server content already carries the fingerprint, so no
database change was needed for this.

**Step 2, as changed by the owner on 28 December 2026.** There is no pilot list and no per-product entry switch:
any product in the product master may be entered once its data is verified and complete (checked by the server).
Built in the app and screen (offline tests only, not committed or released). Database change 21 (drop the list,
its triggers and the switch check) is applied (ledger 20261228131746); it still needs a migration PR. The switch table and its functions are to be
removed after the new screen is published. Composition and QC Register are still built for the first product only.

**Save authorisation, decided by the owner on 28 December 2026:** the different-person rule is removed (ledger
20261228133156). An Approver is still required, and the app sends the confirmation when the confirm button is
pressed. Database changes 21 and 22 still need a migration PR.

**Noted before step 2:**
- Product name: settled. There is one name, from the product list. The separate dossier column was removed
  (migration `eaushadhi_one_product_name`); the server content still sends it under `product.portal_product_name`.

## Tests

For every step: the existing offline smokes, plus a pretend portal with a second made-up product covering wrong page,
duplicate name, unclear save, wrong or changed approved copy, product not listed, and stop half way.

## Before a second product is saved for real

It must be verified, switched on, listed, absent from the portal by name, and have every ingredient reference
matched. A rehearsal is compared on screen first.
