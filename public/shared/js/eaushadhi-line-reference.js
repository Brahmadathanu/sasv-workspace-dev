/**
 * "Set source reference" window: tick ingredients, choose a Ref. yoga; book, chapter and page come with it.
 * The database takes only the yoga record's id, so those three cannot be typed in.
 */
import { addReferenceYoga, fetchLineReferenceData, setLineReference } from "./eaushadhi-review-api.js";
import { searchableSelect } from "./eaushadhi-details-enhance.js";

const DEFAULT_REASON = "Reference checked against the licensed source.";

const esc = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const text = (value) => String(value ?? "").trim();

const icon = (paths) => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const ICONS = {
  cancel: icon('<path d="M6 6l12 12M18 6L6 18"/>'),
  apply: icon('<path d="M20 6L9 17l-5-5"/>'),
  add: icon('<path d="M12 5v14M5 12h14"/>'),
};
const label = (value) => `<span class="ea-btn-text">${esc(value)}</span>`;

/** "page 317, Taila Yōgaṅṅaḷ, Balātailam" for one saved line. */
export function lineReferenceDetail(line) {
  return [line?.page ? `page ${line.page}` : "", line?.chapter, line?.yoga].map(text).filter(Boolean).join(", ");
}

export async function openLineReferenceWindow({ productId, focusLineId = null, trigger = null, canAddRecord = false, beforeApply, onApplied }) {
  if (!productId || document.getElementById("lineRefBackdrop")) return;
  const backdrop = document.createElement("div");
  backdrop.id = "lineRefBackdrop";
  backdrop.className = "sasv-modal-backdrop";
  backdrop.innerHTML = `
    <form id="lineRefDialog" class="sasv-modal sasv-modal--lg" role="dialog" aria-modal="true" aria-labelledby="lineRefTitle" novalidate tabindex="-1">
      <div class="sasv-modal__header">
        <h2 id="lineRefTitle" class="sasv-modal__title">Set source reference</h2>
        <button type="button" class="sasv-modal__close" data-ref-cancel aria-label="Close">&times;</button>
      </div>
      <div class="sasv-modal__body"><p class="muted-note">Loading…</p></div>
      <div class="sasv-modal__footer">
        <button type="button" class="icon-btn with-label" data-ref-cancel aria-label="Close" title="Close">${ICONS.cancel}${label("Close")}</button>
        <button type="submit" id="lineRefApply" class="icon-btn with-label primary" disabled>${ICONS.apply}${label("Apply")}</button>
      </div>
    </form>`;
  document.body.appendChild(backdrop);
  const form = backdrop.querySelector("form");
  const body = form.querySelector(".sasv-modal__body");
  const apply = form.querySelector("#lineRefApply");
  let busy = false;
  const close = () => {
    if (busy) return;
    backdrop.remove();
    if (trigger?.isConnected) trigger.focus();
  };
  form.querySelectorAll("[data-ref-cancel]").forEach((el) => el.addEventListener("click", close));
  form.addEventListener("keydown", (event) => {
    event.stopPropagation();
    if (event.key === "Escape") return close();
    // Enter in a text box must not apply the reference by accident
    if (event.key === "Enter" && event.target.tagName === "INPUT") return event.preventDefault();
    if (event.key !== "Tab") return;
    const items = [...form.querySelectorAll("button, input, select, textarea")].filter((el) => !el.disabled && el.offsetParent);
    const edge = event.shiftKey ? items[0] : items[items.length - 1];
    if (document.activeElement === edge || document.activeElement === form) {
      event.preventDefault();
      (event.shiftKey ? items[items.length - 1] : items[0])?.focus();
    }
  });
  form.focus();

  let data;
  const load = async () => { data = await fetchLineReferenceData(productId); };
  try {
    await load();
  } catch (err) {
    console.error("[eaushadhi] line references unavailable", err);
    body.innerHTML = '<p class="ea-line-error" role="alert">Source references could not be loaded. Close and try again.</p>';
    return;
  }
  if (!form.isConnected) return;

  body.innerHTML = `
    <div class="ea-ref-cols">
      <section class="ea-ref-pick" aria-label="Ingredients">
        <button type="button" id="refPickToggle" class="ea-ref-pick-toggle" aria-expanded="false" aria-controls="refTicks"></button>
        <div class="ea-ref-list">
        <div class="ea-ref-bar"><label><input type="checkbox" id="refAll" aria-label="Select all ingredients" /><span id="refCount"></span></label></div>
        <div id="refTicks"></div>
        </div>
      </section>
      <section class="ea-ref-choose" aria-label="Reference">
        <div class="form-field"><label for="refYoga">Ref. yoga <span class="ea-req" aria-hidden="true">*</span></label><div id="refYogaHost"></div></div>
        ${canAddRecord ? `<button type="button" id="refNewToggle" class="icon-btn with-label" aria-expanded="false" aria-controls="refNew">${ICONS.add}<span>Add yoga record</span></button>
        <div id="refNew" class="ea-ref-new" hidden></div>` : ""}
        <dl class="ea-ref-record" id="refRecord"></dl>
        <div class="form-field"><label for="refReason">Reason <span class="ea-req" aria-hidden="true">*</span></label>
          <input id="refReason" class="sasv-control" type="text" maxlength="500" value="${esc(DEFAULT_REASON)}" /></div>
        <p class="muted-note">Changed lines go back to Pending for review.</p>
        <p id="refDone" class="ea-ref-ok" role="status" hidden></p>
        <p id="refError" class="ea-line-error" role="alert" hidden></p>
      </section>
    </div>`;

  const $ = (id) => form.querySelector(`#${id}`);
  const lines = () => data?.lines || [];
  const books = () => data?.books || [];
  const records = () => books().flatMap((book) => (book.yogas || []).map((y) => ({ ...y, book })));
  const recordById = (id) => records().find((r) => String(r.id) === String(id));
  // pharmacopoeia records have no yoga name of their own ("-"): name them by book and page
  const recordLabel = (r) => `${r.name === "-" ? "" : `${r.name} · `}${r.book.name}, p. ${r.page}`;
  const locked = (line) => line.review_status === "VERIFIED";
  const note = (id, message) => {
    const host = $(id);
    host.textContent = message;
    host.hidden = !message;
  };
  const showError = (message) => note("refError", message);
  const ticked = () => [...$("refTicks").querySelectorAll("input:checked")].map((box) => box.value);

  const footer = () => {
    const n = ticked().length;
    const words = `Apply to ${n} ${n === 1 ? "line" : "lines"}`;
    apply.innerHTML = `${ICONS.apply}${label(words)}<span class="ea-btn-count" aria-hidden="true">${n}</span>`;
    apply.setAttribute("aria-label", words);
    apply.title = words;
    apply.disabled = busy || !n || !recordById($("refYoga")?.value);
    const open = lines().filter((line) => !locked(line)).length;
    $("refAll").checked = open > 0 && n === open;
    $("refAll").indeterminate = n > 0 && n < open;
    $("refPickToggle").textContent = `${n} of ${lines().length} ingredients ticked`;
    $("refCount").textContent = n ? `${n} of ${lines().length} selected` : `${lines().length} ingredients`;
  };
  const renderTicks = (selected) => {
    $("refTicks").innerHTML = lines().map((line) => {
      // one row each: the name, and on the right only what is already saved
      const full = [line.reference_text, lineReferenceDetail(line)].map(text).filter(Boolean).join(", ");
      const short = line.page ? `p. ${line.page}` : text(line.reference_text) ? "Book only" : "Not set";
      return `<label class="ea-ref-tick" title="${esc(full || "Not set")}"><input type="checkbox" value="${esc(line.line_id)}"${selected(line) && !locked(line) ? " checked" : ""}${locked(line) ? " disabled" : ""} />
        <span class="ea-ref-name">${esc(line.name)}</span><span class="ea-ref-now">${locked(line) ? "Verified" : esc(short)}</span></label>`;
    }).join("");
  };
  const renderRecord = () => {
    const record = recordById($("refYoga")?.value);
    const book = record?.book;
    const rows = !record ? [] : [
      ["Book", book.name],
      ["Chapter", record.chapter === "-" ? "" : record.chapter],
      ["Page", record.page],
      ["Publisher", [book.publisher, book.year].filter(Boolean).join(", ")],
      ["Commentator", book.commentator],
      ["Portal name", book.portal_label || "Not mapped yet"],
    ].filter(([, value]) => text(value) && text(value) !== "-");
    $("refRecord").innerHTML = rows.map(([term, value]) => `<div><dt>${term}</dt><dd>${esc(value)}</dd></div>`).join("");
    $("refRecord").hidden = !rows.length;
  };
  const renderYoga = (selected) => {
    const list = records().sort((a, b) => recordLabel(a).localeCompare(recordLabel(b)));
    $("refYogaHost").innerHTML = `<select id="refYoga" class="sasv-control"><option value="">Choose</option>${list.map((r) => `<option value="${esc(r.id)}"${String(r.id) === String(selected) ? " selected" : ""}>${esc(recordLabel(r))}</option>`).join("")}</select>`;
    searchableSelect($("refYoga"));
    $("refYoga").addEventListener("change", () => { showError(""); note("refDone", ""); renderRecord(); footer(); });
    renderRecord();
  };

  // start from the focused line's saved record, else the one record that matches the product's own reference
  const recordFor = (line) => line?.yoga && records().find((r) => String(r.book.id) === String(line.publication_id)
    && r.name === line.yoga && text(r.chapter) === text(line.chapter) && text(r.page) === text(line.page));
  const focus = lines().find((line) => String(line.line_id) === String(focusLineId));
  const product = data?.product_reference;
  const likely = records().filter((r) => String(r.book.id) === String(product?.publication_id) && text(r.page) === text(product?.page));
  const start = recordFor(focus)?.id || (likely.length === 1 ? likely[0].id : "");
  renderTicks((line) => (focus && text(focus.reference_text) ? line === focus : !text(line.reference_text)));
  renderYoga(start);
  footer();

  $("refTicks").addEventListener("change", () => { note("refDone", ""); footer(); });
  $("refAll").addEventListener("change", (event) => {
    $("refTicks").querySelectorAll("input:not(:disabled)").forEach((box) => { box.checked = event.target.checked; });
    footer();
  });
  // On a narrow screen the list is a popover: it closes on a tap elsewhere or Escape, without closing the window
  const pick = (open) => {
    $("refPickToggle").setAttribute("aria-expanded", String(open));
    form.classList.toggle("is-picking", open);
  };
  const picking = () => form.classList.contains("is-picking");
  $("refPickToggle").addEventListener("click", () => pick(!picking()));
  form.addEventListener("click", (event) => { if (picking() && !event.target.closest(".ea-ref-pick")) pick(false); });
  form.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !picking()) return;
    event.stopPropagation();
    pick(false);
    $("refPickToggle").focus();
  });

  // Approver only: a yoga that is not in the list yet becomes a master record first, then is chosen like any other
  const drawNew = () => {
    const bookId = $("refNewBook")?.value || "";
    const chapters = [...(books().find((b) => String(b.id) === bookId)?.chapters || [])].sort();
    $("refNewChapterHost").innerHTML = `<label for="refNewChapter">Chapter</label><select id="refNewChapter" class="sasv-control"${chapters.length ? "" : " disabled"}><option value="">Choose</option>${chapters.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}</select>`;
    searchableSelect($("refNewChapter"));
  };
  $("refNewToggle")?.addEventListener("click", () => {
    const host = $("refNew");
    host.hidden = !host.hidden;
    $("refNewToggle").setAttribute("aria-expanded", String(!host.hidden));
    if (host.hidden || host.children.length) return;
    host.innerHTML = `
      <div class="form-field"><label for="refNewBook">Book <span class="ea-req" aria-hidden="true">*</span></label><select id="refNewBook" class="sasv-control"><option value="">Choose</option>${books().map((b) => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join("")}</select></div>
      <div class="form-field" id="refNewChapterHost"></div>
      <div class="form-field"><label for="refNewName">Yoga name <span class="ea-req" aria-hidden="true">*</span></label><input id="refNewName" class="sasv-control" type="text" maxlength="200" autocomplete="off" /></div>
      <div class="form-field"><label for="refNewPage">Page <span class="ea-req" aria-hidden="true">*</span></label><input id="refNewPage" class="sasv-control" type="text" inputmode="numeric" maxlength="30" autocomplete="off" /></div>
      <button type="button" id="refNewSave" class="icon-btn with-label">${ICONS.apply}<span>Save record</span></button>`;
    searchableSelect($("refNewBook"));
    drawNew();
    $("refNewBook").addEventListener("change", drawNew);
    $("refNewSave").addEventListener("click", async () => {
      const record = { textId: $("refNewBook").value, chapter: $("refNewChapter").value, yoga: text($("refNewName").value), page: text($("refNewPage").value) };
      if (!record.textId || !record.yoga || !record.page) return showError("Choose the book and give the yoga name and page.");
      $("refNewSave").disabled = true;
      showError("");
      try {
        const added = await addReferenceYoga(record);
        await load();
        host.innerHTML = "";
        host.hidden = true;
        $("refNewToggle").setAttribute("aria-expanded", "false");
        renderYoga(typeof added === "object" ? Object.values(added || {})[0] : added);
        footer();
      } catch (err) {
        console.error("[eaushadhi] add yoga record failed", err);
        $("refNewSave").disabled = false;
        showError(text(err?.original?.message).replace(/^[A-Z_]+: /, "") || "Could not add the record.");
      }
    });
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const ids = ticked();
    const record = recordById($("refYoga")?.value);
    const reason = text($("refReason").value);
    if (busy || !ids.length || !record) return;
    if (reason.length < 10) return showError("Give a reason of at least 10 characters.");
    const payload = ids.map((id) => ({
      line_id: Number(id),
      expected_row_version: Number(lines().find((line) => String(line.line_id) === id).row_version),
      yoga_id: Number(record.id),
    }));
    busy = true;
    footer();
    showError("");
    try {
      await beforeApply?.();
      const result = await setLineReference({ productId, reason, lines: payload });
      await onApplied?.(result);
      // stay open for the next group of ingredients, with fresh row versions
      await load();
      busy = false;
      renderTicks(() => false);
      note("refDone", `Applied to ${ids.length} ${ids.length === 1 ? "line" : "lines"}.`);
      footer();
      form.focus();
    } catch (err) {
      console.error("[eaushadhi] set line reference failed", err);
      busy = false;
      footer();
      const raw = text(err?.original?.message);
      showError(raw.startsWith("STALE_ROW_VERSION")
        ? "A line changed since this window opened. Close it and open it again."
        : raw.replace(/^[A-Z_]+: /, "") || "Could not set the source reference.");
    }
  });
}
