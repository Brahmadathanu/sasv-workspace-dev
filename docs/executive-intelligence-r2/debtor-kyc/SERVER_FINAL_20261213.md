# Debtor KYC server delivery, 13 December 2026

This branch starts from `main` at `2807212c5556e5e4e484ad567907f750a8f3ebf4`. It carries byte-identical copies of the two SQL prerequisites from PR #609 at `74bd1f3edc701be3feada834cba352f5ba038146` and a forward server migration. Merge the server prerequisites before the client integration. PR #609 can then retain the migrations through its base and drop any redundant guard entries. PR #604 is a historical audit checkpoint.

## Production and migration history

| Version | Purpose | Production status at audit |
|---|---|---|
| `20261212150000` | Workbench live contract snapshot | Function definitions present. History entry absent. |
| `20261212151000` | Electron and PWA registration | Both routes present. History entry absent. |
| `20261213044532` | Proposed server package | Pending production preflight and deployment. |

The snapshot matches the two live `pg_get_functiondef` definitions after normalizing CRLF to LF and trimming the trailing newline. The live register has a single 16-argument signature and execute grants to `postgres` and `authenticated`. The capability helper also grants execute to `service_role`. The snapshot drops the 11-argument signature without CASCADE and requests a PostgREST schema refresh. The register and capability source hashes in the earlier receipt describe LF-normalized bodies. Raw production `prosrc` hashes are `22274ca2066b154be39f84d0a1192bb6` and `03096713fa93dc0777b068d60d997ed8` respectively.

Live read-only check found 1,900 debtors, 1,505 ACTIVE VERIFIED, 353 DRAFT (73 REVIEW and 280 UNVERIFIED), and 42 with no profile. Pending Marketing completion is 395. Centralized recovery is closed.

Use the established authenticated Supabase CLI workflow to mark the first two migrations applied after verifying that the linked project is `qhmoqtxpeasamtlxaoak`. Verify with `supabase migration list --linked`. Do not replay either prerequisite in production. The forward migration must be applied transactionally under its exact version after preflight and checked against the production population, RPC ACLs and rollback-only acceptance cases.

```sh
supabase migration repair --status applied 20261212150000 20261212151000
```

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

## Remaining shared master work

Regions and Godowns are shared by sales attribution, forecasting, inventory, distribution, KYC geography, commercial terms and reporting. Sales aliases and facts depend on stable Godown IDs and region links. Classification and inventory routing contain explicit IK/OK dependencies. In production both tables still have broad authenticated CRUD policies. The MRP master-data console has separate governed Godown write RPCs. Its existing update takes code and region and has no expected revision argument. Enabling KYC edits alone would leave those routes open and could invalidate classifications or change historical attribution. A shared-master change needs a coordinated policy for region topology, stable identifiers and aliases, removal of direct write access, and migration of the existing MRP edit contract to revisioned writes. This branch does not expose shared master writes or activation changes.

## Test and deployment status

The existing legacy test entry point is `supabase/tests/mis_g7/debtor_kyc/run.sh`. The new entry point, `run_server_final.sh`, replays the prerequisites twice on isolated PostgreSQL and checks capability and register definitions plus the server migration with synthetic rollback-only tests. The final suite covers permissions, explicit clearing, verified protection, stale revisions, alias authorization, source reconciliation, commercial lookup, export, audit evidence and analytical projection. Local PostgreSQL 17.12 passed 134 existing assertions (including four two-session cases) and 44 new checks. The 1,900-row sample returned the filtered page in 57 ms and generated the complete CSV in 290 ms. These are isolated SQL timings. The first hosted `EI R8 State and sorting` run passed both PostgreSQL steps. The subsequent safeguard step identified a separate exact-blob allowlist for EI server files. The server branch now carries both kinds of pins.

The prepared migration has not been applied to production. There has been no post-deployment population or RPC acceptance check. Shared-master dependency tests, the owner’s complete original 50-test acceptance pack, and the actual office master feed remain open.
