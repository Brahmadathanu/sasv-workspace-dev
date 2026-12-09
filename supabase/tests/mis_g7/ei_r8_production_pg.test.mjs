import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { startPg } from './pg_harness.mjs';

const files = {
  fixture: './production_r8/fixture.sql',
  migration: '../../migrations/20261208161725_ei_production_approved_cost_reference.sql',
  regression: './production_r8/regression.sql',
  scopeFixture: './production_r8/product_scope_fixture.sql',
  scopeMigration: '../../migrations/20261209120000_ei_production_product_scope.sql',
  scopeRegression: './production_r8/product_scope.sql',
  scopeRollback: '../../rollback-evidence/ei-r8-production/restore_product_scope.sql',
  rollbackAlerts: '../../rollback-evidence/ei-r8-production/restore_management_alerts.sql',
  rollbackValue: '../../rollback-evidence/ei-r8-production/restore_production_value_summary.sql',
  rollbackNew: '../../rollback-evidence/ei-r8-production/drop_production_contracts.sql',
};
const read = (key) => fs.readFileSync(new URL(files[key], import.meta.url), 'utf8');

test('R8 production and alerts migration, role/measurement regression and exact rollback', () => {
  const pg = startPg();
  assert.ok(pg, 'PostgreSQL is required');
  const db = 'ei_r8_production';
  pg.createDb(db);
  const sql = (script) => {
    const result = pg.psql(db, script);
    assert.equal(result.status, 0, result.err);
    return result.out;
  };
  const fingerprints = `
    SELECT md5(pg_get_functiondef('public.get_mis_production_value_summary(date,date)'::regprocedure)),
           md5(pg_get_functiondef('public.ei_management_alerts()'::regprocedure));
  `;
  try {
    sql(read('fixture'));
    sql(read('rollbackAlerts') + read('rollbackValue'));
    const before = sql(fingerprints);
    sql('BEGIN;\n' + read('migration') + '\nCOMMIT;');
    assert.notEqual(sql(fingerprints), before);
    sql(read('regression') + "\n" + read('scopeFixture') + "\n" + read('scopeMigration') + "\n" + read('scopeRegression') + "\n" + read('scopeRollback'));
    sql('BEGIN;\n' + read('rollbackAlerts') + read('rollbackValue') + read('rollbackNew') + '\nCOMMIT;');
    assert.equal(sql(fingerprints), before);
    assert.equal(sql("SELECT to_regprocedure('public.ei_production_performance(text,date,date,bigint,integer,integer,boolean)') IS NULL;"), 't');
    assert.equal(sql("SELECT to_regclass('app_private.ei_production_bmr_identity') IS NULL;"), 't');
  } finally {
    pg.stop();
  }
});
