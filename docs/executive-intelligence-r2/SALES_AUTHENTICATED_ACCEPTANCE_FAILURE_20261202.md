# Sales analytical fact: authenticated acceptance FAILED (2 December 2026)

Genuine authenticated PWA acceptance of migration `20261202121040_ei_sales_analytical_fact_activate` at the 30 November
anchor, three requests per shape (milliseconds):

| Request | Samples | Ceiling |
|---|---|---:|
| MTD All | 1433 / 2749 / 753 | 2000 |
| MTD Product | 926 / 1049 / 866 | 2000 |
| MTD Selling Godown | 741 / 705 / 687 | 2000 |
| YTD Product | 8169 / 6284 / 7096 | 5000 |
| YTD Selling Godown | 7890 / 5977 / 5594 | 5000 |
| YTD All | 7881 / 5245 / 5196 | 5000 |
| Rolling Product | 8179 / 8159 / 8426 | 5000 |
| Rolling Selling Godown | 5784 / 5862 / 8245 | 5000 |
| Rolling All | 8481 / 5999 / 6898 | 5000 |
| Monthly History | 8879 / 6383 / 1245 | 2000 |

Verdict: **FAILED**. Two of ten shapes met every gate; seven of thirty requests hit SQLSTATE 57014 (8 s deadline); Rolling
Product timed out on all three attempts. Residuals were zero wherever a response arrived.

Production is 2-3.4x slower than the local PostgreSQL benchmark (2.2-2.7 s annual), so the comprehensive single-pass reader
cannot meet the annual ceilings; this confirms the calibration risk recorded in the analytical-fact receipt. History was also
slow on first use (8.9 s), so the monthly path needs its own treatment.

## Recovery executed (same day)

Migrations `20261202122409_ei_sales_reader_recovery_1_territory` and `20261202122511_ei_sales_reader_recovery_2_history_rows_cleanup`
restored the exact pre-activation readers from `recovery/SALES_CACHED_ANALYTICS_PRE_DEPLOY_20261202.sql` and dropped the
candidate mapping views and the measure type. Verified in production afterwards:

* `app_private.ei_sales_territory`, `public.ei_sales_history`, `public.ei_sales_product_rows`, `public.ei_sales_verified_months`
  and the public Territory wrapper hash to the pre-activation values (545d99b3..., 4e8c8a69..., cbda6465..., ae492f7c...,
  cb135c0e...); owners, ACLs and SECURITY DEFINER/INVOKER attributes unchanged.
* Snapshot policy unchanged; views and type absent; both capture triggers enabled; fact in sync (804,343 rows, max parent
  6,376,117 in source and fact, no parent without rows); no waiting locks.

The analytical fact (`app_private.ei_sales_fact`, `ei_sales_label`, `ei_sales_fact_progress`) is retained, maintained by its
triggers, and unused by any reader, pending the request-architecture correction.
