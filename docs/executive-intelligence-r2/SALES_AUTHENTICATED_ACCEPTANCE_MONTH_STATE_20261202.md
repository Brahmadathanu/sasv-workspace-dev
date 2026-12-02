# Sales month state: authenticated acceptance, first run (2 December 2026)

Run against migration `20261202130120_ei_sales_month_state_activate` in the signed-in PWA with the real request paths.

* 49 request shapes, 147 individual requests: **48/49 shapes passed, 146/147 requests within their ceilings**.
* Zero RPC errors. Zero reported Territory reconciliation residuals. Every annual shape (YTD and rolling, all groups) passed.
  Latest-date and fixed-anchor History passed.
* The only failure: *Data health attribution (attr) @30Nov* (status group, MTD), samples 3592 / 1184 / 1196 ms against 2000 ms;
  reconciliation zero, no error. The status group was deliberately left on the exact legacy reader, whose first call was cold
  (snapshot heap and TOAST reads).

## Correction (migration `20261202131949_ei_sales_month_state_status_group`)

The attribution-status partition now uses the month state: additive measures, status split, customer counts and reconciliation
come from the cells and the current KYC exactly as for the other groups. The two measures a month cell cannot compose, distinct
parents and distinct days per status, are computed exactly from the fact in a narrow query that runs only for this group (production
hardware: 343 ms cold, 42-125 ms warm at both anchors, against 3.6 s cold and 1.2 s warm on the legacy path). Every
attribution-status metric is therefore complete and exact. Evidence: fast-versus-legacy parity for the status group at four anchors
and all three periods (full JSON equality, no field omitted); the patched production definition hashes identically to a fresh install
(`26fff9a3...`), checked by installing the previous stage and activation, applying the patch and running the whole suite.

## Fast-contract omissions are never rendered as zero

The fast reader returns NULL (never 0) for measures that need a grain the state does not hold: customer counts on item-dimension rows,
parent and day counts on territory-dimension rows, and parent and day counts inside the status partition of non-status groups. Every
client consumer is guarded by `hasValue` (null, undefined, empty and non-finite are all "no value"): the Territory table, the Summary
customer card, the attribution partition table and the export columns show "Not recorded" or "unknown". Exports use the legacy reader
and carry every value.

## Documented performance limits (unchanged by this work)

The exact legacy reader still serves: any request with a filter, any export (`p_export`), `custom`-invalid or not-ready requests,
and the Review decline/returns/no-sales calls that carry filters. Its cost is the pre-existing one: month-to-date requests are
about 1-1.4 s warm (first call after idle can exceed 2 s), annual filtered or exported requests take roughly 5-8 s and may reach the
8 s deadline. These shapes are outside the interactive default views, were outside the ten mandatory shapes, and are not covered by
the 2/5 s ceilings. Extending the state to filtered or exported requests is a separate change.
