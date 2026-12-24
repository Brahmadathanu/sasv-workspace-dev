# E-Aushadhi native preparation — production acceptance receipt (2026-12-24)

Project `qhmoqtxpeasamtlxaoak` (PostgreSQL 17.4). Route: the approved atomic psql procedure (`NATIVE_PREPARATION_ATOMIC_CUTOVER_PROCEDURE_20261224.md`), because `supabase db push` is blocked by 143 historical ledger discrepancies (see `NATIVE_PREPARATION_LEDGER_DISCREPANCY_MAINTENANCE_ISSUE_20261224.md`). Executed by the owner in their own terminal; the assistant never handled the database password.

## 1. Approved sources (all verified on `main` 3c4a968b before execution)
| Item | SHA-256 |
|---|---|
| migration `20261223210000_eaushadhi_native_manual_preparation.sql` | `6b7b54094c4dcc7a0e456919143e8d8b5755a48dc049582e1fa36c83c66fd18f` |
| `eaushadhi-qc-report-verify/index.ts` | `2509399bba08f5957e4cc3b954b600c1273f008a187d47e011cb4afb0ff87bbe` |
| `eaushadhi-support-doc-verify/index.ts` | `f2d9ec32b31abd278eba820b4c0009bbc5104ccae3b09f729378710cee824d7e` |
| `native-preparation-atomic-apply.sql` | `7e0b6b81c6e2b48a0b65ceaaae1055c18a91c6062e94b14447f5eda7393155cb` |
| `run-native-preparation-cutover.ps1` | `27451664c3883733a4c946474cb3cbeff3cd698947257ff50c2825488dcf79a1` |
| `rollback_to_pre_image_pre_data_only.sql` | `8aba2381e67c21bc5e9fba38fe8df326f8c28634ef5233fc73a7a2ce21afb8e4` |

## 2. Pre-checks (read-only, immediately before apply, write freeze in effect)
Five per-kind digests equal the reviewed capture (156 functions `8a79fed4…`, 24 policies `90fb2554…`, 26 tables `c8ff97d7…`, 61 triggers `e20301e9…`, 2 views `d65da775…`); ledger 959 rows, tip `20261223193000`, new version absent, ledger digest `f035311dd79e4c669414cf238c061e17`; row-preservation capture: 59 regulatory tables, 85 663 rows, overall `c90ba91b7fbca2015e695d6014afe7ce`; 4 active role grants; responsibility-setting table absent.

## 3. Execution
Two earlier attempts failed at login (`password authentication failed`) before any transaction began; production was verified unchanged after each (959 rows, tip unchanged). After the owner reset the database password the run printed `-- COMMITTED: migration 20261223210000 applied and registered atomically` and `psql finished with exit code 0`.

## 4. Post-image acceptance (read-only)
* **Ledger:** 960 rows; tip `20261223210000`; new row = (`20261223210000`, `eaushadhi_native_manual_preparation`, all other columns NULL). Digest of every other row = `f035311dd79e4c669414cf238c061e17` = the pre-image: **historical ledger unchanged apart from the single new entry**.
* **Data preservation:** 59 tables / 85 663 rows, overall digest `c90ba91b7fbca2015e695d6014afe7ce` = pre-capture (per-table row counts and digests identical, excluding only the five added columns and the new setting table). Dossiers 931.
* **Structure:** `verify_production_post_image_readonly.sql`: expected 237, **missing 0**; none of the 34 replaced/added functions differs from the POST manifest. 20 differs and 75 extra are the documented production-only/non-catalog objects of cutover doc 6.1 (14 unmodified functions, `eaushadhi_portal_entry_gate`, `eaushadhi_qc_preparation_event`, plus the three modified tables and the readiness view whose production-only columns/deparse the reduced catalog cannot reproduce). Counts: functions 156 to 195 (+41 −2), tables 26 to 27, triggers 61 to 64, policies 24, views 2. The 12-argument `rpc_eaushadhi_product_review_save` and 8-argument `rpc_eaushadhi_correct_working_source_line` are gone; the 16-argument and 9-argument forms remain. Added columns present: `source_composition_line.line_origin` and the four `selected_*_term_id` on `eaushadhi_product_review`.
* **Responsibility:** `eaushadhi_responsibility_enforced_v1()` = false; setting row `enforced=false`; forced RLS on, no client table grants; role grants unchanged (4 active / 4 total, none of the new responsibility roles).
* **Security:** `rpc_eaushadhi_require_responsibility_v1` executable by `postgres`, `authenticated`, `service_role` only; `eaushadhi_responsibility_enforced_v1` by `postgres`, `service_role`; no `anon`/`authenticated` execute on any byte-check recorder wrapper. Supabase advisor additions: the setting table "RLS enabled, no policies" (intended) and the `authenticated` SECURITY DEFINER notice for the require-responsibility function (intended, same pattern as the existing permission RPCs); no other new findings attributable to this change.
* **Readiness:** `v_eaushadhi_server_readiness_v1` returns 931 rows. Client compatibility: the legacy call shapes resolve to the retained 16- and 9-argument functions.

## 5. Edge functions (CLI 2.48.3, `--use-api`, JWT verification on, no prune)
`eaushadhi-qc-report-verify` ACTIVE v3 (was v1), `verify_jwt` true, ezbr `8a91fc11…`; `eaushadhi-support-doc-verify` ACTIVE v4 (was v2), `verify_jwt` true, ezbr `6b0d0b1a…`. The deployed qc-report-verify source contains the new QC_EDITOR responsibility check. An unauthenticated POST to each returns 401. No other function changed.

## 6. Not done, by instruction
Enforcement remains OFF; no role assigned; no backfill; no portal operation; no client/UI change; the 143 historical ledger discrepancies are untouched (separate maintenance issue). The write freeze is lifted only by the owner.
