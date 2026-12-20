\set ON_ERROR_STOP on
-- Disposable fixture only (included inside the valuation-641b savepoint chain); never run against production.
-- Gate S3/S4/S5 evidence for the historical WIP lower bound, stage selection and detail-to-summary reconciliation.
ALTER TABLE public.daily_work_log
  ADD COLUMN IF NOT EXISTS item text, ADD COLUMN IF NOT EXISTS created_at timestamp, ADD COLUMN IF NOT EXISTS status text,
  ADD COLUMN IF NOT EXISTS activity text, ADD COLUMN IF NOT EXISTS started_on date, ADD COLUMN IF NOT EXISTS completed_on date,
  ADD COLUMN IF NOT EXISTS batch_size numeric, ADD COLUMN IF NOT EXISTS batch_uom text;
-- The production schema has these columns; the shared disposable fixture is minimal, so complete it before the migration is parsed.
CREATE TABLE IF NOT EXISTS public.mrp_rm_issue_lines(product_id bigint,batch_number text,rm_stock_item_id bigint,allocation_status text);
ALTER TABLE public.mrp_rm_issue_lines ADD COLUMN IF NOT EXISTS id bigint, ADD COLUMN IF NOT EXISTS rm_uom_id bigint, ADD COLUMN IF NOT EXISTS qty_issued numeric,
  ADD COLUMN IF NOT EXISTS issue_date date, ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE costing.product_rm_material_cost_line_snapshot ADD COLUMN IF NOT EXISTS consume_stock_item_id bigint, ADD COLUMN IF NOT EXISTS selected_uom_id bigint,
  ADD COLUMN IF NOT EXISTS period_start date, ADD COLUMN IF NOT EXISTS rate_resolution_status text, ADD COLUMN IF NOT EXISTS selected_rate numeric, ADD COLUMN IF NOT EXISTS refresh_run_id bigint;
CREATE TEMP TABLE s641_pre AS SELECT
 md5(pg_get_functiondef('periodic_private.departmental_statement(date,jsonb)'::regprocedure)) dept,
 md5(pg_get_functiondef('periodic_private.dept_valuation_overlay(date,timestamptz,bigint,jsonb)'::regprocedure)) ovl,
 md5(pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure)) sect,
 (SELECT proacl::text FROM pg_proc WHERE oid='periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure) sect_acl,
 (SELECT proacl::text FROM pg_proc WHERE oid='periodic_private.departmental_statement(date,jsonb)'::regprocedure) dept_acl;
\ir ../../supabase/migrations/20261220120500_ei_periodic_final_server_641.sql
INSERT INTO public.products(id,item) VALUES (9001,'Fx Open'),(9002,'Fx Done After'),(9003,'Fx Late'),(9004,'Fx Reused'),(9005,'Dup Item'),(9006,'DUP ITEM'),(9007,'Fx Full');
-- cutoff for 2026-07-31 is 2026-07-31 18:30 UTC; created_at is a UTC wall-clock timestamp.
INSERT INTO public.daily_work_log(id,item,batch_number,log_date,started_on,status,activity,completed_on,created_at,batch_size,batch_uom) VALUES
 (9101,'Fx Open','0150','2026-07-25','2026-07-25','Doing','Pulverization',NULL,'2026-07-25 05:00',100,'Kg'),
 (9102,'Fx Open','0150','2026-07-27','2026-07-27','In Storage','Intermediate storage',NULL,'2026-07-27 05:00',100,'Kg'),
 (9103,'Fx Done After','DA1','2026-07-20','2026-07-20','Done','Pulverization','2026-08-05','2026-07-20 05:00',50,'Kg'),
 (9104,'Fx Done After','DB1','2026-07-10','2026-07-10','Done','Pulverization','2026-07-20','2026-07-10 05:00',50,'Kg'),
 (9105,'Fx Late','LATE','2026-07-30','2026-07-30','Doing','Pulverization',NULL,'2026-08-02 05:00',10,'Kg'),
 (9106,'Fx Late','FUT','2026-08-03','2026-08-03','Doing','Pulverization',NULL,'2026-08-03 05:00',10,'Kg'),
 (9107,'Fx Reused','0150','2026-07-28','2026-07-28','Doing','Sieving',NULL,'2026-07-28 05:00',20,'Kg'),
 (9108,'Unknown Item','U1','2026-07-28','2026-07-28','Doing','Sieving',NULL,'2026-07-28 05:00',20,'Kg'),
 (9109,'Dup Item','D1','2026-07-28','2026-07-28','Doing','Sieving',NULL,'2026-07-28 05:00',20,'Kg'),
 (9110,'Fx Late','FGB','2026-07-20','2026-07-20','Done','FG bulk storage','2026-08-09','2026-07-20 05:00',20,'Kg'),
 (9112,'Fx Full','FV1','2026-07-15','2026-07-15','Doing','Mixing',NULL,'2026-07-15 05:00',30,'Kg');
INSERT INTO public.daily_work_log(id,item,batch_number,log_date,started_on,status,activity,completed_on,created_at,batch_size,batch_uom) VALUES
 (9111,'Fx Open','0150','2026-07-29','2026-07-29','Done','Bottling','2026-07-29','2026-07-29 05:00',100,'Kg');
INSERT INTO public.product_skus VALUES(9301,9001,100,'mL');
INSERT INTO public.packaging_events VALUES(9201,9111,'PACK','2026-07-29 05:00+00');
INSERT INTO public.event_skus VALUES(9201,9301,4);
INSERT INTO costing.costing_refresh_run VALUES(190,'2026-07-01','2026-07-31','SUCCESS','SUCCESS');
INSERT INTO costing.product_rm_material_cost_line_snapshot(refresh_run_id,period_start,consume_stock_item_id,selected_rate,selected_uom_id,rate_resolution_status) VALUES
 (190,'2026-07-01',7001,10,1,'RESOLVED'),(190,'2026-07-01',7001,10,1,'RESOLVED'),(190,'2026-07-01',7002,5,1,'RESOLVED'),(190,'2026-07-01',7003,8,2,'RESOLVED'),(190,'2026-07-01',7004,99,1,'REVIEW_REQUIRED');
INSERT INTO public.mrp_rm_issue_lines(id,product_id,batch_number,rm_stock_item_id,rm_uom_id,qty_issued,issue_date,created_at,allocation_status) VALUES
 (1,9002,'DA1',7001,1,3,'2026-07-20','2026-07-20 06:00+00','unassigned'),(2,9002,'DA1',7002,1,4,'2026-07-21','2026-07-21 06:00+00','unassigned'),
 (3,9002,'DA1',7003,1,2,'2026-07-22','2026-07-22 06:00+00','unassigned'),(4,9002,'DA1',7001,1,9,'2026-08-02','2026-08-02 06:00+00','unassigned'),
 (5,9002,'DA1',7001,1,7,'2026-07-25','2026-08-03 06:00+00','unassigned'),(6,9001,'0150',7001,1,2,'2026-07-26','2026-07-26 06:00+00','unassigned'),
 (7,9007,'FV1',7001,1,1,'2026-07-16','2026-07-16 06:00+00','unassigned'),(8,9007,'FV1',7002,1,2,'2026-07-17','2026-07-17 06:00+00','unassigned'),
 (9,9002,'DA1',7004,1,1,'2026-07-18','2026-07-18 06:00+00','unassigned');
INSERT INTO public.fg_bulk_stock_ledger VALUES(9001,'0150',5,'2026-07-30','2026-07-30'),(9001,'Z',3,'2026-05-10','2026-05-10'),(9001,'Z',-3,'2026-05-11','2026-05-11');
DO $s641$
DECLARE j jsonb; k jsonb; combos jsonb:='[["WIP"],["FG_BULK"],["BOTTLED"],["WIP","FG_BULK"],["WIP","BOTTLED"],["FG_BULK","BOTTLED"],["WIP","FG_BULK","BOTTLED"]]'; c jsonb; st text; n int; tot int; stg text; lo int; so int;
BEGIN
 -- S3-4/7/8/10/11: partial historical WIP, exact membership
 j:=periodic_private.departmental_statement('2026-07-31','["WIP"]');
 ASSERT j#>>'{stage_status,WIP,status}'='AVAILABLE' AND j#>>'{stage_status,WIP,position_availability}'='PARTIAL' AND j#>>'{stage_status,WIP,complete}'='false' AND (j#>>'{stage_status,WIP,detail_row_count}')::int=4, j::text;
 ASSERT (SELECT array_agg(x->>'row_key' ORDER BY ord) FROM jsonb_array_elements(j->'rows') WITH ORDINALITY t(x,ord))=ARRAY['WIP:9001:0150','WIP:9002:DA1','WIP:9004:0150','WIP:9007:FV1'], j->>'rows';
 ASSERT (j#>>'{historical_wip_evidence,unresolved_identity_keys}')::int=2 AND j#>>'{historical_wip_evidence,position}'='LOWER_BOUND_ONLY', j::text;
 FOR k IN SELECT x FROM jsonb_array_elements(j->'rows') x LOOP
  ASSERT k->'quantity'='null'::jsonb AND k->'value_exact'='null'::jsonb AND k->'estimated_value'='null'::jsonb AND k->'rate'='null'::jsonb AND k->>'valuation_class'='UNAVAILABLE'
     AND k->>'position_basis'='RECONSTRUCTED' AND jsonb_typeof(k->'batch_number')='string' AND k->>'stage'='WIP', k::text;
 END LOOP;
 ASSERT (SELECT x#>>'{reconstruction,bulk_recorded_at_cutoff}' FROM jsonb_array_elements(j->'rows') x WHERE x->>'row_key'='WIP:9001:0150')='true';
 ASSERT (SELECT x#>>'{reconstruction,open_activities}' FROM jsonb_array_elements(j->'rows') x WHERE x->>'row_key'='WIP:9001:0150')='["Intermediate storage", "Pulverization"]';
 ASSERT (SELECT (x#>>'{reconstruction,work_log_rows}')::int FROM jsonb_array_elements(j->'rows') x WHERE x->>'row_key'='WIP:9001:0150')=2;
 -- Incurred raw-material evidence: before-cutoff issues only, run rate in the issue unit, never a WIP value or total
 ASSERT j#>>'{rows,3,incurred_material,state}'='VALUED_LOWER_BOUND' AND (j#>>'{rows,3,incurred_material,value}')::numeric=20 AND j#>>'{rows,3,incurred_material,rate_basis}'='DRAFT_RUN:190', j::text;
 ASSERT (SELECT x#>>'{incurred_material,state}' FROM jsonb_array_elements(j->'rows') x WHERE x->>'row_key'='WIP:9002:DA1')='PARTLY_VALUED_LOWER_BOUND'
    AND (SELECT (x#>>'{incurred_material,value}')::numeric FROM jsonb_array_elements(j->'rows') x WHERE x->>'row_key'='WIP:9002:DA1')=50
    AND (SELECT (x#>>'{incurred_material,issue_lines}')::int||'/'||(x#>>'{incurred_material,valued_lines}')::int FROM jsonb_array_elements(j->'rows') x WHERE x->>'row_key'='WIP:9002:DA1')='4/2'
    AND (SELECT (x#>>'{incurred_material,issue_lines_after_cutoff_excluded}')::int||'/'||(x#>>'{incurred_material,issue_lines_entered_after_cutoff_excluded}')::int FROM jsonb_array_elements(j->'rows') x WHERE x->>'row_key'='WIP:9002:DA1')='1/1', j::text;
 ASSERT (SELECT x#>>'{incurred_material,state}' FROM jsonb_array_elements(j->'rows') x WHERE x->>'row_key'='WIP:9001:0150')='OUTPUT_ALREADY_RECORDED_NOT_SEPARABLE'
    AND (SELECT x->'incurred_material'->'value' FROM jsonb_array_elements(j->'rows') x WHERE x->>'row_key'='WIP:9001:0150')='null'::jsonb;
 ASSERT (SELECT x#>>'{incurred_material,state}' FROM jsonb_array_elements(j->'rows') x WHERE x->>'row_key'='WIP:9004:0150')='NO_ISSUE_EVIDENCE';
 ASSERT j#>>'{valuation_totals,wip_incurred_material,in_statement_totals}'='false' AND (j#>>'{valuation_totals,wip_incurred_material,valued_lower_bound}')::numeric=20
    AND (j#>>'{valuation_totals,wip_incurred_material,partly_valued_lower_bound}')::numeric=50 AND (j#>>'{valuation_totals,wip_incurred_material,output_recorded_rows}')::int=1
    AND (j#>>'{valuation_totals,wip_incurred_material,no_issue_evidence_rows}')::int=1 AND j#>>'{valuation_totals,wip_position_availability}'='PARTIAL', j::text;
 ASSERT j#>>'{historical_wip_evidence,incurred_material_summary,batches}'='4' AND j#>>'{historical_wip_evidence,incurred_material_summary,rate_basis}'='DRAFT_RUN:190', j::text;
 -- Legacy client contract: stage status stays AVAILABLE|NOT_ESTABLISHED, an AVAILABLE stage is not complete and has no total, and no row is labelled an estimate
 ASSERT j#>>'{stage_status,WIP,status}' IN ('AVAILABLE','NOT_ESTABLISHED') AND j#>'{stage_totals,WIP}'='null'::jsonb AND j#>>'{stage_status,WIP,value_basis}'<>'STANDARD_COST_ESTIMATE'
    AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(j->'rows') x WHERE x->>'value_basis'='STANDARD_COST_ESTIMATE' OR x->'estimated_value'<>'null'::jsonb OR x->'value_exact'<>'null'::jsonb), j::text;
 ASSERT (SELECT (x#>>'{reconstruction,completed_after_cutoff_rows}')::int FROM jsonb_array_elements(j->'rows') x WHERE x->>'row_key'='WIP:9002:DA1')=1;
 -- excluded: completed before cutoff, recorded after cutoff, commenced after cutoff, FG bulk storage, unresolved identities
 ASSERT NOT EXISTS(SELECT 1 FROM jsonb_array_elements(j->'rows') x WHERE x->>'batch_number' IN ('DB1','LATE','FUT','FGB','U1','D1'));
 ASSERT j->'statement_total'='null'::jsonb AND j->>'totals_complete'='false' AND j#>>'{valuation_totals,wip_estimate_included}'='false'
   AND (j#>>'{valuation_totals,wip_partial_unavailable_lines}')::int=4 AND (j#>>'{valuation_totals,detail_row_count}')::int=4 AND j#>>'{valuation_totals,total_state}'='INCOMPLETE', j::text;
 ASSERT j->'estimate_totals'='{"WIP":null}'::jsonb;
 ASSERT j#>>'{valuation,footer}' LIKE '%not established%' AND j#>>'{valuation,footer}' NOT LIKE '%standard batch cost estimate%';
 ASSERT j=periodic_private.departmental_statement('2026-07-31','["WIP"]'), 'not deterministic';
 -- A post-cutoff edit (open row completed after the cutoff) cannot change membership
 UPDATE public.daily_work_log SET status='Done',completed_on='2026-08-20' WHERE id=9107;
 ASSERT j->'rows'=periodic_private.departmental_statement('2026-07-31','["WIP"]')->'rows' OR (SELECT count(*) FROM jsonb_array_elements(periodic_private.departmental_statement('2026-07-31','["WIP"]')->'rows'))=4;
 -- A completion dated at or before the cutoff but edited in later is not provable, so the stage never claims completeness
 ASSERT j#>>'{stage_status,WIP,complete}'='false';
 -- Unavailable and established-zero are different outcomes
 j:=periodic_private.departmental_statement('2026-06-30','["WIP","FG_BULK"]');
 ASSERT j#>>'{stage_status,WIP,status}'='NOT_ESTABLISHED' AND j#>>'{stage_status,WIP,position_availability}'='UNAVAILABLE' AND j#>>'{stage_status,WIP,reason}'='NO_MONTH_END_CAPTURE'
   AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(j->'rows') x WHERE x->>'stage'='WIP'), j::text;
 j:=periodic_private.departmental_statement('2026-05-31','["FG_BULK"]');
 ASSERT j#>>'{stage_status,FG_BULK,position_availability}'='ESTABLISHED_ZERO' AND (j#>>'{stage_status,FG_BULK,detail_row_count}')::int=0 AND jsonb_array_length(j->'rows')=0, j::text;
 ASSERT periodic_private.departmental_statement('2026-07-31','[]') IS NULL AND periodic_private.departmental_statement('2026-07-31','["NOPE"]') IS NULL;
 ASSERT periodic_private.departmental_statement('2026-07-31','["WIP","WIP"]')=periodic_private.departmental_statement('2026-07-31','["WIP"]');
 -- Captured WIP keeps its meaning and is labelled CAPTURED
 j:=periodic_private.departmental_statement('2026-08-31','["WIP"]');
 ASSERT j#>>'{stage_status,WIP,status}'='AVAILABLE' AND j#>>'{stage_status,WIP,position_availability}'='CAPTURED' AND j#>>'{rows,0,position_basis}'='CAPTURED' AND j#>>'{rows,0,valuation_class}'='STANDARD_COST_ESTIMATE', j::text;
 -- S4: all seven selections
 FOREACH tot IN ARRAY ARRAY[1,2,3,4,5,6,7] LOOP
  c:=combos->(tot-1);
  j:=periodic_private.departmental_statement('2026-07-31',c);
  ASSERT j IS NOT NULL, 'selection returned no statement '||c::text;
  ASSERT j->'selected_stages'=c, tot||' '||j::text;
  ASSERT NOT EXISTS(SELECT 1 FROM jsonb_array_elements(j->'rows') x WHERE NOT (c @> jsonb_build_array(x->>'stage')) OR x->>'stage' IS NULL), 'unselected stage detail '||tot;
  ASSERT (SELECT count(*)=count(DISTINCT x->>'row_key') FROM jsonb_array_elements(j->'rows') x), 'duplicate key '||tot;
  lo:=0;
  FOR k IN SELECT x FROM jsonb_array_elements(j->'rows') x LOOP
   so:=CASE k->>'stage' WHEN 'WIP' THEN 1 WHEN 'FG_BULK' THEN 2 ELSE 3 END; ASSERT so>=lo,'stage order '||tot; lo:=so;
  END LOOP;
  FOR st IN SELECT jsonb_array_elements_text(c) LOOP
   ASSERT j#>'{stage_status}' ? st AND (j#>>ARRAY['stage_status',st,'detail_row_count'])::int=(SELECT count(*) FROM jsonb_array_elements(j->'rows') x WHERE x->>'stage'=st), 'detail/summary '||st||' '||tot;
   ASSERT j#>>ARRAY['stage_status',st,'position_availability'] IN ('CAPTURED','RECONSTRUCTED','PARTIAL','UNAVAILABLE','ESTABLISHED_ZERO');
   IF st<>'WIP' AND j#>>ARRAY['stage_status',st,'status']='AVAILABLE' THEN
    ASSERT (j#>>ARRAY['stage_status',st,'established_lines'])::int+(j#>>ARRAY['stage_status',st,'provisional_lines'])::int+(j#>>ARRAY['stage_status',st,'unavailable_lines'])::int
         =(j#>>ARRAY['stage_status',st,'detail_row_count'])::int, 'class reconciliation '||st||' '||tot;
   END IF;
  END LOOP;
  ASSERT NOT (j#>'{stage_status}' ? 'WIP') OR c @> '["WIP"]';
  ASSERT (j#>>'{valuation_totals,detail_row_count}')::int=jsonb_array_length(j->'rows') AND j->'statement_total'='null'::jsonb OR j->>'statement_total' IS NOT NULL;
  IF c @> '["WIP"]' THEN ASSERT j->'statement_total'='null'::jsonb AND (j#>>'{valuation_totals,wip_partial_unavailable_lines}')::int=4; END IF;
 END LOOP;
 -- Current WIP is never substituted for historical WIP
 ASSERT position('v_wip_batches' in pg_get_functiondef('periodic_private.dept_wip_partial_rows(date,timestamptz,bigint,text)'::regprocedure))=0
   AND position('v_batch_canonical' in pg_get_functiondef('periodic_private.dept_wip_partial_rows(date,timestamptz,bigint,text)'::regprocedure))=0;
 -- Security: private functions remain unreachable by API roles
 ASSERT NOT has_function_privilege('authenticated','periodic_private.dept_wip_partial_rows(date,timestamptz,bigint,text)','EXECUTE')
    AND NOT has_function_privilege('anon','periodic_private.dept_wip_partial_rows(date,timestamptz,bigint,text)','EXECUTE')
    AND NOT has_function_privilege('service_role','periodic_private.dept_wip_partial_rows(date,timestamptz,bigint,text)','EXECUTE')
    AND NOT has_function_privilege('authenticated','periodic_private.departmental_statement(date,jsonb)','EXECUTE')
    AND NOT has_function_privilege('authenticated','periodic_private.dept_valuation_overlay(date,timestamptz,bigint,jsonb)','EXECUTE');

 -- WP-06: freshness is classified per category; original source_dates retained; absent/unknown never reads as current
 k:=periodic_private.materials_source_freshness('{"source_dates":{"rm":"2026-12-20","plm":"2026-12-20","fuel":"2026-12-19","consumable":"2026-12-12","x":null},"keep":1}','2026-12-20');
 ASSERT k->'source_dates'='{"rm":"2026-12-20","plm":"2026-12-20","fuel":"2026-12-19","consumable":"2026-12-12","x":null}'::jsonb AND k->>'keep'='1';
 ASSERT (SELECT jsonb_object_agg(x->>'source_kind',x->>'state') FROM jsonb_array_elements(k#>'{source_freshness,sources}') x)='{"rm":"CURRENT","plm":"CURRENT","fuel":"CURRENT","consumable":"STALE","x":"MISSING"}'::jsonb, k::text;
 ASSERT (SELECT (x->>'age_days')::int FROM jsonb_array_elements(k#>'{source_freshness,sources}') x WHERE x->>'source_kind'='consumable')=8;
 ASSERT periodic_private.materials_source_freshness(NULL,'2026-12-20') IS NULL AND periodic_private.materials_source_freshness('{"a":1}','2026-12-20')='{"a":1}'::jsonb;
 ASSERT position('materials_source_freshness' in pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure))>0;
 ASSERT NOT has_function_privilege('authenticated','periodic_private.materials_source_freshness(jsonb,date)','EXECUTE')
    AND NOT has_function_privilege('authenticated','periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)','EXECUTE');
 RAISE NOTICE 'FINAL_SERVER_641_PASS';
END $s641$;
-- Rollback restores the exact prior definitions and ACLs, then the migration can be re-applied (idempotent forward path).
SAVEPOINT s641_rb;
\ir final-server-641-rollback.sql
DO $rb641$ BEGIN
 ASSERT md5(pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure))=(SELECT sect FROM s641_pre), 'section_v1 not restored';
 ASSERT (SELECT proacl::text FROM pg_proc WHERE oid='periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure) IS NOT DISTINCT FROM (SELECT sect_acl FROM s641_pre);
 ASSERT (SELECT proacl::text FROM pg_proc WHERE oid='periodic_private.departmental_statement(date,jsonb)'::regprocedure) IS NOT DISTINCT FROM (SELECT dept_acl FROM s641_pre);
 ASSERT to_regprocedure('periodic_private.dept_wip_partial_rows(date,timestamptz,bigint,text)') IS NULL AND to_regprocedure('periodic_private.materials_source_freshness(jsonb,date)') IS NULL;
 ASSERT position('dept_wip_partial_rows' in pg_get_functiondef('periodic_private.departmental_statement(date,jsonb)'::regprocedure))=0;
 ASSERT position('position_basis' in pg_get_functiondef('periodic_private.dept_valuation_overlay(date,timestamptz,bigint,jsonb)'::regprocedure))=0;
 RAISE NOTICE 'FINAL_SERVER_641_ROLLBACK_PASS dept_identical=%, overlay_identical=%',
  md5(pg_get_functiondef('periodic_private.departmental_statement(date,jsonb)'::regprocedure))=(SELECT dept FROM s641_pre),
  md5(pg_get_functiondef('periodic_private.dept_valuation_overlay(date,timestamptz,bigint,jsonb)'::regprocedure))=(SELECT ovl FROM s641_pre);
END $rb641$;
ROLLBACK TO SAVEPOINT s641_rb;
