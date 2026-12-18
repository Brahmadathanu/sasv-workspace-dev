-- Synthetic data for the departmental statement. Disposable fixtures only; never run against production.
-- Historical October close fixtures: draft run 170, then approved run 171 later.
CREATE OR REPLACE FUNCTION app_private.ei_production_bulk_rate(v_run bigint)
 RETURNS TABLE(product_id bigint,base_uom text,per_base numeric) LANGUAGE sql STABLE AS $$
 SELECT 23::bigint,'Kg'::text,5::numeric WHERE v_run IN (160,161,170,171)
 UNION ALL SELECT 31::bigint,'Kg'::text,1::numeric WHERE v_run IN (170,171) $$;
INSERT INTO costing.v_costing_period_run_status(period_start,latest_success_run_id,approved_run_id) VALUES('2026-10-01',170,NULL),('2026-09-01',172,NULL);
INSERT INTO costing.costing_refresh_run VALUES(170,'2026-10-01','2026-10-31','SUCCESS','SUCCESS'),(171,'2026-10-01','2026-10-31','SUCCESS','SUCCESS'),(172,'2026-09-01','2026-09-30','SUCCESS','SUCCESS');
INSERT INTO costing.sku_material_cost_snapshot VALUES(22,'Kg',2,'READY',0,0,171),(23,'Kg',2,'READY',0,0,171),(31,'Kg',2,'READY',0,0,171),(22,'Kg',2,'READY',0,0,170),(23,'Kg',2,'READY',0,0,170),(31,'Kg',2,'READY',0,0,170),
 (22,'Kg',2.5,'READY',0,0,172),(23,'Kg',2,'READY',0,0,172);
INSERT INTO costing.sku_internal_loaded_cost_snapshot VALUES(29,130,3,'READY',170,100,'mL'),(29,131,9,'READY',170,50,'mL'),(29,130,3,'READY',171,100,'mL'),(29,131,9,'READY',171,50,'mL');
-- Ledger: key 23/X +5 in October; +2 posted after cutoff (business date October) => balances differ => not established line.
INSERT INTO public.fg_bulk_stock_ledger VALUES(23,'OCT','5','2026-10-20','2026-10-20'),(31,'LATE',4,'2026-10-30','2026-11-03'),
 (31,'NEG',-2,'2026-10-12','2026-10-12'),(23,'NOID',3,'2026-10-12','2026-10-12');
INSERT INTO app_private.ei_production_bmr_identity VALUES(23,'OCT',2001,1),(31,'LATE',2002,1),(31,'NEG',2003,1);
INSERT INTO public.daily_work_log VALUES(10,'PB',date '2026-10-10');
INSERT INTO public.packaging_events VALUES(10,10,'PACK','2026-10-10'),(11,10,'PACK','2026-10-11');
INSERT INTO public.event_skus VALUES(10,130,6),(10,131,4),(11,130,-1);
INSERT INTO public.product_skus VALUES(131,29,50,'mL');
INSERT INTO app_private.ei_production_bmr_identity VALUES(29,'PB',2004,1);
-- September: a prospective-style capture row with WIP evidence.
INSERT INTO periodic_private.wip_close(period_end,cutoff,source_revision,inputs,expected,bank_meta)
VALUES('2026-09-30','2026-10-01 00:00+05:30','CAPTURE:fixture','[]','[{"stage":"WIP","expected_rows":1}]',
 jsonb_build_object('raw_capture',jsonb_build_object('rows',jsonb_build_array(
  jsonb_build_object('stage','WIP','product_id',22,'product_name','Fixture WIP','bmr_id',1001,'batch_number','A','identity_matches',1,
   'quantity_uom','Kg','full_batch_reference_qty',10,'quantity_evidence','FULL_BATCH_REFERENCE_ONLY'),
  jsonb_build_object('stage','WIP','product_id',23,'product_name','Fixture bulk','bmr_id',1002,'batch_number','Z','identity_matches',1,
   'quantity_uom','Kg','full_batch_reference_qty',3,'quantity_evidence','RESIDUAL_STAGE_ALLOCATION_REQUIRED')))));
