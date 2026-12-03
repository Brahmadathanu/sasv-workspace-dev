// Run after approved activation in the owner-authenticated PWA, after a fresh reload.
// Set EI_PRODUCTS_FILTERS first using IDs from the PWA's populated scope controls.
// Expected keys are sellingRegion, sellingGodown, hier, product, assigned.
// Optional search is a known matching product text. Optional denied=true runs the negative probe only.
(async () => {
  const inputs = globalThis.EI_PRODUCTS_FILTERS ?? {};
  const { supabase } = await import('/shared/js/supabaseClient.js');
  const { territoryArgs, territoryFilters, historyGroupArg } =
    await import('/shared/js/executive-intelligence-model.js');
  const historical = '2026-11-30';
  const samplesPerShape = 3;
  const requests = [];
  const residualFields = ['sales_value', 'absolute_sales_value', 'actual_packages', 'billed_packages'];
  const add = (label, options, checks = {}) => requests.push({
    label, rpc: 'ei_sales_territory', args: territoryArgs(options),
    ceiling: options.period === 'mtd' ? 2000 : 5000, ...checks,
  });

  if (inputs.denied) {
    const results = [];
    for (const options of [{ group: 'product', period: 'mtd' }, { group: 'sku', period: 'ytd', exportAll: true, filters: { active_only: true } }]) {
      const { error, data } = await supabase.rpc('ei_sales_territory', territoryArgs(options));
      results.push({ group: options.group, denied: error?.code === '42501' && data == null, code: error?.code ?? null });
    }
    console.log('PRODUCTS_DENIED_ACCEPTANCE ' + JSON.stringify({
      verdict: results.every(row => row.denied), results,
    }));
    return;
  }

  const selling = territoryFilters({ sellingRegion: inputs.sellingRegion, sellingGodown: inputs.sellingGodown });
  const hierarchy = territoryFilters({ hier: inputs.hier, activeOnly: true });
  const drill = territoryFilters({ product: inputs.product });
  const assigned = territoryFilters({ assigned: inputs.assigned });
  if (!selling.selling_region || !selling.selling_godown || Object.keys(hierarchy).length < 2 ||
      !drill.product || !Object.keys(assigned).length || !String(inputs.search ?? '').trim()) {
    throw new Error('Supply representative selling region and godown, hierarchy, drill product, assigned scope, and matching search in EI_PRODUCTS_FILTERS.');
  }

  for (const anchor of ['', historical]) {
    const tag = anchor ? '@30Nov' : '@latest';
    add('Summary totals ' + tag, { anchor, period: 'mtd', group: 'all', limit: 1 });
    add('Summary products ' + tag, { anchor, period: 'mtd', group: 'product', limit: 7 });
    add('Summary selling regions ' + tag, { anchor, period: 'mtd', group: 'selling_region', limit: 7 });
    add('Territory region MTD ' + tag, { anchor, period: 'mtd', group: 'region' });
    add('Territory product YTD ' + tag, { anchor, period: 'ytd', group: 'product' });
    add('Territory all rolling ' + tag, { anchor, period: 'rolling_12', group: 'all' });
    for (const period of ['mtd', 'ytd', 'rolling_12'])
      add(`Data Health ${period} ${tag}`, { anchor, period, group: 'status', limit: 20 });

    for (const group of ['month', historyGroupArg('product', 'table')]) {
      requests.push({
        label: `History ${group} ${tag}`, rpc: 'ei_sales_history', ceiling: 2000,
        args: { p_months: 12, p_group: group, p_sort: group === 'month' ? 'key' : 'value_desc',
          p_limit: 50, p_offset: 0, ...(anchor ? { p_anchor: anchor } : {}) },
      });
    }
  }
  for (const anchor of ['', historical]) {
    const tag = anchor ? '@30Nov' : '@latest';
    for (const period of ['mtd', 'ytd', 'rolling_12']) {
      const base = { anchor, period };
      const tagPeriod = `${period} ${tag}`;
      add(`Products scope ${tagPeriod}`, { ...base, group: 'all', filters: hierarchy, limit: 1 });
      add(`Products top six ${tagPeriod}`, { ...base, group: 'product', filters: selling, limit: 6 });
      add(`Product register ${tagPeriod}`, { ...base, group: 'product', limit: 50 });
      add(`SKU register sorted page 2 ${tagPeriod}`, {
        ...base, group: 'sku', filters: hierarchy, sort: 'value_asc', limit: 50, offset: 50,
      }, { nonempty: true });
      for (const group of ['product', 'sku']) {
        add(`${group} Growth/Portfolio ${tagPeriod}`, { ...base, group, exportAll: true },
          { complete: true, nonempty: true });
      }
      add(`Searched Products CSV ${tagPeriod}`, {
        ...base, group: 'product', filters: selling, search: inputs.search, sort: 'key', exportAll: true,
      }, { complete: true, nonempty: true });
      add(`Product drill CSV ${tagPeriod}`, { ...base, group: 'sku', filters: drill, exportAll: true },
        { complete: true, nonempty: true });
      add(`Assigned Territory ${tagPeriod}`, { ...base, group: 'region', filters: assigned, dimensions: true }, { nonempty: true });
    }
  }
  let productsAnchor;
  const output = [];
  const countFields = ['source_ledgers', 'mapped_customers', 'purchasing_customers'];
  for (const request of requests) {
    const samples = [], errors = new Set();
    let total = null, rows = null;
    const pin = request.label.endsWith('@latest') && !/^(Summary|Territory|Data Health|History)/.test(request.label);
    for (let i = 0; i < samplesPerShape; i++) {
      const args = { ...request.args };
      // The first Products scope resolves the latest day, then pages and exports use that same day.
      if (pin && productsAnchor) args.p_to = productsAnchor;
      const started = performance.now();
      try {
        const { data, error } = await supabase.rpc(request.rpc, args);
        if (error) {
          errors.add(error.code || 'rpc_error');
          break;
        }
        rows = data?.rows?.length ?? null;
        total = data?.total ?? null;
        if (request.rpc !== 'ei_sales_territory') continue;
        if (pin && data?.anchor) productsAnchor ??= data.anchor;
        if (data?.periods?.length !== 3 ||
            data.periods.some(period => residualFields.some(field =>
              typeof period.residual?.[field] !== 'number' || period.residual[field] !== 0))) {
          errors.add('missing_or_nonzero_residual');
        }
        if (request.complete && (data?.export_scope !== 'ALL_FILTERED' || rows !== total ||
            data.rows.some(row => ['current', 'preceding', 'year_ago'].some(period =>
              row[period] != null && countFields.some(field => !Number.isSafeInteger(row[period][field])))))) {
          errors.add('incomplete_export_or_customer_counts');
        }
        if (request.nonempty && !rows) errors.add('empty_control_scope');
      } catch {
        errors.add('request_failed');
        break;
      } finally {
        samples.push(Math.round(performance.now() - started));
      }
    }
    const max = Math.max(...samples);
    const sorted = [...samples].sort((a, b) => a - b);
    output.push({
      shape: request.label, samples, first_ms: samples[0],
      p50_ms: sorted[Math.ceil(sorted.length * 0.50) - 1],
      p95_ms: sorted[Math.ceil(sorted.length * 0.95) - 1], max_ms: max,
      rows, total, errors: [...errors], ok: errors.size === 0 && max < request.ceiling && max < 8000,
    });
  }
  console.table(output.map(row => ({ ...row, samples: row.samples.join('/'), errors: row.errors.join('/') })));
  console.log('PRODUCTS_ACCEPTANCE ' + JSON.stringify({ verdict: output.every(row => row.ok), results: output }));
})();
