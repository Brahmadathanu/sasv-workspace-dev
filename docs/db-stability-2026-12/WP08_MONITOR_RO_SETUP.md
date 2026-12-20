# WP-08 — monitor_ro role and external monitor (applied 2026-12-20)

**STATUS: monitor_ro is NOLOGIN (migration 20261220023308). Do NOT set a password, create the secret or enable the workflow until least-privilege acceptance (see below) is granted.**

**Production objects:** role `monitor_ro` (NOLOGIN), schema `monitor` with 8 aggregate-only SECURITY DEFINER functions. Migrations `20261220022120_monitor_ro_least_privilege_role`, `20261220022245_monitor_m5_job_freshness_single_scan`. Rollback: `supabase/rollback-evidence/db-stability-20261220/rollback_monitor_ro.sql`. Test: `supabase/tests/db_stability/monitor_ro_privileges.sql`.

## Least privilege (verified on production)
No superuser/BYPASSRLS/CREATEDB/CREATEROLE/REPLICATION, NOINHERIT, no role memberships (**not** `pg_monitor`), connection limit 2, `statement_timeout 10s`, `lock_timeout 2s`, `idle_in_transaction_session_timeout 15s`, `default_transaction_read_only on`. No table/view/sequence privilege reachable (schema `USAGE` is required and absent on `cron`, `extensions`, `lab`, `app_private`) and no `CREATE` on any schema. Functions return counts, durations, statuses and job names; no query text, no business rows.

## Overhead
Full cycle (all 8 functions) ≈ 0.8 s on production. The first draft of `m5` took 4.9 s and was fixed by a single-pass rewrite before anything was enabled. At 2 runs/hour this is negligible. No database cron job is added; the schedule lives in GitHub Actions (`.github/workflows/db-monitor.yml`) with `concurrency` (no overlap), a 3-minute timeout and a 10 s statement timeout. It stays inert until the owner enables it.

## Owner steps to enable — ONLY after acceptance (the credential never passes through Claude or the repo)
0. `ALTER ROLE monitor_ro LOGIN;` (Claude will do this once acceptance is granted).
1. Supabase dashboard → Database → Roles → `monitor_ro` → set a strong password.
2. GitHub → repository Settings → Secrets → `MONITOR_DATABASE_URL` = pooler (session mode) connection string for `monitor_ro`.
3. Settings → Variables → `DB_MONITOR_ENABLED` = `true`.
4. Run the workflow once (*Run workflow*) and confirm it passes before relying on the schedule.

## Findings from the privilege check (inherited, not introduced here)
- **PUBLIC grants on pg_net tables:** `net._http_response`, `net.http_request_queue` and its sequence carry `ALL` for PUBLIC (platform default, owner `supabase_admin`), and PUBLIC has `USAGE` on schema `net`. So every role, including `anon` and `monitor_ro`, can reach them. They can hold HTTP request/response bodies. Not changed here (platform-managed). Recommended: raise with Supabase Support / owner review, then revoke PUBLIC on schema `net` if no client depends on it. Test row R9 records the state.
- **`lab.fn_validate_current_active_spec`** (SECURITY DEFINER) is executable by PUBLIC. `monitor_ro` cannot reach it (no `USAGE` on schema `lab`), but `anon` has schema `USAGE`. The repo calls it only from the lab entry page (authenticated). Candidate follow-up: `REVOKE EXECUTE … FROM PUBLIC`, keeping `authenticated`. Not applied in this package.


## Effective-privilege re-assessment (2026-12-20, after NOLOGIN)
Login disabled; no memberships (no `pg_*` default roles); owns no objects; no column grants; schema USAGE on `information_schema, monitor, net, pg_catalog, public`; relations reachable: only `net._http_response`, `net.http_request_queue`, `net.http_request_queue_id_seq` (inherited PUBLIC); functions: 8 `monitor.*` SECURITY DEFINER, 14 `public.*` and 10 `net.*` SECURITY INVOKER via PUBLIC (they run with monitor_ro's own rights). Indirect path: `net.http_post/get/delete` could enqueue outbound HTTP (read-only is a default setting, not a boundary). **Acceptance blocked on the pg_net finding** — see `SECURITY_PG_NET_AND_LAB_AUDIT.md`.
