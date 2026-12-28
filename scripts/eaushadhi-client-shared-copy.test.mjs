import test from "node:test";
import assert from "node:assert/strict";
import { headingStatus, registerListHtml, classicalGroups, listRows, emptyFilters, detailHtml } from "../public/shared/js/eaushadhi-documents-register.js";
import { createSharedCopyActions, confirmUploadText, applyResultText } from "../public/shared/js/eaushadhi-shared-copy.js";

const row = (id, extra = {}) => ({ product_id: id, product_name: `P${id}`, system: "Ayurveda", group_name: "G", product_class: "CLASSICAL", approved_state: "MISSING", report_state: "NOT_REQUIRED", ...extra });
const shared = (id, extra) => row(id, { shared_heading: "Ayurveda / G", copy_locked: false, has_heading_latest: false, heading_has_copy: false, heading_latest_state: null, ...extra });
const group = (items) => classicalGroups(items)[0];
const html = (items, canWrite = true) => detailHtml(items, { key: "Ayurveda|G", canWrite });

test("without the database change the list offers no upload", () => {
  assert.equal(headingStatus(group([row(1)])).shared, false);
  assert.doesNotMatch(html([row(1)]), /data-docreg-act/);
});

test("a heading with no file offers upload from the first open product", () => {
  const s = headingStatus(group([shared(1, { copy_locked: true }), shared(2)]));
  assert.equal(s.anchor, 2);
  assert.match(html([shared(1), shared(2)]), /data-docreg-act="upload" data-product="1"[^>]*aria-label="Upload copy"/);
  assert.doesNotMatch(html([shared(1)], false), /data-docreg-act/);
});

test("every product locked: nothing can be uploaded", () => {
  assert.doesNotMatch(html([shared(1, { copy_locked: true })]), /data-docreg-act="upload"/);
});

test("unchecked, failed, waiting and earlier copies are told apart", () => {
  assert.match(html([shared(1, { heading_latest_state: "REGISTERED_UNVERIFIED" })]), /Not checked[\s\S]*data-docreg-act="check"/);
  assert.match(html([shared(1, { heading_latest_state: "BYTES_MISMATCH" })]), /Check failed/);
  const items = [shared(1, { heading_has_copy: true, has_heading_latest: true, approved_state: "VERIFIED_BYTES" }), shared(2, { heading_has_copy: true })];
  assert.match(html(items), /Use heading copy \(1\)/);
  assert.match(html(items), /data-docreg-act="view" data-product="1"/);
  const earlier = html([shared(3, { copy_locked: true, heading_has_copy: true, approved_state: "VERIFIED_BYTES" })]);
  assert.match(earlier, /Earlier copy/);
});

test("confirmation names the count and who keeps their own", () => {
  assert.match(confirmUploadText({ heading: "H", products: 47, locked: 0 }), /serve 47 products under H/);
  assert.match(confirmUploadText({ heading: "H", products: 47, locked: 2 }), /serve 45 products[\s\S]*2 products will keep/);
  assert.match(applyResultText({ linked: 1, removed: 0, kept: 3 }), /added to 1 product\. 3 products keep/);
});

const file = { name: "x.pdf", type: "application/pdf", size: 1000 };
function harness({ answer = true, write = true, state = { limits: { max_bytes: 2097152 }, shared_copy: { heading: "H", products: 2, locked: 0 } } } = {}) {
  const seen = { uploads: 0, confirms: [], toasts: [] };
  const actions = createSharedCopyActions({
    api: { readState: async () => state, uploadApprovedCopy: async () => { seen.uploads += 1; return { ok: true, message: "done", verification: { verified: true } }; }, verifyDocument: async () => ({ ok: true, verified: true }) },
    rpc: async () => ({ data: { linked: 2 }, error: null }),
    confirm: async (o) => { seen.confirms.push(o.message); return answer; },
    openFile: async () => {}, canWrite: () => write, toast: (m) => seen.toasts.push(m),
  });
  return { seen, actions };
}

test("nothing is sent without the confirmation, write access or a valid file", async () => {
  let h = harness({ answer: false });
  await h.actions.upload(1, file);
  assert.equal(h.seen.uploads, 0);
  h = harness({ write: false });
  await h.actions.upload(1, file);
  assert.equal(h.seen.uploads + h.seen.confirms.length, 0);
  h = harness();
  await h.actions.upload(1, { ...file, size: 3 * 1048576 });
  assert.equal(h.seen.uploads + h.seen.confirms.length, 0);
  h = harness({ state: { limits: {} } });
  await h.actions.upload(1, file);
  assert.equal(h.seen.uploads, 0);
  h = harness();
  await h.actions.upload(1, file);
  assert.equal(h.seen.uploads, 1);
});

const prop = (id, extra = {}) => ({ product_id: id, product_name: `Q${id}`, system: "Ayurveda", group_name: "H", product_class: "PROPRIETARY", approved_state: "MISSING", report_state: "MISSING", ...extra });

test("a proprietary row only shows standing; its window carries upload, view and check", () => {
  const items = [prop(1), prop(2, { approved_state: "VERIFIED_BYTES", report_state: "REGISTERED_UNVERIFIED" })];
  const list = registerListHtml(items, { view: "proprietary" });
  assert.match(list, /Product Copy/);
  assert.doesNotMatch(list, /data-docreg-act/);
  const one = detailHtml(items, { view: "proprietary", key: "1", canWrite: true });
  assert.match(one, /data-docreg-act="copy-upload" data-product="1"/);
  assert.match(one, /data-docreg-act="report-upload" data-product="1"/);
  const two = detailHtml(items, { view: "proprietary", key: "2", canWrite: true });
  assert.match(two, /data-docreg-act="copy-view" data-product="2"/);
  assert.match(two, /data-docreg-act="report-check" data-product="2"/);
  assert.doesNotMatch(detailHtml(items, { view: "proprietary", key: "1" }), /-upload/);
  assert.equal(detailHtml(items, { view: "proprietary", key: "99" }), null);
});

test("a heading row opens a window that lists its products", () => {
  const items = [shared(1), shared(2)];
  assert.match(registerListHtml(items), /data-docreg-open="Ayurveda\|G"/);
  assert.equal((html(items).match(/data-open-product=/g) || []).length, 2);
});

test("each tab filters on its own fields", () => {
  const items = [prop(1), prop(2, { approved_state: "VERIFIED_BYTES", report_state: "VERIFIED_BYTES" }), shared(3, {})];
  assert.deepEqual(listRows(items, "proprietary", "", { ...emptyFilters(), copy: "incomplete" }).rows.map((r) => r.product_id), [1]);
  assert.equal(listRows(items, "proprietary", "q2", emptyFilters()).rows.length, 1);
  assert.equal(listRows(items, "classical", "", { ...emptyFilters(), copy: "uploaded" }).rows.length, 0);
  assert.equal(listRows(items, "classical", "", { ...emptyFilters(), copy: "missing" }).total, 1);
});

function reportHarness({ answer = true } = {}) {
  const seen = { started: 0, uploaded: [], confirms: [] };
  const state = { product_class: "PROPRIETARY", limits: { max_bytes: 2097152 }, studies: [] };
  const study = { preparation_id: "s1", study_no: 1, preparation_status: "DRAFT", report_state: "MISSING" };
  const actions = createSharedCopyActions({
    api: { readState: async () => state, uploadStabilityReport: async (a) => { seen.uploaded.push(a.preparationId); return { ok: true, message: "done", verification: { verified: true } }; } },
    rpc: async () => ({}), confirm: async (o) => { seen.confirms.push(o); return answer; }, openFile: async () => {}, canWrite: () => true,
    startStudy: async () => { seen.started += 1; return { ...state, studies: [study] }; },
  });
  return { seen, actions };
}

test("a study is started only after the person confirms", async () => {
  let h = reportHarness({ answer: false });
  await h.actions.uploadReport(1, file, "Q1");
  assert.equal(h.seen.started + h.seen.uploaded.length, 0);
  h = reportHarness();
  await h.actions.uploadReport(1, file, "Q1");
  assert.match(h.seen.confirms[0].message, /also starts/);
  assert.equal(h.seen.started, 1);
  assert.deepEqual(h.seen.uploaded, ["s1"]);
});

test("filters and the window follow the licensed classification, not the portal's system", () => {
  const items = [shared(1, { category_name: "C1", subcategory_name: "S1" }), shared(2, { category_name: "C1", subcategory_name: "S1" })];
  assert.equal(listRows(items, "classical", "", { ...emptyFilters(), category: "C1", group: "G" }).rows.length, 1);
  assert.equal(listRows(items, "classical", "", { ...emptyFilters(), subcategory: "other" }).rows.length, 0);
  assert.match(html(items), /ea-docs-strip"><span>C1<\/span><span>S1<\/span><span>With copy 0\/2<\/span>/);
});
