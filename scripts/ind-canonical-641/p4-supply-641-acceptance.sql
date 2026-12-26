-- P4 (#641) acceptance.  Disposable database only.  Every check raises on failure.
\set ON_ERROR_STOP 1
CREATE FUNCTION pg_temp.ok(c boolean, m text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF c IS NOT TRUE THEN RAISE EXCEPTION 'P4 FAIL: %',m; END IF; RAISE NOTICE 'ok %',m; END $$;
CREATE FUNCTION pg_temp.q() RETURNS jsonb LANGUAGE sql AS $$ SELECT periodic_private.material_quantities_v1()->'supply_position' $$;
CREATE FUNCTION pg_temp.pr() RETURNS jsonb LANGUAGE sql AS $$ SELECT periodic_private.material_priority_v1('[]','{"state":"ESTABLISHED","items":[]}',true) $$;
CREATE TEMP VIEW pop AS SELECT * FROM periodic_private.material_shortage_population_v1();
-- skipping the indent view changes no material, state, rank or batch count
SELECT pg_temp.ok(NOT EXISTS(
  (SELECT kind,stock_item_id,state,CASE WHEN state='NOT_ASSESSED' THEN reason END,impact_rank,batches,batches_short,batches_in_process_short,batches_own_need_exceeds_stock,batches_competing,requirement_lines FROM periodic_private.material_shortage_population_v1(true)
   EXCEPT SELECT kind,stock_item_id,state,CASE WHEN state='NOT_ASSESSED' THEN reason END,impact_rank,batches,batches_short,batches_in_process_short,batches_own_need_exceeds_stock,batches_competing,requirement_lines FROM periodic_private.material_shortage_population_v1(false)))
  AND (SELECT count(*) FROM periodic_private.material_shortage_population_v1(true))=(SELECT count(*) FROM periodic_private.material_shortage_population_v1(false)),'same population without the indent view');
SELECT pg_temp.ok((SELECT count(*) FROM periodic_private.material_shortage_population_v1(false) WHERE outstanding_indent_qty>0)=0,'no indent quantity is read without it');
SELECT pg_temp.ok((SELECT proconfig @> ARRAY['plan_cache_mode=force_custom_plan','statement_timeout=30s'] AND prosecdef FROM pg_proc WHERE oid='public.ei_periodic_report_document_v1(text,date)'::regprocedure),'report document: fresh plans, timeout unchanged');

-- 3: every queue material, with direct values
SELECT pg_temp.ok((SELECT count(*) FROM pop)=11 AND (SELECT count(*) FROM pop WHERE stock_item_id=12)=0,'every queue material once; optional-only packing line excluded');
SELECT pg_temp.ok((SELECT string_agg(stock_item_id||':'||impact_rank||':'||batches_short||':'||batches_in_process_short,',' ORDER BY impact_rank) FROM pop WHERE state='SHORT')
  ='2:1:5:2,3:2:4:4,1:3:3:0,5:4:2:1,4:5:2:0,11:6:1:0','rank: batches, then in process, then name; quantity never matters');
SELECT pg_temp.ok((SELECT batches_own_need_exceeds_stock=1 AND batches_competing=3 AND short_qty=13 AND outstanding_indent_qty=0 AND uncovered_qty=13 AND coverage='NONE' FROM pop WHERE stock_item_id=3),'none covered');
SELECT pg_temp.ok((SELECT coverage='FULL' AND short_qty=30 AND outstanding_indent_qty=50 AND uncovered_qty=0 FROM pop WHERE stock_item_id=1),'fully covered');
SELECT pg_temp.ok((SELECT coverage='PART' AND short_qty=20 AND outstanding_indent_qty=7 AND uncovered_qty=13 FROM pop WHERE stock_item_id=2),'partly covered');
SELECT pg_temp.ok((SELECT state='SHORT' AND coverage='NOT_ASSESSED' AND reason='GENERATION_MISMATCH' AND uncovered_qty IS NULL AND outstanding_indent_qty IS NULL FROM pop WHERE stock_item_id=11),
  '4: a status copy that disagrees keeps the material listed without a coverage class');
SELECT pg_temp.ok((SELECT string_agg(stock_item_id||':'||reason,',' ORDER BY stock_item_id) FROM pop WHERE state='NOT_ASSESSED')
  ='7:STOCK_ITEM_NOT_LINKED,8:STOCK_ITEM_NOT_IN_LOAD,9:NEGATIVE_STOCK,10:UNIT_MISMATCH','16: unassessed materials with their cause, never zero');
SELECT pg_temp.ok((SELECT state='NOT_SHORT' FROM pop WHERE stock_item_id=6),'not short');

SELECT pg_temp.ok(pg_temp.q()->>'state'='CURRENT' AND pg_temp.q()->>'contract'='MATERIAL_SUPPLY_POSITION_V1','current supply position');
-- 2: the classes add to the short count, by class
SELECT pg_temp.ok((SELECT bool_and((v->>'full')::int+(v->>'part')::int+(v->>'none')::int+(v->>'coverage_not_assessed')::int=(v->>'short')::int) FROM jsonb_each(pg_temp.q()->'summary') e(k,v)),'classes add to short');
SELECT pg_temp.ok((SELECT sum((v->>'materials')::int)=11 AND sum((v->>'short')::int)=6 AND sum((v->>'shortage_not_assessed')::int)=4 FROM jsonb_each(pg_temp.q()->'summary') e(k,v)),'counts add up to every queue material');
SELECT pg_temp.ok(jsonb_array_length(pg_temp.q()->'items')=6 AND pg_temp.q()#>>'{items,0,name}'='Part Cover Cap','items in rank order');
SELECT pg_temp.ok(pg_temp.q()#>>'{further_indent,counts,PM}'='1' AND pg_temp.q()#>>'{further_indent,provisional}'='1' AND pg_temp.q()#>>'{further_indent,not_assessed}'='1','further indents: established and provisional only, the rest counted');
SELECT pg_temp.ok(pg_temp.q()#>>'{outstanding_indent_value,known_value_inr}'='1520' AND pg_temp.q()#>>'{outstanding_indent_value,lines_without_value}'='1'
  AND pg_temp.q()#>>'{outstanding_indent_value,older_than_180_days_inr}'='500' AND pg_temp.q()#>>'{outstanding_indent_value,by_kind,RM}'='1500','indent value: missing counted, never zero');

-- 5/12/13: both reader groups see the same materials and rank; no quantity, indent or value without procurement access
SELECT pg_temp.ok((SELECT string_agg(i->>'material_id'||':'||(i->>'impact_rank')||':'||(i->>'batches_short'),',' ORDER BY (i->>'impact_rank')::int)
   FROM jsonb_array_elements(pg_temp.pr()->'kinds') k, jsonb_array_elements(k->'items') i)
  =(SELECT string_agg(stock_item_id||':'||impact_rank||':'||batches_short,',' ORDER BY impact_rank) FROM pop WHERE state='SHORT'),'same materials, rank and batch counts for every reader');
SELECT pg_temp.ok(pg_temp.pr()::text !~* '"[a-z_]*(qty|quantity|indent|uncovered|value|coverage|amount)[a-z_]*"\s*:','no quantity, indent, coverage or value in the unrestricted block');
SELECT pg_temp.ok(jsonb_array_length(pg_temp.pr()#>'{supply,not_assessed}')=4,'unassessed materials supplied to every reader of the section');
-- released client: same names and types
SELECT pg_temp.ok((SELECT bool_and(i ?& ARRAY['material_id','material','uom','rank','affected_batches','deficit_batches','competing_demand_batches','requirement_lines']
    AND jsonb_typeof(i->'affected_batches')='number') FROM jsonb_array_elements(pg_temp.pr()->'kinds') k, jsonb_array_elements(k->'items') i)
  AND pg_temp.pr() ?& ARRAY['contract','basis','physical_shortage_verified','taxonomy','ranking_rule','kinds','rm_stock_record_exceptions','consistency','unsupported_distinctions'],'compatibility fields kept');
DO $$ BEGIN
 PERFORM set_config('fixture.procurement','off',true);
 BEGIN PERFORM periodic_private.material_quantities_v1(); RAISE EXCEPTION 'P4 FAIL: restricted section served without permission';
 EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'ok restricted section refused without procurement access'; END;
END $$;
-- 12/13: indirect materials. Without procurement access no indent, net requirement, recommendation or cover; the same items, rank and stock
SELECT set_config('fixture.procurement','off',false);
CREATE TEMP TABLE ind_off AS SELECT periodic_private.ind_priority_v1(true) j;
SELECT set_config('fixture.procurement','on',false);
CREATE TEMP TABLE ind_on AS SELECT periodic_private.ind_priority_v1(true) j;
SELECT pg_temp.ok((SELECT bool_and(i->'outstanding_indent_qty'='null' AND i->'net_requirement_qty'='null' AND i->'recommended_qty'='null' AND i->'cover_ratio'='null' AND (i->>'procurement_restricted')::boolean)
  FROM ind_off, jsonb_array_elements(j->'items') i),'indirect: restricted quantities removed without procurement access');
SELECT pg_temp.ok((SELECT string_agg(i->>'name'||':'||(i->>'rank')||':'||(i->>'stock_qty'),',' ORDER BY (i->>'rank')::int) FROM ind_off, jsonb_array_elements(j->'items') i)
  =(SELECT string_agg(i->>'name'||':'||(i->>'rank')||':'||(i->>'stock_qty'),',' ORDER BY (i->>'rank')::int) FROM ind_on, jsonb_array_elements(j->'items') i),'indirect: same items, rank and stock for every reader');
SELECT pg_temp.ok((SELECT jsonb_array_length(j->'items')=2 AND j#>>'{items,0,net_requirement_qty}'='3' AND j#>>'{items,0,outstanding_indent_qty}'='1' AND NOT (j#>'{items,0}') ? 'procurement_restricted' FROM ind_on),'indirect: unchanged with procurement access');
SELECT pg_temp.ok(NOT has_function_privilege('authenticated','periodic_private.material_shortage_population_v1(boolean)','execute'),'population not callable directly');

-- states: newer stock gives INTERIM; a set rebuilt outside a run gives UNAVAILABLE with no figures
INSERT INTO public.tally_plm_stock_snapshot(as_of_date,tally_item_name,qty_value) VALUES(current_date+1,'Part Cover Cap',1);
SELECT pg_temp.ok(pg_temp.q()->>'state'='INTERIM' AND pg_temp.q()#>>'{generation,newer_stock_loaded}'='true' AND jsonb_array_length(pg_temp.q()->'items')=6,'interim keeps the assessment with its own date');
DELETE FROM public.tally_plm_stock_snapshot WHERE as_of_date=current_date+1;
UPDATE public.rm_reservation_snapshot_current_month SET uncovered_qty=11 WHERE batch_number='F1';
SELECT pg_temp.ok(pg_temp.q()->>'state'='UNAVAILABLE' AND NOT pg_temp.q() ? 'items' AND NOT pg_temp.q() ? 'summary','unavailable: no shortage figures');
SELECT pg_temp.ok((SELECT bool_and(jsonb_array_length(k->'items')=0) FROM jsonb_array_elements(pg_temp.pr()->'kinds') k) AND pg_temp.pr()#>>'{supply,state}'='UNAVAILABLE','unrestricted block also shows none');
SELECT public.fixture_publish();
SELECT pg_temp.ok(pg_temp.q()->>'state'='CURRENT','a new generation restores it');
-- month change before the new generation
UPDATE app_private.material_refresh_generation SET queue_month=(queue_month-interval '1 month')::date WHERE generation_id=(SELECT max(generation_id) FROM app_private.material_refresh_generation);
SELECT pg_temp.ok(pg_temp.q()->>'state' IN ('INTERIM','UNAVAILABLE'),'an older month is never shown as current');
\echo P4_ACCEPTANCE_PASS
