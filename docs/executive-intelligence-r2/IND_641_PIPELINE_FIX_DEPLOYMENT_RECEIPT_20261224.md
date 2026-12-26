# Issue #641: production deployment of 20261224150000_periodic_pipeline_gate_alias_fix_641 (2026-12-24)

> **Confidentiality note (26 December 2026):** live business figures and names tied to them have been withheld from this public copy. Technical decisions, pins, migration identifiers and outstanding work are unchanged. The originals are held privately by the owner.

Authorised by the owner. Project `qhmoqtxpeasamtlxaoak`. **Applied and committed.** No `db push`, no other migration touched, no merge, no client publish, no Electron release. #641 stays open.

## 1. Preconditions (reconfirmed immediately before the apply)

| Check | Result |
|---|---|
| Migration git blob | `2f16bad482d21a47cf8bb00a76cc205fcd6e3de3` (LF-SHA256 `2159b1eb…fe1fe`) |
| Function pre-image | `periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)` md5 `98f6f434cff91604ca942e19ddfb9c59`, 25 912 characters, one `to_jsonb(s)` and one `priority_queue_snapshot_current_month s` |
| Owner / ACL / security | owner `postgres`, ACL `{postgres=X/postgres}`, SECURITY INVOKER, `search_path=pg_catalog`, STABLE, PARALLEL UNSAFE, not leakproof |
| Ledger | latest `20261224100000`; `20261224150000` absent; nothing newer |
| Health | not in recovery, no statements over a minute, no ungranted locks |

## 2. Rollback made ready and proven first

`scripts/ind-canonical-641/pipeline-alias-fix-641-rollback.sql`: inverse anchored replacement (`qs` back to `s`), ACL check, check that the restored definition has the captured pre-image md5, and deletion of only this migration's ledger row, in one transaction. **Dry run on production inside a rolled-back transaction**: apply then rollback gave md5 `98f6f434…`, 25 912 characters, identical to the pre-image.

## 3. Deployment (one atomic statement)

`lock_timeout 15s`, `statement_timeout 5min`; pre-image and ledger drift guards; the migration body; the ledger insert (`20261224150000`, `periodic_pipeline_gate_alias_fix_641`); attribute assertions (owner, ACL, config, volatility, parallel safety, security, length 25 914, one overload); the authenticated report probes below. Any failure would have rolled everything back. None failed; it committed.

Change: two alias tokens, `to_jsonb(s)` to `to_jsonb(qs)` and `priority_queue_snapshot_current_month s` to `... qs`; length 25 912 to 25 914; new md5 `4deba97365d13ff50d718b973df7689f`. Owner, ACL, settings unchanged.

## 4. Probes inside the transaction and again after commit (owner probe identity `dff17104…`, role `authenticated`, ordinary RPC path)

| Document | Sections | Pipeline | Gate matched | Server time (in txn / after commit) | Size |
|---|---|---|---|---|---|
| daily 2026-12-23 | 23, all with a status | PROVISIONAL, [withheld] rows | [withheld] | 12.9 s / 12.2 s | 10.3 MB |
| weekly 2026-12-20 | 25 | PROVISIONAL, [withheld] rows | [withheld] | 13.6 s / 13.2 s | 10.8 MB |
| monthly 2026-11-30 | 30 | PROVISIONAL, [withheld] rows | [withheld] | 16.8 s / 15.9 s | 11.8 MB |
| manufacturing statement (WIP, FG_BULK, BOTTLED) | `wip` AVAILABLE | n/a | n/a | 0.9 s | 228 KB |

Every section reports a status (none ERROR, FAILED or blank; statuses are PARTIAL, PROVISIONAL, COMING_SOON). Exception diagnostics (`EI_EXCEPTION_DIAGNOSTICS_V1`) returns PARTIAL with 10 groups in 4.0 s. Material shortages is PARTIAL as before.

Post-commit state: ledger `20261224100000, 20261224150000`; md5 `4deba973…`; ACL and settings unchanged; `to_jsonb(s)` absent.

**Timing note.** The report functions carry a 30 s statement timeout and the client allows 45 s. The slowest document (monthly) took about 16 s, so the margin is roughly 14 s. The documents are 10 to 12 MB. I could not measure these reports before the defect (they never completed for this identity), so I cannot say whether this is a regression. It is worth watching as data grows; no change is proposed.

## 5. Similar-collision review (read-only, production)

A static scan of every PL/pgSQL function in `periodic_private`, the `public.ei_periodic_*` entry points and the related `app_private` material, IND and queue functions looked for a declared variable that is also used as a table or function alias. Only `section_v1` matched, and only for `b` (date) and `n` (int), used as aliases `... b JOIN gates g` (pm and rm blocker snapshots) and `JOIN names n`. Both are used only in qualified form (`b.col`, `n.col`), they sit in sections that execute in all three kinds with the owner's rights, and none fails. This is a fragile naming pattern, **not a confirmed defect**, and no change is proposed. The scan is a heuristic, not a parse; the real guard is the permission-matrix regression below.

## 6. Permanent regression coverage

`scripts/ind-canonical-641/ind-final-641-acceptance.sql` (run in CI by the coupled harness, section S):
- **S1** reproduces the 42702 on the uncorrected function, so the test cannot pass vacuously.
- **S2 to S5** correction works for daily, weekly and monthly; alias gone; idempotent.
- **S6** permission matrix: 3 kinds × (both rights, queue only, board only, neither) × (materials and production lens, production lens only, no lens) over pipeline, material shortages and exception diagnostics (108 calls). Asserts nothing raises, the envelope is correct, **gate enrichment is present only with both rights plus the materials lens**, active-queue coverage never reaches a caller without both rights, and a caller with no lens never receives rows.

## 7. Reconciliation

Ledger now ends `…20261223193000`, `20261223210000` (e-Aushadhi, untouched), `20261224100000`, `20261224150000`. Repository migration files match the ledger for the #641 lane. The five earlier unrelated ledger discrepancies are untouched and stay separate.

## 8. Rollback after commit (if ever needed)

Run `pipeline-alias-fix-641-rollback.sql` in one transaction. It restores the defect, so it is for an unexpected regression only.
