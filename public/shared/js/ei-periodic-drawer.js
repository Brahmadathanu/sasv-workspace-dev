// Executive Intelligence → "Periodic Reporting" drawer. Report selection, period selection and generation live here;
// previews, frozen versions, publication and exports open in a full-screen workspace overlay (periodic-reporting.js), loaded on demand.
// Access reuses the existing EI capability contract (ei_capabilities); the six ei_periodic_* RPCs remain the authority on every request.
import * as C from "./periodic-reporting-contract.js?v=20261217-pr3";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
/** Entry right for the facility: a person who can open EI at all and is not limited to the Debtor KYC workbench. */
export const canOpenPeriodic = (caps, kycOnly) => !!caps?.entry?.view && !(typeof kycOnly === "function" && kycOnly(caps));
export const canIssue = (caps) => caps?.entry?.edit === true && (caps?.specialized?.export?.view === true || caps?.specialized?.export?.edit === true);

export function mountPeriodicDrawer({ trigger, getCaps, kycOnly }) {
  let panel = null, scrim = null, state = { kind: "daily", end: C.defaultEnd("daily") };
  let workspace = null;
  const loadWorkspace = async () => (workspace ||= await import("./periodic-reporting.js?v=20261217-pr3"));
  const close = ({ restore = true } = {}) => { panel?.remove(); scrim?.remove(); panel = scrim = null; if (restore) trigger.focus?.({ preventScroll: true }); };
  const periodOptions = () => C.recentEnds(state.kind).map((e) => `<option value="${esc(e)}"${e === state.end ? " selected" : ""}>${esc(C.periodLabel(state.kind, e))}</option>`).join("") + (C.recentEnds(state.kind).includes(state.end) ? "" : `<option value="${esc(state.end)}" selected>${esc(C.periodLabel(state.kind, state.end))}</option>`);
  const paint = () => {
    if (!panel) return;
    const caps = getCaps(); const issuer = canIssue(caps);
    const gen = issuer ? "" : `<p class="prd-warn">Generating a frozen version needs issuing rights. You can still preview reports you are permitted to read.</p>`;
    panel.innerHTML = `<div class="prd-head"><div><h2 id="prdT">Periodic Reporting</h2><small>Management reports and the Finance WIP statement</small></div><button type="button" class="prd-x" data-prd="close" aria-label="Close Periodic Reporting">✕</button></div>
      <div class="prd-body">
        <fieldset class="prd-kinds"><legend class="prd-lab">Report</legend>${C.KIND_IDS.map((id) => `<button type="button" class="prd-kind" data-prd="kind" data-k="${id}" aria-pressed="${state.kind === id}"><i></i><span><em>${esc(C.KINDS[id].cadence)}</em><b>${esc(C.KINDS[id].title)}</b><small>${id === "wip" ? "Formal Finance presentation · certified close only" : id === "daily" ? "Yesterday's performance, annexures and mobile images" : id === "weekly" ? "Last completed week, Monday to Sunday" : "Last closed month, executive publication"}</small></span></button>`).join("")}</fieldset>
        <div class="prd-field"><p class="prd-lab">Period</p><select id="prdPeriod" aria-label="Period">${periodOptions()}</select></div>
        <div class="prd-field"><p class="prd-lab">Archive date</p><input id="prdArchive" type="date" value="${esc(state.end)}" min="2000-01-01" max="${esc(C.istToday())}" aria-label="Archive date"><p class="prd-note">${state.kind === "wip" || state.kind === "monthly" ? "Snaps to a month end." : state.kind === "weekly" ? "Snaps to a week ending Sunday." : "Yesterday or earlier."}</p></div>
        ${gen}
        <div class="prd-actions"><button type="button" class="prd-btn" data-prd="preview">Open preview</button><button type="button" class="prd-btn prd-btn-primary" data-prd="generate"${issuer ? "" : " disabled"}>Generate frozen version…</button></div>
        <p class="prd-note">Previews are reads. A frozen version is created only when you confirm generation, is visible only to you, and nothing is sent to anyone. Publication records issue inside the application only.</p>
      </div>`;
  };
  const open = () => {
    const caps = getCaps(); if (!canOpenPeriodic(caps, kycOnly) || panel) return;
    scrim = document.createElement("div"); scrim.className = "prd-scrim"; scrim.addEventListener("click", () => close());
    panel = document.createElement("aside"); panel.className = "prd-panel pr-page"; panel.setAttribute("role", "dialog"); panel.setAttribute("aria-modal", "true"); panel.setAttribute("aria-labelledby", "prdT");
    panel.addEventListener("keydown", (ev) => { if (ev.key === "Escape") { ev.stopPropagation(); close(); } });
    panel.addEventListener("click", async (ev) => {
      const el = ev.target.closest("[data-prd]"); if (!el) return;
      const a = el.dataset.prd;
      if (a === "close") close();
      else if (a === "kind") { state = { kind: el.dataset.k, end: C.defaultEnd(el.dataset.k) }; paint(); }
      else if (a === "preview" || a === "generate") {
        const ws = await loadWorkspace(); const opts = { kind: state.kind, end: state.end, generate: a === "generate", returnTo: trigger };
        close({ restore: false }); ws.openPeriodicWorkspace(opts);
      }
    });
    panel.addEventListener("change", (ev) => {
      if (ev.target.id === "prdPeriod") state.end = ev.target.value;
      if (ev.target.id === "prdArchive" && ev.target.value) { state.end = C.snapEnd(state.kind, ev.target.value); paint(); }
    });
    document.body.append(scrim, panel); paint();
    loadWorkspace().catch(() => {}); // warm the workspace modules now (cached by the service worker) so a later preview does not depend on connectivity for code
    panel.querySelector("[data-prd=kind][aria-pressed=true]")?.focus({ preventScroll: true });
  };
  trigger.addEventListener("click", (ev) => { ev.preventDefault(); open(); });
  return { open, close, isOpen: () => !!panel, refresh: paint };
}
