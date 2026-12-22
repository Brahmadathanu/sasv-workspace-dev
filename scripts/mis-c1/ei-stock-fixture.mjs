// Synthetic Materials Inventory and Finished Goods responses for the Executive Intelligence browser harness and the fixture preview.
// SYNTHETIC: invented names and figures, no connection, no production records. Two contract worlds:
//   installed : exactly the shapes of get_mis_inventory_item_page / v_mis_inventory_tab_summary / get_mis_finished_goods_sku_page /
//               v_mis_finished_goods_tab_summary as installed (extended arguments are rejected like the real server would).
//   candidate : the proposed evolution (docs/executive-intelligence-r2/candidates/materials-finished-goods-r8): the same paged RPCs with
//               optional arguments, plus one scope-analytics RPC per lens. Not installed in production; never a runtime fallback.
// The function is stringified into the page, so it must stay self-contained (no imports, no closures over module scope).
//   candidate : now the CORRECTED server candidate (ChatGPT's amendments of 8 Dec): canonical UOM, per-source snapshot dates, nullable
//               stock and forecast observations with strict aggregate completeness, and the whole_business_stock_evidence object.
//   URL/options: scale=large (1,798 materials), dates=same|differ, gaps=forecast|stock|none, evidence=reconciled|difference|incomplete|absent|unclassified.
//   Like PostgREST, a response is cut at 1,000 rows (max-rows) so a one-call export of a large scope would be silently truncated.
export function stockFixture(mode = "editor", opts = {}) {
  const mis = window.__mis;
  mis.handlers ??= {};
  const contract = opts.contract || new URLSearchParams(window.location.search).get("contract") || "installed";
  const candidate = contract === "candidate";
  const qp = new URLSearchParams(window.location.search);
  const optv = (k, d) => opts[k] || qp.get(k) || d;
  const large = optv("scale", "") === "large", datesMode = optv("dates", "differ"), gapsMode = optv("gaps", "forecast"), evMode = optv("evidence", "reconciled");
  const MAX_ROWS = 1000;
  mis.stockContract = contract;
  const ok = (data) => ({ data, error: null });
  const fail = (code, message) => ({ data: null, error: { code, message } });
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const round = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

  // ---- Materials -----------------------------------------------------------------------------------------------------
  const CATS = { RM: "Raw Material", PM: "Packing Material", IND: "Indirect Materials & Utilities" };
  const SUBS = [
    { id: 1, c: "RM", name: "Herbs and roots", groups: [{ id: 11, name: "Dry herbs", sub: [{ id: 111, name: "Roots" }, { id: 112, name: "Leaves" }] }, { id: 12, name: "Powders", sub: [{ id: 121, name: "Fine powder" }] }] },
    { id: 2, c: "RM", name: "Oils and ghee", groups: [{ id: 21, name: "Base oils", sub: [{ id: 211, name: "Sesame" }, { id: 212, name: "Coconut" }] }, { id: 22, name: "Ghee", sub: [{ id: 221, name: "Cow ghee" }] }] },
    { id: 3, c: "RM", name: "Minerals and salts", groups: [{ id: 31, name: "Bhasma bases", sub: [{ id: 311, name: "Metal bases" }] }] },
    { id: 4, c: "PM", name: "Containers", groups: [{ id: 41, name: "Bottles", sub: [{ id: 411, name: "Amber glass" }, { id: 412, name: "PET" }] }, { id: 42, name: "Jars", sub: [{ id: 421, name: "Wide mouth" }] }] },
    { id: 5, c: "PM", name: "Closures and labels", groups: [{ id: 51, name: "Caps", sub: [{ id: 511, name: "Screw cap" }] }, { id: 52, name: "Labels", sub: [{ id: 521, name: "Front label" }, { id: 522, name: "Carton" }] }] },
    { id: 6, c: "IND", name: "Utilities", groups: [{ id: 61, name: "Fuel", sub: [{ id: 611, name: "Firewood" }] }, { id: 62, name: "Consumables", sub: [{ id: 621, name: "Cleaning" }] }] },
  ];
  const NAMES = {
    RM: ["Ashwagandha root", "Triphala powder", "Brahmi leaf", "Guggulu resin", "Shatavari root", "Amalaki dry", "Haritaki dry", "Bibhitaki dry", "Sesame oil", "Coconut oil", "Cow ghee", "Neem leaf", "Tulsi leaf", "Turmeric root", "Giloy stem", "Punarnava root", "Arjuna bark", "Kumkum", "Sariva root", "Vidanga seed", "Musta root", "Yashtimadhu", "Pippali", "Maricha", "Shunthi", "Jatamansi", "Vacha root", "Lodhra bark", "Manjishta", "Ela seed"],
    PM: ["Amber bottle 100 ml", "Amber bottle 200 ml", "PET bottle 450 ml", "Wide jar 250 g", "Screw cap 28 mm", "Front label small", "Front label large", "Carton 100 ml", "Carton 200 ml", "Shrink band", "Dropper 30 ml", "Tablet tub 60"],
    IND: ["Firewood", "Cleaning solution", "Packing tape", "Boiler fuel", "Gloves", "Filter cloth"],
  };
  const items = [];
  let id = 1000;
  const mk = (c, n, sub, grp, sg, extra = {}) => {
    const rate = c === "RM" ? round(40 + rnd() * 900, 2) : c === "PM" ? round(2 + rnd() * 60, 2) : round(5 + rnd() * 400, 2);
    const base = c === "RM" ? rnd() * 900 : c === "PM" ? rnd() * 9000 : rnd() * 300;
    const z = rnd() < 0.18;
    const row = { source_kind: c === "RM" ? "rm" : c === "PM" ? "plm" : "consumable", category_code: c, category_label: CATS[c], inv_stock_item_id: ++id, code: `${c}-${String(id).slice(-3)}`, item_name: n, qty_value: z ? 0 : round(base, 3), avg_rate_value: rate, uom: c === "RM" ? pick(["kg", "kg", "L"]) : c === "PM" ? "nos" : pick(["kg", "nos", "L"]), subcategory_id: sub?.id ?? null, subcategory_label: sub?.name ?? null, group_id: grp?.id ?? null, group_label: grp?.name ?? null, subgroup_id: sg?.id ?? null, subgroup_label: sg?.name ?? null, ...extra };
    items.push(row);
  };
  for (const c of ["RM", "PM", "IND"]) {
    const subs = SUBS.filter((s) => s.c === c);
    const count = large ? (c === "RM" ? 851 : c === "PM" ? 878 : 69) : c === "RM" ? 90 : c === "PM" ? 80 : 24;
    for (let i = 0; i < count; i++) {
      const nm = NAMES[c][i % NAMES[c].length];
      const sub = c === "RM" ? subs[/oil|ghee/i.test(nm) ? 1 : /kumkum|guggulu/i.test(nm) ? 2 : 0] : c === "PM" ? subs[/bottle|jar|dropper|tub/i.test(nm) ? 0 : 1] : subs[0];
      const grp = sub.groups[i % sub.groups.length], sg = grp.sub[i % grp.sub.length];
      mk(c, `${nm}${i >= NAMES[c].length ? ` ${Math.floor(i / NAMES[c].length) + 1}` : ""}`, sub, grp, sg);
    }
  }
  // Deliberate review cases
  items[3].qty_value = -42.5; items[40].qty_value = -3; items[130].qty_value = -118;
  items[7].avg_rate_value = null; items[55].avg_rate_value = 0; items[150].avg_rate_value = null;
  items[9].qty_value = null;
  items[12].category_code = null; items[12].category_label = null; items[12].subcategory_id = null; items[12].subcategory_label = null; items[12].group_id = null; items[12].group_label = null; items[12].subgroup_id = null; items[12].subgroup_label = null;
  items[13].category_code = null; items[13].category_label = null; items[13].subcategory_id = null; items[13].subcategory_label = null; items[13].group_id = null; items[13].group_label = null; items[13].subgroup_id = null; items[13].subgroup_label = null;
  items[2].qty_value = 940; items[2].avg_rate_value = 1180.5; items[2].uom = "kg"; // the largest value
  for (const r of items) {
    const q = r.qty_value, rate = r.avg_rate_value;
    r.stock_value = q === 0 ? 0 : q == null || rate == null || rate <= 0 ? null : round(q * rate, 5);
    r.source_label = { rm: "Raw Material", plm: "Packing Material", consumable: "Consumables", fuel: "Fuel" }[r.source_kind];
  }
  const invFlags = (r) => ({
    negative_quantity: r.qty_value != null && r.qty_value < 0, zero_quantity: r.qty_value === 0, missing_quantity: r.qty_value == null,
    no_usable_rate: r.qty_value != null && r.qty_value !== 0 && (r.avg_rate_value == null || r.avg_rate_value <= 0), unclassified: !r.category_code, duplicate_identity: false, missing_identity: r.inv_stock_item_id == null,
  });
  const invCmpName = (a, b) => String(a.item_name).localeCompare(String(b.item_name)) || a.inv_stock_item_id - b.inv_stock_item_id;
  const num = (v, dir, nullsLast = true) => (a, b) => { const x = a, y = b; if (x == null && y == null) return 0; if (x == null) return nullsLast ? 1 : -1; if (y == null) return nullsLast ? -1 : 1; return dir * (x - y); };
  const invSorters = {
    value_desc: (a, b) => num(0, -1)(a.stock_value, b.stock_value) || invCmpName(a, b),
    value_asc: (a, b) => num(0, 1)(a.stock_value, b.stock_value) || invCmpName(a, b),
    qty_desc: (a, b) => num(0, -1)(a.qty_value, b.qty_value) || invCmpName(a, b), qty_asc: (a, b) => num(0, 1)(a.qty_value, b.qty_value) || invCmpName(a, b),
    rate_desc: (a, b) => num(0, -1)(a.avg_rate_value, b.avg_rate_value) || invCmpName(a, b), name_asc: invCmpName,
  };
  const invFilter = (a) => {
    const q = String(a.p_search || "").trim().toLowerCase();
    return items.filter((r) => {
      const k = a.p_source_kind || "all";
      if (k !== "all" && r.category_code !== k) return false;
      if (q && ![r.code, r.item_name, r.category_label, r.subcategory_label, r.group_label, r.subgroup_label].some((v) => String(v || "").toLowerCase().includes(q))) return false;
      if (candidate) {
        if (a.p_exception && a.p_exception !== "all" && !invFlags(r)[a.p_exception]) return false;
        if (a.p_subcategory_id && r.subcategory_id !== a.p_subcategory_id) return false;
        if (a.p_group_id && r.group_id !== a.p_group_id) return false;
        if (a.p_subgroup_id && r.subgroup_id !== a.p_subgroup_id) return false;
      }
      return true;
    });
  };
  const invOut = (r, total, extra) => {
    const o = { source_kind: r.source_kind, source_label: r.source_label, inv_stock_item_id: r.inv_stock_item_id, code: r.code, item_name: r.item_name, qty_value: r.qty_value, avg_rate_value: r.avg_rate_value, stock_value: r.stock_value, category_label: r.category_label, subcategory_label: r.subcategory_label, group_label: r.group_label, subgroup_label: r.subgroup_label, total_rows: total };
    return candidate ? { ...o, uom: r.uom, category_code: r.category_code, ...extra } : o;
  };
  const sumKnown = (list) => { const v = list.map((r) => r.stock_value).filter((x) => x != null); return v.length ? round(v.reduce((a, b) => a + b, 0), 5) : null; };
  const invCounts = (list) => {
    const f = list.map(invFlags);
    const c = (k) => f.filter((x) => x[k]).length;
    return { rows: list.length, valued_rows: list.filter((r) => r.stock_value != null).length, known_value: sumKnown(list), zero_quantity: c("zero_quantity"), negative_quantity: c("negative_quantity"), missing_quantity: c("missing_quantity"), no_usable_rate: c("no_usable_rate"), unclassified: c("unclassified"), duplicate_identity_rows: 0, missing_identity_rows: 0 };
  };
  mis.handlers.v_mis_inventory_tab_summary = () => {
    const by = (c) => items.filter((r) => r.category_code === c);
    const cc = (c) => { const l = by(c); return { count: l.length, known: sumKnown(l), gaps: l.filter((r) => invFlags(r).no_usable_rate).length }; };
    const rm = cc("RM"), pm = cc("PM"), ind = cc("IND"), un = items.filter((r) => !r.category_code);
    const t = invCounts(items);
    return ok({ report_date: "2026-12-07", total_inventory_item_count: items.length, canonical_rm_known_value: rm.known, canonical_rm_item_count: rm.count, canonical_rm_valuation_gap_count: rm.gaps, canonical_pm_known_value: pm.known, canonical_pm_item_count: pm.count, canonical_pm_valuation_gap_count: pm.gaps, canonical_ind_known_value: ind.known, canonical_ind_item_count: ind.count, canonical_ind_valuation_gap_count: ind.gaps, inventory_known_value: t.known_value, unclassified_known_value: sumKnown(un), unclassified_item_count: un.length, valuation_gap_item_count: t.no_usable_rate + t.missing_quantity, zero_quantity_item_count: t.zero_quantity, duplicate_item_row_count: 0, missing_item_id_count: 0, canonical_inventory_scope_note: "Synthetic fixture: manufacturing inventory RM, PM and IND." });
  };
  mis.handlers.get_mis_inventory_item_page = (a) => {
    if (!candidate && ["p_sort", "p_exception", "p_export", "p_subcategory_id", "p_group_id", "p_subgroup_id"].some((k) => k in a)) return fail("PGRST202", "Could not find the function public.get_mis_inventory_item_page with the requested arguments in the schema cache");
    const list = invFilter(a).sort(candidate ? invSorters[a.p_sort || "value_desc"] || invSorters.value_desc : invSorters.value_desc);
    const total = list.length;
    if (a.p_export) {
      if (total > 5000) return fail("P0001", "LIMIT_EXCEEDED");
      return ok(list.slice(0, MAX_ROWS).map((r) => invOut(r, total, { export_scope: "ALL_FILTERED" }))); // PostgREST max-rows truncation
    }
    const off = a.p_offset || 0, lim = Math.max(1, Math.min(a.p_limit || 25, 100));
    return ok(list.slice(off, off + lim).map((r) => invOut(r, total, candidate ? { export_scope: "CURRENT_PAGE" } : {})));
  };
  mis.handlers.get_mis_inventory_scope_analytics = candidate ? (a) => {
    const list = invFilter({ ...a });
    const cats = ["RM", "PM", "IND"].map((c) => { const l = list.filter((r) => r.category_code === c); return { code: c, label: CATS[c], rows: l.length, known_value: sumKnown(l), no_usable_rate: l.filter((r) => invFlags(r).no_usable_rate).length }; });
    const subs = SUBS.map((s) => { const l = list.filter((r) => r.subcategory_id === s.id); return { id: s.id, category_code: s.c, label: s.name, rows: l.length, known_value: sumKnown(l) }; }).filter((s) => s.rows > 0).sort((x, y) => (y.known_value || 0) - (x.known_value || 0));
    const top = [...list].filter((r) => r.stock_value != null && r.stock_value > 0).sort(invSorters.value_desc).slice(0, 10).map((r) => ({ inv_stock_item_id: r.inv_stock_item_id, code: r.code, item_name: r.item_name, category_label: r.category_label, source_label: r.source_label, stock_value: r.stock_value, uom: r.uom }));
    const sd = datesMode === "same" ? { rm: "2026-12-07", plm: "2026-12-07", consumable: "2026-12-07", fuel: "2026-12-07" } : { rm: "2026-12-07", plm: "2026-12-06", consumable: "2026-12-02", fuel: null };
    return ok({ contract: "inventory_scope_analytics_v1", as_of: datesMode === "same" ? "2026-12-07" : null, source_dates: sd, report_date: "2026-12-08", scope: invCounts(list), by_category: cats, by_subcategory: subs, top,
      dimensions: { subcategories: SUBS.map((s) => ({ id: s.id, category_code: s.c, name: s.name })), groups: SUBS.flatMap((s) => s.groups.map((g) => ({ id: g.id, subcategory_id: s.id, name: g.name }))), subgroups: SUBS.flatMap((s) => s.groups.flatMap((g) => g.sub.map((x) => ({ id: x.id, group_id: g.id, name: x.name })))) } });
  } : () => fail("PGRST202", "Could not find the function public.get_mis_inventory_scope_analytics in the schema cache");

  // ---- Finished goods -----------------------------------------------------------------------------------------------
  const PRODUCTS = [["Kumkumadi Tailam", "Face care", "Oils"], ["Brahmi Ghritam", "Internal", "Ghee"], ["Dasamoolarishtam", "Internal", "Asava"], ["Chyavanaprasam", "Internal", "Lehyam"], ["Nasya Tailam", "External", "Oils"], ["Triphala Tablets", "Internal", "Tablets"], ["Mahanarayana Tailam", "External", "Oils"], ["Ashwagandharishtam", "Internal", "Asava"], ["Gulgulu Tablets", "Internal", "Tablets"], ["Neem Soap", "Personal care", "Soap"], ["Hair Oil Bhringaraj", "Personal care", "Oils"], ["Amalaki Rasayana", "Internal", "Lehyam"], ["Giloy Juice", "Internal", "Juice"], ["Tulsi Drops", "Internal", "Drops"]];
  const PACKS = [[30, "ml"], [100, "ml"], [200, "ml"], [450, "ml"], [60, "nos"], [500, "g"]];
  const skus = [];
  let sid = 500;
  PRODUCTS.forEach(([name, cat, grp], pi) => {
    const nPacks = 2 + (pi % 3);
    for (let k = 0; k < nPacks; k++) {
      const [pack, uom] = PACKS[(pi + k * 2) % PACKS.length];
      const price = round(60 + rnd() * 700, 2);
      const loc = (share) => { const f = Math.round(rnd() * 160 * share); const s = Math.round(rnd() * f * (rnd() < 0.2 ? 0 : rnd() < 0.15 ? 9 : 2.6)); return { s, f }; };
      const ik = loc(1), kkd = loc(0.4), ok = loc(0.7);
      skus.push({ category_name: cat, sub_category_name: grp, product_group_name: name.split(" ")[0], sub_group_name: null, product_id: pi + 1, item: name, sku_id: ++sid, pack_size: pack, uom, price, stock_ik: ik.s, stock_kkd: kkd.s, stock_ok: ok.s, forecast_ik: ik.f, forecast_kkd: kkd.f, forecast_ok: ok.f, shade: rnd() < 0.12 });
    }
  });
  // Deliberate cases
  skus[1].stock_ik = 0; skus[1].stock_kkd = 0; skus[1].stock_ok = 0;
  skus[4].stock_ik = 0; skus[4].stock_kkd = 0; skus[4].stock_ok = 0;
  skus[6].stock_ik = 0; skus[6].stock_kkd = 0; skus[6].stock_ok = 55; skus[6].forecast_ok = 26; skus[6].forecast_ik = 0; skus[6].forecast_kkd = 0; // held only in OK, cover about 2 months
  skus[8].forecast_ik = 0; skus[8].forecast_kkd = 0; skus[8].forecast_ok = 0; skus[8].stock_ik = 40; // stock without any forecast
  skus[11].stock_kkd = -6; // negative location stock
  skus[14].stock_ik = 300; skus[14].forecast_ik = 20; skus[14].stock_kkd = 0; skus[14].forecast_kkd = 0;
  // Corrected candidate: a missing observation is NULL, never zero. Installed world has no NULL cells.
  if (candidate && gapsMode !== "none") {
    skus[5].forecast_ok = null; skus[5].stock_ik = Math.max(skus[5].stock_ik, 12); // stock held, one location without a forecast
    skus[9].forecast_ik = null; skus[9].forecast_kkd = null; skus[9].forecast_ok = null; skus[9].stock_ik = Math.max(skus[9].stock_ik, 20); // no forecast at all
    skus[13].stock_ik = 0; skus[13].stock_kkd = 0; skus[13].stock_ok = 0; skus[13].forecast_ik = 30; // confirmed zero stock WITH demand
    if (gapsMode === "stock") { skus[3].stock_kkd = null; skus[16].stock_ok = null; skus[16].stock_ik = null; }
  }
  // Traded stock (EI final closure #641): the last product is traded (bought-in goods) with held stock and NO forecast, so the register must say so
  // by the products origin flag and never infer it from the cover status. origin=traded | traded-denied (products read refused) | none.
  const originMode = optv("origin", "none");
  const TRADED_PID = PRODUCTS.length;
  if (originMode !== "none") skus.filter((r) => r.product_id === TRADED_PID).forEach((r) => { r.forecast_ik = null; r.forecast_kkd = null; r.forecast_ok = null; r.stock_ik = Math.max(r.stock_ik, 10); r.stock_kkd = Math.max(r.stock_kkd, 0); r.stock_ok = Math.max(r.stock_ok, 0); });
  // Three-valued like the SQL: a NULL cell makes the aggregate NULL; a comparison with NULL is never true.
  const addN = (...v) => (v.some((x) => x == null) ? null : v.reduce((a, b) => a + b, 0));
  const fgBuild = (r) => {
    const so = addN(r.stock_ik, r.stock_kkd, r.stock_ok), fo = addN(r.forecast_ik, r.forecast_kkd, r.forecast_ok);
    const mos = (s, f) => (s != null && f != null && f > 0 ? round(s / f, 3) : null);
    const val = (s) => (s == null ? null : round(s * r.price, 2));
    const o = { category_name: r.category_name, sub_category_name: r.sub_category_name, product_group_name: r.product_group_name, sub_group_name: r.sub_group_name, product_id: r.product_id, item: r.item, sku_id: r.sku_id, pack_size: r.pack_size, uom: r.uom,
      stock_ik: r.stock_ik, stock_kkd: r.stock_kkd, stock_ok: r.stock_ok, stock_overall: so, forecast_ik: r.forecast_ik, forecast_kkd: r.forecast_kkd, forecast_ok: r.forecast_ok, forecast_overall: fo,
      mos_ik: mos(r.stock_ik, r.forecast_ik), mos_kkd: mos(r.stock_kkd, r.forecast_kkd), mos_ok: mos(r.stock_ok, r.forecast_ok), mos_overall: mos(so, fo),
      stock_value_ik: val(r.stock_ik), stock_value_kkd: val(r.stock_kkd), stock_value_ok: val(r.stock_ok), stock_value_overall: addN(val(r.stock_ik), val(r.stock_kkd), val(r.stock_ok)), shade_flag: r.shade,
      classification: [r.category_name, r.sub_category_name, r.product_group_name].filter(Boolean).join(" › ") };
    // Installed status rule (get_mis_finished_goods_sku_page): NORMAL also holds non-zero stock whose cover is unknown (and any NULL comparison).
    const m = o.mos_overall;
    o.mos_status = so === 0 ? "ZERO_STOCK" : m != null && m < 1 ? "BELOW_1_MONTH" : m != null && m >= 1 && m <= 3 ? "ONE_TO_THREE_MONTHS" : m != null && m > 6 ? "ABOVE_6_MONTHS" : "NORMAL";
    // Candidate: mutually exclusive cover_status (SQL CASE order)
    o.cover_status = so != null && so < 0 ? "NEGATIVE_STOCK" : so === 0 ? "ZERO_STOCK" : so == null || fo == null || fo <= 0 || m == null ? "COVER_UNAVAILABLE" : m < 1 ? "BELOW_1_MONTH" : m <= 3 ? "ONE_TO_THREE_MONTHS" : m <= 6 ? "THREE_TO_SIX_MONTHS" : "ABOVE_6_MONTHS";
    return o;
  };
  const fgAll = skus.map(fgBuild);
  const prio = { ZERO_STOCK: 1, BELOW_1_MONTH: 2, NORMAL: 3, ONE_TO_THREE_MONTHS: 4, ABOVE_6_MONTHS: 5 };
  const fgByPrio = (a, b) => (prio[a.mos_status] || 6) - (prio[b.mos_status] || 6) || (b.stock_value_overall ?? -1e18) - (a.stock_value_overall ?? -1e18) || String(a.item).localeCompare(String(b.item)) || a.pack_size - b.pack_size;
  const tie = (a, b) => String(a.item).localeCompare(String(b.item)) || a.pack_size - b.pack_size || a.sku_id - b.sku_id;
  const nl = (v, dir) => (v == null ? Number.NEGATIVE_INFINITY * dir : v); // NULLS LAST for the given direction
  const fgSorters = {
    priority: fgByPrio, value_desc: (a, b) => nl(b.stock_value_overall, -1) - nl(a.stock_value_overall, -1) || tie(a, b), stock_desc: (a, b) => nl(b.stock_overall, -1) - nl(a.stock_overall, -1) || tie(a, b),
    forecast_desc: (a, b) => nl(b.forecast_overall, -1) - nl(a.forecast_overall, -1) || tie(a, b), mos_asc: (a, b) => (a.mos_overall == null) - (b.mos_overall == null) || a.mos_overall - b.mos_overall || tie(a, b),
    mos_desc: (a, b) => (a.mos_overall == null) - (b.mos_overall == null) || b.mos_overall - a.mos_overall || tie(a, b), name_asc: tie,
  };
  const fgFilter = (a) => {
    const q = String(a.p_search || "").trim().toLowerCase();
    const f = a.p_mos_filter || "all";
    return fgAll.filter((r) => {
      if (f !== "all") {
        if (candidate) {
          const map = { zero_stock: "ZERO_STOCK", below_1_month: "BELOW_1_MONTH", one_to_three_months: "ONE_TO_THREE_MONTHS", three_to_six_months: "THREE_TO_SIX_MONTHS", above_6_months: "ABOVE_6_MONTHS", cover_unavailable: "COVER_UNAVAILABLE", negative_stock: "NEGATIVE_STOCK" };
          if (f === "shaded" ? r.shade_flag !== true : map[f] ? r.cover_status !== map[f] : true) return false;
        } else {
          const map = { zero_stock: "ZERO_STOCK", below_1_month: "BELOW_1_MONTH", one_to_three_months: "ONE_TO_THREE_MONTHS", above_6_months: "ABOVE_6_MONTHS", normal: "NORMAL" };
          if (f === "shaded" ? r.shade_flag !== true : map[f] ? r.mos_status !== map[f] : true) return false;
        }
      }
      if (candidate && a.p_location && a.p_location !== "all" && !(r[`stock_${a.p_location}`] > 0)) return false;
      if (q && ![r.item, String(r.sku_id), r.classification].some((v) => String(v || "").toLowerCase().includes(q))) return false;
      return true;
    });
  };
  // The authorised products read (id, is_traded_product) for the displayed product ids; refused in traded-denied.
  mis.handlers.products = (_a, steps) => {
    if (originMode === "traded-denied") return { data: null, error: { code: "42501", message: "permission denied for table products" } };
    if (originMode === "none") return { data: null, error: null };
    const inStep = (steps || []).find((s) => s[0] === "in"), ids = inStep ? inStep[2] : [];
    return { data: ids.map((id) => ({ id, is_traded_product: id === TRADED_PID })), error: null };
  };
  mis.handlers.get_mis_finished_goods_sku_page = (a) => {
    if (!candidate && ["p_sort", "p_location", "p_export"].some((k) => k in a)) return fail("PGRST202", "Could not find the function public.get_mis_finished_goods_sku_page with the requested arguments in the schema cache");
    const list = fgFilter(a).sort(candidate ? fgSorters[a.p_sort || "priority"] || fgByPrio : fgByPrio);
    const total = list.length;
    const strip = (r, extra) => { const { cover_status, ...rest } = r; return candidate ? { ...rest, cover_status, total_rows: total, ...extra } : { ...rest, total_rows: total }; };
    if (a.p_export) return ok(list.slice(0, MAX_ROWS).map((r) => strip(r, { export_scope: "ALL_FILTERED" }))); // PostgREST max-rows truncation
    const off = a.p_offset || 0, lim = Math.max(1, Math.min(a.p_limit || 25, 100));
    return ok(list.slice(off, off + lim).map((r) => strip(r, candidate ? { export_scope: "CURRENT_PAGE" } : {})));
  };
  const sumF = (list, k) => round(list.reduce((s, r) => s + (r[k] || 0), 0), 2);
  mis.handlers.v_mis_finished_goods_tab_summary = () => {
    const l = fgAll;
    // Installed view: the 1-to-3 count only looks at IK and KKD stock (a known inconsistency with the paged status).
    return ok({ report_date: "2026-12-07", sku_count: l.length, stock_units_ik: sumF(l, "stock_ik"), stock_units_kkd: sumF(l, "stock_kkd"), stock_units_ok: sumF(l, "stock_ok"), stock_units_overall: sumF(l, "stock_overall"), stock_value_ik: sumF(l, "stock_value_ik"), stock_value_kkd: sumF(l, "stock_value_kkd"), stock_value_ok: sumF(l, "stock_value_ok"), stock_value_overall: sumF(l, "stock_value_overall"),
      zero_stock_sku_count: l.filter((r) => r.stock_overall === 0).length, below_1_month_cover_count: l.filter((r) => r.stock_overall > 0 && r.mos_overall != null && r.mos_overall < 1).length,
      one_to_three_month_cover_count: l.filter((r) => r.stock_ik + r.stock_kkd > 0 && r.mos_overall != null && r.mos_overall >= 1 && r.mos_overall <= 3).length, above_6_month_cover_count: l.filter((r) => r.stock_overall > 0 && r.mos_overall > 6).length,
      same_ik_ok_mrp_sku_count: l.filter((r) => r.shade_flag).length, finished_goods_scope_note: "Synthetic fixture." });
  };
  // Whole-business stock evidence (the server's independently gated object). Active SASV value is the sum of the active SKUs.
  const evidence = () => {
    const active = round(fgAll.reduce((x, r) => x + (r.stock_value_overall || 0), 0), 2);
    const tradedValue = originMode === "none" ? 0 : round(fgAll.filter((r) => r.product_id === TRADED_PID).reduce((x, r) => x + (r.stock_value_overall || 0), 0), 2);
    const other = 1284560.5, inactive = 96240.25, unclassified = evMode === "unclassified" ? 18400 : 0;
    const cov = { HO_IK: true, KKD: true, HO_OK: gapsMode !== "stock" && evMode !== "incomplete" };
    const raw = round(active + other + inactive + unclassified + (evMode === "difference" ? 5230.75 : 0), 2);
    return { as_of: "2026-12-07", coverage: cov, raw_value: raw, other_unit_value: other, other_unit_rows: 14, unclassified_rows: unclassified ? 3 : 0, unclassified_value: unclassified || null, inactive_value: inactive, inactive_rows: 6, ...(originMode === "none" ? {} : { traded_value: tradedValue, traded_rows: skus.filter((r) => r.product_id === TRADED_PID).length }) };
  };
  mis.handlers.get_mis_finished_goods_scope_analytics = candidate ? (a) => {
    const l = fgFilter({ ...a });
    // Strict completeness (count(col) = count(*)): a total is NULL as soon as one SKU lacks the observation.
    const strict = (k) => (l.every((r) => r[k] != null) && l.length ? sumF(l, k) : null);
    const grp = (u, kk) => ({ overall: strict(`${u}_overall`), ik: strict(`${u}_ik`), kkd: strict(`${u}_kkd`), ok: strict(`${u}_ok`) });
    const keys = ["NEGATIVE_STOCK", "ZERO_STOCK", "BELOW_1_MONTH", "ONE_TO_THREE_MONTHS", "THREE_TO_SIX_MONTHS", "ABOVE_6_MONTHS", "COVER_UNAVAILABLE"];
    const cells = (pre) => l.reduce((x, r) => x + ["ik", "kkd", "ok"].filter((k) => r[`${pre}_${k}`] == null).length, 0);
    const out = { contract: "fg_scope_analytics_v1", as_of: "2026-12-07", report_date: "2026-12-08", source_limitations: "Sparse stock omissions are zero only for accepted, reconciled godowns.",
      scope: { skus: l.length, missing_stock_cells: cells("stock"), missing_forecast_cells: cells("forecast"), skus_with_stock: l.filter((r) => r.stock_overall > 0).length, stock_value: grp("stock_value"), stock_units: grp("stock"), forecast_units: grp("forecast") },
      statuses: keys.map((k) => { const m = l.filter((r) => r.cover_status === k); return { key: k, skus: m.length, stock_value: m.length && m.every((r) => r.stock_value_overall != null) ? round(m.reduce((s, r) => s + r.stock_value_overall, 0), 2) : null }; }) };
    if (originMode !== "none") { const tv = round(fgAll.filter((r) => r.product_id === TRADED_PID).reduce((x, r) => x + (r.stock_value_overall || 0), 0), 2), tot = out.scope.stock_value.overall; out.scope.skus_traded = l.filter((r) => r.product_id === TRADED_PID).length; out.scope.stock_value_by_origin = { manufactured: tot == null ? null : round(tot - tv, 2), traded: tv }; }
    if (evMode !== "absent") out.whole_business_stock_evidence = evidence();
    return ok(out);
  } : () => fail("PGRST202", "Could not find the function public.get_mis_finished_goods_scope_analytics in the schema cache");
  mis.stockData = { items, fg: fgAll };
}
