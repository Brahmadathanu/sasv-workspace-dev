import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { startPg } from './pg_harness.mjs';

const db = 'sales_performance';
const read = name => fs.readFileSync(new URL(name, import.meta.url), 'utf8');
const migration = name => read('../../migrations/' + name);
let pg;
let legacyDefinitions;
const failedMigration = '20261201161941_ei_sales_analytical_performance.sql';
const productionRollback = '20261201162349_ei_sales_analytical_performance_acceptance_rollback.sql';
const candidate = process.env.EI_SALES_BOUNDED_BASELINE === '1'
  ? '20261201173500_ei_sales_bounded_analytics.sql'
  : '20261201_ei_sales_cached_analytics.sql';
const correction = read('../../../docs/executive-intelligence-r2/candidates/' + candidate);
const projection = name => read('../../../docs/executive-intelligence-r2/candidates/sales-analytical-fact/' + name + '.sql');
const stage = projection('01_stage');
const activate = projection('02_activate');
const remove = projection('03_remove');
const useProjection = process.env.EI_SALES_CACHED_BASELINE !== '1' && process.env.EI_SALES_BOUNDED_BASELINE !== '1' &&
  process.env.EI_SALES_FAILED_BASELINE !== '1';
const wal = () => query('SELECT pg_current_wal_insert_lsn()');
const walBytes = start => Number(query(`SELECT pg_wal_lsn_diff(pg_current_wal_insert_lsn(),'${start}')`));
function backfill(batch = 14) {
  const times = [];
  let complete;
  do {
    const start = performance.now();
    complete = query(`SELECT app_private.ei_sales_backfill_fact(${batch})`);
    times.push(Math.round(performance.now() - start));
  } while (complete === 'f');
  return times;
}
function assertProjectionParity() {
  const queryText = projection('verify_range')
    .replaceAll(":'first_parent'", "'-9223372036854775808'")
    .replaceAll(":'last_parent'", "'9223372036854775807'");
  assert.equal(query(queryText), '0');
}
const partyRows = (key, extra = '') => `(SELECT count(*) FROM app_private.ei_sales_fact f JOIN app_private.ei_sales_label l ON l.id=f.party_id AND l.kind='P' WHERE l.key='${key}'${extra})`;
const percentile = (values, fraction) =>
  [...values].sort((a,b) => a-b)[Math.ceil(values.length * fraction) - 1];
const authenticated = "SET ROLE authenticated; SET fixture.sales='yes'; SET statement_timeout='8s';";
const legacySignatures = ["ei_sales_history(date,integer,text,integer,integer,bigint,integer,boolean,text,text,integer,integer,integer,integer,integer,integer)","ei_sales_exceptions(date,integer,integer,text,integer,integer,integer,integer,integer,integer)","ei_sales_mtd_product_page(text,integer,integer)"];
const phase4Signatures = ["ei_sales_history(date,integer,text,integer,integer,bigint,integer,boolean,text,text,integer,integer,integer,integer,integer,integer,boolean)","ei_sales_exceptions(date,integer,integer,text,integer,integer,integer,integer,integer,integer,text,text,boolean)","ei_sales_mtd_product_page(text,integer,integer,date,integer,integer,integer,integer,integer,integer,boolean,text,boolean)","ei_sales_mtd_product_export(text,date,integer,integer,integer,integer,integer,integer,boolean,text)"];
const territorySignature = 'ei_sales_territory(date,date,text,text,jsonb,text,integer,integer,boolean,boolean,text)';
function captureLegacy() {
  return legacySignatures.map(signature => query(`SELECT jsonb_build_object('definition',pg_get_functiondef(p.oid),'owner',pg_get_userbyid(p.proowner),'grants',coalesce((SELECT jsonb_agg(jsonb_build_object('grantee',CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(a.grantee)) END,'privilege',a.privilege_type,'grantable',a.is_grantable) ORDER BY a.grantee,a.privilege_type) FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a),'[]'::jsonb)) FROM pg_proc p WHERE p.oid='public.${signature}'::regprocedure`)).map(JSON.parse);
}

function query(sql) {
  const result = pg.psql(db, sql);
  assert.equal(result.status, 0, result.err);
  return result.out;
}
function json(sql, role = authenticated) {
  return JSON.parse(query(role + '\n' + sql));
}
const sales = (parameters = '') => "select public.ei_sales_territory(" + parameters + ')';
const asOf = "p_to => date '2024-02-29'";
const customer = (party, actual_qty, billed_qty, billed_amount, billed_amount_abs = Math.abs(billed_amount)) =>
  ({ party, actual_qty, billed_qty, billed_amount, billed_amount_abs });

before(() => {
  pg = startPg({ durable: process.env.EI_SALES_BENCHMARK !== '1' || process.env.EI_SALES_DURABLE_BENCHMARK === '1' });
  assert.ok(pg, 'PostgreSQL required');
  pg.createDb(db);
  query(read('./sales_performance/fixture.sql'));
  query(migration('20261126103241_executive_intelligence_product_rows_type_fix.sql'));
  const previous = migration('20261126102211_executive_intelligence_r3_r4_reporting_parity.sql');
  for (const name of ['ei_sales_history', 'ei_sales_exceptions']) {
    const start = previous.lastIndexOf('CREATE FUNCTION public.' + name + '(');
    query(previous.slice(start, previous.indexOf('END $$;', start) + 7));
  }
  const months = previous.lastIndexOf('CREATE OR REPLACE FUNCTION public.ei_sales_verified_months(');
  query(previous.slice(months, previous.indexOf('END $$;', months) + 7));
  let start = previous.lastIndexOf('CREATE OR REPLACE FUNCTION public.ei_sales_mtd_product_page(');
  let end = previous.indexOf('$function$;', start);
  query(previous.slice(start, end + 11));
  const access = migration('20261129104045_ei_r8_access_governance.sql');
  start = access.indexOf('CREATE OR REPLACE FUNCTION public.ei_sales_access()');
  query(access.slice(start, access.indexOf('END;', start)) + 'END;\n$$;');
  const kyc = migration('20261128084946_ei_r8_debtor_kyc_canonical.sql');
  start = kyc.indexOf('create function app_private.ei_debtor_effective_status');
  query(kyc.slice(start, kyc.indexOf('$$;', start) + 3));
  legacyDefinitions = captureLegacy();
  for (const name of [
    '20261130105645_sales_customer_breakdown_column.sql',
    '20261130110146_sales_customer_breakdown_atomic_ingestion.sql',
    '20261130160802_sales_vreg_company_replay.sql',
    '20261130160810_ei_sales_territory.sql',
    '20261130160821_ei_sales_phase4.sql',
  ]) query(migration(name));
  const entries = [
    customer('  ONE ', 2, 2, 10), customer('second alias', -1, -1, -3), customer(null, 0, 0, 5),
    customer('unknown', 1, 1, 8), customer('inactive', 1, 1, 2), customer('draft', 1, 1, 3),
    customer('invalid', 1, 1, 4), customer('no class', 1, 1, 6), customer('other', 1, 1, 7),
  ];
  query(`insert into public.tally_sales_vreg_snapshot(voucher_date,godown_label,tally_item_name,
     act_qty_value,bill_qty_value,billed_amount_value,billed_amount_abs,customer_breakdown) values
     ('2024-02-29','selling','item',7,7,42,48,'${JSON.stringify(entries)}'),
     ('2024-02-10','selling','old item',2,1,21,21,NULL),
     ('2024-02-29','selling','excluded',1,1,999,999,NULL),
     ('2024-02-29','unknown depot','item',1,1,998,998,NULL),
     ('2024-02-29','selling','unknown item',1,1,997,997,NULL),
     ('2024-01-05','selling','item',1,1,-10,10,'${JSON.stringify([customer('one', 1, 1, -10)])}'),
     ('2024-01-05','selling','old item',0,0,0,0,'${JSON.stringify([customer('other', 0, 0, 0)])}'),
     ('2024-01-31','selling','leap item',1,1,200,200,NULL),
     ('2023-02-28','selling','item',1,1,4,4,'${JSON.stringify([customer('one', 1, 1, 4)])}')`);
  console.log(pg.serverVersion);
});
after(() => pg?.stop());

test('attribution reconciles all measures without multiplying parents or losing historical sales', () => {
  const data = json(sales(asOf));
  const [current, prior, year] = data.periods;
  assert.deepEqual(current.residual, { sales_value: 0, absolute_sales_value: 0, actual_packages: 0, billed_packages: 0 });
  assert.equal(current.scope.sales_value, 63);
  assert.equal(current.scope.parent_rows, 2);
  assert.equal(current.selection.source_ledgers, 8);
  assert.equal(current.selection.purchasing_customers, 5);
  assert.deepEqual(Object.keys(current.statuses).sort(), [
    'ALIAS_INACTIVE', 'ATTRIBUTION_UNAVAILABLE', 'CLASSIFICATION_INVALID', 'CLASSIFICATION_MISSING',
    'CLASSIFIED', 'IDENTITY_MISSING', 'IDENTITY_UNMAPPED', 'KYC_INCOMPLETE',
  ]);
  assert.equal(current.statuses.ATTRIBUTION_UNAVAILABLE.sales_value, 21);
  assert.equal(current.statuses.IDENTITY_MISSING.sales_value, 5);
  assert.equal(current.statuses.CLASSIFIED.mapped_customers, 2);
  assert.equal(current.attribution.mapped_ledgers, 6);
  assert.equal(prior.to, '2024-01-29');
  assert.equal(year.to, '2023-02-28');
  for (const row of data.rows.filter(row => row.key !== null)) assert.equal(row.preceding_growth_pct, null);
  assert.equal(data.rows.find(row => row.key === '1').year_ago_delta, 3);
});

test('independent selling/assigned godown filters, hierarchy validation, consistent paging and export', () => {
  const filtered = json(sales(asOf + ', p_filters => \'{"assigned_godown":11,"selling_godown":22}\''));
  assert.equal(filtered.periods[0].selection.sales_value, 7);
  assert.equal(filtered.periods[0].scope.sales_value, 63);
  assert.equal(filtered.periods[0].scope_statuses.IDENTITY_MISSING.sales_value, 5);
  const dimensions = json(sales(asOf + ',p_include_dimensions=>true')).dimensions;
  assert.deepEqual(dimensions.godown_districts, [
    { godown_id: 11, district_id: 1 }, { godown_id: 33, district_id: 2 },
  ]);
  assert.equal(json(sales(asOf + ",p_group=>'all'")).rows[0].current.sales_value, 63);
  const page = json(sales(asOf + ',p_limit=>1'));
  const second = json(sales(asOf + ',p_limit=>1,p_offset=>1'));
  const exported = json(sales(asOf + ',p_export=>true,p_limit=>1,p_offset=>2'));
  assert.equal(exported.export_scope, 'ALL_FILTERED');
  assert.equal(exported.rows.length, page.total);
  const searched = json(sales(asOf + ",p_search=>'Inside',p_export=>true"));
  assert.equal(searched.total, 1);
  assert.equal(searched.rows[0].label, 'Inside');
  assert.equal(searched.periods[0].scope.sales_value, 63);
  assert.deepEqual(exported.rows.slice(0, 2), [...page.rows, ...second.rows]);
  for (const params of [
    asOf + ',p_filters=>\'{"assigned_godown":11,"district":2}\'',
    asOf + ',p_filters=>\'{"selling_godown":22,"selling_region":1}\'',
    asOf + ',p_filters=>\'{"product":1,"sku":2}\'',
    asOf + ',p_period=>\'custom\',p_from=>date \'2022-01-01\'',
  ]) assert.match(pg.psql(db, sales(params)).err, /Invalid|conflicting/);
});

test('canonical Phase 4 contracts preserve defaults and expose scope totals, filters and export', () => {
  const history = json("select public.ei_sales_history('2024-02-29',1,'product',p_limit=>1,p_export=>true)");
  assert.equal(history.scope_total.sales_value, 63);
  assert.equal(history.export_scope, 'ALL_FILTERED');
  const exception = json("select public.ei_sales_exceptions('2024-02-29',p_activity=>'NET_POSITIVE_BILLED',p_export=>true)");
  assert.equal(exception.activity_counts.NET_POSITIVE_BILLED, 1);
  assert.equal(exception.rows[0].sku_id, 1);
  const products = json("select jsonb_agg(p) from public.ei_sales_mtd_product_page(p_anchor=>'2024-02-29',p_godown=>22,p_export=>true) p");
  assert.equal(products.length, 1);
  assert.equal(products[0].sales_value, 63);
  assert.equal(products[0].latest_day_sales_value, 42);
  const complete = json("select public.ei_sales_mtd_product_export(p_anchor=>'2024-02-29',p_godown=>22)");
  assert.equal(complete.export_scope, 'ALL_FILTERED');
  assert.equal(complete.rows[0].sales_value, 63);
});

test('authenticated access boundary and historical raw projection remain intact', () => {
  assert.match(pg.psql(db, 'SET ROLE anon; ' + sales(asOf)).err, /permission denied/);
  assert.match(pg.psql(db, 'SET ROLE authenticated; ' + sales(asOf)).err, /Sales access denied/);
  assert.match(pg.psql(db, 'SET ROLE authenticated; SELECT * FROM public.tally_sales_vreg_snapshot;').err, /permission denied/);
  assert.equal(query("SET ROLE authenticated; SELECT count(id) FROM public.tally_sales_vreg_snapshot;"), '0');
  assert.equal(query("SET ROLE authenticated; SET fixture.origin_sales='yes'; " +
    "SELECT count(id) FROM public.tally_sales_vreg_snapshot;"), '9');
  assert.equal(query("select has_function_privilege('authenticated','public.ingest_vreg_sales(date,text,jsonb,text,text,text,jsonb,boolean)','execute')"), 'f');
  assert.equal(query("select has_function_privilege('service_role','public.ingest_vreg_sales(date,text,jsonb,text,text,text,jsonb,boolean)','execute')"), 't');
});

test('atomic ingestion replays with its original grants and fiscal-company resolver', () => {
  const payload = JSON.stringify([{
    godown_label: 'selling', tally_item_name: 'item',
    act_qty_value: 2, bill_qty_value: 1, canonical_qty_value: 1,
    billed_amount_value: 10, billed_amount_abs: 10,
    customer_breakdown: [customer('one', 2, 1, 10)],
  }]);
  const ingest = rows => `select public.ingest_vreg_sales('2024-02-29','SASV 2023-2024','${rows}',
    'fixture','Fixture','v2.1-customer-summary','{}',true)`;
  assert.equal(json(ingest(payload), 'SET ROLE service_role;').accepted, true);
  assert.match(pg.psql(db, 'SET ROLE service_role; ' + ingest('[]')).err, /Refusing empty replacement/);
  assert.equal(query("select count(*) from public.tally_sales_vreg_snapshot where voucher_date='2024-02-29'"), '4');
});


test('rehearse targeted rollback and redeployment, preserving legacy definitions and grants', () => {
  const restored = legacyDefinitions.map((item,i) => {
    const signature = 'public.' + legacySignatures[i];
    const owner = '"' + item.owner.replaceAll('"','""') + '"';
    return item.definition + ';\nALTER FUNCTION ' + signature + ' OWNER TO ' + owner + ';\nREVOKE ALL ON FUNCTION ' + signature + ' FROM PUBLIC, anon, authenticated, service_role;\n' + item.grants.map(g => 'GRANT ' + g.privilege + ' ON FUNCTION ' + signature + ' TO ' + g.grantee + (g.grantable ? ' WITH GRANT OPTION' : '') + ';').join('\n');
  });
  query('BEGIN;\n' + phase4Signatures.slice().reverse().map(s => 'DROP FUNCTION public.' + s + ' RESTRICT;').join('\n') + '\n' + restored.join('\n') + '\nDROP FUNCTION public.' + territorySignature + ' RESTRICT;\nDROP FUNCTION app_private.' + territorySignature + ' RESTRICT;\nCOMMIT;');
  assert.deepEqual(captureLegacy(),legacyDefinitions);
  assert.equal(query("SELECT to_regprocedure('public." + territorySignature + "') IS NULL"),'t');
  assert.equal(query("SELECT count(id) FROM public.tally_sales_vreg_snapshot"),'9');
  assert.equal(query("SELECT has_function_privilege('service_role','public.ingest_vreg_sales(date,text,jsonb,text,text,text,jsonb,boolean)','execute')"),'t');
  assert.equal(query("SELECT has_function_privilege('authenticated','public.ingest_vreg_sales(date,text,jsonb,text,text,text,jsonb,boolean)','execute')"),'f');
  for(const name of ['20261130160802_sales_vreg_company_replay.sql','20261130160810_ei_sales_territory.sql','20261130160821_ei_sales_phase4.sql']) query(migration(name));
  assert.equal(json(sales(asOf)).periods[0].residual.sales_value,0);
  assert.equal(json("select public.ei_sales_mtd_product_export(p_anchor=>'2024-02-29')").rows[0].sales_value,63);
});

test('cached and indexed analytics preserve full responses, current classification and recovery', () => {
  const signatures = [
    'app_private.' + territorySignature,
    'public.' + phase4Signatures[0],
    'public.ei_sales_product_rows(date,date)',
    'public.ei_sales_verified_months(date,date,integer,integer,bigint,integer)',
  ];
  const capture = () => signatures.map(signature => JSON.parse(query(`
    SELECT jsonb_build_object('body',pg_get_functiondef(oid),'acl',proacl,'owner',proowner)
    FROM pg_proc WHERE oid='${signature}'::regprocedure`)));
  const original = capture();
  const policy = () => query(`SELECT pg_get_expr(polqual,polrelid) || '|' || pg_get_expr(polwithcheck,polrelid)
    FROM pg_policy WHERE polname='tally_sales_vreg_snapshot_etl_admin_write'`);
  const originalPolicy = policy();
  const checkSnapshotPolicy = () => {
    const visibleRows = "SELECT count(id) FROM public.tally_sales_vreg_snapshot;";
    const write = "INSERT INTO public.tally_sales_vreg_snapshot(voucher_date,godown_label,tally_item_name) " +
      "VALUES ('2024-01-10','selling','item');";
    query("GRANT INSERT(voucher_date,godown_label,tally_item_name) ON public.tally_sales_vreg_snapshot TO authenticated;");
    assert.equal(query('SET ROLE authenticated; ' + visibleRows), '0');
    assert.match(pg.psql(db, authenticated + write).err, /row-level security/);
    const admin = "INSERT INTO app_private.fixture_etl_admins VALUES ('00000000-0000-0000-0000-000000000001');";
    assert.ok(Number(query('BEGIN; ' + admin + ' SET ROLE authenticated; ' + write + visibleRows + ' ROLLBACK;')) > 1);
  };
  checkSnapshotPolicy();
  // Null measures, duplicate canonical identity aliases, signed returns and partial periods.
  query(`INSERT INTO public.tally_sales_vreg_snapshot(voucher_date,godown_label,tally_item_name,
    act_qty_value,bill_qty_value,billed_amount_value,billed_amount_abs,customer_breakdown) VALUES
    ('2024-01-06','selling','item',NULL,2,12,18,'[
      {"party":"one","actual_qty":null,"billed_qty":1,"billed_amount":15,"billed_amount_abs":15},
      {"party":"second alias","actual_qty":1,"billed_qty":1,"billed_amount":-3,"billed_amount_abs":3}
    ]'), ('2024-01-07','selling','sale b',NULL,NULL,NULL,NULL,'[]')`);
  query(`INSERT INTO public.tally_sales_vreg_snapshot(voucher_date,godown_label,tally_item_name,
    act_qty_value,bill_qty_value,billed_amount_value,billed_amount_abs,customer_breakdown)
    SELECT '2024-01-08','selling','item',500,500,500,500,
      jsonb_agg(jsonb_build_object('party',CASE i%4 WHEN 0 THEN 'one'
        WHEN 1 THEN 'second alias' WHEN 2 THEN 'other' ELSE 'unmapped '||i END,
        'actual_qty',1,'billed_qty',1,'billed_amount',1,'billed_amount_abs',1))
    FROM generate_series(1,500) s(i)`);
  const requests = [
    ...['all','status','product','selling_godown','selling_region','region','assigned_godown',
      'state','district','area','debtor_type','category','subcategory','group','subgroup','sku','month'].map(group =>
      sales(asOf + `,p_group=>'${group}',p_period=>'rolling_12',p_export=>true`)),
    sales(asOf + ",p_group=>'product',p_period=>'ytd'"),
    sales(asOf + ",p_group=>'all',p_period=>'mtd'"),
    sales(asOf + `,p_group=>'selling_region',p_filters=>'{"active_only":true,"selling_godown":22}'`),
    sales(asOf + `,p_group=>'sku',p_filters=>'{"assigned_godown":11}',p_export=>true`),
    sales("p_to=>'2024-01-29',p_group=>'all',p_period=>'rolling_12'"),
    "select public.ei_sales_history('2024-02-29',12,'month',p_export=>true)",
    "select public.ei_sales_history('2024-02-29',12,'product',p_search=>'product a',p_export=>true)",
    "select public.ei_sales_history('2024-02-29',12,'category_month',p_search=>'no matches')",
    "select public.ei_sales_mtd_product_export(p_anchor=>'2024-02-29')",
  ];
  const outputs = () => requests.map(sql => json(sql));
  const before = outputs();
  query(migration(failedMigration));
  query(migration(productionRollback));
  assert.deepEqual(capture(), original);
  query(correction);
  checkSnapshotPolicy();
  assert.deepEqual(outputs(), before);
  assert.deepEqual(capture().map(({ acl, owner }) => ({ acl, owner })),
    original.map(({ acl, owner }) => ({ acl, owner })));
  assert.match(pg.psql(db, 'SET ROLE authenticated; ' + sales(asOf)).err, /Sales access denied/);
  assert.match(pg.psql(db, 'SET ROLE authenticated; SELECT customer_breakdown FROM public.tally_sales_vreg_snapshot;').err, /permission denied/);
  query("UPDATE public.ei_debtor_kyc SET lifecycle_status='DRAFT' WHERE debtor_id=1");
  assert.equal(json(sales(asOf)).periods[0].statuses.CLASSIFIED.mapped_customers, 1);
  query("UPDATE public.ei_debtor_kyc SET lifecycle_status='ACTIVE' WHERE debtor_id=1");
  const restore = 'BEGIN;\n' + original.map(item => item.body + ';').join('\n') +
    '\nDROP VIEW app_private.ei_sales_sku_keys, app_private.ei_sales_godown_keys, app_private.ei_sales_scope_periods;' +
    '\nDROP TYPE IF EXISTS app_private.ei_sales_measure;' +
    `
      ALTER POLICY tally_sales_vreg_snapshot_etl_admin_write ON public.tally_sales_vreg_snapshot
        USING (public.is_etl_admin((SELECT auth.uid()))) WITH CHECK (public.is_etl_admin((SELECT auth.uid())));
    `;
  query(restore + 'COMMIT;');
  assert.deepEqual(capture(), original);
  assert.equal(policy(), originalPolicy);
  assert.deepEqual(outputs(), before);
  for (let i = 0; i < 2; i++) {
    query(stage);
    assert.match(pg.psql(db,activate).err, /backfill is incomplete/);
    assert.deepEqual(capture(), original);
    backfill(4);
    assertProjectionParity();
    query(activate);
    checkSnapshotPolicy();
    assert.deepEqual(outputs(), before);
    for (const role of ['anon','authenticated','service_role']) {
      assert.match(pg.psql(db,`SET ROLE ${role}; SELECT * FROM app_private.ei_sales_fact;`).err, /permission denied/);
      assert.match(pg.psql(db,`SET ROLE ${role}; SELECT app_private.ei_sales_backfill_fact(1);`).err, /permission denied/);
      assert.equal(query(`SELECT has_function_privilege('${role}','app_private.ei_sales_decode_entries(jsonb)','EXECUTE')`), 'f');
    }
    assert.match(pg.psql(db, 'SET ROLE authenticated; ' + sales(asOf)).err, /Sales access denied/);
    assert.match(pg.psql(db, authenticated + 'SELECT customer_breakdown FROM public.tally_sales_vreg_snapshot;').err, /permission denied/);
    query("UPDATE public.ei_debtor_kyc SET lifecycle_status='DRAFT' WHERE debtor_id=1");
    assert.equal(json(sales(asOf)).periods[0].statuses.CLASSIFIED.mapped_customers, 1);
    query("UPDATE public.ei_debtor_kyc SET lifecycle_status='ACTIVE' WHERE debtor_id=1");
    query(restore + remove + 'COMMIT;');
    assert.deepEqual(capture(), original);
    assert.equal(policy(), originalPolicy);
    assert.deepEqual(outputs(), before);
  }
});

test('projection captures concurrent writes, restarts backfill and crash-recovers atomically', async () => {
  query(stage);
  query('BEGIN; SELECT app_private.ei_sales_backfill_fact(1); ROLLBACK;');
  assert.equal(query('SELECT last_date IS NULL FROM app_private.ei_sales_fact_progress'), 't');
  assert.equal(query('SELECT count(*) FROM app_private.ei_sales_fact'), '0');
  assert.equal(query('SELECT app_private.ei_sales_backfill_fact(1)'), 'f');
  const row = (day, party) => `INSERT INTO public.tally_sales_vreg_snapshot
    (voucher_date,godown_label,tally_item_name,customer_breakdown)
    VALUES ('${day}','selling','item','[{"party":"${party}","actual_qty":-2,"billed_amount":null}]');`;
  const writer = pg.psqlAsync(db, "BEGIN; SET LOCAL ROLE service_role; " +
    "UPDATE public.tally_sales_vreg_snapshot SET customer_breakdown='[]' WHERE id=2; " +
    row('2024-01-12','Captured') +
    "SELECT pg_advisory_xact_lock(58401); SELECT pg_sleep(1.5); COMMIT;");
  const waitForWriter = async key => {
    for (let i = 0; i < 100; i++) {
      if (query(`SELECT EXISTS (SELECT FROM pg_locks WHERE locktype='advisory' AND objid=${key})`) === 't') return;
      await delay(20);
    }
    assert.fail('Writer did not reach the concurrency checkpoint');
  };
  await waitForWriter(58401);
  assert.equal(query('SELECT ' + partyRows('captured')), '0');
  const batch = await pg.psqlAsync(db, 'SELECT app_private.ei_sales_backfill_fact(8);');
  assert.equal(batch.status, 0, batch.err);
  assert.equal((await writer).status, 0);
  backfill(3);
  query('SELECT app_private.ei_sales_backfill_fact(1);');
  assertProjectionParity();
  assert.equal(query('SELECT ' + partyRows('captured')), '1');
  // A writer's same-named temp table must not replace a trigger transition table.
  query("BEGIN; SET LOCAL ROLE service_role; CREATE TEMP TABLE new_rows(id bigint,customer_breakdown jsonb); " +
    "INSERT INTO new_rows VALUES (1,'[]'); " + row('2024-01-15','Transition') + " COMMIT;");
  assert.equal(query('SELECT ' + partyRows('transition')), '1');
  assertProjectionParity();

  const parentId = query("SELECT id FROM public.tally_sales_vreg_snapshot WHERE voucher_date='2024-01-12'");
  query(`SET ROLE service_role; UPDATE public.tally_sales_vreg_snapshot SET id=DEFAULT WHERE id=${parentId};`);
  assert.equal(query(`SELECT count(*) FROM app_private.ei_sales_fact WHERE parent_id=${parentId}`), '0');
  assertProjectionParity();
  const factXmin = () => query("SELECT f.xmin FROM app_private.ei_sales_fact f JOIN app_private.ei_sales_label l ON l.id=f.party_id AND l.kind='P' WHERE l.key='captured'");
  const childVersion = factXmin();
  query("SET ROLE service_role; UPDATE public.tally_sales_vreg_snapshot SET source_desc='touched' WHERE voucher_date='2024-01-12';");
  assert.equal(factXmin(), childVersion);
  query("SET ROLE service_role; UPDATE public.tally_sales_vreg_snapshot SET inserted_at=now() WHERE voucher_date='2024-01-12';");
  assert.notEqual(factXmin(), childVersion);
  query("BEGIN; SET LOCAL ROLE service_role; DELETE FROM public.tally_sales_vreg_snapshot WHERE voucher_date='2024-01-12'; ROLLBACK;");
  assertProjectionParity();
  query("SET ROLE service_role; DELETE FROM public.tally_sales_vreg_snapshot WHERE voucher_date='2024-01-12';");
  assert.equal(query('SELECT ' + partyRows('captured')), '0');

  if (process.env.EI_SALES_BENCHMARK !== '1') {
    assert.equal(query('SHOW fsync'), 'on');
    query("SET ROLE service_role; " + row('2024-01-13','Durable'));
    const uncommitted = pg.psqlAsync(db, "BEGIN; SET LOCAL ROLE service_role; " + row('2024-01-14','Aborted') +
      "SELECT pg_advisory_xact_lock(58402); SELECT pg_sleep(30); COMMIT;");
    await waitForWriter(58402);
    pg.crashRestart();
    assert.notEqual((await uncommitted).status, 0);
    assert.equal(query('SELECT ' + partyRows('durable')), '1');
    assert.equal(query("SELECT count(*) FROM public.tally_sales_vreg_snapshot WHERE voucher_date='2024-01-14'"), '0');
    assertProjectionParity();
  }
  query('BEGIN;' + remove + 'COMMIT;');
  assert.equal(query("SELECT to_regclass('app_private.ei_sales_fact') IS NULL"), 't');
});

if (process.env.EI_SALES_BENCHMARK === '1') {
  test('authenticated analytical calls meet latency and spill ceilings during serial ingestion', async () => {
    query(read('./sales_performance/volume.sql'));
    assert.equal(query("SELECT count(*) FROM public.tally_sales_vreg_snapshot"), '440431');
    assert.equal(query(`SELECT count(*)
      FROM public.tally_sales_vreg_snapshot WHERE voucher_date BETWEEN '2025-12-01' AND '2026-11-30'`), '110415');

    console.log('Fixture', query(`SELECT jsonb_build_object(
      'annual_entries', (SELECT sum(jsonb_array_length(customer_breakdown))
        FROM public.tally_sales_vreg_snapshot WHERE voucher_date BETWEEN '2025-12-01' AND '2026-11-30'),
      'snapshot_bytes',pg_total_relation_size('public.tally_sales_vreg_snapshot'),
      'date_correlation',(SELECT correlation FROM pg_stats WHERE schemaname='public'
        AND tablename='tally_sales_vreg_snapshot' AND attname='voucher_date'))`));
    const anchor = "p_to=>'2026-11-30'";
    const cases = [
      ['MTD all', sales(anchor + ",p_group=>'all'")],
      ['MTD product', sales(anchor + ",p_group=>'product'")],
      ['MTD selling godown', sales(anchor + ",p_group=>'selling_godown'")],
      ['YTD product', sales(anchor + ",p_group=>'product',p_period=>'ytd'")],
      ['YTD selling godown', sales(anchor + ",p_group=>'selling_godown',p_period=>'ytd'")],
      ['YTD all', sales(anchor + ",p_group=>'all',p_period=>'ytd'")],
      ['Rolling product', sales(anchor + ",p_group=>'product',p_period=>'rolling_12'")],
      ['Rolling selling godown', sales(anchor + ",p_group=>'selling_godown',p_period=>'rolling_12'")],
      ['Rolling all', sales(anchor + ",p_group=>'all',p_period=>'rolling_12'")],
      ['Monthly trend', "select public.ei_sales_history(p_anchor=>'2026-11-30',p_group=>'month')"],
    ];
    const payload = query(`SELECT quote_literal(jsonb_agg(to_jsonb(s))) FROM (
      SELECT godown_label,tally_item_name,act_qty_value,bill_qty_value,canonical_qty_value,
        billed_amount_value,billed_amount_abs,customer_breakdown
      FROM public.tally_sales_vreg_snapshot WHERE voucher_date='2026-11-29'
    ) s`);
    if (process.env.EI_SALES_FAILED_BASELINE === '1') {
      query(migration(productionRollback));
      query(migration(failedMigration));
    } else if (!useProjection) {
      query(correction);
    } else {
      const startWal = wal();
      const start = performance.now();
      query(stage);
      const stageMs = Math.round(performance.now() - start);
      const batchTimes = backfill();
      const backfillWalBytes = walBytes(startWal);
      query('ANALYZE app_private.ei_sales_fact; ANALYZE app_private.ei_sales_label');
      assertProjectionParity();
      const cutover = performance.now();
      query(activate);
      console.log('Projection', query(`SELECT jsonb_build_object(
        'rows',(SELECT count(*) FROM app_private.ei_sales_fact),
        'heap_bytes',pg_relation_size(c.oid),'index_bytes',pg_indexes_size(c.oid),
        'toast_bytes',pg_total_relation_size(c.reltoastrelid),'total_bytes',pg_total_relation_size(c.oid),
        'stage_ms',${stageMs},'backfill_batches',${batchTimes.length},'backfill_max_batch_ms',${Math.max(...batchTimes)},
        'backfill_ms',${batchTimes.reduce((sum,ms) => sum+ms,0)},'backfill_wal_bytes',${backfillWalBytes},
        'activate_ms',${Math.round(performance.now()-cutover)})
        FROM pg_class c WHERE c.oid='app_private.ei_sales_fact'::regclass`));
    }
    const memory = process.env.EI_SALES_WORK_MEM_24 === '1' ? '24MB' : '3500kB';
    const session = `SET work_mem='${memory}'; SET temp_file_limit='96MB';
      SET jit=off; SET random_page_cost=1.1; SET effective_cache_size='768MB';
      SET effective_io_concurrency=200; SET max_parallel_workers_per_gather=1;
      `;
    if (useProjection && process.env.EI_SALES_VOLUME_PARITY === '1') {
      const start = correction.indexOf('CREATE OR REPLACE FUNCTION app_private.ei_sales_territory(');
      const baselineCore = correction.slice(start, correction.indexOf('END $$;',start) + 7);
      for (const [label, sql] of cases) {
        const compare = session + 'BEGIN;\n' + baselineCore + '\n' + authenticated + sql + '; ROLLBACK;';
        assert.equal(query(session + authenticated + sql), query(compare), label);
      }
      console.log('Volume JSON parity', cases.length);
    }
    const replaceDay = async () => {
      const result = await pg.psqlAsync(db, `SET ROLE service_role;
        SELECT public.ingest_vreg_sales('2026-11-29','SASV 2026-2027',${payload},
          'fixture','Fixture','v2.1-customer-summary','{}',false);`);
      assert.equal(result.status, 0, result.err);
      assert.equal(JSON.parse(result.out).validate_only, false);
      return result.ms;
    };
    const replacementTimes = [];
    const replaceWal = wal();
    for (let i = 0; i < 25; i++) replacementTimes.push(await replaceDay());
    replacementTimes.sort((a, b) => a - b);
    console.log('Serial ingestion', JSON.stringify({ p50_ms: replacementTimes[12], p95_ms: replacementTimes[23], wal_bytes_per_replacement: Math.round(walBytes(replaceWal)/25) }));

    let stop = false;
    let commits = 0;
    const ingestion = (async () => {
      while (!stop) {
        await replaceDay();
        commits++;
        await delay(75);
      }
    })();
    // Attach a handler now so an ingestion error is surfaced even during an in-flight report.
    ingestion.catch(() => {});
    const failures = [];
    try {
      for (const [label, sql] of cases) {
        if (process.env.EI_SALES_SHAPE && !label.includes(process.env.EI_SALES_SHAPE)) continue;
        const before = commits;
        const profile = process.env.EI_SALES_PLAN_LOG === '1' ?
          "LOAD 'auto_explain'; SET auto_explain.log_min_duration=20; SET auto_explain.log_nested_statements=on; " +
          "SET auto_explain.log_analyze=on; SET auto_explain.log_buffers=on; SET auto_explain.log_timing=off; " : '';
        let peakTempBytes = 0;
        const tempDir = pg.dir + '/data/base/pgsql_tmp';
        const timer = setInterval(() => {
          const total = (fs.existsSync(tempDir) ? fs.readdirSync(tempDir) : []).reduce((bytes, name) =>
            bytes + (fs.statSync(tempDir + '/' + name, { throwIfNoEntry: false })?.size ?? 0), 0);
          peakTempBytes = Math.max(peakTempBytes,total);
        }, 10);
        let explain;
        try {
          explain = await pg.psqlAsync(db, profile + session + authenticated +
            '\nEXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON) ' + sql);
        } finally {
          clearInterval(timer);
        }
        if (profile) fs.copyFileSync(pg.dir + '/log', process.env.EI_SALES_PLAN_PATH ?? '/tmp/ei-sales-nested-plan.log');
        if (explain.status !== 0) {
          failures.push(label + ' — ' + explain.err.split('\n')[0]);
          console.log(failures.at(-1));
          continue;
        }
        const [plan] = JSON.parse(explain.out);
        const times = [];
        const samples = Number(process.env.EI_SALES_SAMPLES ?? (/^(YTD|Rolling) (product|selling)/.test(label) ? 5 : 3));
        const ceiling = label.startsWith('MTD') || label === 'Monthly trend' ? 2000 : 5000;
        for (let sample = 0; sample < samples; sample++) {
          const result = await pg.psqlAsync(db, session + authenticated + '\n' + sql);
          if (result.status !== 0) {
            failures.push(label + ' — ' + result.err.split('\n')[0]);
            console.log(failures.at(-1));
            continue;
          }
          times.push(result.ms);
          if (result.ms >= ceiling) failures.push(`${label} — ${result.ms} ms exceeds ${ceiling} ms`);
          const data = JSON.parse(result.out);
          assert.ok(data.rows.length > 0);
          for (const period of data.periods ?? []) {
            assert.deepEqual(period.residual, {
              sales_value: 0, absolute_sales_value: 0, actual_packages: 0, billed_packages: 0,
            });
          }
        }
        assert.ok(commits > before, 'At least one serial replacement committed during ' + label);
        console.log(label, JSON.stringify({ samples: times, p50_ms: percentile(times,0.5),
          p95_ms: percentile(times,0.95), overlapping_commits: commits - before,
          db_ms: plan['Execution Time'], temp_blocks_written: plan.Plan['Temp Written Blocks'],
          sampled_peak_temp_bytes: peakTempBytes, shared_blocks_read: plan.Plan['Shared Read Blocks'] }));
      }
    } finally {
      stop = true;
      await ingestion;
    }
    if (useProjection) {
      assertProjectionParity();
      console.log('Projection after replacements', query(`SELECT jsonb_build_object(
        'total_bytes',pg_total_relation_size(relid),'dead_rows_estimate',n_dead_tup,
        'concurrent_replacements',${commits})
        FROM pg_stat_all_tables WHERE relid='app_private.ei_sales_fact'::regclass`));
    }
    assert.deepEqual(failures, []);
  });
}
