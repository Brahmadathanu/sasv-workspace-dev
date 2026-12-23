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

## Observations not changed
- O-1 (usability, deferred): Portal Worklist chips (To verify 435, Awaiting approval 4, ...) come from the older review checklist and differ from programme status (awaiting verification 0). The page labels them as reference only. Consider hiding or renaming in a later pass.
- O-2 (cosmetic, deferred): the server returns both ACTIONS_MISSING and PHARMACOLOGICAL_ACTION_MISSING, so "Pharmacological action missing" appears twice per product. Server-side duplication; not altered in the client.
- O-3: Product dialog shows Product 262 execution panels (Start/Resume Product Details) inside Technical details; disabled in the PWA. Acceptable.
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
1. Viewer-account and editor passes are done. Optional: repeat the verifier 401/403/404 check on a real or disposable document when item 2 or 3 is authorised.
2. Supply a genuine supporting-document PDF with its true provenance, and authorise registration plus byte verification for a named product.
3. Authorise a disposable fixture (name the product/asset) for the changed-object test.
4. Provide the Product 262 portal read-only evidence and authorise the read-only reconciliation run.
5. Name representative Classical and Proprietary products for the data-preparation and approval lifecycle, with the genuine QC facts (not invented).
No production mutation, portal Save or Submit has been performed or is assumed.

## WP09 recommendation
**Not ready.** Gates G-1 to G-4 and the live review are open; Product 262 is incomplete. Revisit after items 1-5.

## Commit
See the branch head after push (reported in the hand-off message). No Electron release and no merge are requested.
