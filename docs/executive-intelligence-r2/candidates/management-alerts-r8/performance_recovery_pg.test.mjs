import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { startPg } from '../../../../supabase/tests/mis_g7/pg_harness.mjs';

const read = (path) => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
const supabase = '../../../../supabase/';
const source = supabase + 'tests/mis_g7/production_r8/';
const capabilities = ['alerts', 'finance', 'sales', 'materials', 'production', 'finished-goods'];
const owner = '00000000-0000-0000-0000-000000000101';
const reader = '00000000-0000-0000-0000-000000000102';
const areas = ['FINANCE','FINISHED_GOODS','MATERIALS','PRODUCTION','SALES'];
const setCaps = (lenses) => `SET test.capabilities='${lenses.map((lens) => 'role:ei-lens-' + lens).join(',')}';`;
const role = (actor, lenses) => setCaps(lenses) +
  ` SET ROLE authenticated; SET request.jwt.claim.sub='${actor}';`;

test('installed Management Alerts publication and retrieval', async (context) => {
  const pg = startPg();
  assert.ok(pg, 'PostgreSQL is required');
  const db = 'ei_r8_recovery';
  const sql = (script) => {
    const result = pg.psql(db, script);
    assert.equal(result.status, 0, result.err);
    return result.out;
  };

  const object = `SELECT md5(pg_get_functiondef(oid)), proacl::text, pg_get_userbyid(proowner),
                         provolatile, prosecdef, proconfig::text
                   FROM pg_proc WHERE oid='public.ei_management_alerts()'::regprocedure;`;

  try {
    pg.createDb(db);
    sql(read(source + 'fixture.sql'));
    sql(read(supabase + 'rollback-evidence/ei-r8-production/restore_management_alerts.sql')
      + read(supabase + 'rollback-evidence/ei-r8-production/restore_production_value_summary.sql'));
    sql('BEGIN;\n' + read(supabase + 'migrations/20261208161725_ei_production_approved_cost_reference.sql') + '\nCOMMIT;');
    sql(read(source + 'regression.sql')
      + read(source + 'product_scope_fixture.sql')
      + read(supabase + 'migrations/20261209120000_ei_production_product_scope.sql')
      + read(source + 'product_scope.sql'));
    sql(`CREATE OR REPLACE FUNCTION public.ei_sales_exceptions(p_limit integer DEFAULT 50,p_activity text DEFAULT NULL)
      RETURNS jsonb LANGUAGE sql STABLE AS $sales_exceptions$
      SELECT CASE WHEN current_setting('test.sales_missing',true)='yes'
        THEN '{"coverage":"NO_MAPPED_DATA","total":0}'::jsonb
        ELSE jsonb_build_object('anchor','2026-10-01','start_date','2026-10-01','total',
          CASE WHEN p_activity='NET_RETURNS' THEN 2 ELSE 5 END,
          'activity_counts','{"NET_RETURNS":2,"MISSING_MEASURES":3}'::jsonb,'import_completeness','NOT_CERTIFIED')
      END $sales_exceptions$;
      CREATE FUNCTION public.ei_sales_territory(p_to date,p_group text,p_limit integer)
        RETURNS jsonb LANGUAGE sql STABLE AS $sales_territory$
        SELECT '{"periods":[{"key":"CURRENT","from":"2026-10-01","to":"2026-10-01",
          "coverage_pct":{"absolute_sales_classified":25},"scope":{"absolute_sales_value":400},
          "attribution":{"classified_absolute":100},"residual":{"absolute_sales_value":0},
          "scope_statuses":{"CLASSIFIED":{},"IDENTITY_UNMAPPED":{},"CLASSIFICATION_MISSING":{}}}]}'::jsonb
        $sales_territory$;`);

    sql(`
      SET TIME ZONE 'Asia/Kolkata';
      CREATE TABLE public.godowns(id integer,code text,region_id integer);
      CREATE TABLE public.sku_forecast_monthly_base(sku_id bigint,godown_id integer,region_id integer,month_start date,y_hat numeric);
      CREATE TABLE public.v_sku_stock_current(sku_id bigint,godown_id integer,as_of_date date,qty_units numeric);
      CREATE TABLE public.tally_sales_vreg_snapshot(id bigint,voucher_date date,tally_item_name text);
      CREATE TABLE public.sales_item_scope(id bigint,alias_key text,effective_from date,scope text);
      CREATE FUNCTION public.normalize_key(text) RETURNS text LANGUAGE sql IMMUTABLE AS $key$ SELECT lower($1) $key$;
      GRANT SELECT ON public.tally_sales_vreg_snapshot,public.sales_item_scope TO authenticated;
      INSERT INTO public.sales_item_scope VALUES (1,'other factory','2025-01-01','OTHER_MANUFACTURING_UNIT');
      INSERT INTO public.tally_sales_vreg_snapshot VALUES
        (11,'2026-10-01','A'),(12,'2026-10-01','B'),(13,'2026-10-01','C'),(14,'2026-10-01','Other Factory'),
        (21,'2025-10-01','A'),(22,'2025-10-01','B'),(23,'2025-10-01','C'),(24,'2025-10-01','Other Factory');
      CREATE TABLE public.v_ei_sales_product_hierarchy(product_id bigint,group_id integer);
      ALTER TABLE public.product_skus ADD COLUMN is_active boolean, ADD COLUMN is_sample boolean,
        ADD COLUMN price_list_ik boolean, ADD COLUMN price_list_ok boolean;
      GRANT SELECT ON public.godowns,public.sku_forecast_monthly_base,public.v_sku_stock_current,
        public.v_ei_sales_product_hierarchy,public.product_skus TO authenticated;
      INSERT INTO public.godowns VALUES (1,'HO_IK',1),(2,'HO_OK',2),(3,'KKD',1);
      INSERT INTO public.product_skus(id,product_id,is_active,is_sample,price_list_ik,price_list_ok)
        VALUES (9001,901,true,false,true,true),(9002,901,true,false,true,false),
               (9003,902,true,false,true,false),(9004,902,true,false,true,false),
               (9005,902,true,false,true,false),(9006,902,true,false,true,false);
      INSERT INTO public.v_mis_finance_outstanding_detail VALUES
        (current_date,'Sundry Debtors',9,'Fixture debtor','ACTIVE',-80000);
      INSERT INTO public.v_ei_sales_product_hierarchy VALUES (901,110),(902,120),(903,130);
      INSERT INTO public.sku_forecast_monthly_base
      SELECT sku,godown,region,
        (date_trunc('month',current_date)+CASE WHEN extract(day FROM current_date)>=25 THEN interval '1 month' ELSE interval '0' END)::date,100
      FROM (VALUES (9001,1,1),(9001,2,2),(9002,3,1),(9003,1,1),(9004,1,1),(9005,1,1),(9006,1,1)) v(sku,godown,region);
      INSERT INTO public.v_sku_stock_current VALUES (9001,1,current_date,0),(9001,2,current_date,99),
        (9002,3,current_date,601),(9003,1,current_date,100),(9005,1,current_date,99.96),(9006,1,current_date,600.04);
      CREATE FUNCTION public.ei_sales_coverage(p_anchor date) RETURNS jsonb LANGUAGE sql STABLE AS $cover$
        SELECT jsonb_build_object('days',jsonb_agg(jsonb_build_object(
          'state','MAPPING_COUNT_MISMATCH','transaction_date',d::date,
          'raw_rows',4,'latest_job_status',CASE WHEN current_setting('test.sales_certified',true)='yes'
            THEN 'done' ELSE 'failed' END)))
        FROM generate_series(date_trunc('month',p_anchor),p_anchor,interval '1 day') d
      $cover$;
      CREATE FUNCTION public.ei_sales_product_rows(p_from date,p_to date)
      RETURNS TABLE(region_id integer,godown_id integer,product_id bigint,billed_amount numeric,sales_date date,raw_row_id bigint)
      LANGUAGE sql STABLE AS $products$
        SELECT r,g,p,CASE WHEN p_to>=date '2026-01-01' THEN y ELSE y0 END,p_to,
          CASE WHEN p_to>=date '2026-01-01' THEN n+10 ELSE n+20 END
        FROM (VALUES (1,1,1,901::bigint,50000::numeric,250000::numeric),
                     (2,2,2,902::bigint,60000::numeric,50000::numeric),
                     (3,2,2,903::bigint,100000::numeric,0::numeric)) s(n,r,g,p,y,y0)
      $products$;
      CREATE FUNCTION public.ei_sales_refresh_status() RETURNS jsonb LANGUAGE sql STABLE AS $refresh$
        SELECT '{"amount_difference":123.45,"daily_last_date_in_month":"2026-10-01","monthly_latest_month":"2026-10-01",
          "daily_source_max_inserted_at":"2026-10-01T09:30:00+05:30","refresh_job_status":"succeeded",
          "refresh_job":{"last_started_at":"2026-10-01T03:15:00+05:30"}}'::jsonb
      $refresh$;
      CREATE FUNCTION app_private.ei_debtor_ageing_bills(date,integer[],integer,integer,text,text,text,integer,integer,bigint,bigint,bigint,text,bigint)
      RETURNS TABLE(bill public.v_mis_finance_outstanding_detail,age integer,company_polarity integer,selected boolean)
      LANGUAGE sql STABLE AS $aging$
        SELECT ROW($1,'Sundry Debtors',debtor_id,'Fixture debtor','ACTIVE',raw)::public.v_mis_finance_outstanding_detail,
          age,-1,true
        FROM (VALUES (9::bigint,90,-80000::numeric),(9::bigint,91,-60000::numeric),
                     (9::bigint,181,10000::numeric),(10::bigint,180,-30000::numeric),
                     (NULL::bigint,181,-1000::numeric),(NULL::bigint,NULL,-2000::numeric)) v(debtor_id,age,raw)
      $aging$;
    `);

    sql(`
      DO $role$ BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
      END; $role$;
      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE TABLE auth.users(id uuid PRIMARY KEY);
      INSERT INTO auth.users VALUES ('${owner}'),('${reader}');
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $auth$
        SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
      $auth$;
      GRANT USAGE ON SCHEMA auth TO authenticated;
      CREATE FUNCTION public.app_is_external_reviewer() RETURNS boolean LANGUAGE sql STABLE AS $fixture$
        SELECT coalesce(current_setting('test.external',true)='yes',false)
      $fixture$;
      CREATE FUNCTION public.app_get_my_permissions() RETURNS jsonb LANGUAGE sql STABLE AS $fixture$
        SELECT to_jsonb(current_setting('test.capabilities',true))
      $fixture$;
    `);
    const legacy = sql(object);
    const body = ' SELECT public.ei_management_alerts();';
    const call = (actor=owner, lenses=capabilities) => JSON.parse(sql(role(actor,lenses)+body));
    const sample = (actor=owner,lenses=capabilities) => JSON.parse(sql(role(actor,lenses)+`
      WITH calls AS MATERIALIZED (
        SELECT n,clock_timestamp() AS t0,CASE WHEN n>0 THEN public.ei_management_alerts() END AS response,
          clock_timestamp() AS t1 FROM generate_series(1,5) g(n)
      )
      SELECT jsonb_agg(jsonb_build_object('ms',round(extract(epoch FROM t1-t0)*1000,2),
        'bytes',octet_length(response::text)) ORDER BY n) FROM calls;
    `));
    const original = call();
    assert.equal(original.rows.length,10);
    const originalTiming = sample();
    // The rolled-back SQL is installed only inside this disposable acceptance database.
    sql('BEGIN;\n' + read('replace_management_alerts.sql') + '\nCOMMIT;');
    const reference = call();
    const referenceTiming = sample();
    sql('BEGIN;\n' + read('restore_management_alerts.sql') + '\nCOMMIT;');
    const migration = read(supabase + 'migrations/20261211034319_ei_r8_management_alerts_performance_recovery.sql');
    sql('BEGIN;\n' + migration + '\nCOMMIT;');
    assert.equal(sql(object).slice(33),legacy.slice(33));
    const missing = call();
    assert.equal(missing.expected_checks,33);
    assert.equal(missing.unavailable_checks,33);
    assert.ok(missing.rows.every((r)=>r.findings===null && r.assessment_refresh.state==='MISSING'));

    const work = (area,actor=owner,lenses=capabilities,offset=0) => setCaps(lenses)+
      ` SELECT app_private.ei_alerts_refresh('${actor}','${area}',
        current_timestamp-interval '${120-offset} seconds',current_timestamp+interval '20 minutes');`;
    const publication = areas.map((area)=> {
      const started = performance.now();
      assert.equal(sql(work(area)),'SUCCEEDED',area);
      return Math.round((performance.now()-started)*100)/100;
    });
    const fresh = call();
    assert.deepEqual(fresh.rows.map(({assessment_refresh,...row})=>row),reference.rows);
    assert.equal(fresh.checks_assessed,reference.checks_assessed);
    for (const old of original.rows) {
      const row = fresh.rows.find((item)=>item.key===old.key);
      for (const [key,value] of Object.entries(old)) assert.deepEqual(row[key],value);
    }
    assert.equal(sql(setCaps(capabilities)+` SELECT app_private.ei_alerts_refresh('${owner}','FINANCE',
      (SELECT last_slot FROM app_private.ei_alerts_status WHERE actor='${owner}' AND area='FINANCE'),
      now()+interval '20 minutes');`),'ALREADY_PROCESSED');
    assert.equal(sql(work('FINANCE',reader,['alerts','finance'])),'SUCCEEDED');
    const partial = call(reader,['alerts','finance']);
    assert.equal(partial.expected_checks,4);
    assert.equal(sql(role(reader,['alerts','finance'])+" SELECT count(*) FROM app_private.ei_alerts_manifest();"),'4');
    assert.ok(partial.rows.every((r)=>r.area==='FINANCE'));
    assert.equal(sql(role(reader,['alerts','finance'])+` SELECT count(*) FROM app_private.ei_alerts_verified WHERE actor='${owner}';`),'0');
    assert.equal(call(owner,['alerts','finance']).unavailable_checks,4);
    assert.equal(JSON.parse(sql(role(owner,capabilities)+" SET test.external='yes';"+body)).unavailable_checks,33);
    assert.equal(pg.psql(db,role(reader,['finance'])+body).status,3);
    assert.notEqual(pg.psql(db,role(reader,['alerts','finance'])+` SELECT app_private.ei_alerts_refresh('${owner}','FINANCE',now(),now()+interval '10 minutes');`).status,0);
    assert.notEqual(pg.psql(db,role(reader,['alerts','finance'])+` DELETE FROM app_private.ei_alerts_verified;`).status,0);
    assert.notEqual(pg.psql(db,'SET ROLE anon;'+body).status,0);

    const fastTiming = sample();
    const restrictedTiming = sample(reader,['alerts','finance']);
    assert.ok(fastTiming[0].ms<1000);
    assert.ok(fastTiming.slice(1).every(({ms,bytes})=>ms<500 && bytes<65536));
    const writer = pg.psqlAsync(db,`BEGIN;
      LOCK TABLE public.v_mis_finance_outstanding_detail IN ACCESS EXCLUSIVE MODE;
      SELECT pg_advisory_xact_lock(hashtextextended('ei_alerts:${owner}:FINANCE',0));
      SELECT pg_sleep(2); ROLLBACK;`);
    let locked = false;
    for (let i=0;i<20 && !locked;i++) {
      locked = sql("SELECT EXISTS(SELECT FROM pg_locks WHERE locktype='advisory' AND granted);")==='t';
      if (!locked) await new Promise((resolve)=>setTimeout(resolve,25));
    }
    assert.ok(locked);
    assert.equal(sql(work('FINANCE',owner,capabilities,1)),'BUSY');
    const concurrent = await Promise.all(Array.from({length:6},()=>pg.psqlAsync(db,role(owner,capabilities)+
      ` SET statement_timeout='500ms'; SELECT jsonb_array_length(public.ei_management_alerts()->'rows');`)));
    assert.ok(concurrent.every((r)=>r.status===0 && r.out.trim()==='33'),JSON.stringify(concurrent));
    await writer;

    sql('REVOKE SELECT ON public.tally_sales_vreg_snapshot FROM authenticated;');
    assert.equal(sql(work('SALES',owner,capabilities,1)),'FAILED');
    const failed = call();
    assert.equal(failed.rows.find((r)=>r.key==='sales.net_returns').assessment_refresh.state,'REFRESH_FAILED');
    assert.equal(failed.rows.find((r)=>r.key==='sales.net_returns').evidence_date,reference.rows.find((r)=>r.key==='sales.net_returns').evidence_date);
    assert.equal(sql(role(owner,capabilities)+" SELECT count(*) FROM app_private.ei_alerts_verified WHERE area='SALES';"),'0');
    assert.equal(sql("SELECT count(*) FROM app_private.ei_alerts_verified WHERE area='SALES' AND actor='"+owner+"';"),'1');
    sql('GRANT SELECT ON public.tally_sales_vreg_snapshot TO authenticated;');
    assert.equal(sql(work('SALES',owner,capabilities,2)),'SUCCEEDED');
    sql("UPDATE app_private.ei_alerts_status SET valid_until=now()-interval '1 second' WHERE area='FINANCE';");
    const stale = call();
    const aged = stale.rows.find((r)=>r.key==='finance.aged_90');
    assert.equal(aged.assessment_refresh.state,'STALE');
    assert.equal(aged.findings,null);
    assert.equal(aged.exposure_amount,undefined);
    assert.ok(stale.rows.filter((r)=>r.area==='FINANCE').every((r)=>r.findings===null));
    assert.equal(sql(role(owner,capabilities)+" SELECT count(*) FROM app_private.ei_alerts_verified WHERE area='FINANCE';"),'0');
    assert.equal(sql("SELECT count(*) FROM app_private.ei_alerts_status;"),'6');


    sql('DELETE FROM app_private.ei_alerts_status;');
    sql(`
      ALTER TABLE auth.users ADD COLUMN deleted_at timestamptz, ADD COLUMN banned_until timestamptz,
        ADD COLUMN is_anonymous boolean DEFAULT false;
      CREATE TABLE public.user_permissions_canonical(user_id uuid,target text,can_view boolean,can_edit boolean);
      CREATE TABLE public.external_reviewer_access_subject(user_id uuid);
      CREATE FUNCTION public.app_get_permissions_core(uuid) RETURNS jsonb LANGUAGE sql STABLE AS $fixture$
        SELECT public.app_get_my_permissions()
      $fixture$;
      CREATE TABLE IF NOT EXISTS public.etl_jobs(job_type text,params jsonb,finished_at timestamptz,status text);
      CREATE TABLE IF NOT EXISTS public.sku_stock_snapshot(as_of_date date);
      CREATE TABLE IF NOT EXISTS public.tally_group_outstanding_snapshot(as_of_date date,group_name text);
      CREATE TABLE IF NOT EXISTS public.forecast_run(module_slot text,status text,closed_at timestamptz);
      CREATE SCHEMA cron;
      CREATE TABLE cron.job(jobid bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,jobname text,active boolean);
      CREATE TABLE cron.job_run_details(runid bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,jobid bigint,status text,end_time timestamptz);
      CREATE FUNCTION cron.schedule(text,text,text) RETURNS bigint LANGUAGE sql AS $fixture$
        INSERT INTO cron.job(jobname,active) VALUES ($1,true) RETURNING jobid
      $fixture$;
      CREATE FUNCTION cron.alter_job(job_id bigint,active boolean) RETURNS void LANGUAGE sql AS $fixture$
        UPDATE cron.job j SET active=$2 WHERE j.jobid=$1
      $fixture$;
      CREATE FUNCTION cron.unschedule(bigint) RETURNS boolean LANGUAGE sql AS $fixture$
        WITH gone AS (DELETE FROM cron.job WHERE jobid=$1 RETURNING jobid) SELECT EXISTS(SELECT FROM gone)
      $fixture$;
      INSERT INTO public.user_permissions_canonical
      SELECT '00000000-0000-0000-0000-000000000101',target,true,false FROM (VALUES ('module:executive-mis-dashboard'),('role:ei-lens-alerts'),('role:ei-lens-finance')) q(target);
      INSERT INTO public.tally_group_outstanding_snapshot VALUES (current_date,'Sundry Debtors');
      INSERT INTO public.etl_jobs(job_type,params,finished_at,status) VALUES
        ('PARSE_GROUP_OUTSTANDING',jsonb_build_object('validation_status','ACCEPTED','group_name','Sundry Debtors','as_of_date',current_date),now()-interval '20 minutes','done'),
        ('UPSERT_VREG_SALES','{"validation_status":"ACCEPTED"}',now()-interval '20 minutes','queued');
    `);
    sql('BEGIN;\n'+read(supabase + 'migrations/20261211034757_ei_r8_management_alerts_reporting_dispatcher.sql')+'\nCOMMIT;');
    assert.equal(sql("SELECT active FROM cron.job WHERE jobname='ei_r8_management_alerts_dispatch';"),'f');
    assert.equal(sql("SELECT source_transition_at IS NOT NULL FROM app_private.ei_alerts_reporting_signals(now()) WHERE area='FINANCE';"),'t');
    assert.equal(sql("SELECT source_transition_at IS NULL FROM app_private.ei_alerts_reporting_signals(now()) WHERE area='SALES';"),'t');
    const runDispatch = () => JSON.parse(sql(setCaps(['alerts','finance'])+' SELECT app_private.ei_alerts_dispatch(6);'));
    assert.deepEqual(runDispatch().attempts.map(({area,status})=>[area,status]),[['FINANCE','SUCCEEDED']]);
    assert.equal(runDispatch().attempts.length,0);
    assert.equal(sql(setCaps(['alerts','finance'])+` SELECT app_private.ei_alerts_refresh('${owner}','FINANCE',
      (SELECT last_slot-interval '1 minute' FROM app_private.ei_alerts_status WHERE actor='${owner}' AND area='FINANCE'),
      now()+interval '20 minutes');`),'ALREADY_PROCESSED');
    assert.equal(sql(setCaps(['alerts','finance'])+` SELECT app_private.ei_alerts_refresh('${owner}','FINANCE',
      clock_timestamp(),clock_timestamp()+interval '1 day');`),'SUCCEEDED');
    assert.equal(sql(`SELECT valid_until=((computed_at AT TIME ZONE 'Asia/Kolkata')::date+1)::timestamp
      AT TIME ZONE 'Asia/Kolkata' FROM app_private.ei_alerts_status WHERE actor='${owner}' AND area='FINANCE';`),'t');
    sql(`INSERT INTO public.user_permissions_canonical
      SELECT '00000000-0000-0000-0000-000000000102',target,true,false FROM (VALUES ('module:executive-mis-dashboard'),('role:ei-lens-alerts'),('role:ei-lens-finance')) q(target);`);
    assert.equal(runDispatch().attempts[0].actor,reader);
    assert.ok(call(reader,['alerts','finance']).rows.every((r)=>r.assessment_refresh.state==='PUBLISHED'));
    sql("UPDATE app_private.ei_alerts_status SET computed_at=now()-interval '1 day',last_slot=now()-interval '1 hour' WHERE actor='00000000-0000-0000-0000-000000000102';");
    assert.equal(runDispatch().attempts[0].status,'SUCCEEDED');
    sql("DELETE FROM auth.users WHERE id='00000000-0000-0000-0000-000000000102';");
    assert.equal(sql("SELECT count(*) FROM app_private.ei_alerts_status WHERE actor='00000000-0000-0000-0000-000000000102';"),'0');
    assert.equal(runDispatch().attempts.length,0);
    assert.notEqual(pg.psql(db,role(owner,['alerts','finance'])+' SELECT app_private.ei_alerts_dispatch(6);').status,0);
    await context.test('evidence and metadata closure on installed recovery and dispatcher', async (closureContext) => {
      const signedBefore = sql(object);
      const computeBefore = sql("SELECT md5(pg_get_functiondef('app_private.ei_alerts_compute(text)'::regprocedure));");
      const candidate = read('20261211122646_ei_r8_management_alerts_evidence_metadata.sql');
      const agedKey = 'finance.significant_aged_debtors';
      const mtdKey = 'sales.overall_decline.mtd';
      const fytdKey = 'sales.overall_decline.fytd';
      const projectionKey = 'sales.projection_reconciliation';
      const item = (rows,key) => rows.find((row)=>row.key===key);
      const configured = (settings) => Object.entries(settings).map(([key,value])=>
        ` SET test.${key}='${value}';`).join('');
      const computeSales = (settings={}) => JSON.parse(sql(role(owner,capabilities)+configured(settings)+
        " SELECT app_private.ei_alerts_compute('SALES')->'rows';"));
      const refresh = (area) => sql(setCaps(capabilities)+
        ` SELECT app_private.ei_alerts_refresh('${owner}','${area}',clock_timestamp(),clock_timestamp()+interval '20 minutes');`);
      sql('BEGIN;\n'+candidate+'\nCOMMIT;');
      assert.equal(sql(object).slice(33),signedBefore.slice(33));
      assert.notEqual(pg.psql(db,'BEGIN;\n'+candidate+'\nCOMMIT;').status,0);

      const before = call().rows;
      const missingMtd = item(before,mtdKey);
      assert.equal(before.length,33);
      assert.equal(missingMtd.assessment_refresh.state,'MISSING');
      assert.equal(missingMtd.scope.period,'MTD');
      assert.equal(missingMtd.scope.entity_scope,'OVERALL');
      assert.equal(missingMtd.presentation_mode,'OVERALL_FINANCIAL_COMPARISON');
      assert.equal(item(before,fytdKey).scope.period,'FYTD');
      assert.equal(item(before,'sales.product_growth.fytd').condition,'OPPORTUNITY');
      assert.equal(item(before,agedKey).assessment_refresh.state,'MISSING');
      assert.deepEqual(item(before,'fg.zero_demand_stock').scope.godown_codes,['HO_IK','KKD','HO_OK']);
      assert.ok(before.every((row)=>row.summary && row.scope.assessment_basis && row.unit.singular));
      assert.equal(sql(role(owner,['alerts','finance'])+" SELECT count(*) FROM app_private.ei_alerts_static_metadata();"),'4');
      assert.equal(sql(role(owner,['finance'])+" SELECT count(*) FROM app_private.ei_alerts_static_metadata();"),'0');

      sql(read('evidence_metadata_fixture.sql'));
      const first = performance.now();
      const evidence = computeSales();
      context.diagnostic(`closure full FYTD computation including SQL client ${(performance.now()-first).toFixed(2)} ms`);
      const mtd = item(evidence,mtdKey);
      const fytd = item(evidence,fytdKey);
      const liveSettingStart = performance.now();
      const withLiveJitSetting = JSON.parse(sql(role(owner,capabilities)+`SET jit=off;
        SELECT item->'comparison' FROM jsonb_array_elements(app_private.ei_alerts_compute('SALES')->'rows') item
        WHERE item->>'key'='${fytdKey}';`));
      context.diagnostic(`closure full FYTD with live JIT setting including SQL client ${(performance.now()-liveSettingStart).toFixed(2)} ms`);
      assert.deepEqual(withLiveJitSetting,fytd.comparison);
      assert.deepEqual([mtd.findings,mtd.denominator,mtd.comparison.current_value,mtd.comparison.previous_value],
        [1,1,210000,340000]);
      assert.deepEqual([fytd.findings,fytd.denominator,fytd.comparison.current_value,fytd.comparison.previous_value],
        [1,1,228300,376600]);
      assert.deepEqual([fytd.scope.period_start,fytd.scope.comparison_start],['2026-04-01','2025-04-01']);
      assert.equal(item(evidence,'sales.regional_decline.mtd').affected_entities[0].entity_name,'Central');
      assert.equal(item(evidence,'sales.selling_godown_decline.mtd').affected_entities[0].entity_name,'Inside Kerala');
      const groups = item(evidence,'sales.product_group_decline.mtd').affected_entities;
      assert.deepEqual(groups.map((entity)=>entity.entity_name),['Food / Pantry / Classic','Beverages / Drinks / Classic']);
      assert.deepEqual(groups[1].classification_path,['Beverages','Drinks','Classic']);
      assert.equal(item(evidence,'sales.product_decline.mtd').affected_entities[0].entity_name,
        sql('SELECT item FROM public.products WHERE id=901;'));
      assert.ok(evidence.every((row)=>(row.affected_entities?.length ?? 0)<=5));
      assert.equal(item(evidence,'sales.comparison_input_gaps').metrics.approved_scope_exclusion_rows,2);
      assert.equal(item(evidence,projectionKey).evidence_detail.reason_codes[0],'AWAITING_POST_SOURCE_PROJECTION_REFRESH');
      assert.ok(item(evidence,projectionKey).evidence_detail.expected_next_refresh_at);
      assert.equal(item(computeSales({projection_refreshed:'yes'}),projectionKey).state,'CLEAR');
      assert.equal(computeSales({sales_missing:'yes'}).length,17);
      sql("UPDATE public.tally_sales_vreg_snapshot SET tally_item_name='Unresolved' WHERE id=1001;");
      const historicalMappingGap = item(computeSales(),fytdKey);
      assert.equal(historicalMappingGap.state,'UNAVAILABLE');
      assert.equal(historicalMappingGap.evidence_detail.closed_months.unresolved_in_scope_rows,1);
      sql("UPDATE public.tally_sales_vreg_snapshot SET tally_item_name='A' WHERE id=1001;");
      for (const [setting,reason] of Object.entries({
        sales_load_pending:'LATEST_REQUIRED_LOAD_NOT_COMPLETED',
        omit_health_date:'FULL_PERIOD_COMPARISON_INPUT_UNAVAILABLE',
        no_amount:'MISSING_BILLED_AMOUNT',
        unresolved_identity:'UNRESOLVED_IN_SCOPE_IDENTITY',
        duplicate_projection:'INCONSISTENT_PROJECTION_IDENTITY',
      })) {
        const row = item(computeSales({[setting]:'yes'}),mtdKey);
        assert.equal(row.state,'UNAVAILABLE',setting);
        assert.ok(row.evidence_detail.reason_codes.includes(reason),JSON.stringify(row));
      }

      // A historically observed Sunday is part of FYTD. A completed load
      // with no observations lacks the required evidence.
      sql("DELETE FROM public.tally_sales_vreg_snapshot WHERE voucher_date='2026-04-05';");
      const historicalGap = computeSales();
      assert.equal(item(historicalGap,mtdKey).state,'REVIEW');
      const blockedFytd = item(historicalGap,fytdKey);
      assert.equal(blockedFytd.state,'UNAVAILABLE');
      assert.ok(blockedFytd.evidence_detail.reason_codes.includes('CLOSED_MONTH_CERTIFICATION_UNAVAILABLE'));
      assert.ok(blockedFytd.evidence_detail.reason_codes.includes('UNCERTIFIED_ZERO_ACTIVITY'));
      assert.ok(blockedFytd.evidence_detail.closed_months.affected_dates.includes('2026-04-05'));
      sql("DELETE FROM public.tally_sales_vreg_snapshot WHERE voucher_date='2026-10-01';");
      const unobserved = item(computeSales(),mtdKey);
      assert.equal(unobserved.state,'UNAVAILABLE');
      assert.ok(unobserved.evidence_detail.reason_codes.includes('UNCERTIFIED_ZERO_ACTIVITY'));
      const missingRaw = item(computeSales({sales_load_pending:'yes'}),mtdKey);
      assert.ok(missingRaw.evidence_detail.reason_codes.includes('MISSING_RAW_OBSERVATIONS'));
      sql("INSERT INTO public.tally_sales_vreg_snapshot VALUES (11,'2026-10-01','A'),(12,'2026-10-01','B'),(13,'2026-10-01','C'),(14,'2026-10-01','Other Factory');");

      const closurePublications = areas.map((area) => {
        const started = performance.now();
        assert.equal(refresh(area),'SUCCEEDED',area);
        return [area,Math.round((performance.now()-started)*100)/100];
      });
      context.diagnostic(`closure publication durations including SQL client ${JSON.stringify(closurePublications)}`);
      const current = call();
      assert.equal(current.rows.length,33);
      assert.equal(current.rows.filter((row)=>row.kind==='BUSINESS').length,20);
      assert.equal(current.rows.filter((row)=>row.kind==='DATA_INTEGRITY').length,13);
      assert.deepEqual(item(current.rows,agedKey).affected_entities[0],
        {debtor_id:9,exposure:50000,bill_count:2,entity_type:'DEBTOR',entity_name:'Fixture debtor'});
      assert.equal(item(current.rows,'finance.debtor_kyc_incomplete').deep_link,null);
      const kycCaps = `SET test.capabilities='${capabilities.map((x)=>'role:ei-lens-'+x).join(',')},role:ei-debtor-kyc';`;
      const callKyc = () => JSON.parse(sql(role(owner,capabilities)+kycCaps+body));
      assert.ok(callKyc().rows.every((row)=>row.assessment_refresh.state==='MISSING'));
      assert.equal(sql(kycCaps+` SELECT app_private.ei_alerts_refresh('${owner}','FINANCE',
        clock_timestamp(),clock_timestamp()+interval '20 minutes');`),'SUCCEEDED');
      assert.equal(item(callKyc().rows,agedKey).affected_entities[0].entity_name,'Fixture debtor');
      assert.equal(item(callKyc().rows,'finance.debtor_kyc_incomplete').deep_link.panel,'debtor-kyc');
      assert.equal(item(call().rows,agedKey).affected_entities,undefined);
      assert.equal(refresh('FINANCE'),'SUCCEEDED');
      const fx = item(current.rows,'fg.zero_demand_stock');
      assert.equal(fx.scope.entity_scope,'SKU_GODOWN');
      assert.equal(fx.findings,1);
      assert.equal(fx.metrics.godowns.length,3);
      const refreshDuringRead = pg.psqlAsync(db,setCaps(capabilities)+`BEGIN;
        DELETE FROM public.v_sku_stock_current WHERE qty_units=0;
        SELECT app_private.ei_alerts_refresh('${owner}','FINISHED_GOODS',
          clock_timestamp(),clock_timestamp()+interval '20 minutes');
        SELECT pg_sleep(2); COMMIT;`);
      let refreshing = false;
      for (let i=0;i<30 && !refreshing;i++) {
        refreshing = sql("SELECT EXISTS (SELECT FROM pg_locks WHERE locktype='advisory' AND granted);")==='t';
        if (!refreshing) await new Promise((resolve)=>setTimeout(resolve,25));
      }
      assert.ok(refreshing);
      const duringRefresh = await Promise.all(Array.from({length:6},()=>pg.psqlAsync(db,role(owner,capabilities)+`
        SET statement_timeout='500ms';
        WITH delivered AS MATERIALIZED (SELECT public.ei_management_alerts() AS payload)
        SELECT (payload->>'expected_checks')||':'||(r->>'state') FROM delivered
        CROSS JOIN LATERAL jsonb_array_elements(payload->'rows') r WHERE r->>'key'='fg.zero_demand_stock';`)));
      assert.ok(duringRefresh.every(({status,out})=>status===0 && out==='33:REVIEW'),JSON.stringify(duringRefresh));
      const publisher = await refreshDuringRead;
      assert.equal(publisher.status,0,publisher.err);
      assert.equal(publisher.out,'SUCCEEDED');
      const partialStock = item(call().rows,'fg.zero_demand_stock');
      assert.equal(partialStock.state,'UNAVAILABLE');
      assert.deepEqual(partialStock.evidence_detail.reason_codes,['PARTIAL_MATCHED_STOCK_EVIDENCE']);
      assert.ok(item(call().rows,'fg.low_demand_cover').denominator>0);
      assert.equal(call(owner,['alerts','finance']).rows.length,4);
      assert.ok(JSON.parse(sql(role(owner,capabilities)+" SET test.external='yes';"+body)).rows
        .every((row)=>row.affected_entities===undefined && row.deep_link===undefined));
      await closureContext.test('bounded FG priority entity evidence follows canonical assessments and publication', async () => {
        const originalCompute = sql("SELECT pg_get_functiondef('app_private.ei_alerts_compute(text)'::regprocedure);");
        const acl = sql("SELECT proacl::text||':'||prosecdef::text||':'||provolatile::text FROM pg_proc WHERE oid='app_private.ei_alerts_compute(text)'::regprocedure;");
        const priorityCandidate = read('fg_priority_evidence_candidate.sql');
        const computeFg = (lenses=capabilities) => JSON.parse(sql(role(owner,lenses)+
          " SELECT app_private.ei_alerts_compute('FINISHED_GOODS')->'rows';"));
        const beforeFg = computeFg();
        sql('BEGIN;\n'+priorityCandidate+'\nCOMMIT;');
        try {
          assert.equal(sql("SELECT proacl::text||':'||prosecdef::text||':'||provolatile::text FROM pg_proc WHERE oid='app_private.ei_alerts_compute(text)'::regprocedure;"),acl);
          assert.notEqual(pg.psql(db,'BEGIN;\n'+priorityCandidate+'\nCOMMIT;').status,0);
          const afterFg = computeFg();
          assert.deepEqual(afterFg.map(({affected_entities,...r})=>r),beforeFg);
          const low = item(afterFg,'fg.low_demand_cover');
          assert.equal(low.affected_entities.length,1);
          assert.equal(low.affected_entities[0].rank,null);
          assert.equal(low.affected_entities[0].observed_rank,1);
          assert.ok(low.affected_entities[0].stock_packs>0);
          assert.ok(low.affected_entities[0].months_of_cover<1);
          assert.ok(low.affected_entities[0].sku_name && low.affected_entities[0].godown && low.affected_entities[0].evidence_date);
          assert.deepEqual(item(afterFg,'fg.zero_demand_stock').affected_entities,[]);
          assert.deepEqual(computeFg(['alerts','finance']),[]);
          assert.notEqual(pg.psql(db,role(owner,['finished-goods'])+" SELECT app_private.ei_alerts_compute('FINISHED_GOODS');").status,0);
          sql("INSERT INTO public.v_sku_stock_current VALUES (9001,1,current_date,0),(9004,1,current_date,1);");
          try {
            const complete = computeFg();
            const zero = item(complete,'fg.zero_demand_stock');
            assert.equal(zero.affected_entities[0].sku_id,9001);
            assert.equal(zero.affected_entities[0].rank,1);
            assert.equal(zero.affected_entities[0].stock_packs,0);
            const ranked = item(complete,'fg.low_demand_cover').affected_entities;
            assert.equal(ranked[0].sku_id,9004);
            assert.deepEqual(ranked.map(e=>e.rank),ranked.map((_,i)=>i+1));
            assert.ok(ranked.length<=5);
            assert.equal(refresh('FINISHED_GOODS'),'SUCCEEDED');
            assert.deepEqual(item(call().rows,'fg.low_demand_cover').affected_entities,ranked);
            assert.ok(call(owner,['alerts','finance']).rows.every(r=>!r.key.startsWith('fg.')));
          } finally {
            sql("DELETE FROM public.v_sku_stock_current WHERE (sku_id=9001 AND godown_id=1) OR (sku_id=9004 AND godown_id=1);");
          }
        } finally {
          sql(originalCompute+';');
          assert.equal(refresh('FINISHED_GOODS'),'SUCCEEDED');
        }
      });
      const closureTiming = sample();
      context.diagnostic(`closure cached full ${JSON.stringify(closureTiming)}`);
      assert.ok(closureTiming.every(({ms,bytes})=>ms<500 && bytes<65536));

      // An installed dispatcher consumes the same publication definition and isolates failed refreshes.
      sql(`UPDATE app_private.ei_alerts_status SET valid_until=now(),last_slot=now()-interval '2 minutes'
        WHERE actor='${owner}' AND area='FINANCE';`);
      assert.equal(runDispatch().attempts[0].status,'SUCCEEDED');
      assert.match(pg.psql(db,'SELECT app_private.ei_alerts_dispatch(7);').err,/Dispatcher limit must be 1 to 6/);
      sql("UPDATE app_private.ei_alerts_status SET valid_until=now() WHERE area='SALES';");
      const expired = item(call().rows,mtdKey);
      assert.equal(expired.scope.period,'MTD');
      assert.equal(expired.assessment_refresh.state,'STALE');
      for (const key of ['comparison','affected_entities','metrics','denominator','deep_link','evidence_detail'])
        assert.equal(expired[key],undefined,key);
      sql("UPDATE app_private.ei_alerts_status SET last_status='FAILED' WHERE area='SALES';");
      assert.equal(item(call().rows,fytdKey).assessment_refresh.state,'REFRESH_FAILED');
      assert.equal(item(call().rows,fytdKey).scope.period,'FYTD');

      sql('BEGIN;\n'+read('evidence_metadata_rollback.sql')+'\nCOMMIT;');
      assert.equal(sql(object),signedBefore);
      assert.equal(sql("SELECT md5(pg_get_functiondef('app_private.ei_alerts_compute(text)'::regprocedure));"),computeBefore);
      assert.equal(sql("SELECT to_regprocedure('app_private.ei_alerts_static_metadata()') IS NULL;"),'t');
      assert.equal(item(call().rows,mtdKey).scope,undefined);
    });

    sql('BEGIN;\n'+read('performance_recovery_dispatcher_rollback.sql')+'\nCOMMIT;');
    assert.equal(sql("SELECT to_regprocedure('app_private.ei_alerts_dispatch(integer)') IS NULL;"),'t');
    const replay = pg.psql(db,migration);
    assert.notEqual(replay.status,0);
    assert.match(replay.err,/preimage differs/);
    sql('BEGIN;\n'+read('performance_recovery_rollback.sql')+'\nCOMMIT;');
    assert.equal(sql(object),legacy);
    assert.deepEqual(call(),original);
    assert.equal(sql("SELECT to_regclass('app_private.ei_alerts_verified') IS NULL AND to_regprocedure('app_private.ei_alerts_compute(text)') IS NULL;"),'t');
    context.diagnostic(`installed legacy ${JSON.stringify(originalTiming)}`);
    context.diagnostic(`installed prior expansion ${JSON.stringify(referenceTiming)}`);
    context.diagnostic(`installed publication slices ${JSON.stringify(publication)}`);
    context.diagnostic(`installed cached full ${JSON.stringify(fastTiming)}`);
    context.diagnostic(`installed cached Finance-only ${JSON.stringify(restrictedTiming)}`);
    context.diagnostic(`six concurrent cached sessions completed within 500 ms SQL timeout under Finance source lock`);
  } finally {
    pg.stop();
  }
});
