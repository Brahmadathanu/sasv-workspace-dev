\set ON_ERROR_STOP on
-- Run ONLY in an isolated disposable database after loading the migration.
-- The fixture harness must supply authenticated claims for an EI-authorized test actor.
BEGIN;
SET ROLE authenticated;
SET test.actor='00000000-0000-0000-0000-000000000001';
SET test.entry='yes';
SET "test.full"='yes';
SET test.ops='yes';
SET test.export='yes';
SET test.finance_export='yes';
DO $$
DECLARE c jsonb; s jsonb;
BEGIN
 c:=public.ei_periodic_report_context_v1('daily',date '2026-12-14');
 ASSERT c->>'from'='2026-12-14' AND c->>'to'='2026-12-14';
 ASSERT (c->>'start_inclusive')::timestamptz=timestamptz '2026-12-13 18:30:00+00';
 ASSERT (c->>'end_exclusive')::timestamptz=timestamptz '2026-12-14 18:30:00+00';
 ASSERT c->>'publication_state'='DRAFT';
 c:=public.ei_periodic_report_context_v1('weekly',date '2026-12-13');
 ASSERT c->>'from'='2026-12-07' AND c->>'previous_from'='2026-11-30';
 c:=public.ei_periodic_report_context_v1('monthly',date '2026-11-30');
 ASSERT c->>'from'='2026-11-01' AND c->>'fy_from'='2026-04-01';
 c:=public.ei_periodic_report_context_v1('monthly',date '2026-03-31');
 ASSERT c->>'fy_from'='2025-04-01';
 BEGIN
 PERFORM public.ei_periodic_report_context_v1('weekly',date '2026-12-14');
 RAISE EXCEPTION 'Invalid weekly date accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN
 PERFORM public.ei_periodic_report_context_v1('monthly',date '2026-11-29');
 RAISE EXCEPTION 'Invalid monthly date accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN
 PERFORM public.ei_periodic_report_section_v1('daily',date '2026-12-14','sales',201,0);
 RAISE EXCEPTION 'Invalid page accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 s:=public.ei_periodic_report_section_v1('wip',date '2026-11-30','wip');
 ASSERT s->>'status' IN ('UNAVAILABLE','WITHHELD');
 ASSERT s->'data'='null'::jsonb;
 ASSERT NOT has_function_privilege('anon','public.ei_periodic_report_context_v1(text,date)','execute');
 ASSERT NOT has_function_privilege('anon','public.ei_periodic_report_section_v1(text,date,text,integer,integer)','execute');
END $$;

DO $$
DECLARE c jsonb; s jsonb; id uuid; ts timestamptz; p jsonb; k text;
BEGIN
 c:=ei_periodic_report_context_v1('monthly','2025-02-28');
 ASSERT c->>'prior_year_to'='2024-02-29' AND c->>'prior_fy_to'='2024-02-29';
 ASSERT ei_periodic_report_context_v1('monthly','2024-02-29')->>'prior_year_to'='2023-02-28';
 ASSERT ei_periodic_report_context_v1('weekly','2026-12-13')->>'prior_year_from'='2025-12-08';
 BEGIN PERFORM ei_periodic_report_context_v1('daily',current_date+1); RAISE EXCEPTION 'open day';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 PERFORM set_config('test.external','yes',true);
 BEGIN PERFORM ei_periodic_report_context_v1('daily','2026-12-14'); RAISE EXCEPTION 'reviewer';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('test.external','no',true);
 ASSERT ei_periodic_report_context_v1('daily','2026-04-01')->>'fy_from'='2026-04-01';
 ASSERT ei_periodic_report_section_v1('daily','2024-01-01','sales')#>>'{data,current,status}'='UNAVAILABLE';
 ASSERT ei_periodic_report_section_v1('daily','2024-01-02','sales')#>>'{data,current,observed_mapped_amount}'='0';
 ASSERT ei_periodic_report_section_v1('daily','2024-01-02','sales_daily')->>'status'='NOT_APPLICABLE';
 ASSERT ei_periodic_report_section_v1('daily','2024-01-02','pipeline')->>'from' IS NULL;
 s:=ei_periodic_report_section_v1('monthly','2026-11-30','plan_attainment')->'data';
 ASSERT s->>'applied_batches'='2' AND s->>'linked'='1' AND (s->>'observed_receipt_pct')::numeric=50;
 ASSERT ei_periodic_report_section_v1('monthly','2026-11-30','procurement')#>>'{data,observed_inr}'='100';
 s:=ei_periodic_report_section_v1('monthly','2026-11-30','material_shortages',1,0)->'data';
 ASSERT s->>'has_more'='true' AND s#>>'{rows,0,assessment}'='RESERVATION_OR_EVIDENCE_REVIEW';
 ASSERT ei_periodic_report_section_v1('monthly','2026-11-30','material_shortages',1,1)#>>'{data,rows,0,assessment}'='PHYSICAL_SHORTAGE';
 ASSERT ei_periodic_report_section_v1('monthly','2026-11-30','material_shortages',1,2)#>>'{data,rows,0,assessment}'='ISSUE_PENDING_STOCK_AVAILABLE';
 FOREACH k IN ARRAY ARRAY['collections','payments','profitability'] LOOP
  s:=ei_periodic_report_section_v1('monthly','2026-11-30',k);
  ASSERT s @> '{"status":"COMING_SOON","reason":"SOURCE_INTEGRATION_PENDING","data":null,"source":null}';
 END LOOP;
 ASSERT ei_periodic_report_section_v1('wip','2026-11-30','wip')->>'status'='UNAVAILABLE';
 ASSERT ei_periodic_report_section_v1('monthly','2026-11-30','finance')->>'status'='PROVISIONAL';
 PERFORM set_config('test.ops','no',true);
 s:=ei_periodic_report_section_v1('monthly','2026-11-30','profitability');
 ASSERT s->>'status'='WITHHELD' AND NOT s?'reason' AND s->'data'='null'::jsonb;
 PERFORM set_config('test.ops','yes',true);
 ASSERT (SELECT 'statement_timeout=30s'=ANY(proconfig) FROM pg_proc
    WHERE oid='public.ei_periodic_generate_v1(text,date)'::regprocedure);
 ASSERT NOT has_schema_privilege('authenticated','periodic_private','usage');
 BEGIN PERFORM ei_periodic_generate_v1('wip','2026-11-30'); RAISE EXCEPTION 'missing close generated';
 EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL; END;
 id:=ei_periodic_generate_v1('daily','2026-12-14');
 ASSERT ei_periodic_retrieve_v1(id)#>>'{sections,collections,status}'='COMING_SOON';
 ASSERT ei_periodic_publish_v1(id) IS NOT NULL;
 ASSERT ei_periodic_retrieve_v1(id)#>>'{sections,sales_products,data,period}'='custom';
 id:=ei_periodic_generate_v1('weekly','2026-12-13');
 ASSERT ei_periodic_retrieve_v1(id)#>>'{sections,payments,status}'='COMING_SOON';
 ASSERT ei_periodic_publish_v1(id) IS NOT NULL;
 ASSERT jsonb_array_length(ei_periodic_retrieve_v1(id)#>'{sections,sales_daily,data,rows}')=7;
 id:=ei_periodic_generate_v1('monthly','2026-11-30');
 p:=ei_periodic_retrieve_v1(id);
 FOREACH k IN ARRAY ARRAY['collections','payments','profitability'] LOOP
  ASSERT p->'sections'->k @> '{"status":"COMING_SOON","reason":"SOURCE_INTEGRATION_PENDING","data":null}';
  ASSERT ei_periodic_page_v1(id)->'sections'->k->>'status'='COMING_SOON';
  ASSERT ei_periodic_page_v1(id,k) @> '{"data":null,"reason":"SOURCE_INTEGRATION_PENDING","page_more":false}';
 END LOOP;
 ASSERT NOT (p->'sections' ? 'wip');
 ASSERT p=ei_periodic_retrieve_v1(id) AND p#>>'{sections,filling_packing,data,rows,0,sku_id}'='33'
   AND p#>>'{sections,manufacturing,data,rows,0,batch_number}'='A'
   AND p#>>'{sections,manufacturing,data,rows,0,product_id}'='22';
 ASSERT jsonb_array_length(p#>'{sections,material_shortages,data,rows}')=3;
 ASSERT ei_periodic_page_v1(id)#>'{sections,material_shortages,data}' IS NULL;
 ASSERT ei_periodic_page_v1(id,'material_shortages',1,1)#>'{data,rows,0}'=p#>'{sections,material_shortages,data,rows,1}';
 ASSERT ei_periodic_page_v1(id,'material_shortages',1,1)->>'page_more'='true';
 ts:=ei_periodic_publish_v1(id);
 ASSERT ts=ei_periodic_publish_v1(id) AND ei_periodic_retrieve_v1(id)->>'publication_state'='PUBLISHED';
 PERFORM set_config('test.actor','00000000-0000-0000-0000-000000000002',true);
 BEGIN PERFORM ei_periodic_retrieve_v1(id); RAISE EXCEPTION 'audience'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('test.actor','00000000-0000-0000-0000-000000000001',true);
 FOREACH k IN ARRAY ARRAY['ops','export','finance_export','full','entry'] LOOP
  PERFORM set_config('test.'||k,'no',true);
  BEGIN PERFORM ei_periodic_retrieve_v1(id); RAISE EXCEPTION 'revocation %',k; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  IF k IN ('export','finance_export','entry') THEN
   BEGIN PERFORM ei_periodic_generate_v1('daily','2026-12-14'); RAISE EXCEPTION 'unauthorized'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  END IF;
  PERFORM set_config('test.'||k,'yes',true);
 END LOOP;
 PERFORM set_config('test.full','no',true);
 FOREACH k IN ARRAY ARRAY['alerts','kyc','finance','manufacturing','pipeline','material_shortages','procurement','profitability','collections','payments'] LOOP
  s:=ei_periodic_report_section_v1('daily','2026-12-14',k);
  ASSERT s->>'status'='WITHHELD' AND NOT s?'reason' AND s->'data'='null'::jsonb;
 END LOOP;
END $$;
RESET ROLE;
SET ROLE anon;
DO $$ BEGIN
 BEGIN PERFORM public.ei_periodic_report_context_v1('daily','2026-12-14'); RAISE EXCEPTION 'anon';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
INSERT INTO periodic_private.wip_close VALUES('2026-11-30','2026-12-01 00:00+05:30','fixture',
 '[{"item":"A","report_uom":"L","stage":"bottle","uom":"mL","qty":4,"pack":250,"rate":2},
   {"item":"A","report_uom":"L","stage":"bulk","uom":"L","qty":1,"rate":4},
   {"item":"A","report_uom":"L","stage":"final","uom":"L","qty":3,"rate":4},
   {"item":"A","report_uom":"L","stage":"pending","uom":"L","qty":2,"rate":5,"batch":"B","deduction":2},
   {"item":"B","report_uom":"Kg","stage":"siddha","uom":"Kg","qty":1,"rate":5}]',
 '[[1,"A","L",2,3,6,3,4,12,2,4,8,26],[2,"B","Kg",1,5,5,0,0,0,0,0,0,5]]','isolated fixture');
DO $$
DECLARE w periodic_private.wip_close; v jsonb;
BEGIN
 SELECT * INTO STRICT w FROM periodic_private.wip_close;
 v:=periodic_private.value_wip(jsonb_set(w.inputs,'{3,deduction}','18'),w.expected);
 ASSERT v->>'qualified'='false' AND (v->>'abs_effect')::numeric=16;
 v:=periodic_private.value_wip(jsonb_set(w.inputs,'{2,rate}','null'),w.expected);
 ASSERT v->>'qualified'='false' AND v#>>'{totals,3}' IS NULL;
END $$;
SET ROLE authenticated;
SET "test.full"='yes';
DO $$ DECLARE id uuid; s jsonb; BEGIN
 id:=ei_periodic_generate_v1('wip','2026-11-30');
 s:=ei_periodic_retrieve_v1(id);
 ASSERT s#>>'{sections,wip,status}'='CERTIFIED' AND (s#>>'{sections,wip,data,totals,3}')::numeric=31;
END $$;
ROLLBACK;
