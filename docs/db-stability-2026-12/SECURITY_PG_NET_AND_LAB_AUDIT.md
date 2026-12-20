# Security hardening audit — pg_net `net` schema and `lab.fn_validate_current_active_spec` (2026-12-20)

Read-only evidence; **no payload was read** (only catalog metadata and row counts). The lab ACL correction was applied on 2026-12-20; pg_net audit remains read-only.

## 1. pg_net (`net` schema), extension 0.14.0
**Grants (production):** schema `net` owned by `supabase_admin`, `USAGE` to `PUBLIC`, anon, authenticated, service_role, postgres, supabase_functions_admin. Tables `net.http_request_queue`, `net._http_response` (both UNLOGGED, owner `supabase_admin`, no RLS): `ALL` to `PUBLIC`; sequence `http_request_queue_id_seq` `rwU` to `PUBLIC`. `net.http_get/post/delete` are SECURITY INVOKER (0.14.0; the public docs still say SECURITY DEFINER), so any caller needs INSERT on the queue and USAGE on the sequence: **the PUBLIC table grants are functionally required** for every non-owner role that calls pg_net, including `postgres` (cron).

**Who can change them:** `postgres` is neither owner nor `supabase_admin` member and holds schema `USAGE` without grant option, so it **cannot** revoke or alter these privileges. Only Supabase (supabase_admin) can. Per the official docs (pg_net page): the extension manages its own schema; `pg_net.ttl` (6 h) is the only documented hardening-related setting and changing it needs Support-granted `ALTER SYSTEM` rights. The docs document no per-role restriction mechanism, and `extensions.grant_pg_net_access` (event trigger) is the platform's own grant logic.

**Dependencies found:**
| Kind | Finding |
|---|---|
| Cron | job 15 `cleanup_raw_nightly`: one `net.http_post` per day to the `cleanup-raw` Edge Function, header `Content-Type` only, no body, no Authorization header. The **only** pg_net caller (`pg_stat_statements`: 1 call since the last restart). |
| Functions/triggers/views | none reference `net.http_*` (only the platform function `extensions.grant_pg_net_access`). No Database Webhook triggers. |
| Client / PostgREST | `net` is not an application schema; no repo client code references it. |
| Extension worker | pg_net background worker needs its own access; platform-managed. |

**Exposure assessment (metadata only):** both tables hold **0 rows** now (UNLOGGED, wiped by the 19 Dec crash recoveries, 6 h TTL). Job 15's request carries no credential or business data. So **no sensitive data is currently exposed**. The exposure is potential: the Supabase-recommended pattern (docs, "Scheduling Edge Functions") puts an `Authorization` header in `net.http_post`; any such future call would be readable for up to 6 h by every role with DB access (including anon via direct SQL), and any role with DB access can enqueue outbound HTTP requests. Practical reach for anon/authenticated is limited because they only reach the database through PostgREST, which does not expose schema `net`; the realistic risk applies to **direct DB logins** (e.g. a monitoring role).

**Recommendation (evidence-backed, preserves function):**
1. Do **not** attempt revokes (impossible for `postgres`; would also break job 15 and platform webhooks if done by Supabase carelessly).
2. Ask Supabase Support (text added to `SUPABASE_SUPPORT_REQUEST.md`) to confirm whether the PUBLIC grants on `net.*` are intended for 0.14.0 and whether they can supply a supported hardening (e.g. per-role grants to `postgres, service_role, supabase_functions_admin, anon, authenticated` instead of PUBLIC, plus REVOKE of PUBLIC on the tables and schema) without breaking Database Webhooks and cron+pg_net.
3. Operational rule until resolved: **never put credentials in pg_net headers or bodies**; job 15 should keep relying on the Edge Function's own authorisation (live deployed v6 reviewed: verify_jwt=false, no handler authentication, uses service role to list and delete aged storage objects; publicly triggerable. Do not invoke for testing; separate authenticated scheduler redesign required).
4. `monitor_ro` stays NOLOGIN (applied) until Supabase answers or the owner formally accepts the residual risk (empty tables, no secrets, no consumers other than job 15).
5. Optional compensating control if the owner accepts the risk: `monitor.m9_net_exposure()` returning only row counts of the two tables, alerting if non-zero.

## 2. `lab.fn_validate_current_active_spec(text,bigint,bigint)`
SECURITY DEFINER, ACL `{=X, postgres=X, authenticated=X}`: `PUBLIC` (hence `anon` and `service_role`) can execute. The only caller is the authenticated lab entry page (`public/shared/js/lab-analysis-entry.js`); the original migration granted `authenticated` only and never revoked the default PUBLIC execute. It returns lab specification validity details, so anon access is unintended. **Correction (applied and verified):** `REVOKE ALL … FROM PUBLIC; GRANT EXECUTE … TO authenticated, service_role;` — preserves every authorised path (authenticated UI, service_role explicitly kept to preserve today's behaviour, owner postgres, internal SECURITY DEFINER callers). Validated in a rolled-back production transaction: before `anon=t auth=t svc=t pg=t monitor=t`, after `anon=f auth=t svc=t pg=t monitor=f`. Migration: `supabase/migrations/20261220042735_lab_fn_validate_current_active_spec_revoke_public.sql`. Production post-check: anon/monitor_ro false; authenticated/service_role/postgres true; function definition hash unchanged (`1f05762b7bfab6714cf44128a44a20e1`).

## 3. Related finding (not part of either package; needs your decision)
13 SECURITY DEFINER `public.rpc_eaushadhi_*` functions are executable by `anon`: capture_portal_vocabulary, document_upload_contract, pharmacological_action_options, prefill_diseases_from_therapeutic_master, product_actions_get, product_classification_options, product_classification_review_get, product_classification_review_save, product_evidence_status, product_review_get, promote_verified_formulation, register_approved_product_copy, reopen_product_classification (six are write paths). All 13 bodies match a permission-guard pattern (`require_permission`/`auth.uid()`/raise-on-permission), so this looks like a missing defence-in-depth `REVOKE … FROM anon`, **not a demonstrated bypass** (pattern match only; guards were not exercised). Their migrations are in drift class A (applied outside this repo). Proposed separate package: revoke anon on those 13 after confirming no pre-login portal use. Not prepared until you ask.

## 4. monitor_ro re-assessment
See `docs/db-stability-2026-12/WP08_MONITOR_RO_SETUP.md` (PR for WP-08). Acceptance is blocked only by section 1.

## Follow-up evidence (2026-12-20)
Live `cleanup-raw` v6 has JWT verification disabled and no handler authentication; it uses a service role client and scans/deletes eligible dated storage items. No invocation or deployment was made. Do not transmit a long-lived secret through the existing PUBLIC-readable pg_net queue. Plan a protected scheduler and authentication before changing it; keep monitor_ro NOLOGIN.
