// Run in the owner-authenticated PWA after independently approved activation.
// The first failed sample ends the gate. Successful calls log timing and
// reconciliation evidence only, without logging response rows or credentials.
(async () => {
  const { supabase } = await import('/shared/js/supabaseClient.js');
  const { territoryArgs } = await import('/shared/js/executive-intelligence-model.js');
  const sampleCount = 3;
  const fields = ['sales_value', 'absolute_sales_value', 'actual_packages', 'billed_packages'];
  const counts = ['source_ledgers', 'mapped_customers', 'purchasing_customers'];
  const timings = [];
  let anchor;
  for (const period of ['mtd', 'ytd', 'rolling_12']) {
    const ceiling = period === 'mtd' ? 2000 : 5000;
    for (let sample = 1; sample <= sampleCount; sample++) {
      const args = territoryArgs({ group: 'product', period, anchor, exportAll: true, limit: 200 });
      const start = performance.now();
      let response;
      try {
        response = await supabase.rpc('ei_sales_territory', args);
      } catch {
        response = { error: { code: 'transport_error' } };
      }
      const ms = Math.round(performance.now() - start);
      const { data, error } = response;
      const complete = data?.export_scope === 'ALL_FILTERED' && data.total > 0 && data.rows?.length === data.total;
      const reconciled = data?.periods?.length === 3 &&
        data.periods.every(periodData => fields.every(field => periodData.residual?.[field] === 0));
      const hasAnchor = Boolean(data?.anchor) && (anchor === undefined || data.anchor === anchor);
      const exactCountFields = complete && data.rows.every(row => ['current', 'preceding', 'year_ago'].every(key =>
        row[key] === null || (row[key] && counts.every(field => Number.isSafeInteger(row[key][field])))));
      const ok = !error && ms < ceiling && complete && reconciled && hasAnchor && exactCountFields;
      timings.push({ period, sample, ms, total: data?.total ?? null, complete, reconciled: Boolean(reconciled),
        exactCountFields,
        error: error ? error.code ?? 'rpc_error' : null, ok });
      if (!ok) {
        console.log('PRODUCTS_CORRECTION_GATE ' + JSON.stringify({ ok: false, anchor: anchor ?? null, timings }));
        return;
      }
      anchor = data.anchor;
    }
  }
  console.log('PRODUCTS_CORRECTION_GATE ' + JSON.stringify({ ok: true, anchor, timings }));
})();
