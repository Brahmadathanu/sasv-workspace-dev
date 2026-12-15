# Hosted acceptance procedure for PR #620

**Pending.** The connected project list contained only sasv-workspace and no development branches. Never target qhmoqtxpeasamtlxaoak for this rehearsal. Use only an existing authorised non-production project with matching auth helpers, role grants, RLS, invoker views, representative stock, history, governed forecast and PLM dependencies. Do not create infrastructure or run run.sql, fixture.sql or api.sql on hosted services. Stop if identity or isolation is uncertain.

## Before applying

1. Record the PR head, migration checksum, hosted project identifier, database version, PostgREST version, server timeout and test month. Verify the isolated GitHub check has that exact head SHA. Check that app_private is outside exposed schemas and no untrusted role can create objects in trusted schemas.
2. Save legacy pg_get_functiondef including defaults, owner and ACL, writer EXECUTE grants, both table grants and pg_policies, including restrictive reviewer policies. Compare with SERVER_EVIDENCE.md. Capture read-only baseline RPC, PLM response and report row counts. Use existing test users with known canonical grants. Never copy production keys or account data.
3. Disable any automatic job execution in the staging design before testing. If staging shares operational queues or job credentials, stop. Apply only the reviewed migration as postgres in a transaction through the authorised staging migration process. Reload the API schema cache after commit. Ensure there are exactly two public overloads. Record this query and check against CERTIFICATION.md.

```sql
select oid::regprocedure,proowner::regrole,prosecdef,proconfig,proacl
from pg_proc
where (pronamespace='public'::regnamespace and proname='calc_fill_plan')
   or (pronamespace='app_private'::regnamespace and proname in ('fill_result','fill_allocate'));

select tablename,policyname,permissive,roles,cmd,qual,with_check
from pg_policies where schemaname='public'
and tablename in ('sku_forecast_monthly_base','mrp_plm_fill_plan_monthly');
```

Inspect the deployed function body for the explicit gate and fixed qualified inputs. Check has_function_privilege and has_table_privilege for anon, authenticated and service_role on both writers and both tables. Require no authenticated writer execution or DML, no anonymous direct access, preserved reporting SELECT and job rights. Never invoke rebuild or forecast upsert for these checks.

## HTTPS contract and role matrix

Use the staging SDK session or POST to /rest/v1/rpc/calc_fill_plan with the staging publishable API key, application/json and the user's access token. Test anon with no user session. Use only a trusted staging backend runner for service_role with no user subject. Keep tokens out of evidence. Send both payloads separately, with exact named arguments.

```json
{"p_product_id":247,"p_bulk_base_qty":"240","p_allow_overshoot":false,"p_debug":false}
```

```json
{"p_product_id":247,"p_bulk_base_qty":"240","p_urgent":[],"p_excluded":[]}
```

| Identity | Required outcome |
|---|---|
| Anonymous, anonymous JWT, no module grant, Forecast Console only, external reviewer even with Fill grant | 401/403 or explicit gateway denial on both forms. No returned inputs. Verify reviewer quarantine on both underlying tables. |
| Fill view only, administrator with Fill permission, service job | 200 on both. Compare structured JSON minus calculated_at on a frozen snapshot. Raw, governed, demand, history and all totals must agree even when marketing rows are hidden from the planner. |

Test default two-key call, debug=true, 480 kg, urgent-only 4.55 kg for SKU 299 OK, mixed commitment and exclusion per SERVER_CONTRACT.md, duplicate orders and collisions (22023). Require no ambiguous overload, no overspend and no change to free stock from commitments. Compare legacy positive rows to structured totals and debug rows to all pairs. Use pinned expectations only when fixture inputs match. Otherwise compute reference input aggregates read-only as owner, without reproducing allocation logic.

## Consumers, timing and exit

- Through the same authorised staging role call plm_requirement_for_fill_plan(247,240) and (247,480). Compare to the legacy positive counts times the staging v_sku_plm_requirement_unit coefficients grouped by stock item and UOM. Compare monthly MRP detail, forecast console reads and permitted report counts to baseline. Confirm external worker configuration uses the observed database principals without printing secrets. Do not enqueue, modify or rebuild snapshots.
- Use a warm-up then at least 30 requests per shape on single and multi-SKU products, including stock-outs, slow movers and large bulk. Capture HTTP p50/p95/max, server time, timeouts, gateway errors and query plans separately. Compare against same-environment baseline and configured timeout. Investigate material regressions, inconsistent permission results or any invariant failure before acceptance.
- Rehearse rollback on staging. Restore the saved legacy function first within a transaction, then the three function drops in the rollback file. Retain the new write restrictions unless restoring old ACLs has been explicitly authorised. Compare privileges and policies to the intended rollback state before committing. Reload schema cache, require the original legacy output and no JSON overload, rerun consumer reads and record migration tracking. No historical data repair is expected.
- Attach redacted evidence with exact SHA, environment, date, roles, pass/fail counts and timings. Owner acceptance of residual and financial exposure and separate release authorisation remain required. Keep the draft unmerged.
