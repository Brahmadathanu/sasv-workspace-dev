// Read-only live compatibility probe for the Sales Performance client contracts (owner-run, with an existing signed-in session).
//   SUPABASE_URL=https://<project>.supabase.co SUPABASE_ANON_KEY=<anon> SASV_ACCESS_TOKEN=<signed-in user's access token> node scripts/mis-g7-reporting/sales-live-probe.mjs [yyyy-mm-dd]
// Calls only the deployed ei_sales_* functions with bounded arguments, prints status, latency, payload size and the server's own
// reconciliation (residuals, coverage). It never writes, never prints the token and never requests customer detail.
const { SUPABASE_URL, SUPABASE_ANON_KEY, SASV_ACCESS_TOKEN } = process.env;
if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SASV_ACCESS_TOKEN) { console.error("Set SUPABASE_URL, SUPABASE_ANON_KEY and SASV_ACCESS_TOKEN (an existing signed-in session)."); process.exit(2); }
const anchor = process.argv[2] || null;
const call = async (name, args) => {
  const t0 = performance.now();
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, { method: "POST", headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SASV_ACCESS_TOKEN}`, "Content-Type": "application/json" }, body: JSON.stringify(args) });
  const text = await res.text();
  let body = null; try { body = JSON.parse(text); } catch { /* not JSON */ }
  return { name, status: res.status, ms: Math.round(performance.now() - t0), bytes: text.length, body };
};
const to = anchor ? { p_to: anchor } : {};
const runs = [
  ["territory all, MTD", "ei_sales_territory", { p_group: "all", p_period: "mtd", ...to }],
  ["territory region, MTD (dimensions)", "ei_sales_territory", { p_group: "region", p_period: "mtd", p_include_dimensions: true, ...to }],
  ["territory status, MTD", "ei_sales_territory", { p_group: "status", p_period: "mtd", ...to }],
  ["territory all, YTD", "ei_sales_territory", { p_group: "all", p_period: "ytd", ...to }],
  ["territory all, rolling 12", "ei_sales_territory", { p_group: "all", p_period: "rolling_12", ...to }],
  ["products page", "ei_sales_mtd_product_page", { p_limit: 5, ...(anchor ? { p_anchor: anchor } : {}) }],
  ["history scope total", "ei_sales_history", { p_group: "month", p_months: 3, p_limit: 1, ...(anchor ? { p_anchor: anchor } : {}) }],
  ["exceptions counts", "ei_sales_exceptions", { p_limit: 1, ...(anchor ? { p_anchor: anchor } : {}) }],
  // Sales Intelligence analytics (the exact bounded requests the client sends; read-only)
  ["rank: product top 10, MTD (server sort)", "ei_sales_territory", { p_group: "product", p_period: "mtd", p_sort: "value_desc", p_limit: 10, ...to }],
  ["rank: product complete set, MTD (export)", "ei_sales_territory", { p_group: "product", p_period: "mtd", p_sort: "value_desc", p_limit: 200, p_export: true, ...to }],
  ["rank: product complete set, YTD (export)", "ei_sales_territory", { p_group: "product", p_period: "ytd", p_sort: "value_desc", p_limit: 200, p_export: true, ...to }],
  ["rank: sku complete set, MTD (export)", "ei_sales_territory", { p_group: "sku", p_period: "mtd", p_sort: "value_desc", p_limit: 200, p_export: true, ...to }],
  ["rank: group leader, MTD", "ei_sales_territory", { p_group: "group", p_period: "mtd", p_sort: "value_desc", p_limit: 1, ...to }],
  ["review: net returns SKU total", "ei_sales_exceptions", { p_limit: 1, p_activity: "NET_RETURNS", ...(anchor ? { p_anchor: anchor } : {}) }],
  ["review: eligible SKUs, no recorded sales", "ei_sales_exceptions", { p_limit: 1, p_eligibility: "CURRENT_ELIGIBLE", p_activity: "NO_RECORDED_SALES_COVERAGE_UNCERTIFIED", ...(anchor ? { p_anchor: anchor } : {}) }],
];
let failed = 0;
for (const [label, name, args] of runs) {
  const r = await call(name, args);
  const cur = Array.isArray(r.body?.periods) ? r.body.periods.find((p) => p.key === "CURRENT") : null;
  const note = cur ? `residual ${JSON.stringify(cur.residual)} · classified ${cur.coverage_pct?.absolute_sales_classified ?? "n/a"}%` : r.status === 200 ? "" : String(r.body?.message || r.body?.code || "").slice(0, 120);
  if (r.status !== 200) failed++;
  const set = r.body && r.body.export_scope ? ` · export_scope ${r.body.export_scope}, rows ${Array.isArray(r.body.rows) ? r.body.rows.length : "n/a"} of ${r.body.total ?? "n/a"}` : "";
  console.log(`${r.status === 200 ? "OK " : "ERR"} ${label.padEnd(36)} ${String(r.ms).padStart(6)} ms ${String(r.bytes).padStart(8)} B  ${note}${set}`);
}
process.exit(failed ? 1 : 0);
