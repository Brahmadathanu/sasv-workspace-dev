import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const source = fs.readFileSync(process.argv[2], 'utf8');
const start = source.indexOf('async function fallbackLoadConsumptionSummary(');
const end = source.indexOf('\n}\n', start);
assert.ok(start >= 0 && end >= 0);
const cases = [
  [1, 'VALID', 12],
  [2, 'VERIFIED_ZERO', 0],
  [3, 'UNRESOLVED_IDENTITIES', null],
  [4, 'INCOMPLETE_EXTRACTION', null],
];
const data = {
  v_item_consumption_monthly_by_item: cases.map(([id, status, qty]) => ({
    inv_stock_item_id: id,
    month_start_date: '2026-11-01',
    month_status: status,
    total_consumed_qty: qty,
    rm_pm_issue_qty: qty,
    consumable_out_qty: qty === null ? null : 0,
    source_kind: 'rm',
  })),
  inv_stock_item: cases.map(([id]) => ({ id, name: `Material ${id}` })),
  inv_stock_item_class_map: [],
};
const supabase = {
  from(table) {
    const query = {
      select: () => query, in: () => query, abortSignal: () => query,
      then: (resolve) => resolve({ data: data[table], error: null }),
    };
    return query;
  },
};
const context = vm.createContext({ supabase, state: {} });
vm.runInContext(source.slice(start, end + 2), context);
const result = await vm.runInContext('fallbackLoadConsumptionSummary({})', context);
const observed = result.data.map((row) => ({
  id: row.inv_stock_item_id, quantity: row.total_consumed_qty,
  month_status: row.month_status ?? null,
}));
assert.equal(observed[0].quantity, 12);
assert.equal(observed[1].quantity, 0);
assert.equal(observed[2].quantity, 0);
assert.equal(observed[3].quantity, 0);
assert.ok(observed.every((row) => row.month_status === null));
console.log(JSON.stringify(observed));
