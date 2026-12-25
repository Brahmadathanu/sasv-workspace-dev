\set ON_ERROR_STOP on
-- R3 part 3 acceptance (#641): lossless payload compaction.  Disposable local database only.  The section stub carries the production RETURN statement verbatim.
CREATE SCHEMA IF NOT EXISTS app_private; CREATE SCHEMA IF NOT EXISTS periodic_private;
CREATE OR REPLACE FUNCTION pg_temp.gen_pipeline(n int) RETURNS jsonb LANGUAGE sql AS $$
 SELECT jsonb_agg(jsonb_build_object('row_key','R'||g,'bmr_id',g,'product_name','Product '||(g%40),'primary_state',(ARRAY['WIP','WIP','FG_BULK','BOTTLED'])[1+g%4],
   'sku_pack_size',100,'wip_due_date',CASE WHEN g%4=0 THEN to_jsonb(('2026-12-'||(10+g%15))::text) ELSE 'null'::jsonb END,
   'remaining_bulk_reference_value',(g%7)*1.5000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000,
   'packed_stock_reference',CASE WHEN g%9=0 THEN '{"basis":"APPROVED_SKU_PRIME_COST","value":12.50,"status":"PARTIAL","observed_count":2,"qualified_count":1}'::jsonb
        ELSE '{"basis":"APPROVED_SKU_PRIME_COST","value":null,"status":"UNAVAILABLE","observed_count":0,"qualified_count":0}'::jsonb END,
   'material_issue_reference',jsonb_build_object('scope','CURRENT_BATCH','as_of_date','2026-12-25',
     'cost_reference','{"run_id":143,"approved_at":"2026-10-24T13:46:24+05:30","period_start":"2026-10-01","valuation_date":"2026-10-22"}'::jsonb,
     'RM',jsonb_build_object('basis','GROSS_RECORDED_ISSUE_REFERENCE','value',null,'status',CASE WHEN g%11=0 THEN 'PARTIAL' ELSE 'UNAVAILABLE' END,'currency','INR',
          'issue_codes',jsonb_build_array('NET_ISSUE_RECONCILIATION_UNVERIFIED'),'observed_count',g%30,'qualified_count',0)
       ||CASE WHEN g%3=0 THEN jsonb_build_object('latest_voucher_date','2026-12-22','as_of_date','2026-12-25') ELSE '{}'::jsonb END,
     'PM',jsonb_build_object('basis','GROSS_RECORDED_ISSUE_REFERENCE','value',CASE WHEN g%50=0 THEN 3.25 END,'status','UNAVAILABLE','currency','INR','issue_codes','[]'::jsonb,'observed_count',0,'qualified_count',0)))
   ORDER BY g) FROM generate_series(1,n) g $$;
CREATE OR REPLACE FUNCTION pg_temp.gen_ms(n int) RETURNS jsonb LANGUAGE sql AS $$
 SELECT jsonb_agg(jsonb_build_object('kind',CASE WHEN g%3=0 THEN 'PM' ELSE 'RM' END,'product_id',g%40,'batch_number','B'||g,'material_id',g%90,'material','Material '||(g%90),'uom','Kg',
   'available',(g%13)*2.5000000000000000000000000000,'required',(g%17)*1.0000000000000000000000000000,'shortage',(g%5)*0.7500000000000000000000000,
   'assessment',(ARRAY['BOOK_STOCK_DEFICIT','BOOK_STOCK_DEFICIT','RESERVATION_CONSTRAINT','RECEIVING_BACKED'])[1+g%4],'primary_state','WIP',
   'refreshed_at','2026-12-25T06:00:00+05:30','snapshot_refreshed_at','2026-12-25T06:00:00+05:30') ORDER BY g) FROM generate_series(1,n) g $$;
-- section stub: carries the production RETURN statement verbatim
CREATE FUNCTION periodic_private.section_v1(c jsonb, ops jsonb, k text, lim integer, offn integer, complete boolean) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path TO 'pg_catalog' AS $f$
DECLARE v jsonb; s text:='PROVISIONAL'; scope text:='CURRENT_POSITION'; f date; d date; src text:='x'; reason text; envelope jsonb:=jsonb_build_object('section',k);
BEGIN
 IF k='pipeline' THEN v:=jsonb_build_object('rows',pg_temp.gen_pipeline((c->>'n')::int),'total_rows',(c->>'n')::int,'queue_gate_evidence','{"scope":"X"}'::jsonb);
 ELSIF k='material_shortages' THEN v:=jsonb_build_object('rows',pg_temp.gen_ms((c->>'n')::int),'total_rows',(c->>'n')::int,
     'blocker_evidence',jsonb_build_object('rows',pg_temp.gen_ms(((c->>'n')::int)/2),'line_count',1),
     'independent_material_evidence',jsonb_build_object('rows',pg_temp.gen_pipeline(30)),'material_priority_v1','{"contract":"MATERIAL_PRIORITY_V1"}'::jsonb);
 ELSE v:=jsonb_build_object('rows',pg_temp.gen_ms((c->>'n')::int)); END IF;
 RETURN envelope||jsonb_build_object('status',s,'scope',scope,'from',f,'to',d,'source',src,'reason',reason,'data',v);
EXCEPTION WHEN insufficient_privilege THEN RETURN envelope||jsonb_build_object('status','WITHHELD','data',NULL);
END $f$;
-- uncompacted references (before the migration)
CREATE TEMP TABLE _before AS SELECT k, periodic_private.section_v1(jsonb_build_object('n',2500),'{}',k,200,0,true) r FROM unnest(ARRAY['pipeline','material_shortages','alerts']) k;
CREATE TEMP TABLE _md5 AS SELECT md5(pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure)) pre;
\ir :migration_sql
\ir :migration_sql
CREATE OR REPLACE FUNCTION pg_temp.decode(p_data jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE out jsonb:=p_data; kk text; sub jsonb; dflt jsonb;
BEGIN
 IF jsonb_typeof(p_data)<>'object' THEN RETURN p_data; END IF;
 IF p_data->>'rows_encoding'='DEFAULTS_V1' THEN
  out:=jsonb_set(out,'{rows}',(SELECT jsonb_agg(periodic_private.unfactor_v1(r,p_data->'row_defaults') ORDER BY ord) FROM jsonb_array_elements(p_data->'rows') WITH ORDINALITY t(r,ord)))-'row_defaults'-'rows_encoding';
 END IF;
 FOR kk IN SELECT jsonb_object_keys(out) LOOP
  IF jsonb_typeof(out->kk)='object' AND kk<>'rows' THEN out:=jsonb_set(out,ARRAY[kk],pg_temp.decode(out->kk)); END IF;
 END LOOP;
 RETURN out;
END $$;
-- CAPABILITY NEGOTIATION: a caller without the header (old PWA, Electron, scripts) gets exactly the original representation
DO $t$ DECLARE kn text; b jsonb; BEGIN
 FOREACH kn IN ARRAY ARRAY['pipeline','material_shortages','alerts'] LOOP
  PERFORM set_config('request.headers','',false);
  b:=periodic_private.section_v1(jsonb_build_object('n',2500),'{}',kn,200,0,true);
  ASSERT b->'data'=(SELECT r->'data' FROM _before WHERE _before.k=kn), kn||': no header -> identical to the original representation';
  ASSERT (b->'data')::text=(SELECT (r->'data')::text FROM _before WHERE _before.k=kn), kn||': no header -> identical text (no trim_scale, no marker)';
 END LOOP;
 PERFORM set_config('request.headers','{"x-report-encoding":"other"}',false);
 ASSERT NOT (periodic_private.section_v1(jsonb_build_object('n',2500),'{}','pipeline',200,0,true)->'data') ? 'rows_encoding', 'unknown value -> original';
 PERFORM set_config('request.headers','not json',false);
 ASSERT NOT (periodic_private.section_v1(jsonb_build_object('n',2500),'{}','pipeline',200,0,true)->'data') ? 'rows_encoding', 'unreadable header -> original, no error';
 PERFORM set_config('request.headers','{"X-Report-Encoding":"DEFAULTS-V1"}',false);
 RAISE NOTICE 'OK negotiation: absent, unknown and unreadable headers receive the original representation byte for byte';
END $t$;
SELECT set_config('request.headers','{"x-report-encoding":"defaults-v1"}',false);
DO $t$
DECLARE a jsonb; b jsonb; kn text; n int; ok boolean; raw int; cmp int;
BEGIN
 FOREACH kn IN ARRAY ARRAY['pipeline','material_shortages'] LOOP
  a:=(SELECT r FROM _before WHERE _before.k=kn); b:=periodic_private.section_v1(jsonb_build_object('n',2500),'{}',kn,200,0,true);
  ASSERT b#>>'{data,rows_encoding}'='DEFAULTS_V1' AND b#>'{data,row_defaults}' IS NOT NULL, kn||' is compacted';
  ASSERT jsonb_array_length(b#>'{data,rows}')=2500 AND (b#>>'{data,total_rows}')::int=2500, kn||' keeps every row and the reconciled total';
  raw:=length(a::text); cmp:=length(b::text);
  ASSERT pg_temp.decode(b->'data')=a->'data', kn||' round trip is exact (all rows, all keys, nested blocks, nulls, absent keys)';
  RAISE NOTICE 'OK % lossless; % -> % bytes (% pct smaller)',kn,raw,cmp,round(100.0*(raw-cmp)/raw);
 END LOOP;
 -- nested rows of the second section
 b:=periodic_private.section_v1(jsonb_build_object('n',2500),'{}','material_shortages',200,0,true);
 ASSERT b#>>'{data,blocker_evidence,rows_encoding}'='DEFAULTS_V1' AND b#>>'{data,independent_material_evidence,rows_encoding}'='DEFAULTS_V1', 'nested row arrays compacted';
 ASSERT (SELECT r FROM _before WHERE _before.k='material_shortages')->'data'=pg_temp.decode(b->'data'), 'nested round trip';
 -- UNAVAILABLE evidence states survive as data: restored rows still carry them
 a:=pg_temp.decode(periodic_private.section_v1(jsonb_build_object('n',2500),'{}','pipeline',200,0,true)->'data');
 ASSERT (SELECT count(*) FROM jsonb_array_elements(a->'rows') r WHERE r#>>'{material_issue_reference,RM,status}'='UNAVAILABLE' AND (r#>'{material_issue_reference,RM}') ? 'value' AND r#>'{material_issue_reference,RM,value}'='null'::jsonb)>2000, 'unavailable stays null, never zero';
 ASSERT (SELECT count(*) FROM jsonb_array_elements(a->'rows') r WHERE (r#>'{material_issue_reference,PM}') ? 'latest_voucher_date')=0, 'a key absent in the original is not invented';
 -- small sections and other sections are untouched
 b:=periodic_private.section_v1(jsonb_build_object('n',19),'{}','pipeline',200,0,true); ASSERT NOT (b->'data') ? 'rows_encoding', 'fewer than 20 rows: unchanged';
 b:=periodic_private.section_v1(jsonb_build_object('n',2500),'{}','alerts',200,0,true); ASSERT (b->'data')=(SELECT r->'data' FROM _before WHERE _before.k='alerts'), 'other sections unchanged';
 -- hostile shapes fall back to the uncompacted section, never to a broken one
 ASSERT periodic_private.compact_section_v1('pipeline',jsonb_build_object('rows',(SELECT jsonb_agg(CASE WHEN g=5 THEN '"x"'::jsonb ELSE '{"a":1}'::jsonb END) FROM generate_series(1,30) g)))->'rows_encoding' IS NULL, 'non-object row: no marker';
 ASSERT periodic_private.compact_section_v1('pipeline',NULL) IS NULL AND periodic_private.compact_section_v1('pipeline','[1,2]'::jsonb)='[1,2]'::jsonb, 'null and non-object data pass through';
 RAISE NOTICE 'OK 20-row threshold, other sections unchanged, absent keys not invented, unavailable stays null, hostile shapes pass through';
END $t$;
-- rollback restores the pre-image exactly
CREATE SCHEMA IF NOT EXISTS supabase_migrations; CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations(version text PRIMARY KEY,name text,statements text[]);
INSERT INTO supabase_migrations.schema_migrations(version,name) VALUES('20261225120000','periodic_report_payload_compaction_641');
BEGIN;
\ir :rollback_sql
COMMIT;
DO $t$ BEGIN
 ASSERT md5(pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure))=(SELECT pre FROM _md5), 'pre-image restored exactly';
 ASSERT to_regprocedure('periodic_private.accepts_defaults_v1()') IS NULL AND to_regprocedure('periodic_private.factor_v1(jsonb,jsonb)') IS NULL AND to_regprocedure('periodic_private.compact_section_v1(text,jsonb)') IS NULL AND to_regclass('app_private.r3_rollback_defs') IS NULL, 'objects removed';
 ASSERT NOT EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version='20261225120000'), 'ledger row removed';
 ASSERT NOT (periodic_private.section_v1(jsonb_build_object('n',2500),'{}','pipeline',200,0,true)->'data') ? 'rows_encoding', 'after rollback the report is uncompacted again, even for a caller that asks for the compact form';
 RAISE NOTICE 'OK rollback restores the pre-image; the report is uncompacted again';
END $t$;
SELECT 'R3_P3_COMPACTION_PASS' AS result;
