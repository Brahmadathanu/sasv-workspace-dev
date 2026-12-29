// QC Register portal entry panel: no portal write without a passed trial fill, the save setting and a confirmation.
import { createQcPortalPanel } from "../public/shared/js/eaushadhi-qc-portal-panel.js";

let failed = 0;
const check = (ok, name) => { if (!ok) failed += 1; console.log(`${ok ? "OK" : "FAIL"} ${name}`); };
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

async function make({ saveOn = true, confirmed = true, runs = [], blockers = [], readiness = "READY_PROVISIONAL", desktop = true } = {}) {
  const sent = [];
  const panel = createQcPortalPanel({
    available: () => desktop,
    preflight: async () => ({ ok: true, blockers, runs, readiness: { status: readiness }, fill_fields: { batchNo: "B1,B2" }, context: { derived_facts: [] } }),
    execute: async (_id, _jwt, command) => {
      sent.push(command);
      if (command.action === "nativeSaveStatus") return { buildAuthorized: saveOn };
      if (command.action === "dryRun") return { ok: true, outcome: "DRY_RUN_PASS", report: { run_id: "run-1", fingerprint: "fp-1" } };
      return { ok: true };
    },
    token: async () => "jwt",
    reportFile: async () => ({ name: "report.pdf", bytes: new Uint8Array([1]) }),
    confirm: async () => confirmed,
    canWrite: () => true,
    errorText: (error) => error.message,
    repaint: () => {},
  });
  panel.show(7, "prep-1", 1);
  await settle(); await settle();
  const actions = () => sent.map((c) => c.action).filter((a) => a !== "nativeSaveStatus");
  const go = async (name) => { panel.click(name); for (let i = 0; i < 6; i += 1) await settle(); };
  return { panel, sent, actions, go };
}
const enabled = (html, action) => new RegExp(`<button(?![^>]* disabled)[^>]*data-qcp="${action}"(?![^>]* disabled)[^>]*>`).test(html);

{
  const t = await make();
  await t.go("save"); await t.go("trial");
  check(t.actions().length === 0, "nothing is sent before the portal page is checked");
  await t.go("check");
  check(t.actions().join() === "inspect" && !enabled(t.panel.html(), "trial"), "the trial fill waits for the laboratory tick");
  t.panel.tick("labAck", true);
  await t.go("save");
  check(!t.actions().includes("nativeSaveConfirm"), "Save does nothing before a trial fill passes");
  await t.go("trial");
  check(enabled(t.panel.html(), "save"), "Save is offered after the trial fill passes");
  await t.go("save");
  const save = t.sent.find((c) => c.action === "nativeSaveConfirm");
  check(save?.runId === "run-1" && save.fingerprint === "fp-1" && save.userConfirmed === true && save.filename === "report.pdf", "Save sends the trial run, its fingerprint and the report");
}
{
  const t = await make({ confirmed: false, readiness: "READY" });
  await t.go("check"); await t.go("trial"); await t.go("save");
  check(!t.actions().includes("nativeSaveConfirm"), "cancelling the confirmation sends no save");
}
{
  const t = await make({ saveOn: false, readiness: "READY" });
  await t.go("check"); await t.go("trial"); await t.go("save");
  check(!t.actions().includes("nativeSaveConfirm") && t.panel.html().includes("switched off"), "with saving switched off there is no save");
}
{
  const t = await make({ blockers: ["COMPOSITION_NOT_PORTAL_VERIFIED"] });
  check(t.panel.html().includes("Composition is not yet verified") && !t.panel.html().includes("data-qcp="), "a blocked study shows the reason and no buttons");
}
{
  const t = await make({ runs: [{ run_id: "r9", run_status: "SAVE_AMBIGUOUS" }] });
  await t.go("found");
  check(t.actions().length === 0, "an unknown save cannot be recorded without the tick");
  t.panel.tick("listAck", true);
  await t.go("found");
  check(t.sent.some((c) => c.action === "resolve" && c.resolution === "FOUND_SAVED" && c.runId === "r9"), "after the tick the result is recorded");
}
{
  const t = await make({ desktop: false });
  check(t.panel.html() === "", "the web app shows no portal panel");
}
if (failed) process.exit(1);
console.log("eaushadhi-qc-portal-panel-smoke passed");
