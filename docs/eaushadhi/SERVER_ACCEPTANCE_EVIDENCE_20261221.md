# e-Aushadhi server acceptance evidence — 21 December 2026

Scope: PR #661, production receipt commit `c5102cad`. Read-only; no migration, deployment, permission change or data write.
Evidence labels: **PROD** = live production, read-only; **LOCAL** = disposable PostgreSQL 16 fixture (`00_fixture.sql` + both migrations, then suites 04/12/13); **REPO** = committed artefact.

## A. Historical grants reconciliation

**Oracle recovered.** `supabase/tests/eaushadhi/13_production_authorization_compat.sql` (REPO, commit `7d319a8`) embeds the 143 production md5 rows captured read-only on
2026-12-20 with `catalog/grants_fingerprint.sql`, i.e. **before** deployment (38 col_priv, 38 rel_priv, 38 rel_owner_rls, 19 fn_exec, 4 role_attr, 3 role_member, 3 schema_priv).
This is a genuine pre-deployment production observation (per-object md5 only; the underlying ACL text was not archived).

**Comparison with current production** (`PRODUCTION_GRANTS_20261221.tsv`, 295 rows): all 143 oracle rows are present and equal → **143/143 PASS**. Current-only rows = 152:

| Group | Rows | Account |
|---|---:|---|
| `fn_exec` outside the 19 modelled | 138 | production-only functions: the 13 hardened legacy RPCs, 6 new app RPCs, 3 verifier functions, and legacy RPCs/internal objects outside the fixture (production has 142 e-Aushadhi functions vs 19 modelled) |
| `default_acl` | 9 | platform roles / `supabase_admin` default ACLs; not reproducible in a disposable cluster |
| `role_member` | 5 | `postgres`, `supabase_storage_admin` memberships |

Limitations (stated, not papered over):
- The 13 hardened RPCs are not among the 19 oracle function rows, so **no historical per-row observation of their pre-hardening ACL exists**. The only pre-deployment evidence is the migration header ("13 live `rpc_eaushadhi_*` functions found with anon EXECUTE", REPO) and Suite 13's assertion that the migration list equals them. That is fixture/migration-derived, not a historical row.
- Newly introduced RPCs have no historical row by definition; their expected ACL (service_role-only / authenticated, never anon/PUBLIC) is fixture-derived (Suite 12/13).
- The documented `public.v_product_details` divergence (table locally, `security_invoker` view in production) affects local runs only; production rows equal the oracle.
- Owner names, ownership and default ACLs were normalised by the fingerprint (`OWNER`); the fingerprint is not an ACL-text diff.

Current-state checks (PROD, `has_function_privilege`): hardened 13 → anon 0 / authenticated 13 / service_role 13; all 108 `public.rpc_eaushadhi_*` → anon 0, PUBLIC ACL 0; `support_doc_byte_check_target_v1`, `support_doc_record_byte_check_v1`, `qc_report_record_byte_check_v1` → service_role only.

## B. Permission acceptance

| Check | Expected | Actual | Result | Evidence |
|---|---|---|---|---|
| Anonymous rejection | SQLSTATE 42501 | `SET LOCAL ROLE anon`, calling readiness, summary, verifier target: all 42501 (DO block, intentionally rolled back) | PASS | PROD; also Suite 04 E13 (45 assertions) LOCAL |
| Authenticated cannot call verifier target | 42501 | 42501 | PASS | PROD; Suite 12 LOCAL |
| Viewer reads readiness / inventory / summary | succeeds | succeeds | PASS (LOCAL only) | Suite 04 E12 (inventory, summary); ad-hoc seeded viewer readiness(401) OK |
| Viewer rejected from both mutation RPCs (`prepare_stage_rows_v1`, `register_supporting_document_v1`) | 42501 "permission is required" | 42501 | PASS (LOCAL only) | Suite 04 E12 |
| Verifier recording functions service-role only | only service_role EXECUTE | PROD ACL as above; Suite 12 (22 assertions) + Suite 13 (8) pass | PASS | PROD + LOCAL |
| Viewer behaviour on production | needs viewer-only account | none exists (3 editors, 0 viewer-only, receipt) | BLOCKED (substituted by LOCAL fixture; labelled) | receipt |

## C. Edge Function operational acceptance (procedure; not executed)

Function `eaushadhi-support-doc-verify` (ACTIVE v1, `verify_jwt` true). Run from the owner's PC; JWTs are obtained and held in memory only, never printed, logged or committed.

Prerequisites: Node 20+, `@supabase/supabase-js`, project URL and publishable (anon) key from the dashboard (public values), one editor and one viewer-only login. A viewer-only login does not exist today; creating one is a permission change requiring owner authorization — otherwise test 2 stays BLOCKED.

```js
// accept-http.mjs — prompts for passwords without echo; prints only status + code
import { createClient } from '@supabase/supabase-js';
import readline from 'node:readline/promises';
const URL = process.env.SUPABASE_URL, KEY = process.env.SUPABASE_ANON_KEY; // public values
const fn = `${URL}/functions/v1/eaushadhi-support-doc-verify`;
async function secret(q){ const rl=readline.createInterface({input:process.stdin,output:process.stdout,terminal:true}); rl._writeToOutput=()=>{}; process.stdout.write(q); const a=await rl.question(''); rl.close(); process.stdout.write('\n'); return a; }
async function token(email){ const c=createClient(URL,KEY,{auth:{persistSession:false}}); const {data,error}=await c.auth.signInWithPassword({email,password:await secret(`password for ${email}: `)}); if(error) throw new Error('login failed'); return data.session.access_token; }
async function call(jwt){ const r=await fetch(fn,{method:'POST',headers:{'content-type':'application/json',apikey:KEY,...(jwt?{authorization:`Bearer ${jwt}`}:{})},body:JSON.stringify({product_id:999999999,asset_id:999999999})}); const b=await r.json().catch(()=>({})); return `${r.status} ${b.code??''}`; }
console.log('1 no JWT        expect 401           ->', await call(null));
console.log('2 viewer JWT    expect 403 FORBIDDEN ->', await call(await token(process.env.VIEWER_EMAIL)));
console.log('3 editor JWT    expect 404 SUPPORT_DOCUMENT_NOT_CURRENT ->', await call(await token(process.env.EDITOR_EMAIL)));
```
Run: `SUPABASE_URL=… SUPABASE_ANON_KEY=… EDITOR_EMAIL=… VIEWER_EMAIL=… node accept-http.mjs`. The nonexistent pair `999999999/999999999` fails in the target lookup before any download or write, so test 3 records nothing. Test 1 is rejected at the gateway (may carry no `code`).
Mocked equivalents already pass (REPO `scripts/eaushadhi-server-support-doc-verify.test.mjs`, 401/403/404 cases) but are not live evidence.

### C2. Controlled real-PDF and replaced-object procedure (NOT authorized; do not run without separate owner approval)

Prerequisites: written owner authorization naming the product and file; an editor login; a non-production-significant PDF (`%PDF-` header, ≤ 20 MiB) with known SHA-256; Product 262 is **not** to be used unless owner names it; ability to read `regulatory.audit_event` and storage object metadata.
1. Upload the PDF to the supporting-document bucket path through the existing client upload path; register it with `rpc_eaushadhi_register_supporting_document_v1` (claimed SHA-256 = locally computed). Expect `integrity_status = UNVERIFIED_BYTES`.
2. Call the Edge Function with the editor JWT → expect 200, `VERIFIED_BYTES`, computed SHA-256 = claimed; audit row with `product_id` and `actor_user_id`; second call → 200 `already_checked`.
3. Replaced-object case (second disposable asset): register, then overwrite the storage object with different bytes; call → expect 409 `OBJECT_CHANGED`; readiness projection reports `OBJECT_CHANGED`. Deleted object → 409 `OBJECT_MISSING`. Non-PDF bytes → 422 `NOT_A_PDF`, nothing recorded.
4. Audit evidence: capture the `audit_event` rows, `metadata_json.integrity_status`, storage object id/version, and readiness before/after for the product.
5. Cleanup: supersede/deactivate the test assets per the documented document lifecycle, delete the test storage objects, record that the product's readiness returned to its pre-test state; audit rows are retained (append-only). Any portal interaction is out of scope.

## Summary

| # | Item | Result |
|---|---|---|
| A | 143-row pre-deployment oracle vs production | PASS 143/143; hardened-13 pre-state historically unobserved per row (limitation) |
| B | Anon 42501 (prod), service-role-only verifier (prod+local), viewer read/mutation (local) | PASS |
| B | Viewer on production | BLOCKED – no viewer-only account |
| C | HTTP 401/403/404 live | BLOCKED – requires owner-run (procedure above); 403 also needs a viewer-only login |
| C2 | Real-PDF / replaced-object | NOT AUTHORIZED – procedure prepared only |

Genuine server defect remaining: **none established**.
Owner action: run `accept-http.mjs` (and authorize a viewer-only test login, or accept the local viewer evidence for that item).
