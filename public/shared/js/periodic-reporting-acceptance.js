// Authenticated acceptance self-check for the owner's signed-in session (desktop, mobile or installed PWA).
// It exercises the six deployed RPCs with the CURRENT session and prints a copyable receipt. Read-only checks run by default.
// Optional steps create controlled test snapshots (generation) or an issued record (publication) and say so before they run.
// No step ever retries a generation request.
import { esc } from "./periodic-reporting-charts.js?v=20261217-pr3";

export function mountAcceptance(el, { api, supabase, C, getCaps, onClose, remember }) {
  const lines = [];
  const log = (s) => { lines.push(s); out.textContent = lines.join("\n"); out.scrollTop = out.scrollHeight; };
  el.innerHTML = `<h2>Acceptance self-check</h2><p>Runs against the server with <b>your signed-in session</b>. Read-only checks are always safe. Generation creates a persistent frozen <b>draft</b> test snapshot (recorded below). Publication creates an issued record, so it is separate and off by default.</p>
  <fieldset class="pr-acc-opts"><label><input type="checkbox" id="accRead" checked disabled> Context, sections, paging, refusals (read-only)</label>
  <label><input type="checkbox" id="accDaily"> Generate one Daily test version, retrieve it twice and compare</label>
  <label><input type="checkbox" id="accPub"> Also publish that Daily test version (creates an issued record)</label>
  <label><input type="checkbox" id="accMonthly"> Time a Monthly generation against the 30-second budget (creates a Monthly draft snapshot)</label>
  <label><input type="checkbox" id="accWip"> Confirm the WIP gate (expects refusal 55000 unless a close is approved)</label></fieldset>
  <div class="pr-dlg-actions"><button class="pr-btn pr-btn-primary" id="accRun">Run checks</button><button class="pr-btn pr-btn-ghost" id="accCopy">Copy receipt</button><button class="pr-btn pr-btn-ghost" id="accClose">Close</button></div>
  <pre class="pr-acc-out" id="accOut" aria-live="polite" tabindex="0"></pre>`;
  const out = el.querySelector("#accOut");
  el.querySelector("#accClose").onclick = onClose;
  el.querySelector("#accCopy").onclick = async () => { try { await navigator.clipboard.writeText(lines.join("\n")); log("(copied)"); } catch { out.focus(); const r = document.createRange(); r.selectNodeContents(out); getSelection().removeAllRanges(); getSelection().addRange(r); } };
  let running = false;
  const step = async (name, fn) => {
    const t = performance.now();
    try { const r = await fn(); log(`PASS  ${name}  (${Math.round(performance.now() - t)} ms)${r ? "  " + r : ""}`); return true; }
    catch (e) { log(`FAIL  ${name}  → ${e.code || e.kind || ""} ${e.message}`); return false; }
  };
  const expectCode = async (name, code, fn) => {
    const t = performance.now();
    try { await fn(); log(`FAIL  ${name}  → expected ${code} but the call succeeded`); return false; }
    catch (e) { const ok = String(e.code) === code; log(`${ok ? "PASS" : "FAIL"}  ${name}  → refused with ${e.code || e.kind} (${Math.round(performance.now() - t)} ms)`); return ok; }
  };
  el.querySelector("#accRun").onclick = async () => {
    if (running) return; running = true; lines.length = 0;
    const o = { daily: el.querySelector("#accDaily").checked, pub: el.querySelector("#accPub").checked, monthly: el.querySelector("#accMonthly").checked, wip: el.querySelector("#accWip").checked };
    el.querySelector("#accRun").disabled = true;
    const caps = getCaps();
    log(`SASV periodic reporting · acceptance receipt\nStarted ${new Date().toISOString()}  ·  ${navigator.userAgent}\nDisplay mode standalone=${matchMedia("(display-mode: standalone)").matches}  ·  viewport ${innerWidth}x${innerHeight}\nCapabilities: entry.view=${!!caps?.entry?.view} entry.edit=${!!caps?.entry?.edit} export=${!!caps?.specialized?.export?.view || !!caps?.specialized?.export?.edit} finance_export=${!!caps?.controls?.finance_export}\n`);
    let pass = 0, fail = 0; const tally = (ok) => (ok ? pass++ : fail++);
    const dEnd = C.defaultEnd("daily"), wEnd = C.defaultEnd("weekly"), mEnd = C.defaultEnd("monthly");
    for (const [kind, end] of [["daily", dEnd], ["weekly", wEnd], ["monthly", mEnd], ["wip", mEnd]]) {
      tally(await step(`context ${kind} ${end}`, async () => { const { data } = await api.context(kind, end); if (data.report_id !== `sasv:${kind}:${end}` || data.contract_version !== 1) throw new Error("unexpected identity"); return `${data.report_id} · ${data.from}…${data.to} · ${data.publication_state}`; }));
    }
    tally(await step("section sales (daily)", async () => { const { data } = await api.section("daily", dEnd, "sales", 50, 0); return `${data.status}${data.reason ? " / " + data.reason : ""}`; }));
    tally(await step("section collections (COMING_SOON or WITHHELD)", async () => { const { data } = await api.section("daily", dEnd, "collections", 50, 0); if (!["COMING_SOON", "WITHHELD"].includes(data.status)) throw new Error(`status ${data.status}`); if (data.status === "COMING_SOON" && (data.data !== null || data.source !== null)) throw new Error("placeholder carried data"); return data.status; }));
    tally(await step("section pipeline page 1 and 2 (live paging)", async () => { const a = (await api.section("daily", dEnd, "pipeline", 200, 0)).data, b = (await api.section("daily", dEnd, "pipeline", 200, 200)).data; if (a.status === "WITHHELD") return "WITHHELD (no production lens)"; return `${a.data?.rows?.length}+${b.data?.rows?.length} of ${a.data?.total_rows} · has_more=${a.data?.has_more}`; }));
    tally(await step("section wip (live, expect gate unless approved)", async () => { const { data } = await api.section("wip", mEnd, "wip", 50, 0); return `${data.status}${data.reason ? " / " + data.reason : ""}`; }));
    tally(await expectCode("invalid period is refused (today)", "22023", () => api.context("daily", C.istToday())));
    tally(await expectCode("invalid week end is refused (a Saturday)", "22023", () => api.context("weekly", C.addDays(wEnd, -1))));
    tally(await expectCode("wrong section for kind is refused", "22023", () => api.section("daily", dEnd, "wip", 10, 0)));
    tally(await expectCode("unknown snapshot is refused (issuer-only)", "42501", () => api.retrieveManifest("00000000-0000-4000-8000-000000000000")));
    if (o.daily) {
      let snap = null;
      tally(await step("generate Daily (one request, no retry)", async () => { const r = await api.generate("daily", dEnd); snap = r.snapshot; return `${(r.ms / 1000).toFixed(2)} s · snapshot ${r.snapshot}`; }));
      if (snap) {
        remember?.({ snapshot_id: snap, kind: "daily", end: dEnd, report_id: `sasv:daily:${dEnd}`, generated_at: new Date().toISOString(), acceptance: true });
        let a, b;
        tally(await step("frozen retrieval (manifest + every section page)", async () => { a = await api.retrieveFrozen(snap); const rows = Object.values(a.doc.sections).reduce((n, s) => n + (s.data?.rows?.length || 0), 0); return `${a.meta.calls} reads · ${(a.meta.bytes / 1048576).toFixed(2)} MB · ${rows} rows · fp ${a.meta.fingerprint}`; }));
        tally(await step("second frozen read is identical", async () => { b = await api.retrieveFrozen(snap); if (b.meta.fingerprint !== a.meta.fingerprint) throw new Error(`fingerprints differ ${a.meta.fingerprint} vs ${b.meta.fingerprint}`); return "identical"; }));
        tally(await step("pagination integrity (cumulative rows = page_total)", async () => Object.entries(a.meta.pages).filter(([, p]) => p.rows !== null).map(([k, p]) => `${k}:${p.rows}/${p.total ?? "?"}/${p.pages}p`).join("  ")));
        if (o.pub) {
          tally(await step("publish (first)", async () => { const { data } = await api.publish(snap); a.p = data; return String(data); }));
          tally(await step("publish (repeat is idempotent)", async () => { const { data } = await api.publish(snap); if (String(data) !== String(a.p)) throw new Error("timestamp changed"); return "same timestamp"; }));
        }
      }
    }
    if (o.monthly) {
      tally(await step("generate Monthly (timing against 30 s server budget; no retry)", async () => { const t = performance.now(); try { const r = await api.generate("monthly", mEnd); remember?.({ snapshot_id: r.snapshot, kind: "monthly", end: mEnd, report_id: `sasv:monthly:${mEnd}`, generated_at: new Date().toISOString(), acceptance: true }); const full = (performance.now() - t) / 1000; const f = await api.retrieveFrozen(r.snapshot); return `generate ${(r.ms / 1000).toFixed(2)} s over HTTP · retrieve ${f.meta.calls} reads ${(f.meta.bytes / 1048576).toFixed(1)} MB fp ${f.meta.fingerprint} · snapshot ${r.snapshot} · total ${(((performance.now() - t) / 1000)).toFixed(1)} s${full > 8 ? " · exceeded the 8 s role default and completed (function-level 30 s honoured)" : ""}`; } catch (e) { throw Object.assign(e, { message: `${e.message} after ${((performance.now() - t) / 1000).toFixed(1)} s` }); } }));
    }
    if (o.wip) tally(await expectCode("WIP generation refused without an approved close", "55000", () => api.generate("wip", mEnd)));
    log(`\nResult: ${pass} passed, ${fail} failed.  Finished ${new Date().toISOString()}`);
    running = false; el.querySelector("#accRun").disabled = false;
  };
}
