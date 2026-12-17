-- Isolated, read-only selection contract fixture. No production financial rows are read.
-- Simulates a complete approved close; a filtered document never issues from unapproved evidence.
-- SQL NULL = omitted selection; JSON null is invalid. Duplicates canonicalised.
WITH
stages(stage,ord) AS (VALUES ('WIP',1),('FG_BULK',2),('BOTTLED',3)),
rows(stage,amount) AS (VALUES ('WIP',100.11::numeric),('WIP',20.02::numeric),('FG_BULK',300.33::numeric),('BOTTLED',40.44::numeric)),
cases(id,requested,approved_close,shared_gate,expected_scope,expected_total,expected_valid) AS (VALUES
 ('all_omitted',NULL::jsonb,true,true,ARRAY['WIP','FG_BULK','BOTTLED'],460.90::numeric,true),
 ('all_explicit','["WIP","FG_BULK","BOTTLED"]'::jsonb,true,true,ARRAY['WIP','FG_BULK','BOTTLED'],460.90,true),
 ('wip','["WIP"]'::jsonb,true,true,ARRAY['WIP'],120.13,true),
 ('bulk','["FG_BULK"]'::jsonb,true,true,ARRAY['FG_BULK'],300.33,true),
 ('bottled','["BOTTLED"]'::jsonb,true,true,ARRAY['BOTTLED'],40.44,true),
 ('wip_bulk','["FG_BULK","WIP"]'::jsonb,true,true,ARRAY['WIP','FG_BULK'],420.46,true),
 ('wip_bottled','["BOTTLED","WIP"]'::jsonb,true,true,ARRAY['WIP','BOTTLED'],160.57,true),
 ('bulk_bottled','["BOTTLED","FG_BULK"]'::jsonb,true,true,ARRAY['FG_BULK','BOTTLED'],340.77,true),
 ('duplicates','["WIP","WIP","FG_BULK"]'::jsonb,true,true,ARRAY['WIP','FG_BULK'],420.46,true),
 ('empty','[]'::jsonb,true,true,NULL::text[],NULL::numeric,false),
 ('unknown','["WIP","MIXED"]'::jsonb,true,true,NULL,NULL,false),
 ('null_member','["WIP",null]'::jsonb,true,true,NULL,NULL,false),
 ('json_null','null'::jsonb,true,true,NULL,NULL,false),
 ('wrong_type','{"WIP":true}'::jsonb,true,true,NULL,NULL,false),
 ('unapproved_subset','["FG_BULK"]'::jsonb,false,true,ARRAY['FG_BULK'],NULL,true),
 ('shared_gate_failed','["BOTTLED"]'::jsonb,true,false,ARRAY['BOTTLED'],NULL,true)
),
input AS (SELECT *,coalesce(requested,'["WIP","FG_BULK","BOTTLED"]'::jsonb) AS choices FROM cases),
expanded AS (
 SELECT i.id,e.value
 FROM input i CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(i.choices)='array' THEN i.choices ELSE '[]'::jsonb END) e
),
validation AS (
 SELECT i.*,
   jsonb_typeof(i.choices)='array'
   AND EXISTS(SELECT 1 FROM expanded e WHERE e.id=i.id)
   AND NOT EXISTS(SELECT 1 FROM expanded e WHERE e.id=i.id
     AND (jsonb_typeof(e.value) IS DISTINCT FROM 'string' OR NOT EXISTS(SELECT 1 FROM stages s WHERE to_jsonb(s.stage)=e.value))) AS valid
 FROM input i
),
selection AS (
 SELECT v.*,
   CASE WHEN v.valid THEN ARRAY(SELECT s.stage FROM stages s WHERE EXISTS(SELECT 1 FROM expanded e WHERE e.id=v.id AND e.value=to_jsonb(s.stage)) ORDER BY s.ord) END AS selected_stages
 FROM validation v
),
documents AS (
 SELECT s.*,
   CASE WHEN s.valid AND s.approved_close AND s.shared_gate THEN (SELECT sum(r.amount) FROM rows r WHERE r.stage=ANY(s.selected_stages)) END AS selected_total,
   CASE WHEN s.valid AND s.approved_close AND s.shared_gate THEN
     (SELECT jsonb_agg(jsonb_build_object('stage',r.stage,'amount',r.amount) ORDER BY r.stage,r.amount) FROM rows r WHERE r.stage=ANY(s.selected_stages)) ELSE NULL END AS selected_rows
 FROM selection s
),
checks AS (
 SELECT *,
  valid IS NOT DISTINCT FROM expected_valid
  AND selected_stages IS NOT DISTINCT FROM expected_scope
  AND selected_total IS NOT DISTINCT FROM expected_total
  AND ((expected_total IS NULL AND selected_rows IS NULL) OR
    (expected_total IS NOT NULL AND selected_rows IS NOT NULL AND NOT EXISTS(
      SELECT 1 FROM jsonb_array_elements(selected_rows) r WHERE NOT ((r->>'stage')=ANY(selected_stages))
    ))) AS passed
 FROM documents
)
SELECT count(*) AS cases,count(*) FILTER(WHERE passed) AS passed,
 coalesce(jsonb_agg(id ORDER BY id) FILTER(WHERE NOT passed),'[]'::jsonb) AS failed
FROM checks;
