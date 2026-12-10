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

test('canonical Management Alerts keeps the legacy response, isolates lenses and restores the exact RPC', () => {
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
        ELSE jsonb_build_object('anchor','2026-10-31','start_date','2026-10-01','total',
          CASE WHEN p_activity='NET_RETURNS' THEN 2 ELSE 5 END,
          'activity_counts','{"NET_RETURNS":2,"MISSING_MEASURES":3}'::jsonb,'import_completeness','NOT_CERTIFIED')
      END $sales_exceptions$;
      CREATE FUNCTION public.ei_sales_territory(p_to date,p_group text,p_limit integer)
        RETURNS jsonb LANGUAGE sql STABLE AS $sales_territory$
        SELECT '{"periods":[{"key":"CURRENT","from":"2026-10-01","to":"2026-10-31",
          "coverage_pct":{"absolute_sales_classified":25},"scope":{"absolute_sales_value":400},
          "attribution":{"classified_absolute":100},"residual":{"absolute_sales_value":0},
          "scope_statuses":{"CLASSIFIED":{},"IDENTITY_UNMAPPED":{},"CLASSIFICATION_MISSING":{}}}]}'::jsonb
        $sales_territory$;`);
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
    assert.equal(full.expected_checks, 12);
    assert.equal(full.checks_assessed + full.unavailable_checks, 12);
    assert.equal(full.checks_assessed, full.rows.filter((row) => row.findings !== null).length);
    const byKey = new Map(full.rows.map((row) => [row.key, row]));
    assert.equal(byKey.size, 12);
    for (const old of legacy.rows) {
      const row = byKey.get(old.key);
      for (const [key, value] of Object.entries(old)) assert.deepEqual(row[key], value, `${old.key} ${key}`);
    }
    assert.deepEqual(full.rows.filter((row) => row.kind === 'BUSINESS').map((row) => row.key),
      ['production.overdue_wip', 'sales.net_returns']);
    assert.equal(byKey.get('sales.missing_measures').findings, 3);
    assert.equal(byKey.get('sales.missing_measures').kind, 'DATA_INTEGRITY');
    assert.equal(byKey.get('sales.missing_measures').deep_link.activity, 'MISSING_MEASURES');
    assert.equal(byKey.get('sales.attribution_gaps').findings, 2);
    assert.equal(byKey.get('sales.attribution_gaps').metrics.absolute_sales, 400);
    assert.equal(byKey.get('production.overdue_wip').scope.source_evidence_date, null);
    assert.equal(byKey.get('production.overdue_wip').scope.evidence_date_basis, 'ASSESSMENT_DATE');
    assert.ok(full.rows.every((row) => row.severity === 'REVIEW_ONLY'));
    assert.equal(new Set(full.rows.map((row) => row.rank)).size, 12);

    const finance = call(['alerts', 'finance']);
    assert.equal(finance.expected_checks, 1);
    assert.equal(finance.rows[0].key, 'finance.debtor_kyc_incomplete');
    assert.equal(finance.rows[0].deep_link, null);
    const sales = call(['alerts', 'sales']);
    assert.equal(sales.expected_checks, 3);
    assert.ok(sales.rows.every((row) => row.area === 'SALES'));
    const unavailable = JSON.parse(sql(role(['alerts', 'sales'])
      + " SET test.sales_missing='yes'; SELECT public.ei_management_alerts();"));
    assert.equal(unavailable.unavailable_checks, 3);
    assert.ok(unavailable.rows.every((row) => row.findings === null && row.state === 'UNAVAILABLE'));
    assert.equal(call(['alerts']).expected_checks, 0);
    const denied = pg.psql(db, role(['sales']) + ' SELECT public.ei_management_alerts();');
    assert.notEqual(denied.status, 0);
    assert.match(denied.err, /Executive access denied/);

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
