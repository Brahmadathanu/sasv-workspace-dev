# Issue #641: merge-readiness receipt (2026-12-24)

**Verdict: NOT merge-ready as one unit. The IND server stream (#677) is safe to merge; the dependency branch it is stacked on carries an unaccepted EI client that would likely publish on merge to `main`.**
Nothing was merged, applied, enqueued or released. No `db push`, no ledger repair, no production write in this pass (one read-only ledger SELECT).

## 1. Pinned heads (fetched 2026-12-24)

| Ref | SHA |
|---|---|
| `origin/main` | `9e241a0e49e8d5de1634e8f3e2bf52205c86d7dc` |
| merge base of `main` and `zen-cori` | `dc5319d5a9bf8603b8452970d46078dfdc19cd39` (main is 33 commits ahead, `zen-cori` 23 ahead) |
| #675 head `claude/fervent-curie-9js68j` (base `main`) | `d603aa0c754461967613a0fdd1b621a734155f5e` (20 commits ahead of `main`) |
| `claude/zen-cori-l3r9so` | `f808a25dfe6c69140d0e4eee8293b164646df2d8` = #675 head plus 3 commits (`411e33d9` EI evidence correction, `df839f36` and `f808a25d` docs) |
| #677 head `claude/ind-closure-641` (base `zen-cori`) | the head of this PR at the time of reading; the code and migration content is identical to `e1073d23279a008e567e3a1ce2f37482434a7001` (docs-only commits follow it) |

Stack: `main` <- #675 <- `zen-cori` <- #677. A trial merge of #677 into current `main` (no conflicts, tree `b78fcf5e3ec5`) is clean; it was done in a throw-away worktree that has been deleted.
The only file touched on both sides is `scripts/wp10-g2-safeguards/source.test.mjs`, merged automatically (main added the e-Aushadhi native-prep lane).

## 2. Changed-file classification (`main...#677`, 157 files; `main...zen-cori`, 88 files)

| Class | Files | Status | Merge effect |
|---|---|---|---|
| Server migrations | 8 (3 EI, 5 IND) | all **already applied in production** | none on merge: no workflow applies migrations |
| IND scripts, probes, rollback, failed-attempt evidence | 37 | accepted evidence | inert |
| Docs | 25 | evidence / status | inert |
| Other scripts, tests, guards (EI periodic reporting, MIS, fill-planner, wp10 safeguards) | 45 | tests of the EI lineage; guard files are branch-scoped | CI only |
| CI workflow (`periodic-reporting.yml`) | 1 | server acceptance harness | CI only |
| **EI client `public/shared` (22 files)** | 22 | **NOT accepted** | **Likely published**: the app is hosted at `sasv-utilities-hub.netlify.app`; the Netlify build configuration is not in the repository, so automatic publication on merge to `main` must be assumed |
| **Tally agent changesets `tools/tally-agent-canonical/changesets/*`** | 19 | installed manually on PN41 by the owner; file acceptance pending | none: `tools/` is excluded from packaging, installation is a manual agent-stopped procedure |

The 22 client files arrive through #675 (commit `0b0b8bca` "consolidated client for traded products, stock origin and reporting wording"), not through #677. #677 adds no client file.

## 3. Migration ledger reconciliation (production, read-only)

Ledger has 26 versions from `20261220000000`. Reconciled by migration **name**:
- 19 of 20 repository files in the stack match a ledger row by name; for 15 the version is identical.
- Four files on `main` carry a different version number from their ledger row (applied through another route with their own timestamp): `20261220120500`/`144144`, `20261220150000`/`144933`, `20261220160000`/`151237`, `20261221061721`/`074459`. Same name, same content; pre-existing on `main`.
- `20261220090000_ei_periodic_reporting_641d_report_period_unmapped` is on `main` with no ledger row. It is an idempotent patch (applied earlier through the SQL editor, per its header; it returns early if the change is present). Pre-existing.
- Ledger-only rows (applied from other workstreams, no file in this stack): monitor/db-stability rows `20261220022120`, `022245`, `022653`, `023308`, `042735`, `100257`.
- Our five IND versions and the three EI closure versions match their files exactly. `20261223210000` (e-Aushadhi) is on `main` only and applied.
- **Consequence:** the repository versions and the ledger versions do not line up for five pre-existing `main` files. A `supabase db push` or `migration up` from any tree would try to run them. This is the standing reason for the rule below.

## 4. Safeguards verified

- No workflow contains `db push`, `migration up`, `apply_migration` or `supabase_migrations`: `verify-merge-sequence-641.sh` section 3 prints `none`.
- Publishing workflows are `workflow_dispatch` only (stable release) or require a specific owner commit message on `main` (v6.3.0 once); the Electron release candidate is unpublished and path-triggered on its own workflow file. Packaging excludes `tools/`, `supabase/`, `scripts/`, `docs/`.
- `verify-merge-sequence-641.sh` on the #677 head: `MERGE_SEQUENCE_VERIFIED` (correction commits only touch the migration, `scripts/ind-canonical-641`, docs and the one workflow). Its pinned ledger now includes `20261223210000` and `20261224100000`.
- The migration pre-image guard refuses a second application (it checks that the objects of this migration already exist) and the wrapper checks the ledger row. The pinned migration and rollback hashes are unchanged.
- The protected-path guard `scripts/wp10-g2-safeguards/source.test.mjs` is **branch-scoped and compares against current `origin/main`**. Run locally on the #677 branch against today's `main` it reports client files and an e-Aushadhi function as unapproved, because the branch is 33 commits behind `main` and the client files belong to the #675 lane. It is therefore not evidence of safety; the guard must be re-run in each PR's own CI after rebasing onto `main`. The hosted guard on the earlier exact heads was green (1/1) and its approvals for the EI lane are the owner-authorised branch-scoped registry (`cbf821fe`, `f10f1195`).
- Exact-head hosted CI on `e1073d23`: periodic reporting server acceptance run 51599358756 (PG16 and PG17) success; inventory readiness run 51599358692 success. The final docs-only head is verified in the PR comment that carries this receipt.

## 5. Proposed merge sequence (for independent review; nothing to be executed before approval)

0. **Standing rule:** never run `supabase db push`, `migration up` or any ledger repair from a merged tree. Production is already at `20261224100000`; merges are repository bookkeeping only.
1. **Decide the EI client first.** Because the client rides in #675, there are two lawful paths. The owner picks one:
   - **A (recommended): accept the EI client, then merge in order.** Run the EI client acceptance (remaining-work item 5), rebase #675 onto `main` (33 commits, conflict only in the guard test), merge #675, rebase `zen-cori` (3 commits) and merge it, retarget #677 to `main`, rebase, re-run CI and the guard on the exact head, merge #677. Releases (Electron publish) stay separate, manual and owner-dispatched.
   - **B: server-only consolidation.** Build a new branch off `main` with the three EI migrations, the IND stream and their scripts and docs, **without** `public/shared`. Not attempted: 20 test, guard and workflow files in the lineage reference `public/shared`, so this needs rework and a fresh protected-file approval. Only if the owner wants the server record on `main` before the client is accepted.
   - **C: leave everything unmerged** until the client decision. No production impact: the database is already correct.
2. After each merge: confirm the Netlify deployment status with the owner, and re-verify the ledger (read-only) equals the pinned file.
3. After the last merge: update the authoritative status page and close the consolidation task; **issue #641 stays open** until final operational acceptance.

## 6. Do-not-do list for the merge

Do not merge #675, `zen-cori` or #677 before independent review and owner approval. Do not squash #677 into a commit that edits the pinned migration or rollback. Do not release or publish Electron, and do not install or update any agent as part of a merge. Do not enqueue any company or year.

## 7. Open items outside this receipt

See `IND_641_REMAINING_WORK_PACKAGE_20261224.md` (agent acceptance, historical recovery, FY closure, Carbon Paper, EI client, final acceptance). The cosmetic diagnostics code is deliberately unchanged (status page, section 4).
