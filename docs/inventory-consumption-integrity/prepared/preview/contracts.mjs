const baseKeys = ['usage_12m', 'positive_months', 'period_consumption',
  'stock_netted_consumption', 'consumption_gap_vs_mrp'];

const ccfKeys = ['months_with_usage', 'latest_usage_month', 'calendar_monthly_average',
  'gross_coverage', 'stock_netted_coverage', 'net_coverage_after_indents',
  'illustrative_ccf_floor', 'illustrative_increment', 'approved_incremental_pr_qty'];

const buyingKeys = ['recommended_qty', 'net_after_indent', 'increment_vs_mrp'];

export function plannerPreview(surface, row, history) {
  if (!['ccf', 'jit', 's4', 's5'].includes(surface)) throw new Error('Unknown planner surface');
  const state = history?.status ?? 'INCOMPLETE_HISTORICAL_WINDOW';
  const eligible = ['VALID', 'VERIFIED_ZERO'].includes(state) &&
    Number.isFinite(history?.quantity) &&
    (state === 'VERIFIED_ZERO' ? history.quantity === 0 : history.quantity > 0);
  const inputMatches = row.usage_12m != null && Number(row.usage_12m) === history?.quantity;
  if (eligible && inputMatches) return { ...row, consumption_status: state };

  const status = eligible ? 'SHADOW_INPUT_MISMATCH' : state;
  const output = { ...row, consumption_status: status };
  for (const key of baseKeys) output[key] = null;
  if (surface === 'ccf') {
    for (const key of ccfKeys) output[key] = null;
    output.review_state = 'CONSUMPTION_REVIEW';
  } else if (surface === 's4' || (surface === 's5' && row.method !== 'plan')) {
    for (const key of buyingKeys) output[key] = null;
    output.gate = 'CONSUMPTION_REVIEW';
  }
  return output;
}

export function monthsOfStock(stock, average) {
  if (average?.status !== 'VALID' || !Number.isFinite(stock) ||
      !Number.isFinite(average.quantity) || average.quantity <= 0) {
    return { quantity: null, status: average?.status ?? 'INCOMPLETE_HISTORICAL_WINDOW' };
  }
  return { quantity: stock / average.quantity, status: 'VALID' };
}
