# Fill Planner server contract • coverage-20261215

Draft for owner review. Only activate after security and rollout acceptance. The migration is the sole implementation. The earlier candidate remains accessible in Git history.

## One calculation

Use the signed-in Supabase client. Send all four **named** arguments to resolve the JSON overload. Example for product 247 with 240 kg available, one committed 5 L pack in OK and all 200 mL excluded.

```js
const { data, error } = await supabase.rpc("calc_fill_plan", {
  p_product_id: 247,
  p_bulk_base_qty: "240",
  p_urgent: [{ sku_id: 299, region_code: "OK", units: 1 }],
  p_excluded: [296]
})
```

Send [] for unused arrays. Bulk is a positive decimal in product base UOM, at most 10^18 and 32 fractional digits. SKU identifiers are positive integer JSON numbers up to 18 digits. Use lossless transport for values beyond JS safe precision. Each urgent entry has exactly the three keys shown, integer units 1–2147483647 and region IK or OK. Combine duplicate lines before submission. No SKU can be both committed and excluded. Exclusions apply to both regions only for this calculation. Limits are 128 urgent lines, 64 exclusions, 32 KiB combined PostgreSQL JSON text and 64 commercial SKUs. Stock magnitude and pack size are bounded by 10^12, pack scale by 32 and nonzero demand by 10^-12 through 10^12. More than 2147483647 total units per pair leaves residual. The legacy overshoot switch never authorises overspend.

42501 means access denied. Clear results and request access via the normal module flow. 22023 means invalid order, exclusion, conversion, product, amount or inconsistent SKU input. Show the message safely and retain editable input. Transport/type errors, timeout and server limits are failures, never empty successful plans. Never retry with alternate credentials.

## Response

One JSON object. Numeric fields are JSON numbers. Preserve decimal precision when copying or summing for display. The server owns reconciliation.

| Fields | Meaning |
|---|---|
| policy, calculated_at, forecast_month | Policy identifier, statement timestamp and forecast month start. Use database date with next month from day 26, aligned with planning. |
| product_id, item, uom_base, conversion_to_base | Active product and conversion. |
| available_bulk, urgent_bulk, auto_bulk, used_bulk, residual_bulk | Exact product base quantities. Urgent plus automatic equals used. Used plus residual equals available. |
| status | automatic, mixed, urgent_only or unallocated |
| residual_reason | none, no_skus, all_excluded, no_demand, limits_reached or pack_does_not_fit |
| target_mos, warnings, rows | First balancing level in months after shortage seeding, null if no balancing pass. Later feasible rows can exceed it. Display warning strings and sorted SKU × region rows, including zeroes. |

| Row fields | Meaning |
|---|---|
| sku_id, pack_size, uom, pack, region_id, region_code | Commercial SKU, display size/unit, exact base quantity per pack and independent region. |
| stock, stock_date | Free regional units before filling and earliest contributing snapshot date. Missing stock defaults to zero with null date. Negative balances represent deficits. |
| raw, effective, delta, forecast_missing | Regional baseline, governed effective demand, effective minus baseline and whether the source was absent. |
| avg12, nz12, guarded_raw, demand | Nonnegative average across twelve preceding months, number of net-positive regional months, protected baseline and final monthly units. Missing months count as zero. |
| pre_mos, post_mos | Stock divided by demand before and after **automatic** units. Both null at zero demand. |
| excluded, cap_mos, limit | Boolean, nullable cap, maximum additional auto units after rounding and integer bounds. |
| urgent, auto, total_units | Committed units, free-stock replenishment and combined count. |
| urgent_base_qty, auto_base_qty, used_base_qty | Row consumption in product base units. |
| reason | Automatic allocation outcome or stop condition. excluded, no_demand, coverage_cap, unit_limit, balanced, bulk_exhausted or pack_does_not_fit. A cap can bind after some automatic units. |

## How to explain the result

Use the effective view's baseline and governed totals from the same statement. Use half the net nonnegative twelve-month sales total for the six-times-average guard. This avoids rounding a recurring average before applying a whole-pack cap. Protect raw demand at six times avg12 when avg12 is at least 0.2, with an 80% history floor. Add the entire governed delta afterwards, floor at zero and respect the effective upper bound on downward adjustments. A zeroed override stays zero. A missing forecast can still have historical demand. Show both the guarded and governed values. The rare cap takes precedence at up to two positive months (3 MOS), otherwise use 2.5 MOS for avg12 at most one and pack at least two base units. Never round up through a cap.

Reserve commitments first. Give each feasible nonpositive-stock pair one pack in descending demand order, then cheaper pack, SKU and region. Raise the lowest coverage together with whole packs, using the same tie order. At each level remove exhausted or unaffordable rows. No universal ceiling. Only the free automatic portion affects cover. Display residual and warnings prominently. High cover warrants review.

## Claude client handoff

Follow C1–C5 of the workflow. Preserve the shared Electron/PWA route and permission guard. No service key, role impersonation, direct snapshot/forecast reads or fallback to a separately computed plan. Existing product picker and pricing reads require their own authorised scope. For pre-calculation metrics use a separately reviewed projection or defer until this response is available. Avoid trusted HTML from server fields. Clear cached results on user/product/input changes, logout or access loss. Block duplicate submissions, mask before async work, unmask in finally and discard stale completions. Render and copy one consolidated plan with SKU/region subtotals, exact server totals and workings. Handle urgent-only and all-excluded normally. Do not infer packaging feasibility or rebuild anything. Verify both hosted RPC shapes, role denial, stale results, clipboard, keyboard, mobile and desktop before release. Regenerate types only against an accepted schema.


## Acceptance notes for the client team

The precision correction leaves the payload and policy identifier unchanged. [Certification evidence](CERTIFICATION.md) distinguishes existing overstock from newly crossed coverage. When showing a high-cover row, present both pre_mos and post_mos and the actual cap or absence of a cap. A 12-month review flag must never cap or reallocate units. Display the server warning even if the residual is zero. Keep financial valuation outside the calculation. See the [hosted role and consumer tests](HOSTED_ACCEPTANCE.md) before integration.
