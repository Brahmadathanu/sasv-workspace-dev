/**
 * A classical product's one "AS PER TEXT" row: the worker's real fill, pre-Save check, Save observation,
 * read-back and planner, run against a made-up copy of the portal's Composition page (no network, no portal).
 * The page's type rule copies the portal: choosing Active Ingredients fills and locks fields by itself.
 */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(root, "package.json"));
let chromium;
try { ({ chromium } = require("playwright-core")); }
catch { ({ chromium } = createRequire(join(root, "..", "daily-worklog-app", "package.json"))("playwright-core")); }
const { createCompositionExecutor } = createRequire(import.meta.url)("../electron/eaushadhi-worker/composition-executor.js");
const { buildCompositionLiveAdapters, EXPECTED_ORIGIN, EXPECTED_ROUTE } = createRequire(import.meta.url)("../electron/eaushadhi-worker/composition-live-adapters.js");

const PRODUCT = 14;
const REF = "portal-ref-14";
const HASH = "b".repeat(64);
const RUN = "22222222-2222-4222-8222-222222222222";

// the shape eaushadhi_classical_composition_v1 returns
const row = {
  source_composition_line_id: -PRODUCT,
  review_status: "VERIFIED",
  ingredient_name: "AS PER TEXT",
  scientific_name: "AS PER TEXT",
  ingredient_type: { portal_option_value: "22" },
  ingredient_form: { portal_option_value: "2" },
  part_used: { portal_option_value: "124" },
  quantity_value: "AS PER TEXT",
  measurement: { portal_option_value: "14", label: "NA" },
  reference: { reference_ready: true, source_to_canonical_ready: true, canonical_to_portal_ready: true,
    alias_mapping_status: "VERIFIED", portal_mapping_status: "VERIFIED", portal_value: "28", portal_label: "Sahasrayoga" },
};

const option = (value, label) => `<option value="${value}">${label}</option>`;
const select = (id, values) => `<select id="${id}">${option("-1", "Select")}${values.map((v) => option(v, v)).join("")}</select>`;
const html = `<!doctype html><body>
<input id="productid" value="${REF}"><input id="actiontype" value="add">
${select("ingredientTypeId", ["1", "22"])}${select("referenceId", ["28", "30"])}
<input id="ingredientName"><input id="botanicalName">
${select("ingredientFormId", ["2", "60"])}${select("partuseId", ["113", "124"])}
<input id="quantity">${select("unitId", ["9", "14"])}
<script>
  ingredientTypeId.onchange = function () {
    if (this.value !== "22") return;
    ingredientName.value = botanicalName.value = quantity.value = "AS PER TEXT";
    ingredientName.readOnly = botanicalName.readOnly = true;
    ingredientFormId.value = "2"; ingredientFormId.disabled = true;
    partuseId.value = "124"; unitId.value = "14";
  };
  // the portal strips letters from anything typed into Quantity
  quantity.addEventListener("input", () => { quantity.value = quantity.value.replace(/[^0-9.-]/g, ""); });
  function SaveData() {
    const ids = ["ingredientName", "botanicalName", "ingredientTypeId", "referenceId", "ingredientFormId", "partuseId", "quantity", "unitId"];
    fetch("../admin/SaveCompositionData", { method: "POST", body: JSON.stringify(Object.fromEntries(ids.map((id) => [id, document.getElementById(id).value]))) });
  }
</script></body>`;

const executable = process.env.EAUSHADHI_BROWSER_PATH || [
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
].find(existsSync);
const browser = await chromium.launch({ executablePath: executable, headless: true });
try {
  const page = await browser.newPage();
  let saved = null;
  let saves = 0;
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    const json = (body) => route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
    if (url.origin !== EXPECTED_ORIGIN) return route.abort();
    if (url.pathname.toLowerCase() === EXPECTED_ROUTE) return route.fulfill({ contentType: "text/html", body: html });
    if (url.pathname.endsWith("LoadCompositionData")) return json({ TotalCount: saved ? 1 : 0, Data: saved ? [{ edit: "GetCompositionDataUpdate('R1')" }] : [] });
    if (url.pathname.endsWith("GetCompositionDataUpdate")) {
      return json({ Data: { id: "R1", status: "1", ...saved, unitname: saved.unitId } });
    }
    if (route.request().method() === "POST") { saved = route.request().postDataJSON(); saves += 1; return json({ status: "1" }); }
    return route.abort();
  });
  await page.goto(`${EXPECTED_ORIGIN}${EXPECTED_ROUTE}`);

  const rpcCalls = [];
  const preflight = () => ({ product_id: PRODUCT, workflow_row_version: 13, portal_product_ref: REF, ready: true, content_hash: HASH,
    stage: { stage_status: "PARTIAL", row_version: 14 }, line_gate: { server_gate_ready: true }, active_run: null });
  const callRpc = async (name, args) => {
    rpcCalls.push([name, args]);
    if (name === "rpc_eaushadhi_require_permission") return true;
    if (name === "rpc_eaushadhi_composition_execution_preflight") return preflight();
    if (name === "rpc_eaushadhi_worker_content_get") return { versions: { workflow_row_version: 13 }, content_hash: HASH, composition: [structuredClone(row)] };
    if (name === "rpc_eaushadhi_composition_run_arm") {
      return { run_id: RUN, product_id: PRODUCT, target_source_composition_line_id: args.p_target_source_composition_line_id, run_status: "SAVE_ARMED",
        stage_row_version: 15, workflow_row_version: 13, content_hash: HASH, portal_product_ref: REF, target_projection: structuredClone(row) };
    }
    if (name === "rpc_eaushadhi_composition_run_record_save") return { run_id: RUN, run_status: `SAVE_${args.p_outcome}`, stage_row_version: 16 };
    if (name === "rpc_eaushadhi_composition_run_verify_row") return { run_status: "ROW_VERIFIED", stage_status: "PARTIAL", stage_row_version: 17 };
    throw new Error(`unexpected ${name}`);
  };
  const adapters = buildCompositionLiveAdapters({ productId: PRODUCT, page, callRpc, getWorkerState: () => "READY", liveArmed: true });
  const executor = createCompositionExecutor();
  const deps = { ...adapters, productId: PRODUCT, liveArmed: true };

  const before = await executor.preview(deps);
  assert.equal(before.ok, true, JSON.stringify(before));
  assert.deepEqual(before.missingSourceLineIds, [-PRODUCT]);
  assert.equal(before.entryEligible, true);

  const result = await executor.startLine(deps, { sourceCompositionLineId: -PRODUCT, userConfirmed: true });
  assert.equal(result.code, "ROW_VERIFIED", JSON.stringify(result));
  assert.equal(saves, 1, "one Save only");
  assert.deepEqual(saved, { ingredientName: "AS PER TEXT", botanicalName: "AS PER TEXT", ingredientTypeId: "22", referenceId: "28",
    ingredientFormId: "2", partuseId: "124", quantity: "AS PER TEXT", unitId: "14" });

  const after = await executor.preview(deps);
  assert.deepEqual(after.matchedSourceLineIds, [-PRODUCT]);
  assert.deepEqual(after.missingSourceLineIds, []);
  assert.equal(after.finalStageVerifyEligible, true);

  // the check before Save still refuses a quantity that is not what was approved
  saved = null;
  await page.reload();
  await adapters.fillTarget(row);
  await page.fill("#quantity", "something else");
  assert.equal((await adapters.verifyFilledTarget(row, REF)).code, "POST_FILL_FIELD_MISMATCH");

  console.log("Classical one-row entry: all checks passed");
} finally {
  await browser.close();
}
