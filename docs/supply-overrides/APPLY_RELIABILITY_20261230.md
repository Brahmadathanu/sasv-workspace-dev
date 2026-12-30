# Supply Overrides: Apply, Reapply and Undo

Status: **server live since 30 December 2026** (migration `20261230091736`, authorised by the owner). Client waits for the next desktop release. User acceptance pending.

## Business rule (owner decision, 30 December 2026)

- The quantity entered in a Manual Plan Set **replaces** the system quantity for that product and month: higher, lower or zero.
- A product that is **not** in the plan **keeps** the system quantity.
- "The higher of the statistical forecast and the marketing target" applies earlier, when demand is calculated
  (`v_forecast_baseline_effective`). It is not applied a second time to the plan.
- Plan and system quantities are both in the product's base unit. Traded products are excluded everywhere, and refused by trigger.

## Root cause of "Apply failed; see console"

`apply_manual_plan_set` read `v_product_bulk_consolidated_effective` twice in one statement. The planner expects about 11 rows from the
forecast recursion below it and gets about 7,000, so each read ran a nested loop over about 12.5 million row pairs. The request passed the
8 second limit for signed-in users and was cancelled (57014). Permission was not the cause.

## Other defects corrected

| # | Defect | Correction |
|---|---|---|
| 1 | The baseline already contained the plan's own overrides, so a repeated apply returned quantities to the system value. The page hid this by undoing first, and lost the earlier overrides when the apply then failed. | Baseline excludes the overrides being replaced; no undo first; all or nothing. |
| 2 | Products missing from the plan were cut to zero. | They keep the system quantity. |
| 3 | Months between two plan months were changed, and later months of a multi-month plan missed the plan quantity because carry-over was ignored. | Only plan months change; carry follows the plan. |
| 4 | Undoing plan 2 also deleted overrides of plans 20 to 29. Overrides of deleted lines were never removed. | Exact match on the plan number; leftovers removed. |
| 5 | A second deactivation of the same product and month failed on `uq_pqo_active_triple`. | The older inactive row gives way. |
| 6 | A user without Edit permission got a "success" that changed nothing. | Clear refusal. |
| 7 | An empty plan was marked applied. Months outside the planning window and products not in the production plan were stored wrongly or dropped silently. | Clear refusal. Past months of a plan that also has current months stay as they are. |
| 8 | The system quantity depended on who was signed in: marketing targets were missing for users without Forecast Console. | One calculation for all staff with access. Targets, forecasts and stock stay as restricted as before. |
| 9 | The page always reported 0/0/0, set the status in a separate request, allowed repeated clicks and gave no reason for a failure. | See below. |

## Client

`js/supply-overrides.js` sends one request per action and reports the server's answer. Texts are in `js/supply-overrides-apply.js`.
While a request runs, Apply, Undo, the plan selector, New Set, Rename and Delete are locked. The result stays on the page until the next action.
When the connection drops before the answer, the page reads the plan status again and says whether the plan was applied.
Active Overrides stays on the selected plan's months when paging; a Month filter shows any other month.

Release order: **migration first, client later.** The new client relies on the server for repeat applies and the plan status.
The installed desktop 6.10.0 works with the new server functions (its call sequence is in the test suite), but keeps its short messages until the next desktop release.

## Performance

| | Before | After |
|---|---|---|
| Calculation for a 430-product plan on the live database, read-only, no write | 13.1 s | 1.7 s |
| Whole apply of 430 products on the small test database, including writes | - | 0.12 s |

The user limit of 8 seconds is unchanged.

## Tests

- `supabase/tests/supply_overrides/run.sh` (PostgreSQL 16 and 17 in CI): old defects shown on the old functions, first and repeated apply, changed targets,
  failure halfway, undo, empty plan, absent, traded and inactive products, above/equal/below/zero, several months, all account types,
  batch planning and raw material results, desktop 6.10.0 sequence, simultaneous applies, exact rollback. Made-up data only.
- `scripts/supply-overrides-apply.test.mjs` and `scripts/supply-overrides-apply-browser.mjs`: messages, progress, repeated clicks, refusals, timeouts, lost connection.

## Deployment

Done on 30 December 2026:

1. The owner authorised the migration.
2. Applied `supabase/migrations/20261230091736_supply_overrides_apply_reliability.sql`. It would have stopped without changing anything if a live function or view had differed from the reviewed version.
3. Checked, reading only: function texts equal this file; plans, plan lines, overrides and staging rows unchanged; an editor without Forecast Console reads the
   calculation in 1.6 s, sees the same quantities as the owner, and still sees no marketing targets. No plan was applied.

Rollback: `supabase/rollback-evidence/supply-overrides/rollback.sql` restores the previous functions and view exactly. It changes no plan and no override.

## Acceptance by the authorised user

Desktop app (this screen is not in the PWA). The user applies the plan; nobody applies it on their behalf.

1. Planning Workspace → **Supply Overrides**.
2. In **Manual Plan Set**, choose the plan. The badge shows DRAFT.
3. **Edit Lines**: check the quantities. They become final, also where they are lower or zero.
4. **Reconcile & Apply** → **Apply as Supply Overrides** → **Apply**. It should finish within a few seconds.
5. The badge changes to APPLIED. **Active Overrides** lists the plan's month.
6. Check a few products in **Supply Batch Plan**: the quantity equals the plan.
7. If the result is not wanted, **Undo Apply** returns the plan to DRAFT and restores the system quantities.

Desktop 6.10.0 shows "Staging: +0/0/0 | Overrides: +0/0/0" after a successful apply. The badge and Active Overrides are the proof.

## Known limits

- The System Qty column in Reconcile & Apply comes from a nightly calculation and does not move immediately after an apply.
- Deleting an applied plan leaves its overrides in place. Use Undo Apply before deleting.
- "Refresh Supply Rollups" is a separate, slower job and may still reach the 8 second limit.
