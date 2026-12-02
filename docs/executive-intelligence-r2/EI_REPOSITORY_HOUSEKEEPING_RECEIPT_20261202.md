# EI R8 repository housekeeping receipt — 2 December 2026 IST

## Targeted closure after independent review

[PR #565](https://github.com/Brahmadathanu/sasv-workspace-dev/pull/565) was independently approved and squash-merged at `501ec51aea074a793084dabf63df88aa2cdbdf1f`. The six merged receipt files matched the reviewed PR head byte for byte. GitHub no longer advertises `refs/heads/codex/ei-r8-housekeeping-20261202`. The original local worktrees were preserved.

- **Deleted** `refs/heads/docs/mis-final-refinement-20261125` at `e714b7014cb10ad34dcba4f6185041752f47e647`. First, [the handover update](https://github.com/Brahmadathanu/sasv-workspace-dev/commit/b5a40a53f79411deb775110bf233a05a14ab8d00) landed on main and replaced both branch-name dependencies with commit-pinned links. The remaining branch-name mentions on main are receipt and inventory records. A fresh bare fetch independently verified all four archive refs and all 106 manifest entries. It also retrieved the three exact documents linked by the handovers. The unchanged branch tip had no open PR using it as head or base, no open issue references, no Cloud checkout or upstream tracking branch, and no recorded GitHub Actions run or deployment. The active Claude plan contains no dependency on the ref. The exact-ref deletion used an expected-SHA lease, and GitHub readback confirmed the ref is absent.
- **Retained** `refs/heads/server/ei-r8-finance-ageing` at `19c88f259f232176ba6c226fde8030e3e5f5ce8c`. It had 0 unique commits and was 334 behind at the handover commit. No open PR, GitHub workflow run, deployment or Cloud worktree used it. The owner-side Windows worktree and any external automation configured there remain unavailable for verification from Cloud. The historical Sales freshness receipt records its provenance.
- **Retained outside active R8 Sales client refinement** [draft #485](https://github.com/Brahmadathanu/sasv-workspace-dev/pull/485) and `docs/executive-mis-workflow-20261119` at `ae647c867b8f343a83510ce46ef3d4fac8d74e4f`, and [draft #517](https://github.com/Brahmadathanu/sasv-workspace-dev/pull/517) and `feat/mis-g7-etl-provenance-offline-20261123` at `c26ad5f1cdc400ab1a694a33c86579c3f32927f8`. Both PRs were rechecked as open. #521 still depends on the historical G7 evidence, and #517 retains the unfinished independent ETL provenance work. The archive remains available for both.
- **Preserved active planning** on `claude/zen-lovelace-e6fog6` at `4b36ceaa06c39731a241ac397ebb06476b41c3fc`. The verified head contains the primary EI lens sidebar revision and legacy Products information preservation. For the clean Claude baseline, fetch current `origin/main` and use the commit containing this closure entry or its verified successor. Reconcile the existing plan with that base, honoring the current Products and navigation planning gates. The closure changes are documentation only.

### Remaining Finance ageing gate on Windows

Run from the owner repository in PowerShell. Inspect every listed worktree and local upstream, including the existing Claude preview. Check any owner-configured preview or automation that could consume the ref. Proceed with the last two commands only after those checks show no active consumer.

```powershell
$ref = 'refs/heads/server/ei-r8-finance-ageing'
$expected = '19c88f259f232176ba6c226fde8030e3e5f5ce8c'
git fetch --no-tags origin main
if ($LASTEXITCODE -ne 0) { throw 'Fetch failed' }
git worktree list --porcelain
git branch -vv
$actual = git ls-remote --exit-code origin $ref
if ($LASTEXITCODE -ne 0 -or ($actual -split '\s+')[0] -ne $expected) { throw 'Branch missing or tip changed' }
git merge-base --is-ancestor $expected origin/main
if ($LASTEXITCODE -ne 0) { throw 'Tip is not reachable on main' }
git push "--force-with-lease=${ref}:${expected}" origin ":${ref}"
git ls-remote --exit-code origin $ref
```

Exit code 2 on the final read means the remote ref is absent. The lease makes the deletion conditional on the exact expected tip.

## Original audit baseline and review gate

Repository `Brahmadathanu/sasv-workspace-dev`. Assignment start `7937fd505be06708674509fa4689788beb52a437`. Initial remote snapshot `001dfd91f6c94bde9f0856ec865374b33d1170e5`. Fetched audit base `377375d0f0464d67c6099c6476ff01fbd2333832`. Final observed `origin/main` **`fa3b82cb8174b488205d506fbe50dc4d0a91e9d3`**. Five commits from the assignment start to the audit base added the housekeeping and Products planning assignments and three out-of-scope retention documentation changes. Three arrived between the initial remote snapshot and the explicit main fetch. The sixth, after the audit, adds only the owner-approved Products navigation scope clarification. That single added document leaves the audited PR and archive paths unchanged. [Draft PR #565](https://github.com/Brahmadathanu/sasv-workspace-dev/pull/565) uses `codex/ei-r8-housekeeping-20261202` from the audit base. The historical comparison tables use that base; the remote disposition table also records final drift.

**At the original review gate.** Four historical archive tags published. Zero PRs closed and zero branches deleted in this package. The two open EI drafts have outstanding dependencies or engineering work. The two other legacy branches have specific deletion gates below. All already merged PRs in the inventory already lacked their remote head branches. The receipt is for independent ChatGPT review before merge.

Controlling sources were the [housekeeping assignment](EI_CODEX_HOUSEKEEPING_ASSIGNMENT_20261202.md), [Sales handover](SALES_CLIENT_REFINEMENT_HANDOVER_20261202.md), [programme status](PROGRAMME_STATUS_20261129.md), [R8 live refinement log](R8_LIVE_REFINEMENT.md), [Claude packaging and credit governance](CLAUDE_PACKAGING_AND_CREDIT_GOVERNANCE.md), [final Sales acceptance](SALES_AUTHENTICATED_ACCEPTANCE_FINAL_20261202.md), [month-state acceptance](SALES_AUTHENTICATED_ACCEPTANCE_MONTH_STATE_20261202.md), [Products planning assignment](SALES_PRODUCTS_CLAUDE_PLANNING_ASSIGNMENT_20261202.md), and [repository readme](../../readme.md). The older G7 documentation is interpreted against the current [owner decisions](../executive-mis-g7-server/MIS_REPORTING_OWNER_DECISIONS_LIVE_RECEIPT_20261125.md), [reporting-only package](../executive-mis-g7-server/MIS_REPORTING_ONLY_CLOSURE_PACKAGE_20261124.md), and [deployment map](../executive-mis-g7-server/MIGRATION_DEPLOYMENT_MAP.md).

## Remote audit

The starting snapshot covered 224 published branch heads, 160 tags, and 500 PR records and advertised PR heads. A final ref comparison detected and screened the concurrently published Claude Products planning branch. The screen used head and base metadata, head/base changed paths, branch-only commit paths and subjects, and main-side integration paths. Broad programme mentions in unrelated filings were treated as cross-references. Release tags were retained. The generic Claude heads in the inventory include `charming-franklin-aayrjy`, `intelligent-euler-9hsk7l`, `kind-tesla-e7my36`, `upbeat-lovelace-tdc1jm`, `gifted-dijkstra-4y7tne`, `elegant-mccarthy-uunr4q`, and `ecstatic-johnson-aw3t8r`. The branch with two EI PRs, `claude/kind-tesla-e7my36`, was checked separately at each recorded PR head. The history and path screen also surfaced `docs/mis-final-refinement-20261125`, which has no PR.

- [PR inventory](housekeeping-20261202/pr-inventory.tsv) records 29 relevant PRs plus the non-PR historical docs branch. It includes full SHAs, URLs, draft/merge state, head divergence, branch presence and integration evidence.
- [Changed-path comparison](housekeeping-20261202/pr-paths.tsv) records source and comparison-base Git modes and blobs, both sides of the integration, current-main blobs and latest main-side path-history commits. A blank blob means the path is absent at that revision. A dash in the last column means no main-side path commit exists.
- [Remote disposition](housekeeping-20261202/remote-disposition.tsv) records the relevant starting refs and reasons for retention. An advertised archive tag and its peeled commit appear in the [published archive ref record](housekeeping-20261202/published-archive-refs.tsv).

All nine named merges (#548, #552, #555, #556, #557, #561, #562, #563, #564) resolve to integrations reachable from main. For squash PRs #537, #546, #547, #557, #558, #561 and #564, the stable patch ID matches the integration delta, and a three-way reconstruction using the PR comparison base and integration's first parent reproduces the **entire** integration tree. The same tree check matched every audited ordinary merge. #540 and #541 are separately recorded against their shared integrated tree. For #522, GitHub's merged commit is the actual head and is an ancestor of main. Its last commit changes one path, so the parent-to-tip patch covers only that commit. The 45-path PR delta is recorded from its comparison base, and the later reporting-only and AUDIT receipts govern operational status.

#558 integrated at `f42fa576cf18c32a7bb56c4d754e5e676b0df089`. Seven of its eight integrated paths match main exactly. The one changed path is the subsequent WP10 safeguard pin file, with its main path-history SHA in the appendix. #559 and #560 are separately verified merges, despite draft language in the historical records. #564 has 48 of 50 integrated paths byte-identical at the same paths on main. Its two changed paths are the programme status and earlier Sales server handover. Their later main updates document acceptance and point to the current client handover. Sales server functional/performance acceptance and the Summary design are accepted. The final owner-run receipt records 21 shapes, 63 requests and zero RPC errors or reported Territory residuals. The owner confirmed the live PWA worked, and the handover records the limits of that confirmation.

## Archive index and evidence

These annotated tags pin source history. Treat the archive as historical evidence. SQL in the #485 archive includes read-only probes, synthetic fixtures, review-only candidate definitions and rollback baselines. Use the current deployment map for installed migration identities. The archive is retrieved by tag outside the feature's deployment paths. No historical SQL, tests, app files, or old workflows were added to the receipt branch. Record the tag object and full commit to detect any future tag movement. Server-enforced tag immutability was not verified.

| Archive | Tag object | Peeled commit | Verified paths |
| --- | --- | --- | ---: |
| [#485 source](https://github.com/Brahmadathanu/sasv-workspace-dev/tree/ae647c867b8f343a83510ce46ef3d4fac8d74e4f) | `141bbca5ad11daff93ebd5d96ec8ec34a21ada20` | `ae647c867b8f343a83510ce46ef3d4fac8d74e4f` | 56 |
| [#517 source](https://github.com/Brahmadathanu/sasv-workspace-dev/tree/c26ad5f1cdc400ab1a694a33c86579c3f32927f8) | `f6aff8c1625de0d9ac5f7c8e8ed379069d8315f6` | `c26ad5f1cdc400ab1a694a33c86579c3f32927f8` | 3 |
| [#522 source](https://github.com/Brahmadathanu/sasv-workspace-dev/tree/6cefc0c28a1a70f3c2f7b43a271f6da3d52756f1) | `20bdb7d4d28d0aae512e4645aa8517bbdff9460d` | `6cefc0c28a1a70f3c2f7b43a271f6da3d52756f1` | 45 |
| [25 Nov refinement source](https://github.com/Brahmadathanu/sasv-workspace-dev/tree/e714b7014cb10ad34dcba4f6185041752f47e647) | `88fd0e64f2b4af86226bd5fa618042a8e00fddd8` | `e714b7014cb10ad34dcba4f6185041752f47e647` | 2 |

The [archive manifest](housekeeping-20261202/archive-manifest.tsv) gives the tag, source commit, path, Git blob, SHA-256 and byte count for all 106 entries. Retrieval verification fetched only the four exact tag refs into a new bare repository with no alternates. Each resolved commit, Git blob, byte count and SHA-256 matched the source manifest.

For independent verification, fetch the tag by its full ref and inspect the manifest's named path. For example:

```sh
git fetch origin refs/tags/archive/ei-r8-20261202/pr-485:refs/tags/archive/ei-r8-20261202/pr-485
git rev-parse 'refs/tags/archive/ei-r8-20261202/pr-485^{}'
git cat-file blob 'refs/tags/archive/ei-r8-20261202/pr-485:docs/executive-mis/EXECUTIVE_MIS_WORKFLOW.md' | sha256sum
```

## Historical material and unfinished work

| Source | Current authority and remaining use |
| --- | --- |
| #485 workflow, handoffs, design and review packets | All 56 PR paths are additions absent at their original paths on main, and none of those blobs appears elsewhere in the main tree. The current EI handover and the G7 reporting and deployment receipts govern sequencing. The old workflow's release holds, install order and 6/11 checkpoint are dated. Its owner decisions, G7 production-integrity trail and offline checks remain recoverable. |
| #485 route, packaging, transfers and location | The [S7 receipt](../executive-mis-g7-server/S7_FINAL_REAL_CATALOG_ACCEPTANCE_RECEIPT_20261124.md) and current G7 reporting receipts govern deployed AUDIT behavior. Route register findings, 29 historical missing-depletion lines, separate NULL-location evidence, and exact legacy rollback definitions remain evidence for route stewardship and PWL. No inferred legacy signatures, fabricated receipts, or blind ledger repairs follow from these records. |
| #485 monetary value, frozen evidence, voucher alterations, provenance and fixtures | The [R1 acceptance](../executive-mis-g7-server/R1_ACCEPTANCE.md), current reporting-only scope and owner decisions govern the bounded monetary contract. Frozen planning, C1–C3/T1–T3 immutable as-of transfer/valuation, and the ETL certification question remain open. The archived SQL and tests preserve candidate semantics and verification history for those gates. |
| #517 audit, model and tests | All three paths remain absent on main, with no exact source blobs elsewhere in its tree. The final revision corrects the early draft: it reports existing per-store/as-of ACCEPTED finalizer job receipts and distinguishes installed checks from proposed MIS checks. Open proof includes the external expected-chunk planner, immutable independent manifest, cross-store publication/locking, exact replay parity and a frozen financial receipt. The fixture's asserted manifest is synthetic. The tag preserves the final audit/model/tests and their revisions. |
| #522 and 25 Nov refinement docs | #522 source is present in main history. Its early draft text is superseded by the deployment and reporting-only receipts. The refinement branch's two documents capture the original Sales/Inventory findings and programme charter. Both are absent at their source paths on main, and later historical handovers name that branch. The archive preserves the originals. |

Formal G7 remains **OPEN 7/11** in the later G7 record, with G8 parked and independent PWL recorded at 0/7. Keep D3 frozen planning, remaining D2/G8 governance and threshold acceptance, immutable C1–C3/T1–T3 reporting, ETL provenance and formal G7 acceptance open under their existing governance. D4 completed-production value remains deferred to PWL and D5 route stewardship remains with PRM/PWL. The G7 receipts describe AUDIT mode and the core acceptance gate. Housekeeping supplies no new operational acceptance evidence.

## Original ref disposition and dependency checks

- [PR #485](https://github.com/Brahmadathanu/sasv-workspace-dev/pull/485) stays open as a draft. The old active workflow is superseded for R8. [Open issue #521](https://github.com/Brahmadathanu/sasv-workspace-dev/issues/521) still names #485 and its branch as a dependency. #517 also points to a review-only #485 contract. Resolve those ongoing references and the keep-open decision before closure or branch deletion. The archival checkpoint supports that review.
- [PR #517](https://github.com/Brahmadathanu/sasv-workspace-dev/pull/517) stays open as a draft, with its branch preserved for the unresolved ETL proof above. Its age and later operational receipt discovery do not establish independent claim certification.
- `docs/mis-final-refinement-20261125` stays upstream while the current main copies of `R2_CLAUDE_BULK_PACKAGE.md` and `R3_R4_HANDOVER_20261126.md` still refer to the branch by name. Review the archive/index and retire the branch-name dependency before making a deletion decision. Its two reference documents are retrievable independently of the branch.
- `server/ei-r8-finance-ageing` is the sole fully integrated branch-deletion candidate. At `19c88f259f232176ba6c226fde8030e3e5f5ce8c` it is 0 ahead and 331 behind the audit base, then 0 ahead and 332 behind final observed main, up from 325 behind in the assignment. Its tip is directly reachable on main. No open PR head or base, visible checked-out Cloud worktree, repository workflow branch selector, recorded GitHub Actions run or GitHub deployment used this ref. The current repository references are the assignment and a historical Sales freshness receipt. The owner-side worktree and external preview/automation configuration were unavailable to verify, so the explicit dependency gate remains open. After that gate is verified, recheck the exact SHA and the open PR list before using `git push origin --delete server/ei-r8-finance-ageing`. Stop if the head differs. No deletion command was attempted.
- `claude/zen-lovelace-e6fog6` is active and retained at `73bad8a81da1d62ce6eb993ac91b4e04afae3ea5`, 1 ahead and 4 behind final observed main. Its single commit adds the Products plan and 14 fixture/prototype evidence paths under `docs/executive-intelligence-r2/` from `001dfd91f6c94bde9f0856ec865374b33d1170e5`. No PR was found for the branch. The new main clarification explicitly directs reuse.
- No in-scope superseded PR passed every closure gate. The 27 other related PRs were already merged. GitHub `delete_branch_on_merge` was enabled at audit, and their absent heads were verified against advertised refs. This package did not delete them. Access to the ruleset and main protection detail endpoints returned HTTP 403. The branch endpoint for Finance ageing was readable and reported `protected: false`.

## Local worktrees and verification

The Cloud checkout `/workspace/work/sasv-workspace-dev` was on local `main` at `001dfd91f6c94bde9f0856ec865374b33d1170e5`. Its original Git worktree list showed that primary checkout only. It had seven modified tracked migration files, no staged changes and no untracked files reported by `git status -uall`. For each file, comparing working bytes to the tracked blob after mapping CRLF to LF on both sides yielded equality. A separate worktree at `/workspace/work/ei-r8-housekeeping` was created for the receipt. The same seven CRLF status entries appeared on checkout there. Only the receipt and its five TSV appendices were explicitly staged.

- `supabase/migrations/20261112114000_pec_uom_and_internal_pr_guard.sql`
- `supabase/migrations/20261112122500_pec_revision_and_manual_indent_internal_guard.sql`
- `supabase/migrations/20261112133000_pec_manual_pr_internal_item_guards.sql`
- `supabase/migrations/20261112143000_pec_safe_resync_preserve_manual_lines.sql`
- `supabase/migrations/20261112152000_pec_mrp_rollup_use_strict_factor.sql`
- `supabase/migrations/20261126102211_executive_intelligence_r3_r4_reporting_parity.sql`
- `supabase/migrations/20261129081907_ei_r8_kyc_canonical_refinement.sql`

The Windows Claude preview `D:\claude-sessions\sasv-wt-ei-r8-preview` is documented but unavailable in the selected Cloud checkout. Its current branch, worktree state, and branch consumers could not be verified here. Keep it intact. The existing primary checkout and its seven changes were preserved and rechecked. No application tests or manual CI dispatch were needed for this documentation package. Verification was Git object/tree comparison, archive retrieval, exact staged-path checking and final GitHub ref/PR readback.

## Original Claude handoff

The verified current code baseline is **`origin/main@fa3b82cb8174b488205d506fbe50dc4d0a91e9d3`** and contains the accepted #563 and #564 integrations. After independent review and authorized merge of the receipt, fetch `origin/main` anew and reconcile that SHA with the existing Products **planning** branch `claude/zen-lovelace-e6fog6`. The owner directs revision of the existing plan for primary EI lens sidebar navigation. Use the [Products assignment](SALES_PRODUCTS_CLAUDE_PLANNING_ASSIGNMENT_20261202.md) with the [navigation scope clarification](https://github.com/Brahmadathanu/sasv-workspace-dev/blob/fa3b82cb8174b488205d506fbe50dc4d0a91e9d3/docs/executive-intelligence-r2/SALES_PRODUCTS_NAVIGATION_SCOPE_CLARIFICATION_20261202.md). Verify the owner-side preview branch and local status, and isolate planning from the seven CRLF changes. Products comes first, followed by History, Territory, Exceptions and Data Health under the handover's review sequence. The five unmatched production migration IDs remain a separately governed read-only provenance task.
