# E-Aushadhi consolidated client implementation — acceptance receipt (2026-12-21)

Facts only. No work-package completion is claimed and the programme percentage is unchanged (46% baseline retained).
Package: `docs/eaushadhi/CLIENT_CONSOLIDATED_IMPLEMENTATION_PACKAGE_20261221.md` @ `ca8d648155e3383851f5973e0e98c9e14ea4f440`.

## 1. SHAs
- Base `origin/main`: `0fa723d463a1b9a66514f41e74326dae5049f3ec`
- Verified head (all commands below ran on it): `51f4ac2f3f4bb23b9e77af03b0ae213af132eeba`. The receipt commit that follows adds only this file.
- Branch: `claude/modest-gauss-nickgp`. Draft PR only. Not merged, not deployed, no Electron release.

## 2. Changed files and rationale
| Path | Rationale |
|---|---|
| `public/shared/js/eaushadhi-programme-api.js` (new) | Dependency-injected adapter for the six deployed RPCs and the `eaushadhi-support-doc-verify` Edge call. Fail-closed validation, idempotency registry, latest-wins runner, PDF screening. |
| `public/shared/js/eaushadhi-programme-model.js` (new) | Plain-language copy maps and describers. |
| `public/shared/js/eaushadhi-programme-dom.js` (new) | Dialogs, focus trap, layer stack, badges, live-region announce. |
| `public/shared/js/eaushadhi-programme-workspace.js` (new) | Workspace status, stage matrix, blockers, Documents, History and technical-detail renderers. |
| `public/shared/js/eaushadhi-programme-ui.js` (new) | Programme shell: Overview, Licensed Products, Terminology, Review, Portal Worklist, Outstanding Requirements and Activity. |
| `public/shared/e-aushadhi-review-control.html` | Shell grid and rail, programme panel, History tab. |
| `public/shared/js/eaushadhi-review-control.js` | Additive wiring only. `leaveProduct` split from `backToQueue`; `programme?.…` hooks; the local READY chip is removed so server readiness is the only readiness. |
| `public/shared/js/eaushadhi-review-helpers.js` | Workflow tab labels and the History tab. |
| `public/shared/css/sasv-eaushadhi-review.css` | Programme layer, placed before the final UX-6.2 rule. See section 12. |
| `scripts/eaushadhi-client-*.mjs` (5 files) | Fixtures, contract tests (36), browser harness, PWA smoke (221 checks), Electron compat smoke (15 checks). |
| `scripts/eaushadhi-ux5-smoke.mjs`, `…reference-dictionary-client-smoke.mjs`, `…review-rpc-contract-smoke.mjs` | Assertions moved to the new structure (`leaveProduct`, `programme = createProgrammeUi(...)`, `ea-mode-programme`) with equivalent or stronger checks. |
| `docs/eaushadhi/client-acceptance-screenshots/*` | Screenshots plus `evidence.json`. |
| `docs/eaushadhi/CLIENT_*`, `CHANGELOG_DECISIONS.md`, `MASTER_PROGRAMME.md` | Package and decision records that arrived with the package branch. |

Untouched: `supabase/**`, `public/sw.js`, `main.js`, `preload.js`, `electron/**`, EI and SPE modules, shared chrome and theme.

## 3. Capability preservation
Every legacy capability is preserved: product queue, the 13k-line review workspace, drafts and dirty-leave confirmation, reference dictionary, composition table, portal worklist and its tabs, and the Electron worker bridge. Overview, Documents and History are additive tabs and panels. Local "READY" is relabelled "Draft complete"; the server status is shown separately. All 52 pre-existing and new `eaushadhi-*smoke*.mjs` pass (section 6).

## 4. RPC contract checks
- Six RPCs plus one Edge verifier only; the contract test fails on any other RPC name.
- Inventory: 11 named params, keyset paging via `p_after_product_id`.
- `prepare_stage_rows`: explicit selection of 1–500 ids, reason of at least 10 characters, same idempotency uuid on retry.
- `register_supporting_document`: 9 params, upload first with `upsert:false` at `supporting-document/<pid>/<file>.pdf`.
- Edge verify: POST `{product_id, asset_id}`, Bearer + apikey, `credentials:"omit"`.
- Unknown enum values render "unknown" and never green; missing structure throws.
- Product 262: legacy DONE never overrides server `EXECUTION_BLOCKED`; the worklist shows "Portal outcome to reconcile".
- No Save/Update/Delete/Submit, no gate enabling, no live probes. The browser smoke records any forbidden RPC or non-local host as a failure.

## 5. The seven baseline failures
| Test | Exact diagnostic on the fresh environment | Fix evidence |
|---|---|---|
| ux6-layout, ux61-card-colours, ux61-portal-text, ux62-controls | `git show <historical commit>` failed on the shallow clone | `git fetch --unshallow origin`; all pass |
| ux10, ux7, ux91 | browser not found: `UX10/UX6/UX7/UX91_BROWSER_PATH` unset | set to `/opt/pw-browsers/chromium-1243/chrome-linux64/chrome`; all pass |
| packaging smoke (extra) | no dist | `npx electron-builder --dir --publish never -c.directories.output=dist-eaushadhi-client-proof` (exit 0), `EAUSHADHI_PACK_DIST=…`; 108 OK |

These were environmental. No product code changed for them.

## 6. Commands and exit codes (on `51f4ac2f`)
- `npx electron-builder --dir …` → 0
- All 52 `scripts/eaushadhi-*smoke*.mjs`, excluding live-probe, session-probe and electron-compat, with the env vars above → **52/52 exit 0**. My first loop run showed 5 failures from a shell-expansion slip in my own `export` line, where `$UX10_BROWSER_PATH` was expanded before it was set. The 5 (ux6, ux61-card-colours, ux62, ux7, ux91) were re-run with correct env and all exit 0.
- `node --test scripts/eaushadhi-client-programme-contract.test.mjs` → 0 (36 pass, 0 fail)
- `node scripts/eaushadhi-client-programme-browser-smoke.mjs` → 0 (221 checks, 0 failed)
- `xvfb-run -a node scripts/eaushadhi-client-electron-compat-smoke.mjs` → 0 (15 checks, dev runtime `electron .`)
- Same with `EAUSHADHI_ELECTRON_APP=dist-eaushadhi-client-proof/linux-unpacked/daily-worklog-app` → 0 (15 checks, packaged runtime)
- `eslint` on new JS and scripts → clean. `node --check` on all changed JS/MJS → OK.
- `git diff --exit-code origin/main...HEAD -- supabase public/sw.js main.js preload.js electron` → 0

## 7. PWA first, then Electron
The PWA smoke ran first, with mocked network only, across ten viewports: 1440x900, 1152x720, 1366x768, 1093x614, 768x1024, 683x768, 600x768, 390x844, 360x800, 320x640. Each viewport checks navigation mode, no page overflow, no clipped tables, no console errors and no blocked requests. The Electron compat smoke ran afterwards, on the dev and the packaged runtime. The worker is never started.

## 8. Screenshots and fixtures
In `docs/eaushadhi/client-acceptance-screenshots/` with `evidence.json`: overview 1440x900, 1093x614 and 390x844; products 1440x900, 1366x768, 768x1024, 390x844 and 320x640; filters 390x844; select 390x844; drawer 900x700; portal-worklist-262 1440x900; workspace-overview 1440x900 and 390x844; documents 1440x900; documents-registered 1440x900; electron-programme-list. Fixtures are in `scripts/eaushadhi-client-fixtures.mjs`. They are synthetic, and no production data is used.

## 9. Security diff
No service-role key, no new host, no new storage path beyond the specified `supporting-document/`. `credentials:"omit"` on the Edge call. Non-local requests are aborted in tests. `supabase/**` has zero diff.

## 10. Server-unchanged proof
`git diff --exit-code origin/main...HEAD -- supabase public/sw.js main.js preload.js electron` → exit 0.

## 11. Server gaps (not fixed; server frozen)
- No RPC returns the current support-document asset id on a fresh load. Workaround: re-registering the same PDF returns a replay with the id.
- No global audit-history endpoint. Activity and History state this to the user.
- The Storage policy for `supporting-document/` cannot be verified offline.

## 12. Protected paths and unresolved gates (responsible actor)
1. **WP10 G2 `scripts/wp10-g2-safeguards/source.test.mjs` S4** fails 1 of 51 on this branch ("unexpected changed client file: public/shared/css/sasv-eaushadhi-review.css"); on base it passes 51/51. Every changed `public/**` file needs owner-approved exact pins, and I did not self-authorize them. `public/sw.js` is untouched, with no cache bump (`hub-cache-v397`). Programme styles live in the network-first review stylesheet. **Actor: owner/ChatGPT, to add reviewed pins.**
2. **`eaushadhi-server-runner-safety.test.mjs`**: 3 of 23 fail on this branch because the server-lane pre-gate lists any client path as an unauthorised change. It passes 9/9 on detached base. By design, the runner must be re-run on a detached server baseline. **Actor: ChatGPT.**
3. Real PDF byte verification, changed-object fixture, Product 262 read-only reconciliation: **owner**, live gates.
4. Signed-in production PWA check after a separately approved deployment, Electron release and WP09 rollout: **owner**.
5. Baseline-identical failures, unchanged by this work: `npm run test:electron` tests 5/9/10 (esm.sh blocked, local feed, IPv6; 16 pass, 3 fail, 1 skipped on both base and branch); about 34 unrelated sw.js-referencing tests; `wp09-protected-sw-pin`; `mis-g7` executive-intelligence-r5 and debtor-kyc.

## 13. Acceptance checklist
- [x] Server frozen (zero diff)
- [x] Six RPCs and one Edge only
- [x] No write actions, no gates enabled, no live probes
- [x] Product 262 never overridden by legacy DONE
- [x] PWA tested first, then Electron (dev and packaged)
- [x] Reference modules and shared chrome untouched
- [x] 52/52 smokes, 36/36 contract tests, 221 PWA checks, 15+15 Electron checks
- [ ] WP10 G2 pins (owner)
- [ ] CI results: pending on the draft PR
- [ ] Live gates (owner)
