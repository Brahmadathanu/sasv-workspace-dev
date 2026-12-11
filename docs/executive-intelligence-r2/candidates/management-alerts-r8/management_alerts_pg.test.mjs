import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { startPg } from '../../../../supabase/tests/mis_g7/pg_harness.mjs';

const read = (path) => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
const supabase = '../../../../supabase/';
const source = supabase + 'tests/mis_g7/production_r8/';
const capabilities = ['alerts', 'finance', 'sales', 'materials', 'production', 'finished-goods'];
const role = (lenses) =>
  `SET ROLE authenticated; SET test.capabilities='${lenses.map((lens) => 'role:ei-lens-' + lens).join(',')}';`;

test('canonical Management Alerts keeps the legacy response, isolates lenses and restores the exact RPC', (context) => {
  const pg = startPg();
  assert.ok(pg, 'PostgreSQL is required');
  const db = 'ei_r8_canonical_alerts';
  const sql = (script) => {
    const result = pg.psql(db, script);
    assert.equal(result.status, 0, result.err);
    return result.out;
  };
  const call = (lenses) => JSON.parse(sql(role(lenses) + ' SELECT public.ei_management_alerts();'));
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
    const before = sql(object);
    assert.match(before, /^659c78ef5c5a5b6e2351b313f24dc0fe\|/);
    const legacy = call(capabilities);
    assert.equal(legacy.rows.length, 10);

    const migration = read('replace_management_alerts.sql');
    sql('BEGIN;\n' + migration + '\nCOMMIT;');
    const after = sql(object);
    assert.notEqual(after, before);
    assert.equal(after.slice(33), before.slice(33));
    const full = call(capabilities);
    assert.equal(full.catalogue, legacy.catalogue);
    assert.equal(full.coverage, legacy.coverage);
    assert.equal(full.expected_checks, 33);
    assert.equal(full.checks_assessed + full.unavailable_checks, 33);
    assert.equal(full.checks_assessed, full.rows.filter((row) => row.findings !== null).length);
    const byKey = new Map(full.rows.map((row) => [row.key, row]));
    assert.equal(byKey.size, 33);
    for (const old of legacy.rows) {
      const row = byKey.get(old.key);
      for (const [key, value] of Object.entries(old)) assert.deepEqual(row[key], value, `${old.key} ${key}`);
    }
    assert.deepEqual(full.rows.filter((row) => row.kind === 'BUSINESS').filter((row) => legacy.rows.some((old) => old.key===row.key)).map((row) => row.key),
      ['production.overdue_wip', 'sales.net_returns']);
    assert.equal(byKey.get('sales.missing_measures').findings, 3);
    assert.equal(byKey.get('sales.missing_measures').kind, 'DATA_INTEGRITY');
    assert.equal(byKey.get('sales.missing_measures').deep_link.activity, 'MISSING_MEASURES');
    assert.equal(byKey.get('sales.attribution_gaps').findings, 2);
    assert.equal(byKey.get('sales.attribution_gaps').metrics.absolute_sales, 400);
    assert.equal(byKey.get('production.overdue_wip').scope.source_evidence_date, null);
    assert.equal(byKey.get('production.overdue_wip').scope.evidence_date_basis, 'ASSESSMENT_DATE');
    assert.ok(full.rows.every((row) => row.severity === 'REVIEW_ONLY'));
    assert.equal(new Set(full.rows.map((row) => row.rank)).size, 33);


    assert.equal(byKey.get('sales.overall_decline.mtd').state, 'UNAVAILABLE');
    assert.equal(byKey.get('sales.projection_reconciliation').state, 'UNAVAILABLE');
    assert.equal(byKey.get('fg.zero_demand_stock').findings, 1);
    assert.equal(byKey.get('fg.low_demand_cover').findings, 1);
    assert.equal(byKey.get('fg.excess_demand_cover').findings, 1);
    assert.equal(byKey.get('fg.unobserved_demand_stock').findings, 1);
    assert.equal(byKey.get('finance.aged_90').exposure_amount, 81000);
    assert.equal(byKey.get('finance.aged_90').findings, 4);
    assert.equal(byKey.get('finance.aged_180').exposure_amount, -9000);
    assert.equal(byKey.get('finance.aged_180').findings, 0);
    assert.equal(byKey.get('finance.significant_aged_debtors').findings, 1);
    assert.equal(byKey.get('finance.significant_aged_debtors').exposure_amount, 50000);
    const qualified = JSON.parse(sql(role(['alerts', 'sales'])
      + " SET test.sales_certified='yes'; SELECT public.ei_management_alerts();"));
    const q = new Map(qualified.rows.map((row) => [row.key, row]));
    assert.equal(q.get('sales.comparison_input_gaps').findings, 0);
    assert.equal(q.get('sales.comparison_input_gaps').metrics.approved_scope_exclusion_rows, 2);
    assert.equal(q.get('sales.overall_decline.mtd').comparison.absolute_change, -90000);
    assert.equal(q.get('sales.overall_decline.mtd').findings, 0);
    assert.equal(q.get('sales.regional_decline.mtd').findings, 1);
    assert.equal(q.get('sales.selling_godown_decline.mtd').findings, 1);
    assert.equal(q.get('sales.product_group_decline.mtd').findings, 1);
    assert.equal(q.get('sales.product_decline.mtd').findings, 1);
    assert.equal(q.get('sales.product_growth.mtd').findings, 1);
    assert.equal(q.get('sales.product_growth.mtd').condition, 'OPPORTUNITY');
    assert.deepEqual(q.get('sales.product_growth.mtd').affected_entities.map((x) => x.entity_id), [902]);
    assert.equal(q.get('sales.product_growth.fytd').state, 'UNAVAILABLE');
    const finance = call(['alerts', 'finance']);
    assert.equal(finance.expected_checks, 4);
    assert.equal(finance.rows[0].key, 'finance.debtor_kyc_incomplete');
    assert.equal(finance.rows[0].deep_link, null);
    const sales = call(['alerts', 'sales']);
    assert.equal(sales.expected_checks, 17);
    assert.ok(sales.rows.every((row) => row.area === 'SALES'));
    const unavailable = JSON.parse(sql(role(['alerts', 'sales'])
      + " SET test.sales_missing='yes'; SELECT public.ei_management_alerts();"));
    assert.equal(unavailable.unavailable_checks, 17);
    assert.ok(unavailable.rows.every((row) => row.findings === null && row.state === 'UNAVAILABLE'));
    assert.equal(call(['alerts']).expected_checks, 0);
    const denied = pg.psql(db, role(['sales']) + ' SELECT public.ei_management_alerts();');
    assert.notEqual(denied.status, 0);
    assert.match(denied.err, /Executive access denied/);


    const sample = (lenses) => JSON.parse(sql(role(lenses) + `
      WITH calls AS MATERIALIZED (
        SELECT n,clock_timestamp() AS t0,
          CASE WHEN n>0 THEN public.ei_management_alerts() END AS response,clock_timestamp() AS t1
        FROM generate_series(1,3) g(n)
      )
      SELECT jsonb_agg(jsonb_build_object('ms',round(extract(epoch FROM t1-t0)*1000,2),
        'bytes',octet_length(response::text)) ORDER BY n) FROM calls;
    `));
    const fullSamples = sample(capabilities);
    const restrictedSamples = sample(['alerts', 'finance']);
    assert.ok(fullSamples.every(({bytes}) => bytes<65536));
    assert.ok(restrictedSamples.every(({bytes}) => bytes<16384));
    context.diagnostic(`installed synthetic full: ${JSON.stringify(fullSamples)}`);
    context.diagnostic(`installed synthetic finance-only: ${JSON.stringify(restrictedSamples)}`);

    const replay = pg.psql(db, migration);
    assert.notEqual(replay.status, 0);
    assert.match(replay.err, /preimage differs/);
    sql('BEGIN;\n' + read('restore_management_alerts.sql') + '\nCOMMIT;');
    assert.equal(sql(object), before);
    assert.deepEqual(call(capabilities), legacy);
  } finally {
    pg.stop();
  }
});
