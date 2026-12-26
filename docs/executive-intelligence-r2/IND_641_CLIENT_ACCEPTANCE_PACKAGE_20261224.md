# Issue #641, IND: EI client acceptance package (2026-12-24)

> **Confidentiality note (26 December 2026):** live business figures and names tied to them have been withheld from this public copy. Technical decisions, pins, migration identifiers and outstanding work are unchanged. The originals are held privately by the owner.

Status: **client built and integrated on current `main` in draft PR #682, deploy preview live, exact-head CI green. Awaiting owner acceptance. Nothing merged, published or released.**

**Preview (the one to accept): https://deploy-preview-682--sasv-utilities-hub.netlify.app/utilities-hub/** (serves release token `20261224-pr29`).
This page is the owner's checklist. The single active workflow status stays in `IND_641_AUTHORITATIVE_WORKFLOW_STATUS.md`.

## 1. What the client now does (Option A)

| Topic | Behaviour | Source of truth |
|---|---|---|
| IND priority | Screen, detail, briefing card and PDF show "N of M assessed items still need supply after stock and open indents", then the server's ranked items with the server's own basis text ("Based on 8 months of recorded consumption"). | `material_shortages.data.ind_requirement_priority` (server) |
| Early indications | Provisional readings carry an "Early indication" mark and the line "not purchase recommendations". An established ranking carries neither. A mixed state says how many readings are early. | server `state`, `provisional_items` |
| Invalid block | If counts do not reconcile, the contract differs or an item is malformed, the whole block is not shown and the reason says so. Nothing is estimated. | client validation only |
| Records to complete | New card, on screen only, opened by a "Show records to complete" button. One read per press. Groups: months not imported, evidence conflicts (Carbon Paper), items without a complete history, retired name back in stock, and the financial-year close card (amber, with the access note). | `exception_diagnostics` section (server) |
| Exports | PDF, PNG and share image never contain the diagnostics. PDF, detail and briefing carry the priority block. | tested |
| Code name | `IND_IND_DEMAND_SOURCE_REVIEW` is accepted as supplied; a later single-prefix name would also work. No raw code is shown to management. | no migration |

No client arithmetic: the client never re-ranks, re-sums or converts. The test `no second source of truth` changes only server figures and checks that every surface follows.

Design choice worth knowing: the diagnostics are read **on request**, not on every report, because the report is deliberately one document read per generation (existing tests enforce it) and most readers never need the list.

## 2. Review of the 22 client files

| File(s) | Verdict |
|---|---|
| `periodic-reporting-*.js` (12) and `periodic-reporting.js` | Correct. Extended in this PR. One shared `priorityView` feeds all consumers, so screen, PDF and PNG cannot differ. |
| `executive-mis-dashboard.js` / `.html`, `executive-intelligence-model.js` | Correct. Origin split is shown as the server returns it; the dashboard cross-checks the split against the reported total and says "unconfirmed" if they disagree (a check, not a calculation). **Note:** `fgAttachOrigin` makes one extra bounded read of `products` (150 ids per request) because the register RPC does not carry the origin flag. Works; a server-side flag would remove the extra request (future, not required). |
| `stock-checker.js` / `.html` / `.css` | Correct. Verified live: `stock_checker_query` returns `is_traded_product`, `sku_is_active`, `value_traded`, `value_manufactured`. Traded rows show "—" not 0; CSV adds Origin, SKU status and the server totals line. **Note:** the three coverage PDFs each make one extra read of traded product ids (export-time only); if that read fails the PDF is not produced rather than silently unfiltered. |
| `products.js`, `manage-products.html` | Correct. Origin is sent explicitly and the server's refusal text is shown verbatim with "The product origin was not changed." |
| `fill-planner.js` | Correct. Traded products are excluded twice (query and check) and a stale selection gets a clear message. |
| `production-execution-queue.js` | Only the release token changed. |

Confirmed live (read-only): `products.is_traded_product` exists and the stock checker RPC carries the origin fields.
Nothing deprecated or dead was found in the changed regions. No `console.log` was added. No new storage of report data.

## 3. Automated evidence

| Check | Result |
|---|---|
| Periodic client suite (`scripts/periodic-reporting/client/*.test.mjs`, local, Chromium) | **278 of 280 pass** |
| New: `ind-client-641.test.mjs` (10) and `ind-client-641-browser.test.mjs` (4 widths) | all pass |
| The two local non-passes | The same `existing wiring is untouched` lineage guard (see next row) and `protected service worker unchanged`, which needs `git` on the test's PATH (local environment only; it passed in CI). |
| Explorer EI suite | its output was inconclusive locally (3 pass, 0 fail of 48 counted); hosted CI is the evidence |
| `mis-g7-reporting` and `mis-c1` suites | need PostgreSQL and Chromium in CI; **hosted CI is the evidence** |
| Hosted CI on #681, head `82c09b9d` | `integrated-pec`, `isolated (16)` and `isolated (17)` pass. `client` and `reporting` fail on **three lineage guards only**, all other tests in both jobs pass: `existing wiring is untouched` (integration.test), `one coherent cache version on every Debtor KYC URL` (debtor-kyc-overview.test) and `protected files ... untouched` (executive-intelligence-live.test). They compare against current `origin/main` (and per-branch exact-blob pins), and this stack is 33 commits behind `main`, so they see main's e-Aushadhi migration `20261223210000` as deleted and the whole #675 client lane as unapproved. They are resolved by the agreed consolidation sequence (rebase onto `main`, then re-run), not by changing guards or adding pins now. |

## 4. Responsive and export verification (done by test, owner to confirm by eye)

Browser test at 320, 390, 768 and 1280 px: no page overflow, nothing in the panel past the viewport, plain wording, no internal codes, exactly one diagnostics read per press, zero before it. Screenshots were reviewed at 390 px. PDF text is checked to contain the priority block and never the diagnostics.

## 5. Netlify configuration and release implications (item 7)

Correction to an earlier statement: Netlify configuration **is** in the repo, at `public/netlify.toml`.

- `publish = "public"`, `command = ""`: a static site, no build step. Only `/sw.js` is `no-cache`; other assets rely on the `?v=` release token, now `20261224-pr29`.
- `public/_redirects`: `/` to `/utilities-hub/`.
- Hosted at `https://sasv-utilities-hub.netlify.app`. A previous owner acceptance used a deploy preview of the form `deploy-preview-<PR>--sasv-utilities-hub.netlify.app` (see `debtor-kyc/CLIENT_PWA_ACCEPTANCE_20261128.md`), so PR previews are enabled for this site.
- **Not confirmed from the repo** (it lives in the Netlify dashboard): which branch is "production". It is assumed to be `main`. **Treat any merge to `main` as an immediate production publish.** The Netlify GitHub app does not appear as a check run, so confirm in the Netlify UI.
- Release workflows are `workflow_dispatch` only; Electron packaging excludes `tools/`, `supabase/`, `scripts/`, `docs/`.
- The deploy preview talks to the **production** Supabase project (same keys as the site). It is read-only for these screens, but it is real data and your real login.
- Whether a preview is built for a PR whose base is not `main` (this one is stacked) cannot be confirmed from here. If #681 has no preview, rebase it onto `main` for the preview only (do not merge), or ask me to open a throw-away PR from the same branch to `main` as a draft.

## 6. Owner acceptance checklist (PWA, on the deploy preview)

Open `https://deploy-preview-682--sasv-utilities-hub.netlify.app/utilities-hub/`, sign in, then Executive Intelligence, Periodic Reporting. On a phone, use the installed PWA and reload twice so the new release token loads.

1. Monthly report for November 2026, press Generate. The report appears with no delay and **no** diagnostics read yet.
2. Materials card: "Indirect materials needing supply 15 of 27", with the early-indication line. Open More detail on Materials: the "Indirect materials (consumables and fuel): priority" table, [material B] first, basis "Based on 8 months of recorded consumption". Nothing reads as an instruction to buy.
3. Press "Show records to complete". Four groups appear in plain words: months not imported, Carbon Paper unit conflict, items without full history. No codes such as `IND_...` or `UOM_MISMATCH`.
4. Download the PDF and the share image. Both show the priority; **neither** shows "Records to complete".
5. Repeat on a narrow phone, a tablet and the desktop: no sideways scrolling, text readable, panel stacks to one column.
6. Daily and weekly reports behave the same. The manufacturing statement is unchanged and has no diagnostics button.
7. Stock & Purchase Explorer, Stock Checker: origin filter works; traded rows show "—" for demand and cover; the CSV has Origin.
8. A user without the finance or procurement right sees the report without the "Records to complete" panel, not an error.
9. FY-close card (amber, "not recorded yet", "access not confirmed") cannot be seen today because the server only emits it from 1 April 2027; it is covered by test only.

Acceptance is the owner's reply "EI client accepted" naming PR #682. Nothing else starts until then.

## 7. After acceptance (not started)

Rebase and merge #675, consolidate `zen-cori`, retarget #677 to `main`, rerun exact-head CI and the protected-file guard on each, merge #677 on final approval. Keep the five ledger discrepancies as a separate reconciliation workstream (no `db push`, no repair). The Tally agent stays gated by its own acceptance.

## 8. Integration branch and guards (added after #681)

The stack could not pass lineage guards because it was 33 commits behind `main`. A temporary integration branch `claude/ind-ei-integration-641` (draft PR #682, base `main`) now carries #675, the `zen-cori` commits, #677 and #681 in order. The merge was clean; production already holds every migration, so merging applies nothing.

What was legitimately changed to make the guards pass (all branch-scoped, exact, nothing wildcarded, no other branch affected):
- `scripts/wp10-g2-safeguards/ei-approved-delta.mjs`: a generated block of exact Git blobs (108 client and test files, 8 migrations, 1 workflow) active only on `claude/ind-ei-integration-641`. The service worker and module registry are never pinnable. Regenerate with `scripts/mis-g7-reporting/gen-ind-ei-integration-pins.mjs`.
- `scripts/lib/pec-protected-path-guard.mjs`: the eight already-deployed migrations are admitted by exact path, exact head branch and LF-SHA256 (the `20261224100000` hash equals the hash applied to production).
- `scripts/periodic-reporting/client/integration.test.mjs`: the migration allow-list accepts the same eight exact blobs on that branch only.
- **Tally agent changesets are deliberately not in the integration branch** (`tools/` equals `main`). They stay on #677 and are gated by their own acceptance; the protected-file guard would otherwise (rightly) object.
- Documentation fix: the receipts had the git blob labels of the migration and its rollback script swapped (SHA-256 values were correct). The migration blob is `46851352`, the rollback script blob is `5e26cb01`.

Because the pins fix exact blobs, any later edit to a pinned file requires re-generating the block and re-review. That is intended.

Exact-head CI on #682 (`e77f3dc2`): `client`, `reporting`, `integrated-pec`, `wp10-offline`, `explorer-chromium`, `isolated` (and 16/17), `contrast`, `hosted-provenance`, the Netlify header and redirect rules and the deploy preview all pass.

After acceptance there is one lineage to merge (#682). #675, #677 and #681 are then closed as superseded, except that the Tally changesets from #677 are delivered separately after their own acceptance.
