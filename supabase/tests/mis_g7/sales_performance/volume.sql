-- Synthetic source values, with production monthly counts, master sizes and
-- sampled fanout. Shuffle day batches to model the low heap/date correlation.
TRUNCATE public.tally_sales_vreg_snapshot RESTART IDENTITY;
ALTER TABLE public.tally_sales_vreg_snapshot SET (autovacuum_enabled=false);
INSERT INTO public.godowns VALUES (101,1,'Depot 101'),(102,2,'Depot 102');
INSERT INTO public.godown_aliases SELECT name,id FROM public.godowns WHERE id>=101;
INSERT INTO public.products SELECT i,'Product '||i,1 FROM generate_series(100,1434) i;
INSERT INTO public.product_skus SELECT i,100+i%1335,i,'g',i%17<>0,true,true FROM generate_series(1000,2790) i;
INSERT INTO public.sku_aliases SELECT 'perf-item-'||lpad(i::text,15,'0'),i FROM generate_series(1000,2036) i;
INSERT INTO public.ei_debtor_alias SELECT 'perf-customer-'||lpad(i::text,21,'0'),i,i%23<>0 FROM generate_series(100,1993) i;
INSERT INTO public.ei_debtor_kyc SELECT i,CASE WHEN i%7=0 THEN 'DRAFT' ELSE 'ACTIVE' END FROM generate_series(100,1952) i;
INSERT INTO app_private.ei_debtor_classification_effective SELECT i,1+i%2,CASE WHEN i%2=0 THEN 11 ELSE 33 END,1+i%2,1+i%2,1+i%2,1,i%11<>0 FROM generate_series(100,1589) i;

WITH month_counts(month, parents) AS (
  SELECT * FROM unnest(
    ARRAY(SELECT d::date FROM generate_series(date '2024-12-01',date '2026-11-01',interval '1 month') d),
    ARRAY[10094,9842,8481,9298,8823,8848,9425,10511,9213,9275,9064,9489,
          9169,9524,9690,9030,7954,8180,9548,10255,9173,9563,9371,8958])
), daily_counts AS (
  SELECT month+i AS day,parents/days+(i<parents%days)::int AS parents
  FROM month_counts CROSS JOIN LATERAL (SELECT (month+interval '1 month')::date-month AS days) m
  CROSS JOIN LATERAL generate_series(0,days-1) i
  UNION ALL
  SELECT date '2024-12-01'-i,
    (440431-(SELECT sum(parents) FROM month_counts))/442
    +(i<=(440431-(SELECT sum(parents) FROM month_counts))%442)::int
  FROM generate_series(1,442) i
), facts AS (
  SELECT day,i,
    (hashint8((day-date '2020-01-01')*1000::bigint+i)::bigint & 2147483647) AS sample,
    (hashint4(day-date '2020-01-01')::bigint & 2147483647) AS heap_order
  FROM daily_counts CROSS JOIN LATERAL generate_series(1,parents) i
), attributed AS (
  SELECT *, CASE WHEN i%41=0 THEN -1 ELSE 1 END AS sign,
    CASE WHEN day<'2024-12-01' AND sample%1000<86 THEN 0
      WHEN sample%1000<628 THEN 1 WHEN sample%1000<832 THEN 2 WHEN sample%1000<909 THEN 3
      WHEN sample%1000<953 THEN 4 WHEN sample%1000<972 THEN 5 WHEN sample%1000<983 THEN 6
      WHEN sample%1000<990 THEN 7 WHEN sample%1000<994 THEN 8 WHEN sample%1000<996 THEN 9
      ELSE 10+(sample/1000)%10 END AS fanout
  FROM facts
)
INSERT INTO public.tally_sales_vreg_snapshot(voucher_date,godown_label,tally_item_name,
 act_qty_value,bill_qty_value,canonical_qty_value,billed_amount_value,billed_amount_abs,customer_breakdown,
 source_key,source_desc,parser_version,parser_settings)
SELECT day,CASE WHEN i%97=0 OR i=20 THEN 'Unmapped depot '||(1+i%4)
                WHEN i%5=0 THEN 'Depot 101' WHEN i%7=0 THEN 'Depot 102' ELSE 'selling' END,
 'perf-item-'||lpad((1000+(i+(day-date '2020-01-01')*7)%690)::text,15,'0'),
 greatest(fanout,1),greatest(fanout,1),greatest(fanout,1),sign*greatest(fanout,1)*10,greatest(fanout,1)*10,
 (SELECT jsonb_agg(jsonb_build_object('party','perf-customer-'||
    lpad((100+(sample/100+j*131)%1950)::text,21,'0'),
    'actual_qty',1,'billed_qty',1,'billed_amount',sign*10,'billed_amount_abs',10) ORDER BY j)
  FROM generate_series(1,fanout) j),
 'sales-vreg',repeat('Synthetic production-distribution voucher register. ',5),'v2.1-customer-summary',
 '{"company":"SASV fixture","quantity":"packages"}'
FROM attributed ORDER BY heap_order,i;

UPDATE public.tally_sales_vreg_snapshot SET inserted_at=inserted_at WHERE id<=83930;
ANALYZE;
