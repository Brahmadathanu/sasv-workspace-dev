# Departmental Manufacturing Inventory Statement — historical reconstruction verdict (live read-only, 18 Dec 2026)
Read-only checks against production project `qhmoqtxpeasamtlxaoak` (no DDL, no writes, no refresh). Companion to `PERIODIC_REPORTING_DEPARTMENTAL_STATEMENT_CONTRACT_20261218.md`.

## Live facts re-verified today
| check | result |
|---|---|
| `periodic_private.wip_close` rows | 0 |
| `app_private.mis_batch_stage_event` rows | 0 (no stage-history source) |
| Eight #638 function preimage MD5s (cutover preflight) | all match; no drift |
| Refresh cron jobs 36,37,38,39,44 | 5 active, none running |
| Independent-evidence helper | absent (candidate not deployed) |
| November cutoff (exclusive 1 Dec 00:00 IST), cost run 158 | SUCCESS, valuation 30 Nov, **not approved** |
| FG bulk (ledger) | 50 positive keys, 0 negative, 1 key with a late posting, **44 of 50** have a rate and a unique batch identity |
| Bottled (packaging events) | 8 positive recorded (11 by business date), **9 negative lineage keys**, 3 keys with late postings, **1 of 8** with COP, identity and exact pack match |

These reproduce the 17 Dec audit figures exactly.

## Verdict per stage
- **FG_BULK: reconstructable** for a past month-end from the dated, append-only `fg_bulk_stock_ledger` (recorded-before-cutoff vs business-date balances both available). Lines without a rate/identity (6 of 50 for November) must be returned with a null value and a reason, never zero. Rates come from an explicit run named in `rate_basis`; a draft run may be used for a departmental statement only if labelled as such. Not yet implemented (see below).
- **BOTTLED: not reliable yet.** Nine historical negative lineage keys (2025-09 to 2026-02) and late postings need an affirmative per-key disposition, and only 1 of 8 positive keys has a rate with an exact pack match. Returning a figure now would either hide the defects or turn them into zero.
- **WIP: not reconstructable.** There is no stage-history event source (empty), no dated pending-RM requirement/issue evidence, and the quantity of a batch still in process (planned batch size versus remaining quantity) has no approved basis. The current-position trial already returns `RESIDUAL_STAGE_ALLOCATION_REQUIRED` with no observed remaining quantity. Current stock must not stand in for a past month.

## Consequence for the contract
`DEPARTMENTAL_MANUFACTURING_STATEMENT_V1` therefore needs one addition before any server work: a per-stage availability marker (`stage_status[stage] = AVAILABLE | NOT_ESTABLISHED` with a reason). A stage that is `NOT_ESTABLISHED` returns no rows and no total; it is never shown as zero, and a selection containing it has no statement total. The client already shows unknown figures as "—" and withholds totals; it will need a small change to show a stage-level "not established" line.

## Simplest prospective approach (proposal, not built)
No new tables, rate masters or snapshot accumulation: (1) FG_BULK, and BOTTLED once its nine lineage keys are dispositioned, are computed on demand from their dated ledgers for any cutoff; (2) only WIP needs a month-end capture, taken once shortly after each cutoff from the canonical stage/requirement/issue sources and stored in the existing private close record, with late-posting review. December 2026 is the first month this can be done genuinely; no November WIP statement is fabricated.

## Why nothing was deployed
1. **Owner decision needed (domain):** the quantity basis for WIP (full planned batch quantity versus evidenced remaining) and which rate run/label a departmental statement may use (draft run versus approved).
2. **Owner decision needed (safe transition):** the #638 checkpoint holds server activation while installed Electron clients would render the new gate states as "blocked"; no Electron release is authorised, so a transition (or withdrawal of that view) must be agreed first. It also records an open choice on the planning-only management wording.
3. The departmental server SQL is not written: only FG_BULK is supportable, it depends on production-only private functions the CI fixture does not contain, and shipping it unverified would breach the verification requirement. PG 16/17 acceptance, signed HTTP, permission and 30 s latency tests and the guarded migration therefore have not been run for it. The tested #638 candidates remain as they were (PG16/17 passed at `31e973f3`).

## Owner decision recorded (18 Dec 2026): WIP quantity basis = full batch quantity
The departmental statement values a WIP batch at its **full batch quantity** (`batch_size`, with its UOM), not an evidenced remaining quantity. This settles the quantity basis only. It does not make a past month reconstructable, because the question of *which batches were in WIP at the cutoff* still has no historical source:
- Live read-only probe (daily_work_log, entries up to 30 Nov 2026): 61 batches have `started_on` on or before the cutoff and no `completed_on` on or before it, against 108 batches in WIP today. The two are different populations (open work-log entries are not canonical stage), 8 batches carry more than one batch size, and `status`/`completed_on` are edited in place, so the state on 30 Nov cannot be proven.
- Therefore the WIP stage stays **NOT_ESTABLISHED for any past month**. It becomes available prospectively: a single capture after each cutoff of the canonical WIP stage with `batch_size` as the quantity, so December 2026 is the first month with a genuine WIP line. Rate basis (RM rate and pending-RM treatment) and the cost run label are still open owner decisions.
