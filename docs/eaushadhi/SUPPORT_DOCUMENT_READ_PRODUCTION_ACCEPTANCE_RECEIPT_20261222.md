# E-Aushadhi support-document read: production server acceptance receipt (22 December 2026)

Status: SERVER DEPLOYED AND ACCEPTED on the checks below. Programme baseline 46% unchanged; no work-package completion is claimed. Authority: owner authorization recorded in section 12 of `SUPPORT_DOCUMENT_READ_SERVER_RECEIPT_20261221.md` (PR #668, merge commit `e31b0538946ffc5216ddba8efc2d6e2ebf3862a0`).

## 1. Scope of this execution
Deployed exactly two migrations to project `qhmoqtxpeasamtlxaoak` (sasv-workspace) with the isolated Supabase CLI procedure of `SERVER_FINAL_CONTRACT_20261220.md` section 13: `20261221150000` and `20261221160000`.
Not done, as instructed: no migration repair, no `--include-all`, no historical replay, no direct ledger write, no portal or evidence writes, no Edge Function redeployment, no client deployment, no Electron release. PR #665 untouched.

## 2. Pre-deployment verification
| Item | Result |
|---|---|
| Git blob `20261221150000_eaushadhi_extend_product_readiness_document_detail.sql` (from the merge commit, and `git hash-object` of the deployed workspace file) | `d45b3bfdd6a56e8968e6c44a87285228e64e4fa3` (matches; 10,801 bytes) |
| Git blob `20261221160000_eaushadhi_canonical_uniqueness_and_integrity_resilience.sql` (same two checks) | `3a80c1ea011a76b4e2cd149e35a791f2554cd448` (matches; 46,718 bytes) |
| Isolated workspace | `D:\claude-sessions\ea-deploy-20261222`: `supabase init`, `link` (temporary login role), `migration fetch --linked` (ledger aligned: 950 fetched files, latest remote `20261221120100`), then only the two files copied from the merge commit |
| Dry run (`db push --linked --dry-run`) | listed exactly the two versions and nothing else |
| Live ledger before | latest `20261221120100` |
| Seven function MD5s before (`pg_get_functiondef`) | all equal receipt section 5 production values (readiness `679616bb…`, registration `8d25b41d…`, state `a94db311…`, others unchanged) |

## 3. Deployment
`supabase db push --linked` applied exactly `20261221150000` then `20261221160000`; no errors. `supabase migration list --linked` shows both with Local = Remote.

## 4. Post-deployment checks
| Check | Result |
|---|---|
| Ledger | latest `20261221160000`; 952 entries; the two new versions present, nothing else added |
| `rpc_eaushadhi_product_readiness_v1` | MD5 `203bfeabb1a898b85314b59671a8e821` = expected |
| `rpc_eaushadhi_register_supporting_document_v1` | MD5 `92602d18249e22de1a22a66e67e27c23` = expected |
| `regulatory.eaushadhi_support_doc_state_v1` | MD5 `efd36883a11071b130865d94f1c139bf` = expected |
| Unchanged functions (`require_permission`, byte_check_target, record_byte_check public and regulatory) | MD5s identical to pre-deployment (`daa4d6c1…`, `26108e2a…`, `689b0c81…`, `e9090146…`) |
| Function attributes | all `SECURITY DEFINER`, search_path as before; state function and readiness RPC STABLE |
| ACLs | anon and PUBLIC have no EXECUTE on the readiness RPC, registration RPC, verifier RPC or byte-check target. `authenticated` has EXECUTE on readiness, registration and `require_permission` only; verifier RPC and byte-check target are not executable by `authenticated`. Grants otherwise as in the earlier ledger state (`CREATE OR REPLACE` preserves ACLs) |
| Withdrawn standalone read RPC | still absent (0 matches) |
| Canonical counts | readiness view 931 rows = 931 distinct products; partition MISSING_DATA 930, EXECUTION_BLOCKED 1 (unchanged) |
| Viewer read (signed-in claims, existing readiness RPC, Product 262) | succeeds; `supporting_document_detail` = `applies: true, current: null, history: [], available: true, unavailable_reason: null` (Proprietary without evidence) |
| Editor read (Product 262) | identical detail to the viewer |
| Classical product (Product 1) | `applies: false, current: null, history: [], available: true` |
| No-permission user | denied with `42501 e-Aushadhi Automation permission is required` |
| Product 262 | `EXECUTION_BLOCKED`, blockers `AMBIGUOUS_SAVE_UNRECONCILED` and `SHELF_LIFE_SUPPORT_DOCUMENT_MISSING`; unchanged |
| Verifier status | record/target ACL and definitions unchanged; no worker run performed |
| No production writes | `regulatory.audit_event` has 0 rows since the deployment window (latest event `2026-10-31 15:15 UTC`); no support-document registration or verification performed |

The read checks were run through the execute-SQL connector with the viewer, editor and no-permission user ids set as JWT claims inside a single read-only statement; no credential was used or typed and nothing was written.

## 5. Limits of this evidence (stated, not hidden)
- The readiness view's MD5 computed here by `pg_get_viewdef` (`452eabf63896200f2126374e4548c3cf`) uses a different method from the package's value (`3bbb296c…`), so it is not compared. Its effect is verified instead: one row per product (931/931) and unchanged partition counts.
- A literal browser session in the PWA was not performed; the claims-based RPC reads above stand in for it. Operator acceptance remains separate.
- `regulatory.document_asset` (2 rows) and `regulatory.product_document` (1 row) were counted after deployment only; no pre-deployment count was taken by this execution. The earlier baseline records no supporting-document mappings, and the audit table shows no activity. This is consistent with pre-existing rows but does not independently establish their pre-deployment count or provenance.
- The workspace was deployed from the merge commit's blobs, and `main` has since advanced (`ecc569b5`, docs only).

## 6. Conclusion
Production server closure for the support-document read extension and the D1/D2 corrections is **accepted** on the checks above. No discrepancy was found.

Still separate operational gates (not performed here): real PDF byte verification, changed-object fixture, Product 262 read-only portal reconciliation, signed-in PWA/Electron/WP09 acceptance, and the final client integration on #665.

## 7. Independent verification (ChatGPT, as relayed by the owner)
Recorded as reported, not re-executed by the deploying session: both exact migration versions; all seven ledger statements matched against the approved source files; seven function fingerprints matched; readiness view access restrictions preserved; 931 unique products; unchanged status partition; ACTIVE verifier version 2 with JWT enabled. The limitations in section 5 and the operational gates at the end of section 6 stand unchanged.
