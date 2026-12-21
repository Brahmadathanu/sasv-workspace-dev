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

---

# Phase 2 — review round 1 corrections (2026-12-21)

Facts only. No work-package completion is claimed; 46% baseline retained; Product 262 remains incomplete (it is not reconciled under its runbook).

## P1. SHAs
- Base `origin/main`: `0fa723d463a1b9a66514f41e74326dae5049f3ec`
- Independent review baseline: `5316c106b02fd2874d47a768fdfd91aba7268457`
- Verified code head: `e8e784bbdef51096dc651d547697b249c3937f83` (every command below ran on this code; later commits are docs only and change no `public/**` blob).
- Draft PR #665 stays draft. Not merged, not deployed, no Electron release.

## P2. Finding-by-finding resolution
| # | Finding | Resolution | Evidence |
|---|---|---|---|
| 1 | Worklist status: legacy DONE vs server readiness; readiness was an optional overlay (`ensureBlockedStatuses`/`annotateWorklist`) | `ensureBlockedStatuses` removed. New `eaushadhi-programme-worklist.js`: bounded paging of the existing inventory RPC (200/page, max 10 pages, `truncated` flag); `rowAuthority` returns ready/loading/unavailable/stale/no-record. Every row gets a "Programme status" cell. A legacy DONE row the server does not confirm as COMPLETE is flagged `eap-legacy-conflict` with its dots muted. Legacy tab relabelled "Review done" in the DOM (the legacy label is pinned by the ux1 smoke and left unchanged). Historical portal evidence is worded as history, not completion. No readiness is computed in JS. | Regression R1; screenshots `worklist-authority-*`, `worklist-unavailable-390x844.png` |
| 2 | Supporting-document lifecycle relied on `S.ws.registered?.assetId`, cleared by `resetWorkspace()`; identify-by-registration | No lawful read contract exists (see P4). Identify-by-registration removed. Interim: per-user, per-product hint `{assetId, fileName}` in memory and `sessionStorage`, cleared at sign-out. The server re-checks the hint on every verify (`SUPPORT_DOCUMENT_NOT_CURRENT`) and replacement (`STALE_ROW_VERSION`). With no hint and a state other than MISSING, byte check and replacement are disabled with an explanation. Registering and verifying are separate; uploads use `upsert:false`; the idempotency key is retained on unknown outcomes; success is claimed only if the Edge result is VERIFIED_BYTES and the re-read state is VERIFIED. | Regression R2; `documents-unidentified-1440x900.png` |
| 3 | Refresh/error consistency; failed summary treated as zero stale | `invalidate`/`flushRefresh` (400 ms debounce, only visible scopes); `REVIEW_WRITE_RPCS` (27 write RPCs) announced from the legacy `callRpc` after success and consumed by the programme UI. Failed stale summary shows an error with Retry, never "nothing changed". Retained data is labelled "Not refreshed"; actions are restricted when freshness is unknown. | Regression R3 |
| 4 | Async and permission safety | `beginOp` captures generation, user, product and workspace token; late results are dropped. Auth listener registered before first read. `requireEditor` at every client mutation entry (prepare, select, open-prepare, register, verify). Double clicks guarded by `S.busy`. Server enforcement unchanged. | Regression R4 |
| 5 | UI/UX | Ordinary-staff wording first; technical detail collapsed; worklist becomes cards at ≤1180 px; no generic "not available yet" on programme buttons. Visuals re-checked at 1440, 768, 390. | Screenshots |
| 6 | WP10 S4 CSS failure | Not self-authorised. Exact manifest and proposed permit in `docs/eaushadhi/CLIENT_S4_PIN_REQUEST_20261221.md`, `scripts/eaushadhi-client-s4-pin-proposal.mjs` (+ 7 negative tests). Not wired into any safeguard. | See P5 |

## P3. Regression evidence (code head `e8e784bb`)
| Command | Result |
|---|---|
| `electron-builder --dir` (packed `EAUSHADHI_PACK_DIST=dist-eaushadhi-client-proof`) | exit 0 |
| all 52 `eaushadhi-*smoke*.mjs` (live-probe, session-probe, electron-compat excluded as before) | 52 pass, 0 fail |
| client-programme contract tests | 36/36 |
| `eaushadhi-client-review-contract.test.mjs` | 11/11 |
| `eaushadhi-client-s4-pin-proposal.test.mjs` | 7/7 |
| PWA browser smoke | 221 checks, 0 failed |
| Review regression (`eaushadhi-client-review-regression.mjs`) on branch | 54 checks, 0 failed |
| Same regression against review baseline `5316c106` | 5 passed, 9 failed (defects reproduced: no status column, identify-by-registration control present, redundant readiness re-reads, missing terminology refresh, late result painted after product switch and after sign-out). Logs: `client-acceptance-screenshots/review-regression-on-*.log` |
| Electron compat, dev / packaged (xvfb) | 15/15 / 15/15 |
| `npm run test:electron` branch vs `origin/main` | identical: 20 tests, 16 pass, 3 fail, 1 skipped. Same failures (5: esm.sh blocked; 9: local feed; 10: IPv6). No regression. |
| WP10 G2 safeguards, branch | 237/238; sole failure is S4 `unexpected changed client file: public/shared/css/sasv-eaushadhi-review.css` (awaiting owner pins). Baseline 238/238. |
| Server runner safety on detached `origin/main` | 9/9. On this client branch 3/9 fail by design (pre-gate rejects `public/**` changes); must be re-run on a detached server baseline. |
| `git diff --exit-code origin/main...HEAD -- supabase public/sw.js main.js preload.js electron` | exit 0 |
| `node --check`, eslint on programme files and scripts | clean |

No historical assertion was altered to obtain green. Where a smoke pinned legacy text/ordering (ux1 "Done" label, reference-dictionary `initPage` sequence), the code was adapted instead.
Pre-existing failures identical on baseline and branch (about 34 unrelated sw.js tests, mis-g7 and wp09 pins) are unchanged.

## P4. Outstanding contract dependency (ChatGPT approval)
`docs/eaushadhi/SUPPORT_DOCUMENT_READ_CONTRACT_PROPOSAL_20261221.md` proposes the additive read-only `rpc_eaushadhi_support_document_current_v1(p_product_id)`. PROPOSED only; nothing implemented or deployed. Until it exists, current-document identification after reload relies on the session hint above.

## P5. Safeguard pin approval request (owner)
`docs/eaushadhi/CLIENT_S4_PIN_REQUEST_20261221.md`: 12 `public/**` paths with previous and proposed Git blobs, justification and negative-test evidence. The manifest must be regenerated if any `public/**` file changes again.

## P6. Updated visual evidence
`docs/eaushadhi/client-acceptance-screenshots/`: `worklist-authority-1440x900/768x1024/390x844.png`, `worklist-unavailable-390x844.png`, `documents-unidentified-1440x900.png`, refreshed overview/products/workspace/documents/drawer/filter screenshots, `evidence.json`, `review-evidence.json`.

## P7. CI at `e8e784bb`
Read at time of writing: Redirect rules, Header rules: success; Pages changed: neutral; `integrated-pec`: in progress (recorded in the PR once finished).

## P8. Remaining controlled steps (responsible actor)
1. Owner: approve or reject S4 pins (P5).
2. ChatGPT: approve the read contract (P4); server team implements and deploys it separately.
3. Server baseline: re-run runner-safety on a detached server baseline.
4. Operator: real PDF byte verification and changed-object fixture, under the authorised evidence lifecycle.
5. Operator: Product 262 read-only reconciliation per its runbook.
6. Owner: separately approved deployment, then signed-in production PWA check.
7. Owner: Electron release and WP09 rollout decisions.
