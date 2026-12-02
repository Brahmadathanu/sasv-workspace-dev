// Authenticated acceptance probe for the Sales month state. Run in the browser console of the signed-in PWA or
// local build (same origin). It uses the page's own Supabase session and the app's own request builders
// (territoryArgs, history arguments) with the app's default anchor (latest ingested day), plus the fixed
// 30 November benchmark anchor. It reads no credentials, sends nothing anywhere and calls read RPCs only.
// Pass = every request inside its ceiling, no error, and for Territory responses a PRESENT, ZERO reconciliation
// residual on every period (missing evidence fails). It prints a table and one ACCEPTANCE_RESULT JSON line.
// Targeted retest of Data Health plus regression smoke checks: set  window.EI_ACCEPT_MODE = 'data-health'  first.
// Final retest (Summary totals, History, Data Health and regression checks, initial requests kept, nothing warmed or
// discarded): set  window.EI_ACCEPT_MODE = 'final'  first. Reload the page first for a genuinely cold session.
(async () => {
  const MODE = globalThis.EI_ACCEPT_MODE || 'full';
  const RUNS = 3, DEADLINE_MS = 8000, FIXED_ANCHOR = '2026-11-30';
  const CEILING = { mtd: 2000, annual: 5000 };
  let supabase, model;
  try {
    ({ supabase } = await import('/shared/js/supabaseClient.js'));
    model = await import('/shared/js/executive-intelligence-model.js');
  } catch (e) { throw new Error('Adjust the import paths to this app: ' + e.message); }
  const T = model.territoryArgs;
  const terr = (label, kind, o) => [label, kind, 'ei_sales_territory', T(o)];
  const slots = [];
  for (const anchor of ['', FIXED_ANCHOR]) {
    const tag = anchor ? ' @30Nov' : ' @latest';
    // Summary view (client slots sumt, lb, lt), default dimensions and period.
    slots.push(terr('Summary totals (sumt)' + tag, 'mtd', { group: 'all', period: 'mtd', anchor, filters: {}, limit: 1 }));
    slots.push(terr('Summary top products (lb)' + tag, 'mtd', { group: 'product', period: 'mtd', anchor, filters: {}, sort: 'value_desc', limit: 7 }));
    slots.push(terr('Summary top regions (lt)' + tag, 'mtd', { group: 'selling_region', period: 'mtd', anchor, filters: {}, sort: 'value_desc', limit: 7 }));
    // Territory view: default territory dimension, every period, and the item dimensions.
    for (const period of ['mtd', 'ytd', 'rolling_12']) {
      const kind = period === 'mtd' ? 'mtd' : 'annual';
      for (const group of ['region', 'state', 'debtor_type', 'product', 'selling_godown', 'all'])
        slots.push(terr(`Territory ${group} ${period}` + tag, kind, { group, period, anchor, filters: {}, sort: 'value_desc', limit: 50 }));
    }
    // Review / Data Health (status group stays on the exact legacy reader).
    slots.push(terr('Data health attribution (attr)' + tag, 'mtd', { group: 'status', period: 'mtd', anchor, filters: {}, limit: 20 }));
    for (const period of ['ytd', 'rolling_12'])
      slots.push(terr(`Data health attribution ${period}` + tag, 'annual', { group: 'status', period, anchor, filters: {}, limit: 20 }));
    // History.
    slots.push(['History monthly (sumh)' + tag, 'mtd', 'ei_sales_history', { p_months: 12, p_group: 'month', p_sort: 'key', p_limit: 50, p_offset: 0, ...(anchor ? { p_anchor: anchor } : {}) }]);
    slots.push(['History by product' + tag, 'mtd', 'ei_sales_history', { p_months: 12, p_group: model.historyGroupArg('product', 'table'), p_sort: 'value_desc', p_limit: 50, p_offset: 0, ...(anchor ? { p_anchor: anchor } : {}) }]);
  }
  slots.push(['Comparison (cmp)', 'mtd', 'ei_sales_comparison', { p_anchor: null, p_region: null, p_godown: null, p_product: null, p_sku: null, p_active_only: false }]);
  const SMOKE = /^(Data health|Summary totals|Territory region mtd|Territory product ytd|History monthly)/;
  const FINAL = /^(Summary|History|Data health|Territory region mtd|Territory product ytd|Territory all rolling_12)/;
  const KEEP = MODE === 'data-health' ? SMOKE : MODE === 'final' ? FINAL : null;
  if (KEEP) for (let i = slots.length - 1; i >= 0; i--) if (!KEEP.test(slots[i][0])) slots.splice(i, 1);
  if (MODE === 'final') slots.sort((a, b) => (/^Summary totals/.test(a[0]) ? 0 : 1) - (/^Summary totals/.test(b[0]) ? 0 : 1));   // first requests of the session
  const absMax = o => Object.values(o ?? {}).reduce((m, v) => Math.max(m, Math.abs(Number(v) || 0)), 0);
  const out = [];
  for (const [label, kind, rpc, args] of slots) {
    if (!args) { out.push({ label, ok: false, errors: ['request builder returned null'] }); continue; }
    const samples = [], errors = [];
    let residual = null, evidence = true, rows = null, total = null;
    for (let i = 0; i < RUNS; i++) {
      const start = performance.now();
      const { data, error } = await supabase.rpc(rpc, args);
      samples.push(Math.round(performance.now() - start));
      if (error) { errors.push(`${error.code ?? ''} ${String(error.message).slice(0, 100)}`); continue; }
      rows = data?.rows?.length ?? rows; total = data?.total ?? total;
      if (rpc === 'ei_sales_territory') {
        const periods = data?.periods ?? [];
        if (!periods.length || periods.some(p => !p.residual || ['sales_value', 'absolute_sales_value', 'actual_packages', 'billed_packages'].some(k => p.residual[k] === undefined))) evidence = false;
        residual = Math.max(residual ?? 0, ...periods.map(p => absMax(p.residual)));
      }
    }
    const max = Math.max(...samples), sorted = [...samples].sort((a, b) => a - b);
    const ceiling = CEILING[kind];
    const ok = !errors.length && max < ceiling && max < DEADLINE_MS && evidence && (residual ?? 0) === 0;
    out.push({ label, kind, rpc, samples, first_ms: samples[0], p50_ms: sorted[Math.floor(sorted.length / 2)], max_ms: max, ceiling_ms: ceiling, rows, total,
      max_abs_residual: residual, reconciliation_evidence: evidence, errors: [...new Set(errors)], ok });
  }
  // Connection/auth/network baseline, measured AFTER the shapes (never used to warm them): a trivial read RPC.
  const base = [];
  for (let i = 0; i < 5; i++) { const t0 = performance.now(); await supabase.rpc('ei_capabilities'); base.push(Math.round(performance.now() - t0)); }
  console.log('BASELINE_TRIVIAL_RPC_MS ' + base.join('/') + ' (rtt hint: ' + (navigator.connection?.rtt ?? 'n/a') + ' ms)');
  console.table(out.map(({ errors, samples, ...r }) => ({ ...r, samples: (samples ?? []).join('/'), errors: (errors ?? []).length })));
  const verdict = out.every(r => r.ok);
  console.log('ACCEPTANCE_RESULT ' + JSON.stringify({ at: new Date().toISOString(), mode: MODE, baseline_trivial_rpc_ms: base, fixed_anchor: FIXED_ANCHOR, verdict, failed: out.filter(r => !r.ok).map(r => r.label), results: out }));
  return verdict;
})();
