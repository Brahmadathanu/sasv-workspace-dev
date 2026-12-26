/* Periodic Reporting: browser-console measurement helper (owner-assisted acceptance).
 * PASSIVE: it only observes the page's own requests to the report RPCs. It never signs in, never reads or prints your token, never calls the server itself,
 * never presses Generate, never retries, and never bypasses the report admission control. You press Generate; it records.
 * It does disable the Generate/Try again buttons after a STOP condition (timeout, 5xx, network failure or 30 s reached) so the matrix cannot continue by accident;
 * reload the page to re-enable them only after you have decided to resume.
 * Use: open the preview/production page, sign in as yourself, open Executive Intelligence > Periodic Reporting, open DevTools > Console, paste this whole file, press Enter. Then see PRM.help().
 */
(() => {
  if (window.PRM && window.PRM.__installed) { console.info("PRM already installed; PRM.help()"); return; }
  const RPC = /\/rest\/v1\/rpc\/(ei_periodic_[a-z_0-9]+)/;
  const TARGET_MS = 20000, CEILING_MS = 30000;
  const ist = (d) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", dateStyle: "short", timeStyle: "medium", hour12: false }).format(d);
  // The approved plan: 24 sequential (4 fresh + 4 repeat for each kind) and 8 controlled overlap pairs.
  const SEQ = [];
  for (const [k, c] of [["daily", "D"], ["weekly", "W"], ["monthly", "M"]]) { for (let i = 1; i <= 4; i++) SEQ.push({ id: `${c}-F${i}`, kind: k, mode: "fresh" }); for (let i = 1; i <= 4; i++) SEQ.push({ id: `${c}-R${i}`, kind: k, mode: "repeat" }); }
  const OVL = [["O1", "daily + daily, one account"], ["O2", "monthly + monthly, one account"], ["O3", "monthly then daily, one account"], ["O4", "weekly then monthly, one account"], ["O5", "monthly + monthly, two accounts"], ["O6", "weekly then daily, two accounts"], ["O7", "monthly then November statement"], ["O8", "monthly (issuer) then restricted-reader preview"]];
  const S = { side: [], rows: [], inflight: 0, seq: 0, label: null, stopped: null, markCount: null, ovl: null, ovlSeen: 0 };
  const stop = (why) => {
    if (S.stopped) return;
    S.stopped = why;
    document.querySelectorAll('[data-act="run"],[data-act="regen"]').forEach((b) => { b.disabled = true; b.setAttribute("data-prm-stopped", "1"); });
    console.error(`%cSTOP: ${why}. Generate buttons are disabled. Record this, do not repeat the run, and tell the owner/engineer before any further run. Reload only if you decide to resume.`, "font-weight:bold;color:#b91c1c");
  };
  const origFetch = window.fetch.bind(window);
  window.fetch = async function (input, init) {
    const url = typeof input === "string" ? input : input && input.url;
    const m = url && RPC.exec(url);
    if (!m) return origFetch(input, init);
    let body = {}; try { body = JSON.parse((init && init.body) || (input && input.body) || "{}"); } catch { /* none */ }
    // The requirement quantities are a follow-on read after the report (R3), not a report run: kept apart so the run plan and the overlap pairs are unaffected.
    if (body.p_section === "material_quantities") { const q0 = performance.now(), r = await origFetch(input, init); S.side.push({ rpc: "material_quantities", kind: body.p_kind || "", period: body.p_end || "", status: r.status, ms: Math.round(performance.now() - q0) }); return r; }
    const rpc = m[1], t0 = performance.now(), start = new Date();
    S.inflight++;
    const overlapWith = S.inflight - 1; // requests of this page already running when this one started
    const row = { n: S.rows.length + 1, plan: null, rpc: rpc.replace("ei_periodic_", "").replace("_v1", ""), kind: body.p_kind || "", period: body.p_end || "", stages: body.p_stages ? body.p_stages.join("+") : "", startIST: ist(start), overlapWith, status: "", ms: null, renderMs: null, busy: false, bytes: null, note: "" };
    if (S.ovl) row.plan = `${S.ovl}${++S.ovlSeen > 1 ? "-B" : "-A"}`; else if (S.label) row.plan = S.label; else { const p = SEQ[S.seq]; row.plan = p ? p.id : "extra"; }
    S.rows.push(row);
    try {
      const res = await origFetch(input, init);
      row.ms = Math.round(performance.now() - t0); row.status = res.status;
      const clone = res.clone();
      clone.text().then((t) => {
        row.bytes = t.length;
        if (res.status === 409 && /REPORT_GENERATION_BUSY/.test(t)) { row.busy = true; row.note = "busy (expected for the second of an overlap pair)"; }
        else if (res.status >= 500) { row.note = "server error"; stop(`HTTP ${res.status} on ${rpc}`); }
        else if (res.status === 401 || res.status === 403) row.note = "not permitted";
        if (row.ms >= CEILING_MS) stop(`${rpc} took ${row.ms} ms (30 s ceiling)`);
        else if (row.ms > TARGET_MS && !row.busy) row.note = (row.note ? row.note + "; " : "") + "over the 20 s target";
        if (res.status === 200 && /document/.test(rpc)) waitRender(row, t0);
      });
      return res;
    } catch (e) {
      row.ms = Math.round(performance.now() - t0); row.status = "network"; row.note = String(e && e.message || e).slice(0, 80);
      stop(`network failure or timeout on ${rpc}`); throw e;
    } finally {
      S.inflight--;
      if (!S.ovl && !S.label && row.status !== "") S.seq = Math.min(S.seq + 1, SEQ.length);
    }
  };
  function waitRender(row, t0) {
    const lens = () => document.querySelector(".pr-lens");
    const ready = () => lens() && lens().querySelector(".pr-doc, .pw-doc") && !lens().querySelector(".pr-gen");
    const t1 = performance.now();
    const tick = () => { if (ready()) { row.renderMs = Math.round(performance.now() - t0); return; } if (performance.now() - t1 > 20000) return; setTimeout(tick, 100); };
    tick();
  }
  const cols = ["n", "plan", "rpc", "kind", "period", "stages", "startIST", "overlapWith", "status", "ms", "renderMs", "busy", "note"];
  const API = {
    __installed: true,
    help() {
      console.log([
        "PRM.next()            what to run next in the 24-run sequence (press Generate yourself)",
        "PRM.label('M-F1')     force the label of the next request (use for fresh/repeat bookkeeping)",
        "PRM.overlap('O3')     mark the next TWO requests as overlap pair O3 (A then B); PRM.overlapEnd() when done",
        "PRM.table()           results so far;  PRM.csv() / PRM.copy() the same as CSV text",
        "PRM.verdict()         summary against the 20 s target / 30 s ceiling and the expected overlap behaviour",
        "PRM.mark() / PRM.exportCheck()   call mark() before pressing an export button, exportCheck() after: must report 0 new report requests",
        "PRM.statementFacts()  facts from the displayed Manufacturing Statement (rows per stage, sums, subtotals) to compare with PDF/CSV",
        "PRM.footerNow()       the current IST time in the footer's format, to compare with an export's printed time",
        "PRM.reset()           clear results (does not lift a STOP)",
      ].join("\n"));
    },
    next() { const p = SEQ[S.seq]; console.log(p ? `Next: run ${S.seq + 1} of 24 = ${p.id}: ${p.kind}, ${p.mode === "fresh" ? "freshly loaded page (reload, then Generate)" : "Generate again in the same loaded page"}. Leave two minutes between runs.` : "The 24 sequential runs are recorded. Continue with PRM.overlap('O1')."); return p || null; },
    label(l) { S.label = l; S.ovl = null; console.log(`The next request is labelled ${l}`); },
    overlap(id) { S.ovl = id; S.ovlSeen = 0; console.log(`Overlap ${id}: ${(OVL.find((o) => o[0] === id) || [0, "?"])[1]}. Press Generate for A, then B within about two seconds, then wait for A to finish.`); },
    overlapEnd() { S.ovl = null; S.ovlSeen = 0; S.label = null; },
    mark() { S.markCount = S.rows.length; console.log("Marked. Now press the export button once."); },
    exportCheck() { const n = S.markCount === null ? NaN : S.rows.length - S.markCount; console.log(n === 0 ? "PASS: the export made no report request." : `FAIL: ${n} report request(s) since mark().`); return n === 0; },
    footerNow() { const d = new Date(); const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true }).formatToParts(d).map((x) => [x.type, x.value])); const t = `${p.day} ${p.month} ${p.year}, ${p.hour}:${p.minute} ${String(p.dayPeriod).toUpperCase()} IST`; console.log(t); return t; },
    rows: () => S.rows.map((r) => ({ ...r })),
    side: () => S.side.map((r) => ({ ...r })),
    table() { console.table(S.rows.map((r) => Object.fromEntries(cols.map((c) => [c, r[c]])))); return S.rows.length; },
    csv() { const q = (v) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }; return [cols.join(","), ...S.rows.map((r) => cols.map((c) => q(r[c])).join(","))].join("\n"); },
    copy() { const t = API.csv(); if (typeof copy === "function") { copy(t); console.log("CSV copied to the clipboard"); } else console.log(t); return t; },
    verdict() {
      const doc = S.rows.filter((r) => /document|generate|section/.test(r.rpc) && !r.busy), ok = doc.filter((r) => r.status === 200), slow = ok.filter((r) => r.ms > TARGET_MS), busy = S.rows.filter((r) => r.busy);
      const out = { requests: S.rows.length, successful: ok.length, over20s: slow.length, maxMs: ok.reduce((a, r) => Math.max(a, r.ms), 0), busyRefusals: busy.length, maxBusyMs: busy.reduce((a, r) => Math.max(a, r.ms), 0), stopped: S.stopped || "no", sequentialRecorded: `${Math.min(ok.filter((r) => /^[DWM]-[FR]\d$/.test(r.plan || "")).length, 24)} of 24`, overlapPairsRecorded: new Set(S.rows.filter((r) => /^O\d-B$/.test(r.plan || "") && r.busy).map((r) => r.plan)).size + " of 8 with a busy second request" };
      console.table(out); return out;
    },
    statementFacts() {
      const t = document.querySelector(".pr-lens table[data-statement]"); if (!t) { console.warn("No statement is displayed."); return null; }
      const num = (s) => { const v = parseFloat(String(s).replace(/[^0-9.\-]/g, "")); return Number.isFinite(v) ? v : null; };
      const detail = [], subs = [];
      t.querySelectorAll("tbody tr").forEach((tr) => { const c = [...tr.children].map((x) => x.textContent.trim()); if (/^\d+$/.test(c[0])) detail.push(c); else if (c.some(Boolean)) subs.push(c.filter(Boolean)); });
      const byStage = {}; detail.forEach((c) => { const k = c[1], o = (byStage[k] = byStage[k] || { rows: 0, valued: 0, blankValue: 0, sumValue: 0 }); o.rows++; const v = num(c[8]); if (v === null || c[8] === "") o.blankValue++; else { o.valued++; o.sumValue = Math.round((o.sumValue + v) * 100) / 100; } });
      const serials = detail.map((c) => +c[0]), continuous = serials.every((n, i) => n === i + 1);
      const out = { headers: [...t.querySelectorAll("thead th")].map((h) => h.textContent.trim()).join(" | "), detailRows: detail.length, serialsContinuous: continuous, byStage, subtotalRows: subs, statuses: detail.reduce((a, c) => ((a[c[4]] = (a[c[4]] || 0) + 1), a), {}), blankQtyUomRateValueOnUnavailable: detail.filter((c) => c[4] === "Cost unavailable" && !c[8] && !c[7]).length };
      console.log(JSON.stringify(out, null, 1)); return out;
    },
    reset() { S.rows = []; S.seq = 0; S.label = null; S.ovl = null; S.ovlSeen = 0; console.log("Results cleared."); },
  };
  window.PRM = API;
  console.info("PRM installed (passive observer). PRM.help() lists the commands. It never calls the server itself.");
})();
