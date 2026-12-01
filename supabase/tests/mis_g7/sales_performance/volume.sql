-- Synthetic November 2026 shape. Match the supplied parent, dead-tuple and
-- rolling-year entry counts. Depot, SKU, customer and KYC distributions are modeled.
TRUNCATE public.tally_sales_vreg_snapshot RESTART IDENTITY;
ALTER TABLE public.tally_sales_vreg_snapshot SET (autovacuum_enabled=false);
INSERT INTO public.godowns SELECT i,1+i%2,'Depot '||i FROM generate_series(101,112) i;
INSERT INTO public.godown_aliases SELECT name,id FROM public.godowns WHERE id>=101;
INSERT INTO public.products SELECT i,'Product '||i,1 FROM generate_series(100,499) i;
INSERT INTO public.product_skus SELECT i,100+i%400,i,'g',i%17<>0,true,true FROM generate_series(1000,1999) i;
INSERT INTO public.sku_aliases SELECT 'perf-'||i,i FROM generate_series(1000,1999) i;
INSERT INTO public.ei_debtor_alias SELECT 'perf customer '||i,i,i%23<>0 FROM generate_series(100,1299) i;
INSERT INTO public.ei_debtor_kyc SELECT i,CASE WHEN i%3=0 THEN 'ACTIVE' ELSE 'DRAFT' END FROM generate_series(100,1199) i;
INSERT INTO app_private.ei_debtor_classification_effective SELECT i,1+i%2,CASE WHEN i%2=0 THEN 11 ELSE 33 END,1+i%2,1+i%2,1+i%2,1,i%11<>0 FROM generate_series(100,1099) i;
WITH facts AS (
 SELECT d,i, row_number() over(order by d,i) AS n, case when i%41=0 then -1 else 1 end AS sign
 FROM generate_series(0,1459) d CROSS JOIN LATERAL generate_series(1,
 CASE WHEN d>=1095 THEN 302+(d-1095<185)::int ELSE 300+(d<373)::int END) i
)
INSERT INTO public.tally_sales_vreg_snapshot(voucher_date,godown_label,tally_item_name,
 act_qty_value,bill_qty_value,canonical_qty_value,billed_amount_value,billed_amount_abs,customer_breakdown)
SELECT date '2026-11-30'-1459+d,CASE WHEN i%3=0 THEN 'Depot '||(101+i%12) ELSE 'selling' END,
 'perf-'||(1000+(i+d*7)%1000),j,j,j,sign*j*10,j*10,case when d>=770 THEN
 jsonb_build_array(jsonb_build_object('party','perf customer '||(100+(i*i+d*13)%1250),
 'actual_qty',1,'billed_qty',1,'billed_amount',sign*10,'billed_amount_abs',10)) ||
 CASE WHEN j=2 THEN jsonb_build_array(jsonb_build_object('party','perf customer '||(100+(i*i+d*13+1+(i*17+d*31)%1249)%1250),
 'actual_qty',1,'billed_qty',1,'billed_amount',sign*10,'billed_amount_abs',10)) ELSE '[]'::jsonb END END
FROM facts CROSS JOIN LATERAL (SELECT 1+(n%110415<86751)::int AS j) x;
UPDATE public.tally_sales_vreg_snapshot SET inserted_at=inserted_at WHERE id<=83930;
ANALYZE;
