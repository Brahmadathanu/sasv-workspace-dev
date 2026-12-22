# Periodic Reporting — authenticated performance matrix (24 + 8): owner-assisted procedure

Authority: server package 20261221 section on production acceptance (24 sequential observations, 8 controlled overlap pairs). The matrix has **not been run**: it needs a signed-in owner-authorised session. Claude does not impersonate the owner, does not hold tokens and does not generate production load. Status of every row below: **PENDING (owner session)** as originally written. **Update 22 Dec 2026:** rows 1 to 24 and overlap pairs O1, O2, O3, O4 and O7 were executed in the owner's signed-in session through browser automation (results: `periodic-reporting-client-evidence/PR659_SEQUENTIAL_MATRIX_20261222.csv`, `PR659_OVERLAP_PAIRS_20261222.csv`, summary in `PERIODIC_REPORTING_AUTONOMOUS_ACCEPTANCE_RECEIPT_20261222.md`). O5, O6 and O8 remain PENDING (second or restricted account). The 20 s target is not met in every run.

## 0. Independently executable checks already done (fixture evidence, not production)
- Client busy handling against the mock (HTTP 409 `PT409` / `REPORT_GENERATION_BUSY`): friendly message, no automatic retry, selections and previous report kept, manual retry works, double click = one request, export = zero extra RPCs (`final-lifecycle.test.mjs`).
- Server admission control, 30 s ceiling and busy latency (max 0.013 s) are fixture-proven in the hosted PG16/PG17 jobs recorded in the server receipt section 9. No signed non-production environment is reachable from the agent session, so no substitute benchmark is claimed.

Console assistance: `periodic-reporting-console-measure.js` records every run and pair (see `PERIODIC_REPORTING_OWNER_ACCEPTANCE_20261221.md`, section F); it is passive and enforces the stop rules by disabling Generate.

## 1. Preconditions and stop rules
1. Quiet window; no import, month-end capture or other heavy job running; note the database baseline (uptime, temp files, active sessions, advisory locks) and the stats-reset time. Do not flush the database cache.
2. Only owner-authorised, real accounts. Never share tokens or screenshots showing them. Record the role per session, redacted.
3. One run (or one overlap pair) at a time. **Stop at the first timeout, restart, material health deterioration or unexpected contention.** No brute-force repeats, no retries of a refused run, no skipped samples (a stopped matrix is reported as stopped).
4. Record per run: date, start and end time (IST), kind, period, fresh or repeat, HTTP status, server time and end-to-end time (browser network panel: `rpc/ei_periodic_report_document_v1`), disk spill, any unrelated health event.
5. Source totals and freshness must be identical across runs of the same period.

## 2. Sequential observations (24)
"Fresh" = a freshly loaded client (reload the page, sign in again if needed); "repeat" = pressing Generate again in the same loaded client. Same selected periods for fresh and repeat. Target under 20 s; ceiling 30 s.

| # | Kind | Period | Run |
|---|---|---|---|
| 1–4 | Daily | latest closed day (default) | fresh ×4 |
| 5–8 | Daily | same day | repeat ×4 |
| 9–12 | Weekly | latest closed week (default) | fresh ×4 |
| 13–16 | Weekly | same week | repeat ×4 |
| 17–20 | Monthly | latest closed month (default) | fresh ×4 |
| 21–24 | Monthly | same month | repeat ×4 |

Interleave in the order daily, weekly, monthly; leave at least two minutes between runs and re-check health every six runs.

## 3. Controlled overlap observations (8 pairs)
Each pair: A starts first; B is started within about two seconds, while A is still computing. Expected: exactly one computation. A returns 200 with data; B returns HTTP 409 `REPORT_GENERATION_BUSY` in well under one second and the client shows "Another report is being generated. Please try again shortly." with a manual **Try again** button (do not press it until A has finished). After A finishes, press Try again once on B: it must succeed (recovery). Wait at least five minutes between pairs.

| Pair | A (starts first) | B (starts second) | Actors | Path covered | Expected for B |
|---|---|---|---|---|---|
| O1 | Daily | Daily | one account, two tabs | same kind, same actor | 409, then recovery 200 |
| O2 | Monthly | Monthly | one account, two tabs | same kind, heaviest report | 409, then recovery 200 |
| O3 | Monthly | Daily | one account, two tabs | cross-kind (global gate, not per kind) | 409, then recovery 200 |
| O4 | Weekly | Monthly | one account, two tabs | cross-kind | 409, then recovery 200 |
| O5 | Monthly | Monthly | two separate authorised accounts | cross-actor (gate is not keyed by user) | 409, then recovery 200 |
| O6 | Weekly | Daily | two separate authorised accounts | cross-actor and cross-kind | 409, then recovery 200 |
| O7 | Monthly | Manufacturing statement, November | one account | statement path (same document RPC and gate) | 409, then recovery 200 |
| O8 | Monthly (issuer) | Preview by a restricted reader (executive without issuing right) | two accounts, only if such an authorised account exists | guarded section RPC: an authorised section read is 409; a section the reader may not see is 200 `WITHHELD`, never 409 | per section, as stated; if no such account is approved, mark "not available", do not substitute |

Not run in production, by design: legacy snapshot generate and manufacturing trial. The client has no path to them (no snapshot generation, no trial workflow) and the server receipt proves their gate in fixtures; running them would need direct RPC calls with a real token. Server regression evidence for these and the gate itself: server receipt `PERIODIC_REPORTING_FINAL_SERVER_RECEIPT_20261221.md` sections 3 and 3a (admission control, authorisation before admission, `WITHHELD`/`NOT_APPLICABLE` never 409) and section 9 (hosted PG16/PG17 jobs `isolated (16)` 156595535385 and `isolated (17)` 156595535599 at `4fc61650`: `FINAL_SAFETY_WIP_641_CONCURRENCY_PASS`, `_SIGNED_HTTP_PASS`, busy refusal max 0.013 s, 30 s ceiling).

After every pair confirm from the owner database console, read-only: no advisory lock of class 641221 remains held (`pg_locks`), no new snapshot rows, no restart.

## 4. Result table to return
`Run | Kind/pair | Start IST | HTTP A | ms A | HTTP B | ms B | Spill | Health | Note`, plus a one-line verdict: all under 20 s / within the 30 s ceiling / stopped at run N because …. A stopped or incomplete matrix is reported as such; the 20 s target stays "not demonstrated" until all 24 sequential runs are recorded.
