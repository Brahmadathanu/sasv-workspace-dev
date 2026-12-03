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
const monthFile = name => read('../../../docs/executive-intelligence-r2/candidates/sales-month-state/' + name + '.sql');
const productsFile = name => read('../../../docs/executive-intelligence-r2/candidates/sales-products-server-correction/' + name + '.sql');
const productsMigration = productsFile('migration'), productsRollback = productsFile('rollback');
const priorProductsFile = name => read('../../../docs/executive-intelligence-r2/candidates/sales-products-server/' + name + '.sql');
const statusPatch = migration('20261202131949_ei_sales_month_state_status_group.sql');
const currentDispatcher = statusPatch.slice(statusPatch.indexOf('CREATE OR REPLACE FUNCTION app_private.ei_sales_territory('), statusPatch.indexOf('COMMIT;'));
const monthStage = monthFile('01_stage'), monthActivate = monthFile('02_activate'),
  monthRollback = monthFile('03_rollback'), monthRemove = monthFile('04_remove'),
  monthHistory = monthFile('06_history_current_month'), historyRollback = monthFile('07_history_rollback');
// Use the production recovery definitions as the full-response oracle.
const liveExact = migration('20261202122409_ei_sales_reader_recovery_1_territory.sql');
const liveProductRows = migration('20261202122511_ei_sales_reader_recovery_2_history_rows_cleanup.sql');
function installLiveOracle() {
  const start = liveProductRows.indexOf('CREATE OR REPLACE FUNCTION public.ei_sales_product_rows(');
  query(liveProductRows.slice(start, liveProductRows.indexOf('END $function$;', start) + 'END $function$;'.length));
  query(liveExact.slice(liveExact.indexOf('CREATE OR REPLACE FUNCTION')));
}
function monthBackfill() {
  let n = 0;
  while (query('SELECT app_private.ei_sales_month_backfill(6)') === 'f') assert.ok(++n < 50);
}
// The fast reader omits only row- and status-level distinct measures that need a grain it does not hold:
// item-dimension rows have no customer counts, territory-dimension rows no parent/day counts, statuses neither.
const territoryGroups = new Set(['region', 'assigned_godown', 'state', 'district', 'area', 'debtor_type']);
function normalizeFast(data) {
  if (data.group === 'status') return data;   // attribution-status partition: every measure is exact
  const omit = territoryGroups.has(data.group) ? ['parent_rows', 'observed_days'] : ['source_ledgers', 'mapped_customers', 'purchasing_customers'];
  for (const row of data.rows ?? []) for (const key of ['current', 'preceding', 'year_ago']) {
    if (row[key]) for (const field of omit) delete row[key][field];
  }
  for (const period of data.periods ?? []) for (const key of ['statuses', 'scope_statuses']) {
    for (const status of Object.values(period[key] ?? {})) { delete status.parent_rows; delete status.observed_days; }
  }
  return data;
}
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


test('month state: exact fast reader, maintained under every write, dispatch, recovery and removal', () => {
  const ts = 'date,date,text,text,jsonb,text,integer,integer,boolean,boolean,text';
  const hs = 'date,integer,text,integer,integer,bigint,integer,boolean,text,text,integer,integer,integer,integer,integer,integer,boolean';
  query(correction);
  query(stage); backfill(); query('ANALYZE app_private.ei_sales_fact; ANALYZE app_private.ei_sales_label');
  query(monthStage);
  // The cached oracle's invoker readers need these views; production's live readers do not.
  query('GRANT SELECT ON app_private.ei_sales_sku_keys, app_private.ei_sales_godown_keys, app_private.ei_sales_scope_periods TO authenticated,service_role');
  monthBackfill();
  query('ANALYZE app_private.ei_sales_month_cell; ANALYZE app_private.ei_sales_month_party');
  const eligible = [];
  for (const anchor of ['2024-02-29', '2024-02-17', '2024-01-12', '2023-03-02'])
    for (const group of ['all', 'status', 'product', 'sku', 'selling_godown', 'selling_region', 'category', 'month', 'region', 'assigned_godown', 'state', 'district', 'area', 'debtor_type'])
      for (const period of ['mtd', 'ytd', 'rolling_12'])
        eligible.push(`p_to=>'${anchor}',p_group=>'${group}',p_period=>'${period}',p_limit=>200`);
  eligible.push("p_from=>'2024-01-05',p_to=>'2024-02-20',p_group=>'product',p_period=>'custom'",
    "p_to=>'2024-02-29',p_group=>'product',p_sort=>'value_asc',p_offset=>1,p_limit=>2,p_search=>'item'",
    "p_to=>'2024-02-29',p_group=>'all',p_include_dimensions=>true");
  const ineligible = [
    "p_to=>'2024-02-29',p_group=>'product',p_filters=>'{\"selling_godown\":22}'",
    "p_to=>'2024-02-29',p_group=>'product',p_export=>true",
  ];
  const legacyJson = new Map();
  for (const args of [...eligible, ...ineligible]) legacyJson.set(args, query(authenticated + 'select ' + `public.ei_sales_territory(${args})`));
  const historyArgs = ["p_anchor=>'2024-02-29',p_group=>'product_month'", "p_anchor=>'2024-02-17',p_group=>'month'",
    "p_anchor=>'2024-02-29',p_group=>'sku',p_sort=>'value_asc'", "p_anchor=>'2024-01-12',p_group=>'region_month',p_months=>3",
    "p_anchor=>'2024-02-29',p_group=>'godown',p_search=>'sell'", "p_anchor=>'2024-02-29',p_group=>'category_month',p_region=>1",
    "p_anchor=>'2024-02-10',p_group=>'product',p_limit=>2,p_offset=>1", "p_anchor=>'2024-02-29',p_group=>'month',p_export=>true", "p_group=>'month'"];
  const legacyHistories = new Map(historyArgs.map(args => [args, query(authenticated + `select public.ei_sales_history(${args})`)]));
  const monthsBefore = query("SELECT jsonb_agg(to_jsonb(m) ORDER BY month_start,sku_id,godown_id) FROM public.ei_sales_verified_months(date '2023-04-01',date '2024-02-01') m");
  const definitions = () => query(`SELECT md5(pg_get_functiondef('app_private.ei_sales_territory(${ts})'::regprocedure))||'|'||
    (SELECT proacl::text FROM pg_proc WHERE oid='app_private.ei_sales_territory(${ts})'::regprocedure)||'|'||
    md5(pg_get_functiondef('public.ei_sales_verified_months(date,date,integer,integer,bigint,integer)'::regprocedure))||'|'||
    (SELECT proacl::text FROM pg_proc WHERE oid='public.ei_sales_verified_months(date,date,integer,integer,bigint,integer)'::regprocedure)||'|'||
    md5(pg_get_functiondef('public.ei_sales_history(${hs})'::regprocedure))||'|'||
    (SELECT proacl::text FROM pg_proc WHERE oid='public.ei_sales_history(${hs})'::regprocedure)`);
  // Production's live readers carry explicit ACLs; give the oracle the same before capturing it.
  query(`REVOKE ALL ON FUNCTION app_private.ei_sales_territory(${ts}) FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION app_private.ei_sales_territory(${ts}) TO authenticated;
    REVOKE ALL ON FUNCTION public.ei_sales_verified_months(date,date,integer,integer,bigint,integer) FROM PUBLIC,anon;
    GRANT EXECUTE ON FUNCTION public.ei_sales_verified_months(date,date,integer,integer,bigint,integer) TO authenticated,service_role;
    REVOKE ALL ON FUNCTION public.ei_sales_history(${hs}) FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION public.ei_sales_history(${hs}) TO authenticated,service_role;`);
  const original = definitions();
  query(monthActivate);
  query(monthHistory);
  console.log('HISTORY_FN_MD5', query(`SELECT md5(pg_get_functiondef('public.ei_sales_history(${hs})'::regprocedure))||' '||md5(pg_get_functiondef('public.ei_sales_period_groups(date,date,integer,integer,bigint,integer)'::regprocedure))||' '||md5(pg_get_functiondef('public.ei_sales_verified_months(date,date,integer,integer,bigint,integer)'::regprocedure))`));
  console.log('FAST_FN_MD5', query(`SELECT md5(pg_get_functiondef('app_private.ei_sales_territory_fast(${ts})'::regprocedure))`));
  const compare = args => {
    const fast = JSON.parse(query(authenticated + 'select ' + `public.ei_sales_territory(${args})`));
    const legacy = JSON.parse(legacyJson.get(args));
    assert.deepEqual(normalizeFast(fast), normalizeFast(legacy), args);
  };
  for (const args of eligible) compare(args);
  for (const args of ineligible) assert.equal(query(authenticated + 'select ' + `public.ei_sales_territory(${args})`), legacyJson.get(args), args);
  for (const [args, expected] of legacyHistories) assert.equal(query(authenticated + `select public.ei_sales_history(${args})`), expected, args);
  assert.equal(query("SELECT jsonb_agg(to_jsonb(m) ORDER BY month_start,sku_id,godown_id) FROM public.ei_sales_verified_months(date '2023-04-01',date '2024-02-01') m"), monthsBefore);
  // Exercise the installed status patch and exact Products route against the original reader.
  query(currentDispatcher);
  const productCall = args => query(authenticated + sales(args));
  const productShapes = [];
  for (const anchor of ["p_to=>'2024-02-29',", "p_to=>'2024-02-17',", ''])
    for (const period of ['mtd', 'ytd', 'rolling_12'])
      for (const group of ['all', 'product', 'sku'])
        for (const filter of [{}, { selling_region: 2, selling_godown: 22 },
          { category: 1, subcategory: 1, group: 1, subgroup: 1, active_only: true },
          { product: 1 }, { sku: 2 }, { selling_region: 1 },
          { region: 1 }, { assigned_godown: 11, district: 1, debtor_type: 1, selling_godown: 22 }]) {
          const base = anchor + `p_group=>'${group}',p_period=>'${period}',p_filters=>'${JSON.stringify(filter)}'`;
          productShapes.push(base + ",p_export=>true,p_limit=>200", base + ",p_export=>true,p_search=>' Product '");
          if (Object.keys(filter).length) productShapes.push(base + ",p_limit=>6", base + ",p_limit=>1,p_offset=>1,p_sort=>'value_asc'");
        }
  for (const group of ['region', 'assigned_godown', 'state', 'district', 'area', 'debtor_type', 'month', 'status'])
    productShapes.push(`p_group=>'${group}',p_period=>'rolling_12',p_filters=>'{"region":1}',p_include_dimensions=>true`);
  const dispatcherHash = () => query(`SELECT md5(pg_get_functiondef('app_private.ei_sales_territory(${ts})'::regprocedure))`);
  const beforeProducts = dispatcherHash();
  function savedDefinition(signature) {
    return query(`SELECT pg_get_functiondef('${signature}'::regprocedure)`);
  }
  const cachedRows = savedDefinition('public.ei_sales_product_rows(date,date)');
  const cachedLegacy = savedDefinition(`app_private.ei_sales_territory_legacy(${ts})`);
  const startRows = liveProductRows.indexOf('CREATE OR REPLACE FUNCTION public.ei_sales_product_rows(');
  query(liveProductRows.slice(startRows, liveProductRows.indexOf('END $function$;', startRows) + 'END $function$;'.length));
  query(liveExact.slice(liveExact.indexOf('CREATE OR REPLACE FUNCTION'))
    .replace('FUNCTION app_private.ei_sales_territory(', 'FUNCTION app_private.ei_sales_territory_legacy('));
  const acceptedDefaults = new Map(eligible.map(args => [args, productCall(args)]));
  const productExpected = new Map(productShapes.map(args => [args, productCall(args)]));
  query(productsMigration);
  for (const [args, expected] of acceptedDefaults) assert.equal(productCall(args), expected, args);
  for (const [args, expected] of productExpected) assert.equal(productCall(args), expected, args);
  for (const role of ['anon', 'authenticated', 'service_role'])
    assert.equal(query(`SELECT has_function_privilege('${role}','app_private.ei_sales_territory_products_corrected(${ts})','EXECUTE')`), 'f');
  const protectedArgs = `p_group=>'sku',p_export=>true,p_filters=>'{"product":1}'`;
  assert.match(pg.psql(db, "SET ROLE authenticated; SET fixture.sales='no';" + sales(protectedArgs)).err, /denied/i);
  for (const invalid of ['{"godown":22}', '{"product":0}', '{"active_only":"true"}', '{"selling_region":1,"selling_godown":22}']) {
    assert.match(pg.psql(db, authenticated + sales(`p_group=>'sku',p_export=>true,p_filters=>'${invalid}'`)).err, /Invalid Territory filters|Unknown or conflicting Territory filters/);
  }
  const capRequest = `WITH data AS (SELECT public.ei_sales_territory(p_to=>'2024-02-29',p_group=>'sku',
    p_export=>true,p_filters=>'{"product":900}') AS response)
    SELECT concat_ws('|',response->>'export_scope',response->>'total',jsonb_array_length(response->'rows')) FROM data;`;
  const cap = query(`BEGIN;
    INSERT INTO public.products VALUES (900,'Export boundary',1);
    INSERT INTO public.product_skus SELECT i,900,i,'g',true,true,false FROM generate_series(50001,70001) i;
    INSERT INTO public.sku_aliases SELECT 'export-boundary-'||i,i FROM generate_series(50001,70001) i;
    INSERT INTO public.tally_sales_vreg_snapshot(voucher_date,godown_label,tally_item_name,act_qty_value,bill_qty_value,billed_amount_value,billed_amount_abs)
      SELECT '2024-02-28','selling','export-boundary-'||i,1,1,10,10 FROM generate_series(50001,70000) i;
    ${authenticated}
    ${capRequest}
    RESET ROLE;
    INSERT INTO public.tally_sales_vreg_snapshot(voucher_date,godown_label,tally_item_name,act_qty_value,bill_qty_value,billed_amount_value,billed_amount_abs)
      VALUES ('2024-02-28','selling','export-boundary-70001',1,1,10,10);
    ${authenticated}
    ${capRequest}
    ROLLBACK;`);
  assert.equal(cap, 'ALL_FILTERED|20000|20000\nLIMIT_EXCEEDED|20001|0');
  assert.equal(query("SELECT count(*) FROM public.products WHERE id=900"), '0');
  query(productsRollback);
  assert.equal(dispatcherHash(), beforeProducts);
  assert.equal(query(`SELECT to_regprocedure('app_private.ei_sales_territory_products_corrected(${ts})') IS NULL`), 't');
  query(productsMigration);
  // Invalid requests raise the same errors from either path.
  for (const bad of ["p_to=>'2099-01-01',p_group=>'product'", "p_to=>'2024-02-29',p_group=>'product',p_period=>'custom'"]) {
    const message = text => text.split('\n').find(line => /ERROR/.test(line));
    assert.match(message(pg.psql(db, authenticated + 'select ' + `public.ei_sales_territory(${bad})`).err), /Invalid Territory/);
  }
  // Roles: no direct access to the state, the fast or the legacy readers.
  for (const role of ['anon', 'authenticated', 'service_role']) {
    for (const object of ['ei_sales_month_cell', 'ei_sales_month_party', 'ei_sales_month_state'])
      assert.match(pg.psql(db, `SET ROLE ${role}; SELECT * FROM app_private.${object};`).err, /permission denied/);
    for (const fn of [`ei_sales_territory_fast(${ts})`, `ei_sales_territory_legacy(${ts})`, 'ei_sales_month_backfill(integer)', 'ei_sales_refresh_months(date[])'])
      assert.equal(query(`SELECT has_function_privilege('${role}','app_private.${fn}','EXECUTE')`), 'f');
  }
  assert.equal(query(`SELECT has_function_privilege('authenticated','app_private.ei_sales_territory(${ts})','EXECUTE')`), 't');
  // Maintenance: after each kind of write the state equals a recomputation and the reader still agrees with legacy.
  const exact = () => {
    const months = "SELECT DISTINCT date_trunc('month',voucher_date)::date AS m FROM app_private.ei_sales_fact";
    assert.equal(query(`WITH months AS (${months}), exp AS (SELECT c.* FROM months, LATERAL app_private.ei_sales_cells(m,(m+interval '1 month - 1 day')::date) c)
      SELECT count(*) FROM ((TABLE exp EXCEPT TABLE app_private.ei_sales_month_cell) UNION ALL (TABLE app_private.ei_sales_month_cell EXCEPT TABLE exp)) d`), '0');
    assert.equal(query(`WITH months AS (${months}), exp AS (SELECT c.* FROM months, LATERAL app_private.ei_sales_party_cells(m,(m+interval '1 month - 1 day')::date) c)
      SELECT count(*) FROM ((TABLE exp EXCEPT TABLE app_private.ei_sales_month_party) UNION ALL (TABLE app_private.ei_sales_month_party EXCEPT TABLE exp)) d`), '0');
  };
  const legacyNow = args => JSON.parse(query("GRANT EXECUTE ON FUNCTION app_private.ei_sales_territory_legacy(" + ts + ") TO authenticated;" +
    authenticated + 'select ' + `app_private.ei_sales_territory_legacy(NULL,date '${args.to}','${args.group}','${args.period}','{}','value_desc',200,0,false,false,NULL)` +
    ";RESET ROLE; REVOKE EXECUTE ON FUNCTION app_private.ei_sales_territory_legacy(" + ts + ") FROM authenticated;").split('\n').find(line => line.startsWith('{')));
  const legacyHistoryNow = args => query(`GRANT EXECUTE ON FUNCTION public.ei_sales_history_legacy(${hs}) TO authenticated;` +
    authenticated + `select public.ei_sales_history_legacy(${args});RESET ROLE; REVOKE EXECUTE ON FUNCTION public.ei_sales_history_legacy(${hs}) FROM authenticated;`).split('\n').find(line => line.startsWith('{'));
  const check = () => {
    exact();
    const args = `p_group=>'sku',p_period=>'rolling_12',p_export=>true,p_filters=>'{"selling_godown":22}'`;
    const candidateValue = productCall(args);
    query(productsRollback);
    assert.equal(candidateValue, productCall(args));
    query(productsMigration);
    const latestDay = query('SELECT max(sales_date) FROM public.v_sales_daily_normalized');
    for (const group of ['month', 'product_month', 'sku']) for (const anchor of [latestDay, '2024-02-29', '2024-02-17']) {
      const args = `p_anchor=>'${anchor}',p_group=>'${group}'`;
      assert.equal(query(authenticated + `select public.ei_sales_history(${args})`), legacyHistoryNow(args), args);
    }
    const latest = query('SELECT max(sales_date) FROM public.v_sales_daily_normalized');
    for (const args of [{ to: latest, group: 'product', period: 'ytd' }, { to: latest, group: 'all', period: 'rolling_12' }, { to: '2024-02-29', group: 'selling_godown', period: 'mtd' }, { to: latest, group: 'month', period: 'mtd' }]) {
      const fast = JSON.parse(query(authenticated + 'select ' + `public.ei_sales_territory(p_to=>'${args.to}',p_group=>'${args.group}',p_period=>'${args.period}')`));
      assert.deepEqual(normalizeFast(fast), normalizeFast(legacyNow(args)), JSON.stringify(args));
    }
  };
  check();
  const insert = (day, party, amount) => query(`SET ROLE service_role; INSERT INTO public.tally_sales_vreg_snapshot(voucher_date,godown_label,tally_item_name,act_qty_value,bill_qty_value,billed_amount_value,billed_amount_abs,customer_breakdown)
    VALUES ('${day}','selling','item',1,1,${amount},${Math.abs(amount)},'[{"party":"${party}","actual_qty":1,"billed_qty":1,"billed_amount":${amount},"billed_amount_abs":${Math.abs(amount)}}]');`);
  insert('2024-03-14', 'one', 11); check();                                   // new month, mapped ledger
  insert('2024-03-15', 'brand new ledger', -4); check();                       // new dictionary key, negative
  query("SET ROLE service_role; UPDATE public.tally_sales_vreg_snapshot SET voucher_date='2024-02-21' WHERE voucher_date='2024-03-14';"); check(); // move across months
  query("SET ROLE service_role; UPDATE public.tally_sales_vreg_snapshot SET customer_breakdown='[]' WHERE voucher_date='2024-03-15';"); check();   // entries removed
  query("SET ROLE service_role; DELETE FROM public.tally_sales_vreg_snapshot WHERE voucher_date IN ('2024-02-21','2024-03-15') AND tally_item_name='item' AND act_qty_value=1 AND bill_qty_value=1 AND billed_amount_value IN (11,-4);"); check();
  query("UPDATE public.ei_debtor_kyc SET lifecycle_status='DRAFT' WHERE debtor_id=1"); check();   // current KYC is read at query time
  query("UPDATE public.ei_debtor_kyc SET lifecycle_status='ACTIVE' WHERE debtor_id=1"); check();
  // Sales at the boundaries of two disjoint excluded ranges and their eligible gap.
  insert('2024-02-10', 'one', 31);
  insert('2024-02-21', 'one', 37);
  insert('2024-02-25', 'one', 41);
  query(`INSERT INTO public.sales_item_scope(alias_key,effective_from,scope) VALUES
    ('item','2024-02-10','EXCLUDED_TEST'),('item','2024-02-21','UNCLASSIFIED'),
    ('item','2024-02-25','EXCLUDED_TEST')`); check();
  query("INSERT INTO public.sales_item_scope(alias_key,effective_from,scope) VALUES ('item','2024-02-29','SASV_SAMPLE')"); check();
  query("DELETE FROM public.sales_item_scope WHERE alias_key='item' AND effective_from IN ('2024-02-10','2024-02-21','2024-02-25','2024-02-29')"); check();
  query("DELETE FROM public.sku_aliases WHERE alias_text='old item'"); check();                           // alias eligibility edit
  query(`INSERT INTO public.sku_aliases(alias_text,sku_id) SELECT 'old item',min(k.id) FROM public.product_skus k`); check();
  query(productsRollback);
  query(cachedRows); query(cachedLegacy);
  // Recovery: rollback restores the exact legacy definitions and ACLs; removal leaves only the fact and its triggers.
  query(historyRollback);
  query(monthRollback);
  assert.equal(definitions(), original);
  assert.equal(query(authenticated + "select public.ei_sales_history(p_anchor=>'2024-02-29',p_group=>'product_month')").length > 0, true);
  query(monthActivate); query(monthHistory);                              // redeployable
  query(historyRollback);
  query(monthRollback);
  // The test oracle (cached candidate) owns the three mapping views, which production does not have.
  query(monthRemove.replace(/DROP VIEW[^;]*;/,''));
  assert.equal(query("SELECT count(*) FROM pg_class WHERE relnamespace='app_private'::regnamespace AND relname LIKE 'ei\\_sales\\_month\\_%'"), '0');
  assert.equal(definitions(), original);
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
      ['YTD region', sales(anchor + ",p_group=>'region',p_period=>'ytd'")],
      ['Rolling debtor type', sales(anchor + ",p_group=>'debtor_type',p_period=>'rolling_12'")],
      ['Monthly trend', "select public.ei_sales_history(p_anchor=>'2026-11-30',p_group=>'month')"],
    ];
    const productsBenchmark = process.env.EI_SALES_PRODUCTS_BENCHMARK === '1';
    if (productsBenchmark) {
      cases.length = 0;
      const scopes = [
        ['product register', "p_group=>'product',p_limit=>50"],
        ['SKU register page 2', "p_group=>'sku',p_limit=>50,p_offset=>50,p_sort=>'value_asc'"],
        ['filtered totals', `p_group=>'all',p_limit=>1,p_filters=>'{"selling_region":2,"category":1,"active_only":true}'`],
        ['filtered top six', `p_group=>'product',p_limit=>6,p_filters=>'{"selling_godown":22}'`],
        ['product complete set', "p_group=>'product',p_export=>true,p_limit=>200"],
        ['SKU complete set', "p_group=>'sku',p_export=>true,p_limit=>200"],
        ['filtered searched CSV', `p_group=>'product',p_export=>true,p_sort=>'key',p_search=>'Product 1',p_filters=>'{"selling_godown":22,"active_only":true}'`],
        ['SKU drill complete set', `p_group=>'sku',p_export=>true,p_filters=>'{"product":1200}'`],
        ['assigned region', `p_group=>'region',p_filters=>'{"assigned_godown":11}'`],
        ['assigned and selling', `p_group=>'product',p_export=>true,p_filters=>'{"assigned_godown":11,"selling_godown":22}'`],
      ];
      for (const period of ['mtd', 'ytd', 'rolling_12'])
        for (const [label, options] of scopes) {
          const prefix = { mtd: 'MTD', ytd: 'YTD', rolling_12: 'Rolling' }[period];
          const day = period === 'rolling_12' ? "p_to=>'2026-11-19'" : anchor;
          cases.push([`${prefix} ${label}`, sales(`${day},p_period=>'${period}',${options}`)]);
        }
    }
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
      query(monthStage);
      query('GRANT SELECT ON app_private.ei_sales_sku_keys, app_private.ei_sales_godown_keys, app_private.ei_sales_scope_periods TO authenticated,service_role');
      const monthStart = performance.now();
      monthBackfill();
      query('ANALYZE app_private.ei_sales_month_cell; ANALYZE app_private.ei_sales_month_party');
      console.log('Month state', query(`SELECT jsonb_build_object('cells',(SELECT count(*) FROM app_private.ei_sales_month_cell),
        'party_cells',(SELECT count(*) FROM app_private.ei_sales_month_party),
        'bytes',pg_total_relation_size('app_private.ei_sales_month_cell')+pg_total_relation_size('app_private.ei_sales_month_party'),
        'build_ms',${Math.round(performance.now() - monthStart)})`));
      if (productsBenchmark) installLiveOracle();
      const cutover = performance.now();
      query(monthActivate);
      query(monthHistory);
      console.log('Projection', query(`SELECT jsonb_build_object(
        'rows',(SELECT count(*) FROM app_private.ei_sales_fact),
        'heap_bytes',pg_relation_size(c.oid),'index_bytes',pg_indexes_size(c.oid),
        'toast_bytes',pg_total_relation_size(c.reltoastrelid),'total_bytes',pg_total_relation_size(c.oid),
        'stage_ms',${stageMs},'backfill_batches',${batchTimes.length},'backfill_max_batch_ms',${Math.max(...batchTimes)},
        'backfill_ms',${batchTimes.reduce((sum,ms) => sum+ms,0)},'backfill_wal_bytes',${backfillWalBytes},
        'activate_ms',${Math.round(performance.now()-cutover)})
        FROM pg_class c WHERE c.oid='app_private.ei_sales_fact'::regclass`));
    }
    if (productsBenchmark) {
      assert.ok(useProjection, 'Products benchmark needs month state');
      query(currentDispatcher);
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
        const fast = query(session + authenticated + sql), exact = query(compare);
        if (label === 'Monthly trend') assert.equal(fast, exact, label);
        else assert.deepEqual(normalizeFast(JSON.parse(fast)), normalizeFast(JSON.parse(exact)), label);
      }
      const vm = fn => session + authenticated + `select count(*)||'|'||md5(jsonb_agg(to_jsonb(m) ORDER BY month_start,sku_id,product_id,godown_id)::text) from public.${fn}(date '2025-12-01',date '2026-11-01') m`;
      query('GRANT EXECUTE ON FUNCTION public.ei_sales_verified_months_legacy(date,date,integer,integer,bigint,integer) TO authenticated');
      assert.equal(query(vm('ei_sales_verified_months')), query(vm('ei_sales_verified_months_legacy')), 'verified months');
      query('REVOKE EXECUTE ON FUNCTION public.ei_sales_verified_months_legacy(date,date,integer,integer,bigint,integer) FROM authenticated');
      const hs = 'date,integer,text,integer,integer,bigint,integer,boolean,text,text,integer,integer,integer,integer,integer,integer,boolean';
      query(`GRANT EXECUTE ON FUNCTION public.ei_sales_history_legacy(${hs}) TO authenticated`);
      for (const args of ["p_anchor=>'2026-11-30',p_group=>'month'", "p_anchor=>'2026-11-19',p_group=>'product_month'", "p_anchor=>'2026-11-30',p_group=>'sku',p_limit=>200"]) {
        const digest = fn => query(session + authenticated + `select md5(public.${fn}(${args})::text)`);
        assert.equal(digest('ei_sales_history'), digest('ei_sales_history_legacy'), args);
      }
      query(`REVOKE EXECUTE ON FUNCTION public.ei_sales_history_legacy(${hs}) FROM authenticated`);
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
    const storage = () => +query(`SELECT sum(pg_total_relation_size(c.oid))
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='app_private' AND c.relkind='r' AND c.relname LIKE 'ei_sales_%'`);
    async function ingestSample(label) {
      const times = [];
      const lsn = wal();
      for (let i = 0; i < 25; i++) times.push(await replaceDay());
      console.log(label, JSON.stringify({ p50_ms: percentile(times, 0.5), p95_ms: percentile(times, 0.95),
        max_ms: Math.max(...times), wal_bytes_per_replacement: Math.round(walBytes(lsn)/25) }));
    }
    if (productsBenchmark) {
      await ingestSample('Baseline ingestion');
      const bytes = storage();
      query(productsMigration);
      assert.equal(storage(), bytes);
      console.log('Candidate Sales relation bytes', bytes);
    }
    const replacementTimes = [];
    const replaceWal = wal();
    for (let i = 0; i < 25; i++) replacementTimes.push(await replaceDay());
    replacementTimes.sort((a, b) => a - b);
    console.log('Serial ingestion', JSON.stringify({ p50_ms: replacementTimes[12], p95_ms: replacementTimes[23], max_ms: replacementTimes.at(-1), wal_bytes_per_replacement: Math.round(walBytes(replaceWal)/25) }));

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
        const profile = (process.env.EI_SALES_PLAN_LOG === '1' ||
          (productsBenchmark && label === 'YTD product complete set')) ?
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
        if (profile) {
          const planLog = fs.readFileSync(pg.dir + '/log', 'utf8');
          if (productsBenchmark) {
            const memoryLines = planLog.split('\n').filter(line => /Memory Usage:|Sort Method:/.test(line));
            console.log(label + ' nested memory', JSON.stringify(memoryLines.map(line => line.trim())));
            const exactPlan = /CTE exact_entries\n([\s\S]*?)CTE party_cells/.exec(planLog)?.[1] ?? '';
            const factScans = exactPlan.split('\n').filter(line => line.includes('Scan using ei_sales_fact_voucher_date'));
            console.log(label + ' exact fact scans', JSON.stringify(factScans.map(line => line.trim())));
          }
          fs.copyFileSync(pg.dir + '/log', process.env.EI_SALES_PLAN_PATH ?? '/tmp/ei-sales-nested-plan.log');
        }
        if (explain.status !== 0) {
          failures.push(label + ' — ' + explain.err.split('\n')[0]);
          console.log(failures.at(-1));
          continue;
        }
        const [plan] = JSON.parse(explain.out);
        const times = [];
        const samples = Number(process.env.EI_SALES_SAMPLES ?? (/^(YTD|Rolling) (product|selling)/.test(label) ? 5 : 3));
        const ceiling = label.startsWith('MTD') || label === 'Monthly trend' ? 2000 : 5000;
        if (productsBenchmark && explain.ms >= ceiling) failures.push(`${label} — first request ${explain.ms} ms exceeds ${ceiling} ms`);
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
          assert.ok(data.rows.length > 0, label);
          if (productsBenchmark && sql.includes('p_export=>true')) {
            assert.equal(data.export_scope, 'ALL_FILTERED', label);
            assert.equal(data.rows.length, data.total, label);
          }
          for (const period of data.periods ?? []) {
            // A comparison window can be empty in a drill. The legacy contract
            // reports unavailable residuals for that window.
            const residual = productsBenchmark && period.scope === null ? null : 0;
            assert.deepEqual(period.residual, {
              sales_value: residual, absolute_sales_value: residual,
              actual_packages: residual, billed_packages: residual,
            }, label + ' ' + period.key);
          }
        }
        assert.ok(commits > before, 'At least one serial replacement committed during ' + label);
        console.log(label, JSON.stringify({ samples: times, p50_ms: percentile(times,0.5),
          p95_ms: percentile(times,0.95), overlapping_commits: commits - before,
          first_ms: explain.ms, max_ms: Math.max(explain.ms,...times), db_ms: plan['Execution Time'], temp_blocks_written: plan.Plan['Temp Written Blocks'],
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
    if (productsBenchmark) {
      const expected = [];
      for (const [label, sql] of cases) {
        if (process.env.EI_SALES_SHAPE && !label.includes(process.env.EI_SALES_SHAPE)) continue;
        const result = await pg.psqlAsync(db, session + authenticated + sql);
        assert.equal(result.status, 0, result.err);
        expected.push([label, sql, result.out]);
      }
      query(productsRollback);
      // The original raw reader exceeds the candidate's synthetic temp cap on
      // annual exports. Give the isolated oracle separate temp space to compare
      // values, with the same eight-second statement deadline.
      let comparisons = 0;
      const timedOutOracle = [];
      for (const [label, sql, candidate] of expected) {
        const legacy = await pg.psqlAsync(db, session + "SET temp_file_limit='512MB';" + authenticated + sql);
        if (legacy.status !== 0) {
          const error = legacy.err.split('\n')[0];
          if (error.includes('canceling statement due to statement timeout')) {
            console.log(label + ' raw legacy parity reached the eight-second deadline');
            timedOutOracle.push([label, sql, candidate]);
          } else {
            failures.push(label + ' legacy parity — ' + error);
          }
          continue;
        }
        assert.ok(candidate === legacy.out, label + ' full response differs');
        comparisons++;
      }
      console.log('Volume full-response comparisons', comparisons);
      if (timedOutOracle.length) {
        // The original staged reader was independently compared against the
        // raw reader across all 30 volume shapes. Use it as a second exact
        // oracle in this fixture only, keeping the same statement deadline.
        query(priorProductsFile('migration'));
        for (const [label, sql, candidate] of timedOutOracle) {
          const prior = await pg.psqlAsync(db, session + authenticated + sql);
          assert.equal(prior.status, 0, prior.err);
          assert.ok(candidate === prior.out, label + ' full response differs from prior exact reader');
        }
        query(priorProductsFile('rollback'));
        console.log('Volume prior exact-response comparisons', timedOutOracle.length);
      }
    }
    assert.deepEqual(failures, []);
  });
}
