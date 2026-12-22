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

---

# Phase 3 — final client integration (2026-12-22)

Controlling package: [CLIENT_FINAL_INTEGRATION_PACKAGE_20261222.md](CLIENT_FINAL_INTEGRATION_PACKAGE_20261222.md). Facts only. No product completion is claimed, the 46% baseline is retained, Product 262 is not reconciled, and live counts are deliberately not hard-coded here. The sections above remain as history; where Phase 2 says the read contract is outstanding (P4) or that identify-by-hint is interim (P2 #2), this section supersedes it.

## F1. SHAs
- PR #665 stays **draft**, same branch `claude/modest-gauss-nickgp`. Not merged, not deployed, no Electron release, no pin self-authorised.
- Starting head `c5ffc53fb0b197efdc7024207f011c5826a08a98`; main reconciled by merge `c7afc26b` (main `2a1fb1e698915b78b4c6f006e6dd899c2a39d03b`, which contains #668 `e31b0538` and #669 `009b3c80`).
- Code head (the 12 pinned `public/**` blobs are those of this head): `e4d49a83567db4cdd35f5e98e93557337d12f914`. Commits after it are documentation, screenshots and test scripts only. The final head is stated in the PR description.

## F2. What changed and why
| Area | Change | Reason |
|---|---|---|
| `eaushadhi-programme-api.js` | `validateSupportingDocumentDetail`: exact key sets, safe-integer asset id, SHA-256 hex or null, integer sizes, timestamps/UUIDs, history ≤ 20. `validateReadiness` requires `attachment_status.supporting_document_detail` on full readiness only; inventory and summary unchanged. | One canonical read; a malformed or missing detail fails closed. |
| `eaushadhi-programme-model.js` | `supportDocumentView`: modes unavailable / not-required / missing / current; contradiction rules between state and detail; verification only for REGISTERED_UNVERIFIED or OBJECT_CHANGED; trusted provenance only for VERIFIED with all four verified fields; plain wording for `LICENSED_CLASSIFICATION_CONFLICT` and `LICENSED_SYSTEM_OF_MEDICINE_CONFLICT`; identity conflict never allows registration or replacement. | Server-proven facts only. |
| `eaushadhi-programme-workspace.js` | Documents section rebuilt: current file, size, short digest, registered-by/at, byte-check evidence, history (0..20, server order), viewer parity without mutation controls, unavailable and not-required states, attempt panel (reconcile, replay, close), complete-audit-log wording. | Replace the old "no read endpoint" text. |
| `eaushadhi-programme-ui.js` | `HINT_PREFIX`, `readHint`, `writeHint`, `docMemo`, `expectedAsset`, `clearHints` removed; legacy keys are only deleted (`purgeLegacyHintKeys`), never read. Dispatch-time gate, frozen registration attempt with explicit exact replay, reconcile by reading, identity from the server only, verifier bound to exactly `current.asset_id` and re-checked after the dialog, success claimed only after a fresh read shows the same asset VERIFIED. | One source of truth; no blind re-upload; no "nothing recorded" claim on ambiguous paths. |
| `sasv-eaushadhi-review.css` | Styles for the document evidence, history and facts grid. | Long names and digests wrap at every viewport. |
| other review JS/HTML | Unchanged in this phase (still the Phase 2 additive wiring). | |
| Tests/fixtures | New `eaushadhi-client-support-document.test.mjs` (19), `eaushadhi-client-support-document-browser-smoke.mjs` (169 checks, 10 viewports), `eaushadhi-client-pwa-cache-smoke.mjs` (14); harness and fixtures now model the canonical document, including replay and stale-expectation behaviour; five review-regression checks adapted to the canonical model with equal or stronger assertions (two added). | Evidence. |
| S4 | `eaushadhi-client-s4-pin-proposal.mjs` now verifies the previous blob (13 negative tests); request regenerated; wiring prepared as a patch and demonstrated in isolation only. | Owner decision pending. |

Protected paths changed: none (see F8). Conflict resolution: the only conflict was `CHANGELOG_DECISIONS.md` (append against append), resolved by keeping both. The three WP10 costing screenshots are restored from main (zero diff).

## F3. Contract matrix (six deployed RPCs, legacy endpoints, verifier; no new server surface)
| Surface | Client use |
|---|---|
| `rpc_eaushadhi_product_readiness_v1` | Full readiness incl. `supporting_document_detail` (required, strictly validated) |
| inventory / summary readiness RPCs | Unchanged validators; state only |
| `rpc_eaushadhi_register_supporting_document_v1` | The existing nine parameters; `p_expected_current_asset_id` null only for a proven first registration, otherwise the exact current id; registration response is never promoted to identity (a re-read follows) |
| existing verifier Edge function | `{product_id, asset_id}` with `asset_id` = exactly `current.asset_id`; 403/404/409/422/5xx handled with distinct wording |
| legacy review endpoints | Unchanged |
| any other RPC / SQL / permission | none |

## F4. Hint-removal proof
- `grep -rnwE "HINT_PREFIX|readHint|writeHint|docMemo|clearHints|expectedAsset" public/shared/js` → 0 matches.
- `grep -rn "sessionStorage.getItem" public/shared/js/eaushadhi-programme-*.js` → 0 matches; the only `sessionStorage` use is the delete-only purge.
- Test S19 (comments stripped before scanning) and browser scenario D4 (a poisoned hint left in storage is ignored and deleted) both pass.
- Negative control: the new browser smoke run against the previous head `c5ffc53f` fails: 34 failed checks before the 400 s time limit stopped the run (exit 124; many scenarios hang on 30 s selector timeouts), e.g. no document evidence for a fresh viewer, unavailable states offering controls, malformed detail not failing closed.

## F5. Test counts (code head `e4d49a83`, Windows, Chromium from the installed Playwright cache)
| Command | Result |
|---|---|
| `node --test` programme contract / review contract / support-document / S4 proposal | 36 / 11 / 19 / 13 pass, 0 fail |
| `eaushadhi-client-programme-browser-smoke.mjs` (PWA) | 221 checks, 0 failed |
| `eaushadhi-client-review-regression.mjs` | 56 checks, 0 failed |
| `eaushadhi-client-support-document-browser-smoke.mjs` | 169 checks, 0 failed |
| `eaushadhi-client-pwa-cache-smoke.mjs` (real unchanged `sw.js`, old tree → new tree → offline → reconnect) | 14 checks, 0 failed |
| all other `eaushadhi-*smoke*.mjs` except live-probe, session-probe, electron-compat (53 files incl. the two new/extended ones above) | all exit 0 on re-run. In the first sequential sweep `ux10` reported 123 passed / 1 failed once and 124 / 0 on three consecutive re-runs (not reproducible; no code changed between). `worker-packaging` exited 1 in the sweep because the sweep passed an absolute `EAUSHADHI_PACK_DIST` (the script joins it to the repo root); with the relative name it passes. |
| `electron-builder --dir --publish never -c.directories.output=dist-eaushadhi-client-proof` | exit 0 (fresh unpacked package; `dist-eaushadhi-client-proof/` is untracked and not committed) |
| `npm run test:electron` | 20 tests, 20 pass |
| `eaushadhi-client-electron-compat-smoke.mjs` | 15/15 in the dev runtime (`electron .`). The packaged executable cannot be driven by Playwright because Electron hardening rejects `--inspect`; its contents were checked by the packaging smoke instead. |
| `node --check` modified JS; eslint on modified files | clean |
| `node --test scripts/wp10-g2-safeguards/*.test.mjs` | 239 tests: 234 pass, 5 fail = **S4 (the sole expected rejection, `unexpected changed client file: public/shared/css/sasv-eaushadhi-review.css`)** plus `guards`, `horizon`, `preview`, `provenance`, which need PostgreSQL. On detached `origin/main` (`2a1fb1e6`): 239 tests, 235 pass, the same four environmental failures. |
| server baseline, detached `origin/main`: `node --test scripts/eaushadhi-server-runner-safety.test.mjs scripts/eaushadhi-server-support-doc-verify.test.mjs` | **20/23 on this Windows host, not the 23/23 the package expects (RESOLVED, see D2: 23/23 on Linux).** The 3 failures are the runner-safety tests that start a disposable PostgreSQL through a Unix-socket shim and fail in this Windows environment with `connection to server on socket "/tmp/disposable-sock/.s.PGSQL.1" failed: Network is down`. The result is identical on the unchanged baseline, so it is environmental, not caused by this branch; it needs a run on an environment with that shim (Linux CI or the server lane). |
| `git diff --exit-code origin/main...HEAD -- supabase public/sw.js main.js preload.js electron index.html package.json package-lock.json` | exit 0 (empty) |

No historical assertion was altered to obtain green except the five review-regression checks named above (hint-era expectations replaced by the canonical equivalents).

## F6. Visual acceptance
`docs/eaushadhi/client-acceptance-screenshots/`: `support-verified-{1440x900,1366x768,1152x720,1093x614,768x1024,683x768,600x768,390x844,360x800,320x640}.png`, `support-card-*.png` (element shots), `support-unavailable-1440x900.png`, `support-first-registration-1440x900.png`, `support-confirm-390x844.png`, `support-document-evidence.json`. The scenario scripts also assert, per viewport, no horizontal overflow, and cover 100/125/200% zoom (programme smoke), long file names and digests, loading, unavailable, history 0 and 20, viewer and editor, modal Escape and focus restore, keyboard reachability and reduced motion.

## F7. S4
`CLIENT_S4_PIN_REQUEST_20261221.md` (regenerated, 12 paths, previous and final blobs) and `CLIENT_S4_LANE_PROPOSAL_20261222.patch` (prepared, **not applied**; `git apply --check` passes; in an isolated copy `source.test.mjs` goes 38/38 and fails again on a dirty pinned file or an untracked client file). S6 pins and server-lane logic untouched.

## F8. Protected paths
Zero diff for `supabase/**`, `public/sw.js`, `main.js`, `preload.js`, `electron/**`, `index.html`, `package.json`, `package-lock.json`, shared auth, chrome and the module registry.

## F9. Genuine gates still open (responsible actor)
1. Owner: approve or reject the exact S4 manifest (F7); until then S4 is red by design.
2. CI: read after the push (recorded in the PR).
3. Server baseline 23/23 on an environment with the PostgreSQL shim (F5).
4. Operator: real PDF byte verification and changed-object fixture under the authorised evidence lifecycle; Product 262 read-only portal reconciliation.
5. Owner: separately approved merge, deployment, signed-in installed-PWA check, Electron release and WP09 rollout.

---

# Phase 4 — independent architect review corrections (2026-12-22)

Response to the architect review of head `d47f8f665f1db09fc75b4a8da046730f635874da` (PR #665, comment 7941012928). Same draft PR and branch; frozen server, single canonical source of truth, no hint, no fallback, no new SQL/RPC/Edge/permission, no `sw.js`/worker/IPC/protected change. Not merged, not deployed, no Electron release, no safeguard or pin self-authorised, no production or portal operation, no live evidence mutation. Phase 3 (F1–F9) stays as history; where it differs, this section supersedes it.

## C1. SHAs
- Base `origin/main` `2a1fb1e698915b78b4c6f006e6dd899c2a39d03b`. Reviewed head `d47f8f66`.
- **Code head (the 12 pinned `public/**` blobs are those of this head): `bccba207b8b4f67feffed80be10d48e85b5fd2f3`.** Later commits are documentation, screenshots and the regenerated S4 manifest only. The final head and its exact-head CI are stated in the PR description.

## C2. Finding by finding
| # | Review finding | Resolution | Evidence |
|---|---|---|---|
| 1 | Replay used the cached REPLAYABLE verdict | The frozen request is classified again against the latest clean read **immediately before dispatch** (`classifyAttempt` on `gate.view`) and again after every workspace refresh (`reclassifyAttempt`, also for a failed or dirty read, which becomes UNAVAILABLE). COMPETING, OBSERVED, BLOCKED and UNAVAILABLE refuse with a stated reason: no upload, no new key, no request. Only when REPLAYABLE is the exact stored payload and key sent. | D7 (competing refresh, forced replay, failed read, restore, then byte-identical replay) |
| 2 | Global `S.busy` boolean; stale finishes unlock and announce; session/actor binding | `S.busy` is replaced by a lease: `acquireLock(op)` returns a release that only unlocks its own lease; `clearOnSignOut` clears the lock. Key release is `releaseKey(op, …)`, honoured only for the owning session; the prepare, register, reconcile and verify flows use it. Registration hands over to reconciliation by releasing its own lease first. `loadWorkspaceReadiness` syncs the session before it captures the product id and assigns the error only after the awaited classification and a fresh `sameWorkspace` check; registration error classification re-checks the session before any message or invalidation. Verify announces only a result that belongs to the product still on screen. The verifier token is looked up for the **captured actor** (`getAccessToken(expectedUserId)` returns null for another user), and an `authorize` callback re-validates session, product and exact document after the lookup, immediately before the request leaves (`SESSION_CHANGED` outcome, nothing sent). | D8: account switch during token retrieval, sign-out during token retrieval, old completion while a new operation is active (no stale unlock, message or extra request) |
| 3 | Trusted provenance without comparison; contradictions | `supportDocumentView`: verification fields are all-or-nothing (a part is a contradiction); a complete set must equal the registered digest and size or it is a contradiction. A contradiction gives no evidence, no action and no trusted provenance, while the product status and counts stay exactly as the server gave them (no readiness logic duplicated in JavaScript). Nullable provenance stays explicitly "unavailable". `applies:false` with any history, duplicate history asset ids, and the current document listed in its own history are contradictions. | Unit S20, S21; browser D7 (4 metadata variants) |
| 4 | Verify and registration success wording | Verify success needs a clean fresh read showing the same asset VERIFIED **and** trusted matching evidence; with unavailable evidence the message is a warning ("cannot confirm that this request produced it"), the authoritative status is kept, no success state. Registration confirmation needs a clean (not dirty) read showing the same asset **and** the same file name, size and fingerprint, and states the actual canonical state ("Its status is …"); the "does not count as verified" sentence appears only for REGISTERED_UNVERIFIED. Different metadata or asset gives a warning. | D7 |
| 5 | Tests | Replacement during confirmation: when the replacement is already visible, the assertion is now **zero** byte-check requests (the earlier at-most-one case is kept for the not-yet-visible race). New deterministic replay after a competing refresh, partial and mismatching metadata, failed/dirty read, token/auth/lock ownership negatives. No previous assertion was weakened; five hint-era wording checks (`is registered`) were updated to the canonical wording in the same way as in Phase 3. | New browser scenarios D7, D8, D9; unit S9 (updated), S20, S21 |
| 6 | Receipt name; screenshots | F3 now names `rpc_eaushadhi_register_supporting_document_v1` (matches `supabase/migrations/20261221120000_…`). Screenshots are real scrolled viewport captures, not element captures (see C5). | below |

## C3. Test results (code head `bccba207`)
| Command | Result |
|---|---|
| `node --test` programme contract / review contract / support-document / S4 proposal | 36 / 11 / 21 / 13 pass, 0 fail |
| `eaushadhi-client-support-document-browser-smoke.mjs` | 248 checks, 0 failed (was 169) |
| `eaushadhi-client-programme-browser-smoke.mjs` | 221 checks, 0 failed |
| `eaushadhi-client-review-regression.mjs` | 56 checks, 0 failed |
| `eaushadhi-client-pwa-cache-smoke.mjs` | 14 checks, 0 failed |
| all 54 `eaushadhi-*smoke*.mjs` except live-probe, session-probe, electron-compat | all exit 0 (fresh sweep after the final code head) |
| fresh `electron-builder --dir` package, `npm run test:electron`, Electron compat (dev runtime) | exit 0; 20/20; 15/15 |
| `node --check`, eslint on modified files | clean |
| WP10 G2 safeguards, lane **not** wired | 239 tests, 234 pass; failing: S4 (the expected sole rejection) plus `guards`, `horizon`, `preview`, `provenance` (need PostgreSQL; identical on `origin/main`, which passes 235) |
| server baseline (detached `origin/main`) pre-gate | not re-run: 20/23 on this Windows host with the three runner-safety tests failing only for the missing Unix-socket PostgreSQL shim (result recorded in F5, identical on unchanged main). **Limitation, now RESOLVED (D2):** 23/23 was independently established on Linux |
| `git diff --exit-code origin/main...HEAD -- supabase public/sw.js main.js preload.js electron index.html package.json package-lock.json` | exit 0 |
| negative control: the new document smoke against the reviewed head `d47f8f66` | 16 failed checks |

## C4. S4
`CLIENT_S4_PIN_REQUEST_20261221.md` is regenerated from the committed blobs of `bccba207` (12 paths; every previous blob or absence verified by the generator; clean working tree, nothing untracked). `CLIENT_S4_LANE_PROPOSAL_20261222.patch` is regenerated from the same facts (`git apply --check` passes) and is **not applied**. In an isolated copy it makes `source.test.mjs` pass 38/38, and that copy fails again for a dirty pinned file and for an untracked client file. S6 and the server lane are untouched. Owner approval of the exact manifest is still required.

## C5. Visual and reachability evidence
`docs/eaushadhi/client-acceptance-screenshots/`: `support-card-top-{390x844,320x640}.png`, `support-actions-*.png`, `support-history-scrolled-*.png`, `support-confirm-*.png`, desktop and matrix captures. These are what a person sees after scrolling the real workspace scroller (not an element capture, and not a scroll of the hidden app shell, which no user can do and which had produced the earlier clipped image). D9 asserts at 320 and 390 with a touch-capable context: no page overflow on opening, after scrolling to the actions and the history, and with the confirmation open; every document action lies inside the viewport width and is at least 36px tall; the byte-check control is reachable by Tab from the document card; a tap opens the confirmation, its buttons are inside the viewport, and a tap on Cancel sends nothing.
**Disclosed limitation (legacy shell, not changed):** on phones the product header and tab bar stay pinned and the inner workspace scroller is short (about 185px of scroll area at 320x640, about 384px at 390x844). Everything is reachable and nothing overflows the page, but reading is cramped. I tried letting the whole workspace scroll as one column on phones; it conflicts with the existing UX-10 contract that `#workspaceScroll` owns the single vertical scrollbar (6 checks fail), so it was reverted rather than weakening that test. Changing it needs an owner decision on that contract.

## C6. Gates still open (unchanged in kind)
1. Owner: approve or reject the exact S4 manifest (C4); until then S4 is red by design.
2. Exact-head CI on the final head (recorded in the PR).
3. ~~Server pre-gate 23/23 in a Linux/PostgreSQL environment.~~ RESOLVED (D2).
4. Owner: decision on the phone workspace-scroller contract (C5), if a pinned-header change is wanted.
5. Operator gates and Product 262 unchanged: real PDF byte verification, changed-object fixture, Product 262 read-only reconciliation; separately approved merge, deployment, signed-in installed-PWA check, Electron release and WP09 rollout.

---

# Phase 5 — owner approval, safeguard wiring, merge and PWA deployment (2026-12-22)

Owner approval (22 Dec 2026): the 12 exact S4 pins at head `99479b4c22cae44d7ce131338e4b08ebdf8fc837`, the reviewed safeguard wiring, and retention of the current phone scrolling behaviour (C5 limitation accepted as is; no layout change). Merge and controlled PWA deployment authorised subject to all checks. Electron release and any portal or evidence mutation remain excluded.

- Reconciled with current `origin/main` `066dec55` (#659, periodic reporting). Clean merge, no conflicts. The 12 client files do not overlap with it; the manifest (previous and final blobs) was re-checked and is **identical** to the approved one.
- The reviewed lane patch was applied to `scripts/wp10-g2-safeguards/source.test.mjs` unchanged (`git apply` of `CLIENT_S4_LANE_PROPOSAL_20261222.patch`); S6 and the server lane are untouched. `source.test.mjs` 38/38.

## D1. Outcome (recorded after the merge)
- Final PR head `ccd93dba949df625e2499d591afdfd6d15a01726` (code head `bccba207…`, pins identical to the approved manifest, re-verified on base `066dec55`). Exact-head CI: integrated-pec, wp10-offline, hosted-provenance, Netlify header, redirect and preview checks all green. Local WP10 safeguards with the lane wired: 235 of 239 pass; the 4 failures are the PostgreSQL-dependent files that fail identically on main.
- PR #665 squash-merged to `main` as `c7ae1611608949d7d73f7fc57747944b178f463c` (22 Dec 2026, 08:11 UTC), `--match-head-commit` on the exact head. Post-merge CI on that commit: integrated-pec and hosted-provenance success.
- PWA deployment: Netlify site `sasv-utilities-hub` publishes `public/` from main with no build step. Read-only check of the production site after the merge: the 12 client files and `public/sw.js` match the merged Git blobs byte for byte, except that Netlify injects an HTML comment into the served review page (nothing else differs); `sw.js` is unchanged (`hub-cache-v397`, `Cache-Control: no-cache`); the programme script no longer contains any hint code. These checks used public static files only: no sign-in, no RPC, no portal action.
- Not done (outside this authorisation or operator gates): signed-in viewer and editor PWA checks, real verifier checks (no-token 401, viewer 403, wrong-pair editor 404), real PDF registration and byte verification, changed-object fixture, Product 262 reconciliation, Electron release, WP09 rollout.

## D2. Independent Linux server pre-gate (resolves the earlier Windows-specific limitation)
Recorded in the PR #665 comment `7942358891` (22 Dec 2026, 07:59 UTC), independently completed by ChatGPT: on Linux, on a clean detached checkout of the exact baseline `2a1fb1e698915b78b4c6f006e6dd899c2a39d03b`, Node v24.24.0, the command

`node --test scripts/eaushadhi-server-runner-safety.test.mjs scripts/eaushadhi-server-support-doc-verify.test.mjs`

passed **23/23, 0 failures, exit 0**. Scope, as stated in that comment: this is the fake-psql runner-safety test and the mocked verifier test, not a new live PostgreSQL regression and not a production operation; no database was contacted, and the prior server acceptance remains frozen. The three failures seen on the Windows host were the environment-dependent Unix-socket shim tests; they are therefore **resolved**, not a defect of this branch (they failed identically on unchanged main). The same comment states that the full WP10 239/239 was not independently established and that the browser regression counts in this receipt are implementer evidence; both statements stand. It also records the reviewer's recommendation to accept the cramped phone scroller (185px at 320px) for controlled rollout under the existing UX-10 rule, with owner signed-in mobile acceptance; the owner has since approved retaining the current scrolling behaviour.
Operational gates are unchanged: signed-in viewer and editor PWA acceptance (including mobile), real verifier checks, real PDF registration and byte verification, changed-object fixture, Product 262 read-only reconciliation, native Save/Submit restrictions, Electron release and WP09 rollout.
