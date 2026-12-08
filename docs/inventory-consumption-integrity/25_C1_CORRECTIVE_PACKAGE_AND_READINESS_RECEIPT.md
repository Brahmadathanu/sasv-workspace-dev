# 25 — C1 corrective package and readiness receipt (2026-12-08)

Applied to production (Supabase `qhmoqtxpeasamtlxaoak`) on owner authorisation, in order, as three reviewed migrations
(committed `e37c43d8`, files renamed to the registered versions in `c29dfa2c` on `feat/inventory-canonical-movement-etl`). No reader switch, no merge of PR #573, no legacy retirement, no PWA exercise.

## 1. Corrections to earlier receipts
- Receipt 24 §5/§8 and package 23 C1.0 said the two June `RM - Chandraprabha Gulika` lines had **no** disposition. That was wrong: both carry
  RM category dispositions (evidence item 1874) that had gone stale with the other 26. No identity was invented for them. After v2 migration they
  are valid again. The only undispositioned GLOBAL lines since June are the two 2026-12-07 `Bulk Stock - Murukkanvithai Mathirai` lines, which sit
  outside every rate window (anchor month is November 2026). `prepared/C1_RM_CATEGORY_DISPOSITION_RESTAMP.sql` is superseded and was never run.

## 2. A. Dependency-specific demand-scope fingerprint (`20261208111825`)
- v2 hashes only dependencies: explicit/evidence items, name-key and tally-alias matches, SKU aliases, and same-category items sharing a
  significant name token. Creating an unrelated RM/PM item can no longer invalidate category dispositions. Line amendments still invalidate via `line_hash`.
- v1 preserved as `inv_movement_scope_master_hash_v1`; every migrated row recorded in `inv_movement_demand_scope_fingerprint_audit` with old and new hash and basis.
- Result: 49 dispositions migrated: **23 UNCHANGED_SINCE_REVIEW, 26 UNRELATED_ITEMS_CREATED_AFTER_REVIEW, 0 left stale**. Post-apply parity: 49 of 49 valid.
- Verifications: stale dispositions 0 (alert view empty); old hashes retained in audit; PG17 fixture 15 checks pass pre-apply (relevant new item stays stale, amended line stays invalid); no quantity table touched.
- Rates: Fire Wood (item 283) 3/6/12-month status VALID, `rate_authoritative_6m` true, `data_fresh` true, not verified-zero. Projection republished 11:20:12 UTC, dirty months 0.

## 3. C. Neutral MOS (`20261208111900`)
- Unavailable MOS (no demand, or stock record missing/unverified) scores a neutral 50 on the existing 0–100 component; all other factors untouched.
  View gains `mos_status`: of 1,105 open indent lines 816 AVAILABLE, 191 UNAVAILABLE_DEMAND, 98 UNAVAILABLE_STOCK; every unavailable line scores exactly 50.
- Pre-apply simulation of band shifts: 61 lines P2→P3 (previously inflated to 70 by unknown demand), 4 lines P3→P2, rest unchanged.
- UI: procurement console shows a neutral "MOS unavailable" pill instead of a numeric or danger MOS.

## 4. D. Integrity exceptions (`20261208111917`)
- `public.v_inv_integrity_exceptions` (service role): unrecovered extraction failure, missing reporting coverage, stale dispositions, overdue projection
  publication, failed/stalled projection refresh, reporting freshness failure. Cron 75 (hourly) now also calls `record_inv_integrity_exceptions()`, which appends to `inv_recovery_run` only when exceptions exist or have just cleared.
- Current output: **no exceptions**. Email/webhook delivery deferred (not a C1 blocker).

## 5. Readiness
- Completed: fingerprint correction and migration, neutral MOS, exception rules, projection publish, Fire Wood restoration, retry caps and projection freshness (receipt 24).
- Governed residual exceptions (CORRECTED in receipt 26: the figure 1,626 was an arithmetic error; true counts are 1,223 / 2,546 / 2,546 at 3/6/12 months, identical to the pre-Maltodextrin baseline): items remain `UNRESOLVED_IDENTITIES` at 3/6 months because category- or finished-goods-scoped unresolved lines in window
  still cover them (item-level exceptions, not a defect); the 4 Nov-2025 and 2 Dec-2026 GLOBAL lines are outside windows; 10 historical FAILED receipts predate recovery and are superseded by later successes.
- Indispensable blockers for C1 activation: **owner decision on pinning the 61 supabase migrations in the PEC guard** (integrated-pec CI) and explicit C1 cutover approval. C2 items (ASUS-PN41 session, Fire Wood 200,840 Kg boundary, shared XML) are not C1 gates.
- Milestones: 8/14 (milestone 11 awaits green CI).
