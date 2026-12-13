# Debtor KYC server delivery, 13 December 2026

This branch starts from `main` at `2807212c5556e5e4e484ad567907f750a8f3ebf4`. It carries byte-identical copies of the two SQL prerequisites from PR #609 at `74bd1f3edc701be3feada834cba352f5ba038146` and a forward server migration. Merge the server prerequisites before the client integration. PR #609 can then retain the migrations through its base and drop any redundant guard entries. PR #604 is a historical audit checkpoint.

## Production deployment and migration history

Supabase project `qhmoqtxpeasamtlxaoak`, PostgreSQL 17.4, 13 December 2026.

| Version | Purpose | Verified production outcome |
|---|---|---|
| `20261212150000` | Workbench live contract snapshot | Authenticated history repair after definition, signature and ACL parity. |
| `20261212151000` | Electron and PWA registration | Authenticated history repair after both module routes and catalogue settings matched. |
| `20261213044532` | Final server package | Exact SQL applied via Supabase migration tooling and recorded under the repository version. |

The two prerequisite SQL files were already reflected in the live database. Their history rows were recorded with byte-identical SQL through the authenticated production connector after parity checks. The local CLI lacked a linked credential. The DDL migration tool applied the unmodified forward file in its migration transaction and emitted history version `20261213064904`. After confirming its full stored SQL against the repository SHA-256, a separate history-only transaction changed the generated version to `20261213044532`. The generated version no longer exists. The forward SHA-256 is `c13cef32fe32de199261049a47eced6e89119bd2713d9f8f8ce600f571c86c5c`.

Production population was identical before deployment and after acceptance. There are 1,900 canonical debtors, 1,505 ACTIVE VERIFIED, 353 DRAFT and 42 without profiles. Marketing has 395 pending. The closure fixture left no debtor, audit row or permission assignment. PostgreSQL identity sequences can advance even when a fixture is rolled back. Centralized recovery is closed.

## Permissions and capabilities

| Operation | Server permission |
|---|---|
| Register and profile reads | Standalone Debtor KYC View Only or Full Use, or EI entry plus KYC view |
| Ordinary unverified profile edits | Standalone Full Use, or EI entry plus KYC edit |
| Verify, activate, inactivate | KYC edit plus Debtor Lifecycle edit |
| Reopen or edit a protected record | KYC edit plus Verified Profile Amendment edit |
| Create canonical identity or reconcile a ledger master | KYC edit plus Identity Management edit |
| Read Tally master queue | KYC view plus Identity Management view |
| Maintain existing classification masters | Classification Master Management edit through authorized module entry |
| Existing alias activation/deactivation | Identity Management edit through authorized module entry, with revision and reason |
| Register or add aliases using outstanding observations | Existing identity grants plus EI Finance view |
| Commercial debtor selector and term reads | Commercial Terms view through authorized module entry |
| Commercial term edits | Commercial Terms edit through authorized module entry |
| Read audit history | Audit History view plus the permission for the requested entity |
| Export | KYC view plus KYC Export view or edit |

The assignable targets `role:ei-debtor-amendment` and `role:ei-debtor-export` use the existing target catalog and are returned under `specialized.amendment` and `specialized.kyc_export` in `ei_capabilities()`. Standalone module access does not grant EI entry or lenses. Standalone View Only is read-only for KYC profile, lifecycle, amendment and canonical identity operations. Explicitly assigned master, commercial and existing alias-maintenance permissions operate under their own rights. This migration assigns no rights to any user.

## Read and export contracts

`ei_debtor_kyc_register_page` takes the same named and typed arguments as the existing 16-argument register. Defaults are search empty, page limit 50 (maximum 200), offset 0, sort `name_asc`, geography IDs null, partition/lifecycle/verification/completeness `all`, missing selectors empty, and missing mode `any`. Accepted sorts are name, completeness, or updated time in ascending or descending order. Lifecycle accepts `all`, `ACTIVE`, `DRAFT`, `INACTIVE`, `NO_PROFILE` and `PENDING`. The partition, verification, completeness, geographical and missing-field rules are shared with the existing register. Balance sorts and `UNMAPPED` produce `22023`.

The response is `{rows,total_rows,summary,filtered_summary,permissions}`. Rows contain canonical ID and name, identity matching keys, geography/classification IDs, profile-presence and status, validity, update timestamp, missing-field arrays and counts, and classification-completion percentage. Counts use canonical rows. The KYC route never reads the Finance input and excludes the Finance row fields. `summary.unmapped` stays zero and `permissions.finance` stays false in this contract for compatibility. All existing analytical callers can continue using `ei_debtor_register_page` with their existing EI Finance controls.

`ei_debtor_commercial_lookup(p_search text,p_limit integer default 25)` returns an array of `{debtor_id,display_name}` ordered by name and ID. The search is case-insensitive over canonical and business names, with exact textual ID matching. Search length is 2–200 characters and limit is 1–50.

`ei_debtor_kyc_export` accepts the same arguments as the KYC register except `p_limit` and `p_offset`. It returns `{row_count,csv}` for the complete filtered result, with a maximum of 10,000 records. A larger result fails with `54000`. The transaction captures the filtered result and allows export of the complete register, current selections, pending, verified, incomplete classification and missing-field subsets.

The fixed column order is debtor ID, debtor name, Region, Godown, State, District, Area, Debtor Type, lifecycle, verification, classification validity, contact person, phone, alternate phone, email, address, postal code, GSTIN, missing fields and last update timestamp (UTC). The server emits a UTF-8 BOM, CRLF, doubled quotes and quoted cells. Null fields produce empty cells. The server prefixes formula-like values and Excel-sensitive identifier fields with an apostrophe. Use an Excel text import if retaining exact digit sequences or the original textual representation matters. The audit records actor, timestamp and row count. It does not retain searches or exported values.

## Profile edits and identity

`ei_debtor_save` preserves its six named arguments and adds `p_action='REOPEN'`. Use the current revision and reason with null class and profile arguments for a reopen. Material amendments change the record to REVIEW, set `profile.amendment_open`, and preserve ACTIVE while the classification remains valid. An authorized amendment user may edit while the record is open. Ordinary Marketing cannot edit a reopened record, including bulk classification implemented through Save. A lifecycle supervisor submits a separate status-only verification with `p_profile={"verification_status":"VERIFIED"}`. It closes the amendment. Lifecycle-only changes continue through ACTIVATE and INACTIVATE. Omitted optional fields are kept and explicit JSON null clears them. Old and new values, actor, timestamp and reason are recorded in the existing audit history.

`ei_debtor_create(p_name text,p_reason text)` creates a permanent canonical ID and a revision-1 UNVERIFIED DRAFT, or returns `{"status":"duplicate","candidates":[{"debtor_id":…,"display_name":…}]}`. Success returns `{"status":"created","debtor_id":…,"revision":1}`. Search the KYC register first for potential duplicates and inspect exact candidates from the create response. Exact normalization trims and lowercases the name and checks canonical names, business names and reserved aliases. Creation serializes against the existing Tally registration and master reconciliation paths. Application identities use `identity_source=APPLICATION`, a canonical name and a null `ledger_name`. Source-discovered identities are `TALLY`. An actual linked ledger lives in the existing alias table. The server never creates a synthetic alias or automatically merges identities.

## Tally master intake and reconciliation

Production ETL ran 270 `PARSE_GROUP_OUTSTANDING` jobs in the previous 30 days. The existing observation function reads names from `tally_group_outstanding_snapshot`. Recent ETL job types and the production catalog did not show a complete stable-ID debtor ledger master. The outstanding parser refreshes observations and does not create canonical debtors. New ledgers in the outstanding source can remain unmapped until registered or linked. Zero-balance discovery has no verified production source.

The server intake `ei_debtor_tally_master_observe(p_company_key text,p_ledger_key text,p_ledger_name text)` is restricted to `service_role`. It accepts stable company and ledger keys from an authoritative master feed and repeats identical observations without advancing revision. It never reads balances or creates debtors. The office importer `tools/tally-agent-canonical/scripts/debtor_master_intake.py` validates a company-scoped manifest whose only ledger fields are `ledger_key` and `ledger_name`. Run a validate-only pass first. After the owner verifies a Tally export with stable company/ledger GUIDs, debtor-group ancestry, and an independently known zero-balance ledger, supply the test project ref and use the office secret store binding `SASV_KYC_ETL_SERVICE_KEY`. Run an office pilot before scheduling the job. The importer safely retries the same manifest if transport fails. The Tally-side extraction and scheduler still need office validation and deployment.

`ei_debtor_tally_master_pending(p_search text='',p_limit integer=50,p_offset integer=0)` returns `{total_rows,rows}`. Each row contains company key, ledger key, ledger name, revision, previously linked debtor ID if present, and exact canonical candidates. `ei_debtor_tally_master_reconcile(p_company_key text,p_ledger_key text,p_revision bigint,p_debtor_id bigint,p_reason text)` links the explicitly selected canonical ID, or allows creating a TALLY-origin draft when the ID is null and there are no existing candidates. Its result is `{debtor_id,revision}`. Multiple source IDs for the same ledger name are blocked because the analytical alias key is global. A stable ID cannot be reassigned. Name changes return to pending, require explicit review, and preserve previous aliases. Master reconciliation adds audit evidence alongside the existing alias history.

## Error codes

| SQLSTATE | Client handling |
|---|---|
| `42501` | Refresh capabilities and disable the denied action |
| `22023` | Show validation or invalid transition feedback |
| `23505` | Resolve identity or alias collision through controlled reconciliation |
| `23514` | Resolve classification hierarchy validity before retrying |
| `40001` | Fetch the latest revision and reconcile pending changes |
| `54000` | Narrow the export filters |

## Approved scope boundaries

Region and Godown are read-only within Debtor KYC. Their identifiers and region links support sales attribution, forecasting, inventory, distribution, KYC geography, commercial terms and reporting. Write governance belongs to a separate application-wide master-management workflow. Existing KYC classification continues to use the shared catalogue.

The Tally master queue, intake and reconciliation contracts are live. The authoritative office extractor, zero-balance discovery verification and scheduler belong to a separate ETL package. They are independent of application-origin debtor creation. There is no automatic Tally registration or office feed activation in this delivery.

## Acceptance and security review

The original 30/30 and 20/20 receipts were recovered from [the earlier workbench implementation record](https://github.com/Brahmadathanu/sasv-workspace-dev/blob/74bd1f3edc701be3feada834cba352f5ba038146/docs/executive-intelligence-r2/debtor-kyc/WORKBENCH_IMPLEMENTATION_20261212.md). The exact SQL Editor scripts and per-test result list were unavailable. The 53 reconstructed checks exercise the documented roles, no-access and revoke cases, search, filter/count and paging behavior, stale revisions, lifecycle and reopening, writes, audit and export evidence, and the deliberately isolated KYC results. The original timings, fixture choices and individual assertion labels cannot be reproduced verbatim.

- The established PostgreSQL suite passed 134 assertions, including four two-session checks. The server replay suite passed 44 checks covering prerequisite replay, clearing optional fields, valid ACTIVE reopening, protected amendments, staged Tally reconciliation, canonical duplicate contention and legacy Finance behavior.
- `supabase/tests/mis_g7/debtor_kyc/closure_acceptance.sql` passed 53 checks in the deployed database using a rolled-back synthetic principal and debtor. It returned aggregate results only. The 1,900-row register took 61.49 ms. Complete CSV generation took 402.76 ms for 1,900 accepted records plus one uncommitted fixture. These are single SQL samples.
- Live ACLs denied anonymous execution of all scoped RPCs. Direct KYC storage and the two private register executors were inaccessible to authenticated users. The Tally master intake was executable by `service_role` and unavailable to ordinary users. The public KYC entry points require their explicit capabilities and skip the Finance input. The KYC register excluded financial fields and the filtered CSV was byte-identical before and after granting the synthetic actor Finance.
- Both KYC client entry points in PR #609 require the integration handover before publication. The legacy EI analytical register retains its separate Finance contract. [Server PR and hosted checks](https://github.com/Brahmadathanu/sasv-workspace-dev/pull/614/checks)
