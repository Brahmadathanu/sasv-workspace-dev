// Executive Intelligence: figure formatting, display-only fraction treatment, column alignment, sort and CSV integrity (no browser, no network).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  fractionHtml, cellKind, columnAlign, columnSemantic, prdSortComplete, buildPageCsv,
} from "../../public/shared/js/executive-intelligence-model.js";

const root = new URL("../../", import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, root), "utf8").replace(/\r\n/g, "\n");
const js = read("public/shared/js/executive-mis-dashboard.js");
const html = read("public/shared/executive-mis-dashboard.html");

// The real page formatters (not copies): lifted from the module source so the test follows the code.
const lift = (name) => {
  const m = js.match(new RegExp(`function ${name}\\(value\\) \\{[\\s\\S]*?\\n\\}\\n`));
  assert.ok(m, `${name} found`);
  return m[0];
};
const { formatCurrencyINR, formatNumberIN, formatIntegerIN } = new Function(`${lift("formatCurrencyINR")}${lift("formatNumberIN")}${lift("formatIntegerIN")}return { formatCurrencyINR, formatNumberIN, formatIntegerIN };`)();
const strip = (h) => h.replace(/<[^>]*>/g, "");
const nbsp = (s) => s.replace(/ /g, " ");

test("Indian digit grouping, currency symbol and two-decimal precision", () => {
  assert.equal(nbsp(formatCurrencyINR(124560.5)), "₹1,24,560.50");
  assert.equal(nbsp(formatCurrencyINR(1234567)), "₹12,34,567.00");
  assert.equal(nbsp(formatCurrencyINR(99999.999)), "₹1,00,000.00");
  assert.equal(nbsp(formatCurrencyINR("20000000")), "₹2,00,00,000.00");
  assert.equal(formatNumberIN(1234567.891), "12,34,567.89");
  assert.equal(formatIntegerIN(1234567.891), "12,34,568");
});

test("positive, negative and zero values keep their sign and precision", () => {
  assert.match(nbsp(formatCurrencyINR(-124560.5)), /^-₹1,24,560\.50$/);
  assert.equal(formatCurrencyINR(0), "₹0.00");
  assert.equal(formatNumberIN(0), "0");
  assert.equal(formatNumberIN(-0.5), "-0.5");
  assert.equal(formatNumberIN(180), "180", "integer-only quantities carry no fraction");
});

test("null and unavailable measures stay unavailable (never zero)", () => {
  for (const f of [formatCurrencyINR, formatNumberIN, formatIntegerIN]) { assert.equal(f(null), "-"); assert.equal(f(undefined), "-"); assert.equal(f(""), "-"); }
  assert.equal(formatCurrencyINR("n/a"), "n/a");
});

test("fraction treatment: only the fractional part is wrapped; symbols, signs, units and text are untouched", () => {
  assert.equal(fractionHtml("₹1,24,560.50"), '₹1,24,560<span class="ei-frac">.50</span>');
  assert.equal(fractionHtml("-₹1,24,560.50"), '-₹1,24,560<span class="ei-frac">.50</span>');
  assert.equal(fractionHtml("+17.6%"), '+17<span class="ei-frac">.6</span>%');
  assert.equal(fractionHtml("12,34,567.89 kg"), '12,34,567<span class="ei-frac">.89</span> kg');
  assert.equal(fractionHtml("180"), "180", "integer-only values are not wrapped");
  assert.equal(fractionHtml("No sales recorded"), "No sales recorded");
  for (const t of ["₹1,24,560.50", "-₹5.25", "+17.6%", "12,34,567.89 kg", "180", "Not recorded"]) assert.equal(strip(fractionHtml(t)), t, "text content is identical, so raw values, sorting and copy are unchanged");
});

test("column alignment convention: numeric right, dates centre, text left; unavailable words do not flip a numeric column", () => {
  for (const t of ["₹1,24,560.50", "-₹5.25", "▲ 16.3% YoY", "17.6%", "180", "1,200 pcs"]) assert.equal(cellKind(t), "num", t);
  for (const t of ["25 Nov 2026", "2026-11", "2026-11-25", "Nov 2026"]) assert.equal(cellKind(t), "date", t);
  for (const t of ["Item 1", "Not recorded", "Item 1.5 kg", "Inside Kerala"]) assert.equal(cellKind(t), "text", t);
  assert.equal(cellKind(""), "empty");
  assert.equal(columnAlign(["num", "num", "text", "num", "empty"]), "num");
  assert.equal(columnAlign(["date", "date", "date"]), "date");
  assert.equal(columnAlign(["text", "text", "num"]), "text");
  assert.equal(columnAlign(["empty", "empty"]), "text");
});

test("sorting works on raw values and is independent of presentation", () => {
  const row = (key, label, v, d) => ({ key, label, current: { sales_value: v }, year_ago_delta: d });
  const rows = [row(1, "B", 100, 5), row(2, "A", 250.5, -20), row(3, "C", 99.99, 40)];
  assert.deepEqual(prdSortComplete(rows, "gain_desc", "year_ago").map((r) => r.key), [3, 1, 2]);
  assert.deepEqual(prdSortComplete(rows, "gain_asc", "year_ago").map((r) => r.key), [2, 1, 3]);
  assert.deepEqual(prdSortComplete(rows, "name", "year_ago").map((r) => r.label), ["A", "B", "C"]);
});

test("CSV output carries raw values only: no presentation markup, no currency symbol, no grouping", () => {
  const csv = buildPageCsv([{ label: "Sales value", get: (r) => r.v }, { label: "Absolute sales value", get: (r) => r.a }], [{ v: 124560.5, a: 124560.5 }, { v: null, a: "Not recorded" }], "scope");
  const cells = csv.split(/\r?\n/).slice(2).flatMap((l) => l.split(",")).filter(Boolean);
  assert.deepEqual(cells, ["124560.5", "124560.5", "Not recorded"], csv);
  assert.ok(!/[<₹]|ei-frac/.test(csv), "no markup or currency symbol");
  assert.match(csv, /124560\.5,124560\.5/);
  // the presentation pass is the only place the fraction markup is made; export code never calls it
  const uses = [...js.matchAll(/fractionHtml\(/g)].length;
  assert.equal(uses, 1, "fractionHtml is called only by the DOM presentation pass");
  assert.match(js, /function eiFractionIn[\s\S]*?fractionHtml\(escapeHtml\(n\.nodeValue\)\)/);
});

test("monetary measures in the Sales tables are currency; Absolute sales value is no longer a bare number", () => {
  assert.match(js, /label: "Absolute sales value", num: true, opt: true, text: \(r\) => \{ const c = prdCur\(r\); return c \? signedMoney\(c\.absolute_sales_value/);
  const territory = js.slice(js.indexOf("function terrRegCols()"), js.indexOf("function terrViewRows("));
  assert.match(territory, /label: "Absolute sales value", num: true, opt: true, text: \(r\) => \{ const c = prdCur\(r\); return c \? signedMoney\(c\.absolute_sales_value, "Not recorded"\)/, "Territory register uses currency");
  const territoryDetail = js.slice(js.indexOf("function terrOpenRow("), js.indexOf("function terrMenu("));
  assert.match(territoryDetail, /li\("Absolute sales value", signedMoney\(c\.absolute_sales_value, "Not recorded"\)\)/, "Territory detail uses currency");
  assert.doesNotMatch(js, /qty\(c\?*\.?absolute_sales_value/);
  assert.doesNotMatch(js, /curNum\("absolute_sales_value"/);
  assert.match(js, /money\(r\.asp_billed_package/);
  assert.doesNotMatch(js, /dbar\(inlineBarPct\(r\.sales_value/, "History rows carry no inline bar");
  assert.doesNotMatch(js, /dbar\(inlineBarPct\(c\.sales_value/, "Territory rows carry no inline bar");
});

test("presentation CSS: token-sized fraction, tabular non-wrapping figures, alignment classes, one shared scope pill", () => {
  assert.match(html, /--ei-fs-frac: 0\.8em;/);
  assert.match(html, /\.ei-frac \{ font-size: var\(--ei-fs-frac\); \}/);
  assert.match(html, /td\.col-num \{ white-space: nowrap; \}/);
  assert.match(html, /\.col-num, \.col-num \.ei-frac \{ font-variant-numeric: tabular-nums; \}/);
  assert.match(html, /\.sx-ctls \.sx-ctl \{/);
  assert.doesNotMatch(html, /prd-ctl/, "the scope pill is a shared Sales component, not a Products-only class");
  assert.match(html, /\.sx-opts \.ei-field \{ flex-direction: row;/);
  assert.match(html, /:is\(th, td\)\.col-num \{ text-align: right; \}/);
  assert.match(html, /:is\(th, td\)\.col-ctr \{ text-align: center; \}/);
  // every Sales view that shows an as-of / period scope renders it through the shared control row
  const scope = js.slice(js.indexOf("function renderSalesScope"), js.indexOf("function renderSalesNotice"));
  assert.equal((scope.match(/class="sx-ctls"/g) || []).length + (scope.match(/class="sx-ctls" data-n/g) || []).length >= 1, true);
  assert.match(js, /sx-ctl sx-ctl-asof/); assert.ok((scope.match(/asOfPill\(/g) || []).length >= 4, "every dated view renders the one shared as-of pill");
});

test("column semantics come from the header, never from the data: numeric measures right, descriptors and identifiers left, dates and status centre", () => {
  const num = ["Sales value", "Absolute sales value", "Average value per package", "Billed packages", "Actual packages", "Mapped purchasing customers", "Observed days", "Share of sales", "Growth", "Change", "Last year", "Previous period", "Cumulative share", "Net billed", "Sales rows", "Return rows", "Rows missing a measure", "Quantity", "Average rate", "Stock value", "Stock", "Forecast", "MOS", "Outstanding", "Signed Balance", "Bills", "Findings", "vs preceding", "vs year ago", "Source-reported amount", "ASP per billed package", "Net actual packages", "Customer entries", "Mapped customers", "Preceding value", "Year-ago value", "Purchasing customers"];
  const text = ["SKU", "Pack", "Code", "Item", "Product", "Party", "Group", "Category", "Classification", "Source", "Scope", "Partition", "Coverage", "Eligibility now", "Activity this month", "Check", "Assigned region", "Selling godown"];
  const ctr = ["Status", "State", "Severity", "Month", "Evidence date"];
  for (const h of num) assert.equal(columnSemantic(h), "num", h);
  for (const h of text) assert.equal(columnSemantic(h), "text", h);
  for (const h of ctr) assert.equal(columnSemantic(h), "ctr", h);
  assert.equal(columnSemantic(""), null);
  assert.equal(columnSemantic("Anything unclassified"), null, "falls back to content inference only when the header names nothing");
});
