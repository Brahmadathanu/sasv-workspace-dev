# E-Aushadhi live operational acceptance and fine-tuning — consolidated receipt (23 Dec 2026)

Branch `claude/eaushadhi-live-finetune`, cut from origin/main `2a7428d2`. One isolated worktree; unrelated worktrees untouched. Server and client development remain closed; no RPC, server contract, migration or architecture change.

## Status in one line
Orientation, acceptance recording, a signed-in READ-ONLY live review of the PWA surface (owner session, editor/verifier/approver account), two client corrections and regression are complete. No production mutation, portal action, upload or approval was performed. Viewer-account checks, real verifier calls, Electron-only surfaces and the evidence gates remain open (below).

## Live checks performed (23 Dec 2026, 10:31-10:35 IST, server data as read)
- **Overview:** 931 licensed products. Complete 0, Ready 0, Awaiting approval 0, Awaiting verification 0, Information missing 930, Portal outcome to reconcile 1 (=931). Class split 551+248 Classical, 96+36 Proprietary = 931. Step table consistent (Product Details/Composition verified on portal 1, QC Register 0, fully complete 0). "No product is complete yet" statement correct.
- **Licensed products:** 50 per page, 19 pages, search by ID, active-filter chips, per-page control, card layout in the narrow pane. Rows consistent with overview.
- **Product 262 Karpooradi Thailam (Proprietary):** Product Details and Composition verified on portal, QC Register Approved (not portal verified), Documents Missing, next step "Reconcile the portal outcome", 2 outstanding (AMBIGUOUS_SAVE_UNRECONCILED; SHELF_LIFE_SUPPORT_DOCUMENT_MISSING). Not shown as complete anywhere. Missing data, pending portal verification and ambiguous outcome are visibly distinct.
- **Classical example (ID 1 Abhayarishtam):** 16 outstanding, no shelf-life support-document requirement (correct for Classical); Proprietary 262 has it (correct).
- **Other sections opened:** Terminology (33 source references, mapping required), Review (0 awaiting verification, consistent with overview), Portal Worklist, Outstanding Requirements (22), Activity (honest note that no audit read endpoint exists).
- **Narrow screen:** 375x812 overview: no horizontal overflow, controls reachable. Automated 10-viewport smoke (1440x900 to 320x640, 125%/200% zoom) 221/221.
- **Electron-only surfaces** (QC Register, worker, Foundation Check) correctly report "available only in the SASV Electron app" in the PWA.

## Corrections made
| ID | Class | Finding | Fix |
|---|---|---|---|
| F-1 | Functional (test portability) | peq-pwa.test.mjs Windows path | `fileURLToPath`; assertion unchanged |
| U-1 | Usability | Outstanding Requirements and product dialogs showed "This requirement is not described by this version of the page" for 10 of 22 live codes (up to 930 products each), including the top-five items | Plain guidance added to the existing `BLOCKER_CODE_COPY` table in `eaushadhi-programme-model.js` (no new layer; server codes unchanged). Verified live: 0 of 22 unresolved. Test added |
| U-2 | Usability/status consistency | Product 262 Overview/Readiness said "No QC preparation saved yet" while the server stage table says QC prepared 1/1 and approved (the PWA never reads the Electron-only QC preparation) | In the web version the line now says QC preparation is read in the SASV desktop app and that the stage status above is the server record. `eaushadhi-review-control.js` |

| C-1 | Cosmetic / responsive | Product workspace header kept one row until the narrow breakpoint, so at ~800 px the title column collapsed and the category path stacked one word per line | `.product-header` wraps; `.product-identity` basis 18rem (`sasv-eaushadhi-review.css`). Verified live: header 72 px, title column 578 px. Before: stacked column (screenshot taken in session, not stored) |

## Viewer account pass (read-only, same day, 10:53-10:58 IST)
Header "Signed in as View only"; banner "Read-only access... save, verify, and promote actions are disabled". Programme counts identical to the editor view. Licensed Products: no "Select products to prepare" button. Product 262 dialog: "Who can act: an editor. You cannot do this. You have view-only access."; Your access: Viewer (read-only). Product Details (17 controls), Composition and Pharmacological Action (46) all disabled; Documents: "You have view-only access, so documents cannot be added or checked" with upload/verify disabled, only read actions (Open copy, Copy) enabled; Readiness: 5 disabled; Reference Dictionary: read-only. Documents tab for 262: approved product copy Registered (digest, "not a trusted byte check"), shelf-life support document Missing, "1 of 2 required documents complete" - consistent with the list. Not re-run live: real verifier 401/403/404 (owner recorded these on 21 Dec; no call was made from this session, to avoid using the session token outside the page).

## Operational acceptance steps (second owner directive, 23 Dec 2026)

### 1. Product 262 read-only portal reconciliation: prepared, not performed
The portal needs the owner's own sign-in, which this session cannot use, and no read-only portal-list probe exists in the worker (the QC read probes only read server lists). The runbook procedure stands. `wp07/PRODUCT_262_OWNER_RECONCILIATION_GUIDE_20261223.md` adds the exact frozen values to compare (read from the server with SELECT-only queries) and a record sheet. Save, Update and Submit are not armed; the app must not be started with `EAUSHADHI_QC_NATIVE_SAVE`.

### 2. Supporting document required for Product 262
Owner decision A1 (contract section 10): one current `SUPPORTING_DOCUMENT` (shelf-life support) for the Proprietary product, in addition to the approved product copy. Form: PDF with `%PDF-` header, at most 20 MiB, file name 5-150 characters (letters, digits, dot, dash, underscore) ending `.pdf`; an editor registers it, then an editor runs the trusted byte check (the Edge function downloads the object and computes the SHA-256 itself); until `VERIFIED_BYTES` the product stays blocked. Server state now: approved product copy present (one asset, claimed digest only); supporting document none. The repository does **not** define the regulatory content of this document, so this session does not name one: it must be the genuine shelf-life evidence the owner holds for Karpooradi Thailam. Provenance to record: issuer, date, the shelf life it supports, where the original is kept. It is not the NUPAL QC test report (separate lane, already byte-verified, SHA-256 0795de1d...). The frozen QC payload states shelf life 36 months.

### 3. Disposable changed-object test
Done in isolation as far as is safe: the server regression (`eaushadhi-server-final-regression.mjs`) ran against a throwaway local PostgreSQL cluster from origin/main `2a7428d2`: 21 suites, **490 assertions, 0 failures**, including suite 12 (a replaced object after verification is OBJECT_CHANGED and blocks completion again) and suite 15 (another object id, or a missing object version: OBJECT_CHANGED, no verified provenance). The cluster and a temporary baseline worktree were deleted; production was not touched by this test. The runner's pre-gate refuses branches with client file changes, so it ran from a clean origin/main worktree; this branch changes no server file. An isolated database cannot cover the real storage-object replacement and the Edge verifier. That half needs a disposable Supabase environment (a branch costs money and needs your approval) or a clearly named disposable test product on production. Both need your authorisation; no fabricated document will be registered against a genuine licensed product. Proposed: Supabase branch, one locally generated test PDF, register, verify, replace the storage object, re-read readiness (expect OBJECT_CHANGED), delete the branch.

### 4. Representative products: what the data holds (read-only, 23 Dec 2026)
- Only **Product 262** has any verified record: 1 product review VERIFIED (490 of 491 PENDING), 1 composition stage PORTAL_VERIFIED, 1 QC preparation (VERIFIED), 0 QC stage rows, and a **single** governed document in the whole system (262's approved product copy). No supporting documents, no other approved copies, no QC records for any other product. The QC lane is server-limited to Product 262 in this release, so no other product can have QC preparation yet.
- Products with any preparation (all unverified). Classical: 1 Abhayarishtam (15 lines, 1 selection), 626 Agasthya Rasayanam (27 lines, 2 selections), 1020 Agasthyar Kuzhambu, Siddha (12 lines, 1 selection). Proprietary: 148 7D Powder (13 lines, 2 saved, composition title set), 270 Strobilanthes Oil (11 lines, 1 saved, title set), 31 Hridayasanthi (list shows Composition "Partly approved").
- Suggested pair for the lifecycle trial: Classical **626 Agasthya Rasayanam**, Proprietary **148 7D Powder**. Gaps for both: no approved product copy, approved formulation, diseases and conditions, pharmacological action, classification review or QC data (QC lane closed to them); 626 also lacks a composition title; 148 also lacks the shelf-life support document. The owner supplies the genuine information; nothing is invented. Product Details and Composition can be trialled; QC cannot until the QC lane is widened (a server change needing its own reviewed decision).

### 5. Live verifier authorisation checks: not completed
The verifier's CORS allow-list is `https://sasv-utilities-hub.netlify.app` and `http://localhost:3000`, so the browser refuses the call from the 127.0.0.1 preview (the app maps it to UNKNOWN_OUTCOME; nothing recorded). The app's own `verifySupportingDocument` uses the session token inside the module (never read, printed or stored). A second preview is running at `http://localhost:3000/public/shared/e-aushadhi-review-control.html`; it needs one sign-in there (viewer first, then editor). Expected: viewer 403 FORBIDDEN; editor 404 SUPPORT_DOCUMENT_NOT_CURRENT for nonexistent product/asset 999999999; no session: SIGN_IN_REQUIRED with no request sent.

### 6. Ordinary-employee review
Clear: overview wording and the "not complete yet" statements, outstanding requirements (all 22 live codes now described), viewer messages, document states, Product 262 treatment, narrow-screen behaviour, QC message in the web version. Findings left unchanged are O-1 to O-4 below.

## Observations not changed
- O-1 (usability, deferred): Portal Worklist chips (To verify 435, Awaiting approval 4, ...) come from the older review checklist and differ from programme status (awaiting verification 0). The page labels them as reference only. Consider hiding or renaming in a later pass.
- O-2 (cosmetic, deferred): the server returns both ACTIONS_MISSING and PHARMACOLOGICAL_ACTION_MISSING, so "Pharmacological action missing" appears twice per product. Server-side duplication; not altered in the client.
- O-3: Product dialog shows Product 262 execution panels (Start/Resume Product Details) inside Technical details; disabled in the PWA. Acceptable.
- O-4 (usability, deferred): in the product dialog for a partly prepared product (for example 148) the server next step is "Prepare the source data" although review rows already exist; the server text does not mention the missing approved copy. Server wording, not changed.
- Screenshots: the pane's screenshot lagged by one action during the review, so no before/after image files are attached; before/after is evidenced by the extracted text above.

## Done
- Owner acceptance of v6.9.0 (six upgrade checks) recorded in `ELECTRON_690_RELEASE_PREPARATION_20261222.md`, `MASTER_PROGRAMME.md`, `CHANGELOG_DECISIONS.md`. Recorded on the owner's statement; no separate machine evidence.
- Functional defect F-1 (portability): `scripts/periodic-reporting/client/peq-pwa.test.mjs` derived the git `cwd` from a URL pathname (`/D:/...`, `spawnSync git ENOENT` on Windows). Now `fileURLToPath(new URL(".", root))`. Assertion (public/sw.js unchanged vs origin/main) unchanged. Result 5/5 (was 4/5).

## Regression on this branch (Windows, Chrome at `C:/Program Files/Google/Chrome`)
| Suite | Result |
|---|---|
| programme-contract / review-contract / support-document / s4-pin-proposal / wp10-client-release-contract (node) | 36 / 11 / 21 / 13 / 6 pass, 0 fail |
| programme-browser-smoke (10 viewports 1440x900 to 320x640, 125% and 200% zoom) | 221 passed, 0 failed |
| support-document-browser-smoke | 248 passed, 0 failed |
| ux10-consistency / ux6-layout | 124 / 79 passed, 0 failed |
| ux1-worklist / ux2-four-eyes | passed |
| peq-pwa.test.mjs | 5/5 |
| pwa-cache-smoke | not run: needs `EAUSHADHI_OLD_PUBLIC` (previous public tree) |
| electron-compat-smoke | not completed locally: Electron window did not appear within 90 s (environment, not diagnosed as a product defect) |

Remaining ~50 worker smokes, the full EI/PMR/Fill Planner suites and ESLint were not re-run in this pass.

## Findings register
| ID | Class | Finding | Status |
|---|---|---|---|
| F-1 | Functional (test portability) | peq-pwa.test.mjs Windows path | Fixed |
| G-1 | Data/evidence gap | No genuine supporting-document registration or trusted byte verification yet | Open, owner |
| G-2 | Data/evidence gap | Changed-object protection not tested on a disposable fixture | Open, owner |
| G-3 | Data/evidence gap | Product 262 portal outcome ambiguous (DONE vs COMPLETE); remains incomplete | Open, owner |
| G-4 | Data/evidence gap | Representative approval lifecycle not exercised on live data | Open, owner |
| T-1 | Test tooling | electron-compat smoke times out locally; cache smoke needs old tree | Open, to diagnose with owner's Electron available |

No usability, permission, performance or cosmetic defect has been identified, because no live review occurred. None is claimed absent.

## Owner-action register (single list)
1. **Product 262 portal reconciliation:** follow `wp07/PRODUCT_262_OWNER_RECONCILIATION_GUIDE_20261223.md` in your own portal session (read-only) and return the record sheet.
2. **Supporting document for 262:** arrange the genuine shelf-life support PDF; tell us issuer, date and shelf-life it supports; authorise registration and byte verification for Product 262.
3. **Verifier checks:** sign in on `http://localhost:3000/public/shared/e-aushadhi-review-control.html` as viewer, then as editor (once each); the 401/403/404 checks then run through the app's own function.
4. **Changed-object test:** choose Supabase branch (cost approval) or a named disposable production test product, and authorise it.
5. **Representative products:** confirm 626 Agasthya Rasayanam and 148 7D Powder (or name others) and supply the genuine product information for the gaps listed above; decide whether the QC lane may be opened beyond Product 262 (separate reviewed server decision).
No production mutation, portal Save or Submit has been performed or is assumed.

## WP09 recommendation
**Not ready.** Gates G-1 to G-4 and the live review are open; Product 262 is incomplete. Revisit after items 1-5.

## Commit
See the branch head after push (reported in the hand-off message). No Electron release and no merge are requested.
