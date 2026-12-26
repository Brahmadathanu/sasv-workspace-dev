# EI Final Closure — consolidated client acceptance receipt (issue #641, PR #675)

> **Confidentiality note (26 December 2026):** live business figures and names tied to them have been withheld from this public copy. Technical decisions, pins, migration identifiers and outstanding work are unchanged. The originals are held privately by the owner.

Status: **client implementation complete and verified on synthetic fixtures; awaiting owner approval of the exact-blob manifest below.** Not merged, #641 open, no Electron release.
Date: 22 Dec 2026 · Branch `claude/fervent-curie-9js68j` · base `main` `dc5319d5a9bf8603b8452970d46078dfdc19cd39` (0 commits behind; merge base identical) · server head before client work `d4284d65988438227caeb0d622c582a60106b2ce`.
Package followed: `EI_FINAL_CLOSURE_CONSOLIDATED_CLIENT_PACKAGE_20261222.md` (copied unchanged from docs branch commit `83e33b28`). Prior receipts: `EI_FINAL_CLOSURE_SERVER_FINAL_PRODUCTION_RECEIPT_20261222.md`, `EI_FINAL_CLOSURE_ORIGIN_SPLIT_CANDIDATE_RECEIPT_20261222.md`.

## 1. What changed (client only; no server object, migration, grant or config touched)
| Area | Behaviour |
|---|---|
| Manage Products | Origin (Manufactured / Traded) in register, detail, create and edit; default Manufactured; explicit `p_is_traded_product` only through the existing `rpc_create_product` / `rpc_update_product`; deactivate re-sends the stored flag so it never reclassifies; server refusals are shown with message, detail and hint plus "The product origin was not changed."; read-only roles unchanged; no auto-activation; no direct write to `products`. |
| Stock Checker | All / Manufactured / Traded selector (`filters.traded` absent / `'exclude'` / `'only'`); Traded and Inactive SKU tags; null forecast and cover shown as a dash, never zero; value modal shows server `value_manufactured` / `value_traded`, absent totals are "—"; CSV carries Origin and SKU status plus a server total row and follows the active filter; stale responses discarded on rapid switching; manufacturing coverage PDFs exclude traded products (explicit id exclusion from the existing read). |
| Fill Planner / PEQ | Picker reads `is_traded_product = false` and skips any row not explicitly false; a stale traded or inactive selection is rejected with "not available for fill planning … Nothing was calculated" and never substituted. PEQ logic untouched; hotfix confirmed present (`rmDisplay.cls`, no display-object call); only the import token changed. |
| Executive Intelligence | "Active SASV stock" relabelled "Manufactured active stock + held traded stock" with a manufactured + traded sub-line from `stock_value_by_origin`, cross-checked with `evidence.traded_value`; "Inactive manufactured residual stock"; `skus_traded` shown beside SKUs; register tags and wording "Cover not available — traded stock" only for rows whose origin is **known traded** from a bounded authorised `products` read (`id,is_traded_product`, chunks of [withheld] ids, displayed/exported pages only); unknown/denied origin stays unknown and is never inferred from `COVER_UNAVAILABLE`; FG export has an Origin column. `get_mis_finished_goods_sku_page` shape unchanged. |
| Periodic Reporting (Daily/Weekly/Monthly) | "Held traded stock" line (value, traded SKUs, manufactured value, "no manufacturing cover") on screen, detail, infographic and PDF from the same model, shown only when the server reports a traded split; readiness wording "Material assessment updating" / "Assessment unavailable" with as-of and cause; IND heading states the genuine source state ("Consumables stock update pending" for a stale/missing consumables source, otherwise "Priority data unavailable"); no extra report RPC, no table read. Statement code unchanged apart from the import token. |
| Cache token | `20261222-pr26` → `20261222-pr28` on every versioned import (15 public files) and the harness/PEQ expectation. `public/sw.js` unchanged. |

Not changed (explicitly): sales mapping and territory presentation (server data is displayed as supplied; the genuine alias residual and territory exceptions remain separate), the November ten-column statement, 409 manual-only retry / single-inflight / 30 s ceiling logic. The redundant provisional/unavailable note pairs were not touched (not required by any failing check).

## 2. Verification (synthetic fixtures only; no live session, no production write)
Local, CI-equivalent (Playwright 1.62-line Chromium from `/opt/node-tools`, poppler installed, no skipped/cancelled in the client suite):
| Suite | Result |
|---|---|
| `scripts/periodic-reporting/client/*.test.mjs` | 266 tests, 266 pass, all pass after the integration guard correction (§4 E1) |
| `scripts/mis-g7-reporting/*.test.mjs scripts/mis-c1/*.test.mjs` | 657 tests, 648 pass, 2 skipped, **7 fail** — identical set on the unmodified head (E2): 5 WebKit tests (no WebKit browser in this container), Debtor KYC cache-version test #59, `protected files …` #232, `byte-identical …` #267 |
| `scripts/fill-planner/{core,browser,electron}.test.mjs` | 79 tests, 78 pass, 1 skipped (Electron launch, pre-existing skip) |
| `scripts/wp10-g2-safeguards/*.test.mjs` + `pec-protected-path-guard` | 240 tests, 237 pass, **3 fail** — S4/S5/S6 registry guards (E3) |
| `browser-products`, `browser-readiness`, `browser-preview` | 81/81 pass |
| `product-sku-lifecycle-smoke.mjs` | new origin assertions pass; 2 baseline failures reproduced unchanged (`hub-cache-v332` generation, route URLs) |
| `production-route-rpc-contract-smoke.mjs` | 2 baseline failures reproduced unchanged |
New coverage: `ei-final-closure-traded-products.test.mjs` (21 tests: origin model, parity of the traded line on screen/infographic/PDF for the three report kinds, IND and readiness wording, no extra RPC, Stock Checker origin/payload/dash/CSV/modal/rapid switching/320-390-768-1280px with 44 px target, static Fill Planner / Manage Products / EI contracts); 4 new tests in `executive-intelligence-r8-stock.test.mjs` (traded wording, unknown origin under a refused `products` read, reconciliation split and cross-check, one-table-read guard); Fill Planner traded picker exclusion and stale-selection rejection.
Visual checks (synthetic): Stock Checker at 320/1280 px, EI reconciliation at 390/1280 px and register at 390 px — no overlap after the label/sub-line fix, no horizontal overflow.

## 3. Not established here (do not read as complete)
- Signed-in preview/production verification with real authorised sessions (Product Master flag, Stock Checker All/Traded/Manufactured, exports, Fill Planner picker, PEQ rows, EI valuation, Daily/Weekly/Monthly screen+PDF/PNG, November statement, exporter email/IST): **pending** — requires the preview deploy after approval and the owner's/authorised sessions.
- Performance matrix (24+8; target <20 s, hard limit 30 s; O5/O6/O8; 19.4 s preview / 18.7 s production monthly): **not re-measured, not claimed complete**.
- Scheduled executive summary refresh: **time-gated** — next natural runs 23 Dec 04:30 IST then 08:30 IST; expected FG [amount withheld]; read back and record before live acceptance or merge. No heavy refresh forced; no client arithmetic masks the cache.
- Hosted exact-head CI: not yet run on the client commit.

## 4. Exceptions needing an owner decision (included in the approval request)
- **E1** `scripts/periodic-reporting/client/integration.test.mjs` asserts `git diff origin/main -- supabase/migrations` is empty; this PR legitimately adds two migrations, so it fails on any head of this branch once the periodic-client workflow runs. Proposed minimal, separately-approved change: restrict the assertion to files that already exist on `origin/main` (`--diff-filter=MD`). Not edited.
- **E2/E3** the protected-file registries must list the exact approved blobs (§5) and the two already-deployed migrations before #232, #267 and S4–S6 can pass; S6 additionally compares the branch name against a historical branch and needs the same registration treatment. Not edited until approval.
- **E4** `scripts/periodic-reporting/client/final-client-browser.test.mjs` (not on the allowed list) needed a one-line expectation update (IND wording). Edited locally; revert on request.

## 5. Exact-blob manifest — branch `claude/fervent-curie-9js68j`, 34 client/test paths + 2 migrations
(Corrects the earlier count: 33 paths, not 32; `sasv-stock-checker.css` is included below. `main` re-synchronised: still `dc5319d5…`, 0 commits behind.)

| Path | Old blob (`d4284d65`) | New blob |
|---|---|---|
| `public/shared/css/sasv-stock-checker.css` | `3a5493c5c92a00bbe7f3b2bf219583b8b607db1d` | `5a91f40446e2a4deefdc9d6c0943e547891b4c3e` |
| `public/shared/executive-mis-dashboard.html` | `c26cca916b02a512ca60de918a53eaf09da70aa9` | `54f45b5125005643605fefeaa90e94ac66449de7` |
| `public/shared/js/executive-intelligence-model.js` | `546b33a33025f6c9175527316268010962d215ca` | `9be135c3c2811821edac8713f2b6645b1c686f16` |
| `public/shared/js/executive-mis-dashboard.js` | `3b81bf44b9b646be09e027172fba407f445f5035` | `04bdc43567ac72d6d9d0ff19c4edd4898d2f0834` |
| `public/shared/js/fill-planner.js` | `5b2034626b293f5193a4580dd3c795d830742f9c` | `a453c8ce46be1b36f6fc094d1c5913a41d9e3f93` |
| `public/shared/js/periodic-reporting-annex.js` | `6c3bd728b5aef03b160c7a92cc08642d4138a867` | `1345938567ec1a1487c46ff180ecf795798962b4` |
| `public/shared/js/periodic-reporting-api.js` | `5092296915f3a07453d06a8286ec2c39e98a5ada` | `2604cc3c4e0b6f35bbefde77764263dd34f196b5` |
| `public/shared/js/periodic-reporting-brief.js` | `25279d43281cb580377f127363280842cc8e54ed` | `23bc1dab96d1a67d2fdfe84c68268cc591bf0dcb` |
| `public/shared/js/periodic-reporting-detail.js` | `08e80e2ba70d0f1fe2c27f2d4d1e6e9a9e675ef0` | `9c769c4c29fee65060b8af999c7b21f79f478ffa` |
| `public/shared/js/periodic-reporting-evidence.js` | `9058c886c92025797dfdbcb4b5eea8a2b91613ac` | `2dfd1d021f65988c4c74c6cb1f721ad5cdfe5609` |
| `public/shared/js/periodic-reporting-export.js` | `989b83c29873663673936fb5cafdf8fb607364fa` | `dccb51c9b0e568c63b2636b30e3a1398c55aceac` |
| `public/shared/js/periodic-reporting-model.js` | `1ddbea2cd3b10b3cec1ccd60f28a1f984a9197ff` | `8b186b861e845e31f2f34348077e6e2327622d13` |
| `public/shared/js/periodic-reporting-report.js` | `f6af8825ab2cb10bf341f5c04dce3982b45f1c84` | `f0a747501dbe459d74c9fbd097b4622256fef5f6` |
| `public/shared/js/periodic-reporting-statement.js` | `24616fc5f4491719bbb524f02ccdb3737d4a0f83` | `44c390721b5f059b375146dae394a6ab9457488c` |
| `public/shared/js/periodic-reporting-story.js` | `96655cf5f9bad52af77ca46f1b7341dc00ca3de5` | `369c99011ae95705ee80b74f8b1f5401a92dd576` |
| `public/shared/js/periodic-reporting-view.js` | `c6ecb65e3907aae8fe5b3655f54f472edb85df2e` | `3782a65e488ab4afb3dfce1f59efbd9576e5f2de` |
| `public/shared/js/periodic-reporting.js` | `cab916054ee1c944ebb8a98272314e3403a82ef2` | `1cad2185011dd0d14cd08f0af5d60ba4142e8fcc` |
| `public/shared/js/production-execution-queue.js` | `0226f76a7917473ae8e3657abfaa628caf48e6a6` | `1651230fc7c1708b173deeb3bc3256abd0cc0097` |
| `public/shared/js/products.js` | `76ee3bf6e1b3c756e4f3ca11e5a77dea315e3da8` | `afd3a7fab7ccd8468d4d999f7f13f07d4cfa6f4c` |
| `public/shared/js/stock-checker.js` | `13201d6b5c3891a2e413eef7b7c80ecd457c0dfe` | `4e5f741aa31d69b74a79a47c315b3a68aa54f945` |
| `public/shared/manage-products.html` | `4b3dd921e69fa702d6542d61ffc6b21440c12fc7` | `67d3a6a4415ad8a10c1a381e091601849022a951` |
| `public/shared/stock-checker.html` | `b8ef901a74adb357b3b2f8ebb5e6bbc816876aa7` | `377548e7f5b29d86e5a259d3d65f06ee1304f515` |
| `scripts/fill-planner/browser.test.mjs` | `cea57ccde57774c8724d3b7cc758277b40c91af7` | `f6d5a8834671f053710ce345bf62932e6a161fff` |
| `scripts/fill-planner/harness.mjs` | `ff907ffc94837014d39c32affe5fdf9297542118` | `5458a5a44fd8b3d35160d9028e033dbe823f5a71` |
| `scripts/mis-c1/ei-stock-fixture.mjs` | `396eba3b79a6edbf4ac9001ec8eb7f89210a5872` | `e42485e24366e2dcbd7ea5a0751b63bbaceccafb` |
| `scripts/mis-g7-reporting/executive-intelligence-r8-stock.test.mjs` | `07ba7ef0ff824a5dd39f4a74a2417c6cf5dcd2bc` | `65bb2a979a867f1df9041aad8f2d2fdac54541d0` |
| `scripts/periodic-reporting/client/ei-final-closure-traded-products.test.mjs` | `(new file)` | `60c7455191b40a4748eac00b715b74c403ec0f25` |
| `scripts/periodic-reporting/client/final-client-browser.test.mjs` | `cff777ddbcf6d5e5bd29f302604367660e2544a3` | `24cb32fc73d694d84dfed20378b4aa75724c438e` |
| `scripts/periodic-reporting/client/final-management.test.mjs` | `b32bbd76db8d5bbfce9d56cee7406efea489564e` | `2376d11b2684477e8f1d6af3fa34e24481a76ef8` |
| `scripts/periodic-reporting/client/harness.mjs` | `9b7c99c5bef11bbcad3fd0fe9bd486ab2878012f` | `8fa0b54486917085cc4ab26138318ed1bdc6eb07` |
| `scripts/periodic-reporting/client/integration.test.mjs` | `e7941d09b68dcd4e651d5f545bf04ce2a906c8e1` | `ce78f14a0c4b1ae9675d35484285e8a5dd668314` |
| `scripts/periodic-reporting/client/management-reconciliation.test.mjs` | `2bb82f6223fa45f760846e32687a5f5120c59061` | `56a5354926b03f35fa41744de49498db02fed9a7` |
| `scripts/periodic-reporting/client/peq-pwa.test.mjs` | `810013eee1ff700a96ac1001975c44bb7e24e558` | `fbff39f743f67240b024b57c5ba8629e6103f789` |
| `scripts/product-sku-lifecycle-smoke.mjs` | `bed3210b735b1efb2e081e1ce7322e76e35c80c7` | `bef4bf9dddde2f2da5cf6f0b2e743e7507e916ad` |

Deployed migrations to be registered as branch-pinned additions (unchanged blobs): `supabase/migrations/20261222110046_ei_final_closure_traded_products_641.sql` `f4e19a393d4e90ecf49975dad7bc8e98ccb83eef`; `supabase/migrations/20261222153000_ei_final_closure_stock_origin_split_641.sql` `a5abd467d655a09e839a7c27b476b920fbf46b97`.
The integration guard now permits exactly these two additions by path and blob; any other addition, modification, deletion or rename of a migration, and any service-worker or module-registry change, fails (negative regression tests plus a live stray-file run recorded in this receipt). The applied CRLF migration is untouched.
Registration: exact blobs only, no wildcard or branch-wide bypass, no obsolete pins reinstated, other branches' pins preserved, no guard-logic change.

## 6. Remaining operational obligations (open — none labelled closed)
Time-gated: scheduled summary refresh read-back; December month-end and 1 Jan 2027 capture/costing validation; Job 85 retention trend. Operational: Consumables ETL validator patch (7 tests, external agent machine, real Tally payload fix, no fabricated backfill); IND consumption after Mar 2026 / UOM / lead time; territory reconciliation [amount withheld] vs [amount withheld]; performance A/B and O5/O6/O8; historical aliases (verified physical SKU only). Approval-gated: MRP, selling-price and GST approvals before activating the [withheld] traded SKUs. Tracked separately: `user_staff_map` security finding. Release sequence (merge authorisation, ledger reconcile without reapply, production PWA verify, Electron patch release, developer-PC sync, closure) starts only after ChatGPT review and owner acceptance.

## 7. Registration, push and hosted CI (head `cbf821feb18b439d98bb0804aed15cfdca971638`)
- Pins registered in `scripts/wp10-g2-safeguards/ei-approved-delta.mjs` as `EI_FINAL_CLOSURE_BLOBS` (34 client/test blobs) and `EI_FINAL_CLOSURE_SERVER_BLOBS` (the two deployed migrations), active on `claude/fervent-curie-9js68j` only and wired into the existing `eiClientApproved` / `eiServerApproved` chains. Other branches' pins untouched. Pushed.
- Hosted checks on that head: **green** — client (266 tests), contrast, hosted-provenance, isolated (16), isolated (17), Netlify header and redirect rules. **Red** — wp10-offline, reporting, integrated-pec (below). Pages-changed is neutral.
- The three red checks are all one cause: guard test files that compare against `origin/main` do not yet recognise the registry. They fail only on the exact paths pinned above, not on any behaviour:
  - wp10-offline: `source.test.mjs` S5 (`manage-products.html` must be byte-identical to main).
  - reporting: `debtor-kyc-overview.test.mjs` #59 ("no server … change" diff includes the two migrations).
  - integrated-pec: `pec-protected-path-guard` "no unauthorized new SQL/SW paths" (the two migrations).
  - Local equivalents that would also fail after the next sync: `executive-intelligence-r5.test.mjs` #267 and `executive-intelligence-live.test.mjs` "protected files" (which also lists the earlier-reviewed `.github/workflows/periodic-reporting.yml`).
  Wiring them means editing guard test files (and `scripts/lib/pec-protected-path-guard.mjs`), which were outside the approved manifest and the "no guard-logic change" instruction. The auto-mode classifier blocked that edit; it was not worked around. **Owner decision needed** (see final message).
- Preview `deploy-preview-675--sasv-utilities-hub.netlify.app` serves cache token `20261222-pr28` (periodic-reporting.js ×9, executive-mis-dashboard.html ×2, production-execution-queue.js ×1) and contains the Stock Checker origin selector and the Manage Products origin field. Host allowed in this session's network for this check.
- Signed-in acceptance (Product Master, Stock Checker, Fill Planner, PEQ, EI, reports, statement, export email/IST), mobile checks on the live preview and performance observations: **not performed** — no authenticated session is available to this agent; synthetic-fixture evidence in §2 only.
- Scheduled summary refresh: **not yet occurred** (next 23 Dec 04:30 IST); read-back pending, no refresh forced.

## 8. Owner-authorised guard integration and final hosted CI (head `f10f1195be66619d2d163bd0c77f92ad4be6ae13`)
The owner authorised minimal recognition of the existing branch-scoped exact-blob registry in five guard files. No safeguard was relaxed: a path is recognised only on branch `claude/fervent-curie-9js68j`, with the exact path and exact blob (migrations additionally require git status `A`). Other branches' pins are untouched; applied migrations, the CRLF discrepancy (`20261220060311_ei_periodic_final_operational_641.sql`), `public/sw.js` and `module-registry.js` are untouched.

| Guard file | Old blob (`2b98b41`) | New blob (`f10f119`) |
|---|---|---|
| `scripts/wp10-g2-safeguards/source.test.mjs` (S5 allowance for `manage-products.html`; negative regression tests appended) | `e31e0b39717850d1d27bb444fa0964fd7276bd0e` | `aea38ac3a5100008cc04d8053aa7cbf8acccef40` |
| `scripts/mis-g7-reporting/debtor-kyc-overview.test.mjs` (excludes only exact approved migration additions from the "no server change" diff) | `baeb9be9a3ce4689715b98491caa4c5b60dde626` | `74124dbb828caebd3dd9fc156c2a20e5bfa0be32` |
| `scripts/lib/pec-protected-path-guard.mjs` (two migrations pinned by path + head branch + LF-SHA256) | `d42d5075f7da3a3b1b50e80dead89d2a2c8329bc` | `d66abd50cb09c83fcf62472357767e5c3cd4a5ab` |
| `scripts/mis-g7-reporting/executive-intelligence-r5.test.mjs` (pin spread) | `345a0c30e7bbf860e4edb5109d1b03fe0a8c2f2d` | `16f327c7ff676aa51ea631c0cf01c16cf4b41183` |
| `scripts/mis-g7-reporting/executive-intelligence-live.test.mjs` (pin spread + exact migration-addition allowance) | `e71437fcab7e080d6a2415d7df20db947a5d5139` | `95ba9a2e6d373ebc896408402e5590e14eafa46a` |
| `scripts/wp10-g2-safeguards/ei-approved-delta.mjs` (the registry itself; adds workflow pin and `eiFinalClosureMigrationApproved`) | `67ad463bfaa43549b57e4a8b2428350e0fc869f1` | `d88a729b8a3ce5ddc2370e9f768ca0af217b2bb6` |

**Workflow blob.** `.github/workflows/periodic-reporting.yml` = `1cfec6aaf677709809216c7e277a2e6ed6b3aa12`. Verified against `origin/main` (`82e7afd`): the diff is exactly two added path triggers (the two deployed migrations) and two added candidate steps running `ei-final-closure-641-run.sh` and `ei-final-closure-641-origin-run.sh` (both exist), from the reviewed server commits `4e12435` and `6d58530`; no permission change. It is pinned in `EI_FINAL_CLOSURE_CI_BLOBS`.

**Negative regression** (in `source.test.mjs`, 5 tests, passing): wrong committed blob, dirty working copy, unapproved path, wrong branch, `sw.js` and `module-registry.js` never pinned, migration modification, deletion, the applied CRLF migration, an unapproved migration path, other branches receiving no pins (`[]`), pin count exactly 34 + 2 + 1, and the PEC guard rejecting wrong branch, edited content, unapproved SQL, `sw.js` and a no-context call. Earlier live stray-file run (§ integration guard) also failed as required.

**Hosted checks on `f10f119` - all green:** client, contrast, explorer-chromium, hosted-provenance, integrated-pec, isolated, isolated (16), isolated (17), reporting, wp10-offline, Netlify header and redirect rules; Pages-changed neutral. Local guard run: 333/334; the one residual local failure (`executive-intelligence-live` "protected files") lists the 22 candidate-harness files under `scripts/periodic-reporting/ei-final-closure-641-*` that were added in the reviewed server phase; it is not run by the hosted workflows (hosted `reporting` passes) and was not edited.

Honest scope: this receipt update is docs-only, so path-filtered workflows do not re-run on it; the green results above are for the last code head `f10f119`.

## 9. Owner acceptance checklist
See `EI_FINAL_CLOSURE_OWNER_ACCEPTANCE_CHECKLIST_20261222.md`.
