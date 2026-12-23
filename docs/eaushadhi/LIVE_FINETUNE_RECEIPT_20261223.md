# E-Aushadhi live operational acceptance and fine-tuning — consolidated receipt (23 Dec 2026)

Branch `claude/eaushadhi-live-finetune`, cut from origin/main `2a7428d2`. One isolated worktree; unrelated worktrees untouched. Server and client development remain closed; no RPC, server contract, migration or architecture change.

## Status in one line
Pass 0 (orientation, acceptance recording, regression baseline, test fix) is complete. **The live authenticated review (sections 2-4 of the assignment) has NOT been performed**: the built-in browser has no signed-in session, and signing in requires the owner's credentials, which the client session must not enter. Nothing below claims live results.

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
1. **Sign in** to the preview at `http://127.0.0.1:5230/public/shared/e-aushadhi-review-control.html` (static server of this worktree, real Supabase) in the browser pane, as editor; later as viewer. Then the live read-only pass (counts, readiness, Classical/Proprietary requirements, viewer/editor separation, verifier 401/403/404, narrow screens, Electron worker panel) can run in one session.
2. Supply a genuine supporting-document PDF with its true provenance, and authorise registration plus byte verification for a named product.
3. Authorise a disposable fixture (name the product/asset) for the changed-object test.
4. Provide the Product 262 portal read-only evidence and authorise the read-only reconciliation run.
5. Name representative Classical and Proprietary products for the data-preparation and approval lifecycle, with the genuine QC facts (not invented).
No production mutation, portal Save or Submit has been performed or is assumed.

## WP09 recommendation
**Not ready.** Gates G-1 to G-4 and the live review are open; Product 262 is incomplete. Revisit after items 1-5.

## Commit
See the branch head after push (reported in the hand-off message). No Electron release and no merge are requested.
