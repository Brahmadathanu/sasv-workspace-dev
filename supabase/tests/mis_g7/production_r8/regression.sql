SET timezone='Asia/Kolkata';
INSERT INTO public.products VALUES (1,'First','Kg'),(2,'Second','L');
INSERT INTO public.product_skus VALUES (101,1,100,'g'),(102,2,100,'ml');
INSERT INTO public.inv_uom VALUES (1,'Kg'),(2,'L');
INSERT INTO public.inv_stock_item VALUES (10,1);
INSERT INTO public.bmr_details VALUES (1,1,'NEW',80,'Kg','ACTIVE'),(2,2,'DIRECT',50,'L','ACTIVE'),(3,2,'OTHER',100,'L','ACTIVE');
INSERT INTO public.bmr_administrative_corrections VALUES
 (1,1,1,1,'OLD','NEW',100,'CORRECT_BMR_NUMBER','COMPLETED','2026-11-05'),
 (2,1,1,NULL,'NEW','NEW',100,'CORRECT_BMR_SIZE','COMPLETED','2026-11-06');
INSERT INTO public.batch_plan_headers VALUES
 (33,'2026-11-01','2026-11-01','2026-11-30','applied','2026-11-01','2026-12-08 19:01:46+05:30'),
 (34,'2026-12-01','2026-12-01','2026-12-31','draft','2026-12-02','2026-12-02');
INSERT INTO public.batch_plan_batches VALUES (1,1,1,33,'2026-11-01',100,'2026-11-01');
INSERT INTO public.rm_bom_header VALUES
 (1,10,1,1,'2026-09-01','2026-09-01'),
 (2,10,1,2,'2026-09-01','2026-11-01');
INSERT INTO public.fg_bulk_stock_ledger(product_id,batch_number,source_id,uom,movement_date,created_at,qty_base,source_table,reason_code)
VALUES
 (1,'OLD',100,'Kg','2026-10-20','2026-10-20',50,'daily_work_log','FG bulk storage'),
 (1,'OLD',100,'Kg','2026-11-02','2026-11-02',-10,'daily_work_log','FG bulk storage (update)'),
 (1,'NEW',101,'Kg','2026-11-03','2026-11-03',40,'daily_work_log','FG bulk storage (In Storage)'),
 (2,'OTHER',102,'L','2026-10-31 20:00+00','2026-11-01',11,'daily_work_log','FG bulk storage'),
 (2,'OTHER',103,'L','2026-11-03','2026-11-03',10,'daily_work_log','FG bulk storage'),
 (2,'OTHER',103,'L','2026-11-04','2026-11-04',-10,'daily_work_log','FG bulk storage (delete)'),
 (2,'OTHER',104,'L','2026-11-03','2026-11-03',30,'daily_work_log','FG bulk storage'),
 (2,'OTHER',104,'Kg','2026-11-04','2026-11-04',5,'daily_work_log','FG bulk storage (update)'),
 (1,'NEW',105,'Kg','2026-11-05','2026-11-05',200,'fg_bulk_internal_transfer','TRANSFER_IN');
INSERT INTO public.daily_work_log VALUES
 (100,'NEW','2026-11-05','2026-10-31','fixture'),
 (101,'DIRECT',NULL,'2026-11-07','fixture'),
 (102,'DIRECT',NULL,NULL,'fixture'),
 (103,'DIRECT',NULL,'2026-11-07','fixture'),
 (104,'DIRECT',NULL,'2026-11-07','fixture');
INSERT INTO public.event_type_lkp VALUES
 ('fill','fill',true,-1,1),('label','label',true,0,0),('transfer','transfer',false,0,-1);
INSERT INTO public.packaging_events VALUES (1,100,'fill'),(2,100,'label'),(3,100,'transfer'),(4,101,'fill'),(5,102,'fill'),(6,103,'fill');
INSERT INTO public.event_skus VALUES (1,1,101,32),(2,2,101,30),(3,3,101,20),(4,4,102,15),(5,5,102,10);
INSERT INTO app_private.mis_fg_pack_correction VALUES (1,1,1,101,1,30,'2026-11-12');
INSERT INTO costing.costing_refresh_run VALUES
 (1,'2026-10-01','2026-10-10','SUCCESS','CAPTURED_AT_REQUEST','2026-10-10'),
 (2,'2026-10-01','2026-10-20','SUCCESS','CAPTURED_AT_REQUEST','2026-10-20'),
 (3,'2026-11-01','2026-11-25','SUCCESS','CAPTURED_AT_REQUEST','2026-11-20'),
 (4,'2026-11-01','2026-11-03','SUCCESS','CAPTURED_AT_REQUEST','2026-11-03');
INSERT INTO costing.costing_run_designation(refresh_run_id,period_start,designation,designated_at) VALUES
 (1,'2026-10-01','APPROVED','2026-10-11'),(1,'2026-10-01','REVOKED','2026-10-22'),
 (2,'2026-10-01','APPROVED','2026-10-22'),(3,'2026-11-01','APPROVED','2026-11-20');
INSERT INTO costing.costing_run_retention_ledger VALUES (1,'DETAILS_AVAILABLE'),(2,'DETAILS_AVAILABLE'),(3,'DETAILS_AVAILABLE'),(4,'DETAILS_AVAILABLE');
INSERT INTO costing.sku_material_cost_snapshot VALUES (2,1,2);
INSERT INTO costing.product_direct_labour_workload_snapshot VALUES (2,1,10,10);
INSERT INTO costing.sku_production_overhead_allocation_snapshot VALUES (2,1,1);
INSERT INTO costing.product_qc_allocation_snapshot VALUES (2,1,1);
INSERT INTO costing.sku_internal_material_conversion_snapshot VALUES (2,1,1);
INSERT INTO costing.sku_materials_stores_allocation_snapshot VALUES (2,101,1,50,'READY');
INSERT INTO costing.sku_materials_stores_workload_snapshot VALUES (2,101,1,4,5,10,'READY');
INSERT INTO public.tally_fg_transfer_voucher_lines VALUES
 ('2026-11-10','2026-11-05',900,false,false),('2026-11-10','2026-11-05',700,true,false),
 ('2026-11-10','2026-11-05',600,false,true),('2026-11-15','2026-11-05',1000,false,false);
INSERT INTO public.v_batch_canonical_in_process_keyed(product_id,product_name,batch_number,bmr_id,primary_state,
  base_uom_code,fg_bulk_on_hand_base_qty,bottled_on_hand_units)
VALUES (1,'First','NEW',NULL,'MIXED','Kg',10,15),(2,'Second','DIRECT',NULL,'WIP','L',NULL,NULL),
  (1,'First','OLD',NULL,'TRANSFERRED_ONLY','Kg',0,0),
  (1,'First','ZZ-SHARED',NULL,'FG_BULK','Kg',2,0),
  (2,'Second','ZZ-SHARED',NULL,'BOTTLED','L',0,9),
  (1,'First','ZZ-COLLISION',7,'FG_BULK','Kg',3,0),
  (1,'First','ZZ-FOREIGN',9,'WIP','Kg',NULL,NULL);
INSERT INTO public.bmr_details VALUES
  (5,1,'ZZ-SHARED',60,'Kg','ACTIVE'),(6,2,'ZZ-SHARED',70,'L','ACTIVE'),
  (7,1,'ZZ-COLLISION',90,'Kg','ACTIVE'),(8,1,'ZZ-RENUMBERED',95,'Kg','ACTIVE'),
  (9,2,'ZZ-FOREIGN',40,'L','ACTIVE');
INSERT INTO public.bmr_administrative_corrections VALUES
  (3,1,8,8,'ZZ-COLLISION','ZZ-RENUMBERED',95,'CORRECT_BMR_NUMBER','COMPLETED','2026-11-05');
INSERT INTO public.bottled_stock_on_hand VALUES (101,'NEW',15);
INSERT INTO costing.sku_prime_cost_snapshot VALUES (3,101,1,100,'g','READY',6);
INSERT INTO public.v_rm_pm_issues_clean VALUES
 (1,1,1,10,'NEW','First','RM','2026-11-01','2026-11-01',false,1,'FG',5,5,'Kg'),
 (2,1,1,10,'NEW','First','PM','2026-11-01','2026-11-01',true,1,'FG',5,5,'Kg'),
 (3,1,1,10,'NEW','Second','RM','2026-11-01','2026-11-01',false,1,'FG',6,6,'Kg'),
 (4,1,1,10,'NEW','First','RM','2026-11-01','2026-11-01',false,1,'FG',8,8,'L');
INSERT INTO costing.product_rm_material_cost_line_snapshot VALUES
 (3,1,10,'Kg',3,false,false,1,1,'2026-11-01','2026-11-25');

CREATE FUNCTION pg_temp.check_test(ok boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'Failed: %',label; END IF; END
$$;

SELECT pg_temp.check_test((SELECT run_id FROM app_private.ei_production_cost_reference('2026-10-21'))=1,'historical approval before revocation');
SELECT pg_temp.check_test((SELECT run_id FROM app_private.ei_production_cost_reference('2026-11-21'))=2,'future valuation and newer draft excluded');
SELECT pg_temp.check_test((SELECT run_id FROM app_private.ei_production_cost_reference('2026-11-30'))=3,'latest eligible approval');
SELECT pg_temp.check_test(NOT EXISTS (SELECT FROM app_private.ei_production_cost_reference('2026-10-01')),'no approved reference');
SELECT pg_temp.check_test((SELECT net_qty FROM app_private.ei_production_receipts('2026-10-31') WHERE source_id=100)=50,'future correction withheld');
SELECT pg_temp.check_test((SELECT net_qty FROM app_private.ei_production_receipts('2026-11-10') WHERE source_id=100)=40,'correction attributed to original receipt');
SELECT pg_temp.check_test((SELECT evidence_state FROM app_private.ei_production_receipts('2026-11-10') WHERE source_id=103)='REVERSED','affirmative reversal');
SELECT pg_temp.check_test((SELECT bool_and(evidence_state='REVIEW_LINEAGE') FROM app_private.ei_production_receipts('2026-11-10') WHERE source_id=104),'cross-UOM lineage held');
SELECT pg_temp.check_test((SELECT receipt_date FROM app_private.ei_production_receipts('2026-11-10') WHERE source_id=102)='2026-11-01','IST cutoff');

SET ROLE authenticated;
SET test.capabilities='role:ei-lens-production';
DO $$
DECLARE s jsonb; full_page jsonb; m jsonb; first_page jsonb; next_page jsonb;
BEGIN
  s := public.ei_production_performance('summary','2026-11-01','2026-11-10');
  PERFORM pg_temp.check_test((s#>>'{receipt_quantities,0,recorded_qty}')::numeric=40,'Kg period quantity');
  PERFORM pg_temp.check_test((s#>>'{receipt_quantities,1,recorded_qty}')::numeric=11,'L stays separate');
  PERFORM pg_temp.check_test((s#>>'{sku_operations,0,recorded_packs}')::int=20,'FG transfer separate');
  PERFORM pg_temp.check_test((s#>>'{sku_operations,1,recorded_packs}')::int=45,'filling excludes labels and undated rows');
  PERFORM pg_temp.check_test((s#>>'{tally_transfer,book_amount}')::numeric=900,'eligible Tally snapshot and voucher flags');
  PERFORM pg_temp.check_test(s#>>'{plans,0,current_status}'='RETROSPECTIVELY_APPLIED' AND s#>>'{plans,0,status_as_of}'='UNVERIFIED_AS_OF','retrospective plan');
  PERFORM pg_temp.check_test((s->>'receipt_reference_value')::numeric=280,'bulk components and PM stores exclusion');
  m := public.ei_production_performance('manufacturing','2026-11-01','2026-11-10',1);
  PERFORM pg_temp.check_test((m#>>'{rows,0,corrected_batch_size}')::numeric=80 AND (m#>>'{rows,0,planned_batch_size}')::numeric=100,'plan input separate from corrected input');
  PERFORM pg_temp.check_test((m#>>'{rows,0,actual_manufacturing_yield_pct}')::numeric>100,'cumulative yield can exceed 100 percent');
  full_page := public.ei_production_performance('manufacturing','2026-10-01','2026-11-10',1,p_export=>true);
  first_page := public.ei_production_performance('manufacturing','2026-10-01','2026-11-10',1,p_limit=>1);
  next_page := public.ei_production_performance('manufacturing','2026-10-01','2026-11-10',1,p_limit=>1,p_offset=>1);
  PERFORM pg_temp.check_test(full_page->'rows'=(first_page->'rows')||(next_page->'rows'),'page and export parity');
  m := public.ei_production_performance('filling-packing','2026-11-01','2026-11-13',1);
  PERFORM pg_temp.check_test((m#>>'{rows,0,packs}')::int=32,'pack correction effective by cutoff');
  m := public.ei_production_performance('pipeline',p_product_id=>1);
  PERFORM pg_temp.check_test((m#>>'{rows,0,packed_stock_reference,value}')::numeric=90,'packed stock uses SKU prime reference');
  PERFORM pg_temp.check_test(m#>>'{rows,0,primary_state}'='MIXED','mixed retained');
  PERFORM pg_temp.check_test((m#>>'{rows,0,bmr_id}')::bigint=1
    AND (m#>>'{rows,0,corrected_batch_size}')::numeric=80
    AND m#>>'{rows,0,bmr_uom}'='Kg','NULL source ID recovers current corrected register size');
  PERFORM pg_temp.check_test(m#>>'{rows,0,material_issue_reference,RM,status}'='PARTIAL','qualified issue subtotal');
  PERFORM pg_temp.check_test((m#>>'{rows,0,material_issue_reference,RM,value}')::numeric=15,'physical issues screened by UOM/product');
  PERFORM pg_temp.check_test(m#>>'{rows,0,material_issue_reference,PM,status}'='UNAVAILABLE','approximate PM withheld');
  full_page := public.ei_production_performance('pipeline',p_export=>true);
  first_page := public.ei_production_performance('pipeline',p_limit=>2);
  next_page := public.ei_production_performance('pipeline',p_limit=>5,p_offset=>2);
  PERFORM pg_temp.check_test(full_page->'rows'=(first_page->'rows')||(next_page->'rows')
    AND (first_page->>'total_rows')::int=7 AND (next_page->>'total_rows')::int=7,'pipeline page and export parity');
  PERFORM pg_temp.check_test((SELECT count(*)=7 AND count(DISTINCT x->>'row_key')=7
    FROM jsonb_array_elements(full_page->'rows') x),'identity resolution preserves unique pipeline rows');
  PERFORM pg_temp.check_test((SELECT count(*)=2 AND bool_and(
    (x->>'product_id'='1' AND x->>'bmr_id' IS NOT DISTINCT FROM '5') OR (x->>'product_id'='2' AND x->>'bmr_id' IS NOT DISTINCT FROM '6'))
    FROM jsonb_array_elements(full_page->'rows') x WHERE x->>'batch_number'='ZZ-SHARED'),
    'shared batch numbers resolve within product');
  PERFORM pg_temp.check_test((SELECT count(*)=2 AND bool_and(x->>'bmr_id' IS NULL
    AND x->>'corrected_batch_size' IS NULL AND x#>>'{material_issue_reference,RM,status}'='UNAVAILABLE')
    FROM jsonb_array_elements(full_page->'rows') x WHERE x->>'batch_number' IN ('ZZ-COLLISION','ZZ-FOREIGN')),
    'governed alias collision and wrong-product ID are withheld');
  PERFORM pg_temp.check_test(EXISTS (SELECT FROM jsonb_array_elements(full_page->'rows') x
    WHERE x->>'batch_number'='OLD' AND x->>'bmr_id'='1'
    AND x#>>'{material_issue_reference,RM,qualified_count}'='1'
    AND (x#>>'{material_issue_reference,RM,value}')::numeric=15),'governed rename carries issue evidence');
  PERFORM pg_temp.check_test((SELECT sum((x->>'fg_bulk_on_hand_base_qty')::numeric)=15
    AND sum((x->>'bottled_on_hand_units')::numeric)=24 FROM jsonb_array_elements(full_page->'rows') x),
    'pipeline quantity reconciliation after identity resolution');
  m := public.ei_production_performance('exceptions','2026-11-01','2026-11-10');
  PERFORM pg_temp.check_test(EXISTS (SELECT FROM jsonb_array_elements(m->'rows') x WHERE x->>'evidence_state'='MISSING_SKU_EVENT'),'missing event');
  PERFORM pg_temp.check_test(EXISTS (SELECT FROM jsonb_array_elements(m->'rows') x WHERE x->>'manufacturing_coverage'='BULK_RECEIPT_UNVERIFIED'),'direct fill coverage');
  PERFORM pg_temp.check_test(EXISTS (SELECT FROM jsonb_array_elements(m->'rows') x WHERE x->>'evidence_state'='MISSING_DATE'),'missing SKU date');
END
$$;

SET test.capabilities='role:ei-lens-alerts,role:ei-lens-finance';
DO $$
DECLARE a jsonb:=public.ei_management_alerts();
BEGIN
  PERFORM pg_temp.check_test(jsonb_array_length(a->'rows')=1,'alerts partial access isolates lenses');
  PERFORM pg_temp.check_test(a#>>'{rows,0,deep_link}' IS NULL,'KYC drill separately gated');
  BEGIN PERFORM public.ei_production_performance('summary'); RAISE EXCEPTION 'Expected production denial';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM * FROM app_private.ei_production_receipts(current_date); RAISE EXCEPTION 'Expected private access denial';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM * FROM app_private.ei_production_bmr_identity; RAISE EXCEPTION 'Expected identity view denial';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM * FROM public.fg_bulk_stock_ledger; RAISE EXCEPTION 'Expected direct source denial';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END
$$;
SET test.capabilities='role:ei-lens-alerts,role:ei-lens-sales,role:ei-lens-finished-goods';
DO $$
DECLARE a jsonb:=public.ei_management_alerts();
BEGIN
  PERFORM pg_temp.check_test(EXISTS (SELECT FROM jsonb_array_elements(a->'rows') x WHERE x->>'key'='sales.net_returns'
    AND x->>'state'='REVIEW' AND x#>>'{deep_link,panel}'='exceptions'),'Sales drill and source match');
  PERFORM pg_temp.check_test(EXISTS (SELECT FROM jsonb_array_elements(a->'rows') x WHERE x->>'key'='fg.transfer_breakdown_mismatch'
    AND x->>'state'='UNAVAILABLE'),'FG no observations remain unavailable');
  PERFORM pg_temp.check_test(NOT EXISTS (SELECT FROM jsonb_array_elements(a->'rows') x WHERE x->>'key' LIKE 'production.%'),
    'production evidence omitted without production grant');
END
$$;
RESET ROLE;
SET ROLE anon;
DO $$
BEGIN
  BEGIN PERFORM public.ei_production_performance('summary'); RAISE EXCEPTION 'Expected anon ACL denial';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END
$$;
RESET ROLE;
