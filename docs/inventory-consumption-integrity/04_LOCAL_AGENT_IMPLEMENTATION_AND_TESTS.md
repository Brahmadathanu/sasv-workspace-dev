# 04 — Local agent implementation and tests (Package C1)

Working copy: `tools/tally-agent-canonical/`. **Nothing was written to `\\ASUS-PN41\tally-agent`.** Patches were generated against the share's current files and verified with `git apply --check`.

## File manifest (install = copy 2 new files + apply 2 patches)
| File | Kind | Purpose |
|---|---|---|
| `scripts/inv_movement_parse.py` | **new** | pure fail-closed Voucher Register → lines (GUID, `line_key=<guid>#<entry>.<alloc>`, direction, godown/destination, original qty text/UOM, alt qty, ALTERID, flags). Cancelled/deleted/optional counted, never emitted |
| `scripts/inv_movement_job.py` | **new** | `UPSERT_INV_MOVEMENTS` and `PROBE_TALLY_COMPANY` handlers |
| `scripts/census_vreg.py` | tool (optional) | read-only aggregate census of retained XML |
| `patches/agent.patch` | patch → `scripts/agent.py` | +1 import, +2 dispatch branches (no other job touched) |
| `patches/tally_source_validate.patch` | patch → `scripts/tally_source_validate.py` | LINEERROR text (sanitised, ≤240 chars, control chars stripped) appended to `detail`; code, retryability and prefix unchanged |
| `tests/*` | tests | 28 tests (below) |

## Behaviour
* **Company/FY isolation:** `company` is mandatory (no default); handler fetches its own Voucher Register for that company; every voucher must carry the requested date (else `InvMovementParseError`); RPC re-checks date; enqueue function enforces `SASV YYYY-YYYY` FY bounds.
* **Failure ≠ zero:** any fetch/validate/parse failure → `record_inv_movement_batch_failure` (FAILED or UNAVAILABLE) + re-raise (job ends `error`). A COMPLETE empty day requires validator `SUCCESS_ZERO_ROWS_CONFIRMED` (or a valid register with vouchers but no stock lines); otherwise the RPC refuses to replace existing lines with an empty set (`EMPTY_REPLACE_REFUSED`). A failure never overwrites a COMPLETE day.
* **Unavailable company:** LINEERROR matching the company-unavailable pattern → `CompanyUnavailable(ValueError)` ⇒ `_is_retryable_exception` returns False (no 15-POST retry storm); recorded `UNAVAILABLE` with sanitised Tally text. Other LINEERRORs keep the existing retry behaviour.
* **Idempotent / restart-safe:** per-company-day replace in one DB transaction with advisory lock; job idempotency key `inv_mov:<company_key>:<date>|run=<run_key>`; enqueue skips COMPLETE days and already-enqueued keys.
* **Chunking:** the unit is one day (Voucher Register is already a per-day chunk, 6–50 MB). The `FETCH_XML` 31-day chunk framework is deliberately **not** used for vouchers (it caused the legacy parser break).
* **Not altered:** sales, purchases, FG-transfer, expenses, RM/PM issue pipelines and the daily scheduler.

## Tests (28, all pass)
`python -m pytest tests -q` from `tools/tally-agent-canonical` (with `TALLY_VALIDATOR_PATH=<patched validator>` to include the 2 validator tests):
* Known case: 8 `Firewood - Issue` vouchers = **5,600 Kg** OUT; separate +5,587 Kg IN "Excess stock" journal.
* Dual-UOM text preserved; compound/unparseable quantities; stable unique `line_key`/`line_hash`; empty placeholder skip.
* Cancelled/deleted/optional counted not emitted; wrong date, duplicate/missing GUID, unparseable qty ⇒ fail closed; direction conflict flagged (explicit tag wins); multi-allocation lines.
* Handler: success acknowledges exact line count; company required; LINEERROR-unavailable ⇒ UNAVAILABLE + non-retryable + no ingest; transport error ⇒ FAILED + no ingest; parse error ⇒ FAILED; empty-day rules; probe writes nothing.
* Validator patch: LINEERROR text propagates; **fails against the original validator** (proves the effect); clean register still valid. Existing share test `test_tally_source_validate.py` (16 tests incl.) passes against the patched validator (run in a scratch copy).
* Real data: parser ran fail-closed over 6 real days with 0 errors (doc 06).

## Rollback
Delete the two new files and `git apply -R` the two patches (or restore the 2 files from the pre-install backup in doc 09); restart agent via `restart_agent_once.bat`. Queued `UPSERT_INV_MOVEMENTS`/`PROBE_TALLY_COMPANY` jobs would then fail as `Unsupported job_type` → cancel them first (doc 09).
