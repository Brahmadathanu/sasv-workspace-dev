# Consumables stock snapshot — validator structure correction (candidate change set, #641)

Status: PREPARED, NOT APPLIED, NOT DEPLOYED. Separate from the reporting migrations; it ships through the Tally agent installer, not Supabase.

## Exact file scope
- `tools/tally-agent-canonical/agent_files/scripts/tally_source_validate.py` (one hunk, stock/DSP profile only), via `tally_source_validate_stock_dsp_structure.patch`.
- Test: `changesets/consumables-stock-structure-641/test_stock_dsp_structure.py` (run with `TALLY_VALIDATOR_PATH=<patched file>`).
- Not in scope: `parse_consumables_stock_snapshot.py` and the agent (`agent.py`), which are not in this repository.

## Root-cause evidence (read-only, production, 20 Dec 2026)
- `tally_consumables_stock_snapshot`: 64 rows per day for 1–12 Dec, nothing since; RM, PLM and fuel snapshots continue daily.
- `etl_jobs` `PARSE_CONSUMABLES_STOCK_SNAPSHOT`: `done`, `validation_status=ACCEPTED`, no error, every day through 20 Dec.
- Raw consumables chunk files in `tally-raw`: 1,067 bytes gzipped per chunk on 12 Dec, 35 bytes per chunk from 13 Dec to 20 Dec (9 chunks a day, all identical sizes). Fuel files stay at 352 bytes and still produce rows.
- The validator's stock/DSP profile returns `SUCCESS_ZERO_ROWS_CONFIRMED` for ANY well-formed response with zero `DSPACCNAME` nodes, including a bare `<ENVELOPE></ENVELOPE>`; there is no structure test and no comparison with the previous day.
- Classification: incorrect success classification of an effectively empty source response (Tally returned almost nothing for the consumables group from 13 Dec). It is not an unchanged position (rows would still be written each day), not a persistence failure in the database, and not a date bug (the as-of date is the run date).
- Unconfirmed: the 35-byte payload itself could not be read from here (private bucket, no credentials), and why Tally stopped returning the group (company or group renamed, wrong company loaded, or a Tally-side error) is only visible on the agent machine. A one-line `zcat` of one 20 Dec chunk and the agent log for 13 Dec will settle both.

## Behaviour of the correction
A stock/DSP response with no items is a confirmed-empty success only if it carries `HEADER/STATUS=1` and a `BODY`; otherwise it fails `EXPECTED_REPORT_MISSING / MISSING_STOCK_DSP_STRUCTURE` (retryable), so the job becomes visibly failed instead of silently ACCEPTED. Responses with items, fully structured empty responses and every other profile behave exactly as before. The test file shows the original validator accepts four bare/truncated envelopes that the patched one rejects.

## Residual risk and what is not done
- If the real empty Tally response for a legitimately empty group omits `BODY` or `STATUS`, this patch would fail it; confirm against a known-good empty response before installing.
- A second guard (parser refuses a zero-row write when the previous day had rows) belongs in the parser, which is outside this repository; not prepared.
- No snapshot is manufactured, no date backfilled and no historical reload is triggered. After the source returns real data, the next scheduled daily run writes the current date only.

## Install and rollback
Install: apply the patch to the agent files and reinstall with the existing `install_agent_files.py`. Rollback: reinstall the previous `tally_source_validate.py`. Regression: `TALLY_VALIDATOR_PATH=<patched> pytest tests/test_validator_patch.py changesets/consumables-stock-structure-641/test_stock_dsp_structure.py`.

> **SUPERSEDED (23 Dec 2026):** replaced by `changesets/ind-canonical-641/`. Do not install this patch; the live validator differs from the base it targets.
