# IND final server correction - production-readiness receipt (#641, PR #677)

> **SUPERSEDED for deployment (2026-12-24).** The head described below (`3288c769`) was deployed once, failed production-scale verification and was rolled back (see `IND_FINAL_SERVER_DEPLOYMENT_ATTEMPT_RECEIPT_20261224.md`). Its artifact hashes below are those of the FAILED migration and must never be deployed. The corrected implementation, performance evidence and revised runbook are in `IND_FINAL_SERVER_PERFORMANCE_CORRECTION_RECEIPT_20261224.md`.

Status: CANDIDATE (second pass, answers ChatGPT review 8019176309 on 7dc4f8b8). Nothing applied to production. No merge, client, Electron, PN41, agent or module-registry change. Issue #641 stays open. Production deployment is NOT authorised. The exact head SHA and the hosted CI evidence are in the PR comment that accompanies this file (a commit cannot contain its own SHA).

## Artifacts

| Path | git blob | SHA-256 |
|---|---|---|
| supabase/migrations/20261224100000_ind_final_planning_correction_641.sql | f588fc8f16973543dade9529a21c9358fa20f628 | e090c042ffcee73edca78ced6dd26bb0ebded71d85210c42378deecba749d65f |
| scripts/ind-canonical-641/ind-final-correction-641-rollback.sql | fff36cb2334924e4e3e2224384077941c19caeb3 | ee86fcb399570eaa473625a648f9bf351f51a71cb59b8abd95b77ce89e66b243 |

New harness files: `ind-final-641-seed.sql` (seed shared by the acceptance and HTTP), `ind-final-641-http-prep.sql`, `ind-final-641-http-setup.sql`, `ind-final-641-api.py`, `ind-final-641-http-run.sh`; the acceptance gained B3, R6 and R7; the coupled run selects the acceptance or the HTTP prep.

## The five corrections

1. **Workflow and signed HTTP.** The joined `paths:` line is now two entries (YAML parses; the doc path and `scripts/ind-canonical-641/**` are separate). A new CI step runs `ind-final-641-http-run.sh`: the REAL migration is applied (guard intact) and COMMITTED on the chain fixture, PostgREST serves it with real ephemeral-key JWT verification, then the rollback and a re-apply run through psql with the same checks before and after. Covered: anon 401 and outsider 403 on the PEC review, unified plan, PR writer and EI section; app_private/periodic_private functions and the evidence view are not exposed; provisional 8-month item is a non-auto review with NULL recommended qty and NULL legacy demand fields; established item stays AUTO_ELIGIBLE; the complete operator plan stays authoritative; the PR writer refuses unconfirmed, stale-signature and duplicate requests and writes a provisional line at quantity 0; the EI section shows the MIXED/PROVISIONAL priority; alias reactivation, re-pointing, DELETE and retirement by editor and service_role over HTTP are refused; rollback restores the old planner document; re-apply restores the new one.
2. **Reloptions.** Guard compares booleans semantically (`t`/`true`/`on`/`1`), the exact stored text is captured and re-applied after each `CREATE OR REPLACE VIEW` and in the rollback. Fixture matches live (`security_invoker=t`). R6 proves true/t accepted and preserved, false/missing refused. 10 definitions plus `ind_enqueue_closed_months_v1` and the unchanged consumption-by-item view are pinned.
3. **Alias trigger.** Spoofing `app.ind_alias_reactivation` is no longer enough: the change needs a privileged owner role (`postgres`/`supabase_admin`) plus the approval setting plus a reason of at least 10 characters. Flag changes in either direction, retired-identity changes, DELETE of a retired alias and TRUNCATE are refused; unrelated rows stay editable; no ACL rewrite; RM/PM untouched. The rollback refuses post-image drift, extra retirements, missing triggers or changed identities, and keeps A5 if purchases or movements depend on it (R7).
4. **Evidence.** Any NULL quantity withholds a multi-alias sum; non-zero stock and consumption with unknown or mismatched UOM go to review while listed zeros with blank UOM and reviewed legacy rows are preserved; coverage and sums use one valid item-month set across sources (a review in any source kind excludes the whole month); conflict-only items are diagnosed; provisional rows carry no diluted legacy demand/net fields and no recommended quantity; top-level state is NOT_ESTABLISHED / ESTABLISHED / PROVISIONAL / MIXED so older clients (which test `state === "ESTABLISHED"`) never see a provisional state as established. Carbon Paper item 2811 (Nov 2 Nos vs default Pkt) stays a genuine UOM review; no conversion factor assumed.
5. **FY readiness.** Uses the last valid snapshot roster at or before the close month's FY start, normalized identity and kind, exact company, mapped alias and non-null quantity; a later roster change cannot alter an old close; FY not acquired or empty roster is NOT_ASSESSABLE; reachability stays UNVERIFIED with `owner_confirmation_required`. Governed close procedure: the existing enqueuer accepts a non-pattern company, so the owner confirms the company is open and reachable in Tally and enqueues with the exact company, 1-10 items per call, never a prior FY blindly. The inaccessible FY25-26 is distinct from the upcoming FY26-27 close.

## Test evidence (local, disposable clusters, no production writes)

| Run | PG16.16 | PG17.12 |
|---|---|---|
| Coupled chain: candidate + canonical IND + this migration + rollbacks (IND_FINAL_641_PASS incl. B3, R1-R7) | pass | pass |
| Standalone IND canonical harness | pass | pass |
| Gate parity (906 combinations) | pass | pass |
| Signed-HTTP flow above | pass* | pass* |

\* LOCAL RUN USED A PYTHON STAND-IN FOR PostgREST (no binary offline): it verifies the JWT signature, switches role and claims, and maps SQL errors, but it is not PostgREST. The real PostgREST run is the new CI step; hosted evidence is quoted in the PR comment. Node guards (protected-path 493/493, inv-resolver, fresh-install, migration-eol) pass; the protected-path guard is re-run on the committed head.

## Production read-only simulation (2026-12-24)

Live: 70 identities, 560 FY26-27 rows, 4 purchase rows = 3,447.24 (unchanged). Plan rows: 0. Active MOQ rows for the 13 items below: 0. Open indent quantity for them: 0. So plan, MOQ and indent do not change the ranks. Simulation (not deployed; 1-month horizon, all cover 0, name order): Box Strap White 12 MM - 5 KG (2664), Dish Wash Liquid (2823), Engine Oil (SAE 20W-40) (2817), Finger Grip (2803), Highlighter Pen (2810), Marker (Permanent) (2812), Marker (White Board) (2800), Note Book - College / A4 Size (2674), Note Book - School Size (2673), Plastic Gunny Bag (2677), Plastic Sutli Roll (2834), Stapler Pin 24/6 - 1M (2819), Whitener Pen (2809). All 13 are provisional review rows with no automatic quantity.

## Boundary corrections (review 8020904250)

1. **Alias INSERT.** The lifecycle trigger is now BEFORE INSERT OR UPDATE OR DELETE. A default or explicit-true insert stays ordinary; an insert with is_current_stock_alias false needs the same privileged owner role, approval setting and reason (spoofing the settings as authenticated or service_role is refused). Acceptance A2 and the signed-HTTP step (editor and service_role POST false refused with IND_ALIAS_REACTIVATION, default POST permitted) cover it, plus the authorised path as the owner role.
2. **FY close roster.** The roster is the last governed snapshot STRICTLY BEFORE the new year's 1 April and inside the closing year (as_of_date >= prior FY start), per group. Both consumables and fuel are required, otherwise NOT_ASSESSABLE with reason ROSTER_GROUP_MISSING; the historical gap and the company/provenance checks are unchanged and no automatic prior-company enqueue was added. D1 proves an exact 1 April snapshot with a new name leaves the readiness unchanged, and that a missing fuel or consumables roster is not assessable. Post-images changed: ind_fy_close_readiness_v1 96695abaa3079b9cb650dc49deab3578, inv_alias_lifecycle_guard_v1 661d9bbf4496fb07c02dd673fdc522f3 (the rollback guard and checksums are updated; all other post-images unchanged).

## Known notes

Alias INSERT/UPDATE invalidates inventory projection months once per statement (statement-level triggers); documented, not disabled. Deployment runbook (quiet window, capture preimages, atomic guarded migration plus ledger, readback and timing, rollback on failure) is unchanged and awaits authorisation.
