# 04 — Local agent implementation, installation and tests (Package C1, v1.1)

Working copy: `tools/tally-agent-canonical/`. Nothing has been written to `\\ASUS-PN41\tally-agent` yet (install awaits Approval A).

## Verified facts about the active installation (evidence, 2026-12-05)
* `\\ASUS-PN41\tally-agent` **is** `C:\tally-agent` on the Tally PC (the running agent): `agent.log` grows live on the share; log lines say `Using agent.py at: C:\tally-agent\scripts\agent.py`; Python bytecode headers in `scripts/__pycache__` carry the exact mtime+size of the share's current `.py` files (e.g. `agent.py` pyc mtime = source mtime `2026-11-30 17:58`, size 46,594) ⇒ the interpreter compiled these exact files; the runner is `agent_runner.bat` → `…\Python313\python.exe -m scripts.agent`, cwd `C:\tally-agent`.
* `D:\tally-agent` is a **separate data directory on the same PC** (hard-coded in `parse_rm_pm_issues.py`, `vreg_purchases_job.py`, `vreg_sales_job.py`, `fetch_vreg_local.py`: `D:\tally-agent\work\vreg-in`). It is **not** exposed by the share. C:/D: are **not** the same tree.
* The long-lived agent loads `scripts/*.py` once at start (last restart 2026-11-30 13:17 UTC; 84 restarts since 2026-04-27). **Editing `agent.py` has no effect until a restart, and the restart cannot be triggered from the share.**
* BUT `FETCH_XML` runs `python -m scripts.fetch_xml_worker` as a **fresh subprocess per job** (`fetch_xml_guard.py`), importing `scripts.*` from disk each time. The canonical inventory jobs therefore ride the FETCH_XML channel via dispatch templates and are executed by freshly loaded code — **no restart needed**, and the agent works unattended after the owner leaves.

## Installation package (installer: `install_agent_files.py`)
| Target (under agent root) | Action | Purpose |
|---|---|---|
| `scripts/inv_movement_parse.py` | new | fail-closed Voucher Register parser (v1.1: GUID, line_key, direction, voucher shape, godown/destination, tracking, original qty text/UOM, ALTERID) |
| `scripts/inv_movement_job.py` | new | actions `upsert` / `probe` / `census`; mandatory company; server receipts for every attempt; secret redaction |
| `scripts/fetch_xml_worker.py` | replace (base hash pinned) | routes 3 dispatch templates to the inventory handler; lazy import ⇒ ordinary fetches cannot be affected by inventory-module faults |
| `scripts/tally_source_validate.py` | replace (base hash pinned) | LINEERROR text (sanitised ≤240 chars) now in `detail`; code/retryability unchanged. Loaded by every worker subprocess ⇒ effective immediately for FETCH_XML jobs |
| `config/requests/inv_movement_upsert.xml`, `inv_company_probe.xml`, `inv_movement_census.xml` | new | dispatch markers (never sent to Tally) so the agent's template pre-flight passes |
| `scripts/agent.py` | **not touched** | optional later patch (`patches/agent.patch`) only makes native `UPSERT_INV_MOVEMENTS`/`PROBE_TALLY_COMPANY` job types; not needed |

Installer safety: refuses to replace a file whose sha256 is not the recorded base (`agent_files/expected_bases.json`: worker `10da6628…`, validator `18b7c811…`); backs up replaced files to `scripts/_bak_inv_movement_<ts>/`; atomic replace; py_compile check; writes `scripts/INSTALL_RECEIPT_<ts>.json` with before/after sha256 and parser version; idempotent; `--verify`, `--rollback <backup_dir>`.
Dry-run against the live share (read-only) already confirmed: 4 NEW, 2 REPLACE, 0 PRECONDITION_FAILED.

## Behaviour
* Company is mandatory; each handler fetches its own Voucher Register for that company; every voucher must carry the requested date; `COMPANY_PERIOD_MISMATCH` re-checked server-side against the registered FY.
* Every attempt writes a **receipt** (company, date, outcome, parser version, validation outcome, voucher/line counts, stored/evidence-only/unclassified/unmapped/UOM-issue counts, moved vouchers, failure code + sanitised reason, host, timestamps). Failure also marks the day FAILED/UNAVAILABLE **without touching the last valid facts or `last_success_at`**.
* Exit code 0 only on success; non-zero ⇒ the agent marks the FETCH_XML job `error` (agent retry policy 5×10 min applies; the receipt shows the real reason).
* `census` action returns aggregate-only voucher-type/mode/direction/UOM/fuel-line evidence through the receipt (optionally from an already-fetched local `voucher_register_<date>.xml` under `D:\tally-agent\work\vreg-in`).

## Tests — `tools/tally-agent-canonical` (33) + full regression
* 33 unit tests pass (parser, handlers/receipts, worker routing, installer apply/idempotent/rollback/precondition, validator patch incl. fails-against-original).
* **Full regression:** pristine copy of the live share's `scripts/` + `tests/` vs the same copy after running the real installer. `scripts/tests`: baseline 6 failed/77 passed (3 of the 6 are only because my scratch copy lacked `config/requests`); patched 3 failed/80 passed. The **3 residual failures are pre-existing and identical in both** (`test_real_failure_still_increments_attempts`, `test_finalize_ready_then_inc_attempts_on_normal_path`: `CLAIM_NOT_CONFIRMED` mock expectations stale vs the Nov-30 conditional-claim code; `test_sales_zero_row_guard_before_delete`: stale message text `no delete performed` vs `nothing replaced`). `tests/test_vreg_hardening.py` fails at import in both (stale vs `agent.py`: `_record_fetch_vreg_local_result` no longer exists). **No regression introduced.**
