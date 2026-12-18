-- Rollback of 20261218160406: restore the previous render() (55000 unless CERTIFIED) and drop the new functions.
DO $$ BEGIN IF to_regclass('cron.job') IS NOT NULL THEN
 EXECUTE $c$SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname='ei_periodic_month_end_capture'$c$; END IF; END $$;
CREATE OR REPLACE FUNCTION periodic_private.render(c jsonb,ops jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path=pg_catalog AS $$
DECLARE sections jsonb; kind text:=c->>'kind'; keys text[];
BEGIN
 IF kind='wip' THEN keys:=ARRAY['wip'];
 ELSE
  keys:=ARRAY['sales','sales_mtd','sales_territory','sales_products','sales_skus','sales_coverage',
    'sales_refresh','sales_comparison','production_summary','production_previous','manufacturing','filling_packing',
    'pipeline','production_exceptions','plan_attainment','material_shortages','finance','collections',
    'payments','materials','finished_goods','procurement','alerts'];
  IF kind='weekly' THEN keys:=keys||ARRAY['sales_daily','production_daily']; END IF;
  IF kind='monthly' THEN keys:=keys||ARRAY['sales_fytd','production_prior_year','production_fytd',
    'production_prior_fytd','kyc','production_value','profitability']; END IF;
 END IF;
 -- Aggregate once so large pipeline and material arrays are not copied for each later section.
 WITH parts AS MATERIALIZED (
   SELECT k,periodic_private.section_v1(c,ops,k,200,0,true) AS part
   FROM unnest(keys) t(k) WHERE kind<>'monthly' OR k<>'sales_mtd'
 ), expanded AS (
   SELECT k,part FROM parts
   UNION ALL
   SELECT 'sales_mtd',jsonb_set(part,'{section}','"sales_mtd"')
   FROM parts WHERE kind='monthly' AND k='sales'
 )
 SELECT jsonb_object_agg(k,part) INTO sections FROM expanded;
 IF kind='wip' THEN
   IF sections#>>'{wip,status}'='WITHHELD' THEN RAISE insufficient_privilege; END IF;
   IF sections#>>'{wip,status}' IS DISTINCT FROM 'CERTIFIED' THEN
     RAISE EXCEPTION 'Approved reconciled close required' USING ERRCODE='55000';
   END IF;
 END IF;
 RETURN (c-'capabilities')||jsonb_build_object('sections',sections,'audience','ISSUER_ONLY','generation_state','FROZEN');
END $$;
DROP FUNCTION periodic_private.scheduled_month_end_capture(timestamptz);
DROP FUNCTION periodic_private.departmental_statement(date,jsonb);
