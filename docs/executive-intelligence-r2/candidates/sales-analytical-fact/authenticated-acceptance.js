// Authenticated acceptance probe for the Sales analytical fact. Run it in the
// browser console of the signed-in PWA or local build (same origin). It uses the
// page's own Supabase session; it reads no credentials and sends nothing anywhere.
// It calls only read RPCs, three times per shape, and prints one JSON summary to copy back.
(async () => {
  const ANCHOR = '2026-11-30';              // fixed anchor used by the benchmark; set null for the latest date
  const RUNS = 3;
  const CEILING_MS = { mtd: 2000, history: 2000, annual: 5000 }, DEADLINE_MS = 8000;
  let supabase;
  try { ({ supabase } = await import('/shared/js/supabaseClient.js')); }
  catch (e) { throw new Error('Adjust the import path to this app\'s supabaseClient.js: ' + e.message); }
  const t = { p_to: ANCHOR };
  const shapes = [
    ['MTD all', 'mtd', 'ei_sales_territory', { ...t, p_group: 'all' }],
    ['MTD product', 'mtd', 'ei_sales_territory', { ...t, p_group: 'product' }],
    ['MTD selling godown', 'mtd', 'ei_sales_territory', { ...t, p_group: 'selling_godown' }],
    ['YTD product', 'annual', 'ei_sales_territory', { ...t, p_group: 'product', p_period: 'ytd' }],
    ['YTD selling godown', 'annual', 'ei_sales_territory', { ...t, p_group: 'selling_godown', p_period: 'ytd' }],
    ['YTD all', 'annual', 'ei_sales_territory', { ...t, p_group: 'all', p_period: 'ytd' }],
    ['Rolling product', 'annual', 'ei_sales_territory', { ...t, p_group: 'product', p_period: 'rolling_12' }],
    ['Rolling selling godown', 'annual', 'ei_sales_territory', { ...t, p_group: 'selling_godown', p_period: 'rolling_12' }],
    ['Rolling all', 'annual', 'ei_sales_territory', { ...t, p_group: 'all', p_period: 'rolling_12' }],
    ['Monthly history', 'history', 'ei_sales_history', { p_anchor: ANCHOR, p_group: 'month' }],
  ];
  const absMax = o => Object.values(o ?? {}).reduce((m, v) => Math.max(m, Math.abs(Number(v) || 0)), 0);
  const out = [];
  for (const [label, kind, rpc, args] of shapes) {
    const samples = [], errors = [];
    let residual = null, rows = null, total = null;
    for (let i = 0; i < RUNS; i++) {
      const start = performance.now();
      const { data, error } = await supabase.rpc(rpc, args);
      samples.push(Math.round(performance.now() - start));
      if (error) { errors.push(`${error.code ?? ''} ${String(error.message).slice(0, 120)}`); continue; }
      rows = data?.rows?.length ?? rows; total = data?.total ?? total;
      if (data?.periods) residual = Math.max(residual ?? 0, ...data.periods.map(p => absMax(p.residual)));
    }
    const sorted = [...samples].sort((a, b) => a - b), max = sorted.at(-1);
    out.push({ label, samples, p50_ms: sorted[Math.floor(sorted.length / 2)], max_ms: max, ceiling_ms: CEILING_MS[kind],
      within_ceiling: !errors.length && max < CEILING_MS[kind], within_deadline: max < DEADLINE_MS,
      rows, total, max_abs_residual: residual, errors: [...new Set(errors)] });
  }
  console.table(out.map(({ errors, samples, ...r }) => ({ ...r, samples: samples.join('/'), errors: errors.length })));
  const verdict = out.every(r => r.within_ceiling && (r.max_abs_residual ?? 0) === 0);
  console.log('ACCEPTANCE_RESULT ' + JSON.stringify({ at: new Date().toISOString(), anchor: ANCHOR, verdict, results: out }));
  return verdict;
})();
