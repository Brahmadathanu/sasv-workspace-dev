import { CLASS_DIMENSIONS, classificationOptions, fixedState } from "./ei-debtor-contract.js?kyc=4";

// Classification-field helpers still used by the Executive Intelligence Finance drawer. The debtor register, profile editor, masters,
// commercial terms, aliases and audit history live in the shared Debtor KYC workbench (debtor-kyc-workbench.js) and nowhere else.

/*
 * Update a container's fields in place. Rebuilding the <select> the user just changed (and calling focus() on its replacement) makes
 * WebKit and mobile Chromium reopen the picker straight after a choice. Selects and inputs are therefore diffed rather than recreated:
 * they keep their node and focus, and only options, value and disabled state change. Buttons and anything structurally different are
 * replaced so no stale handler survives.
 */
const REPLACED = new Set(["BUTTON", "A", "DETAILS", "SUMMARY", "TABLE", "FORM"]);
function syncAttributes(from, to) {
  for (const { name } of [...from.attributes]) if (!to.hasAttribute(name)) from.removeAttribute(name);
  for (const { name, value } of [...to.attributes]) if (from.getAttribute(name) !== value && !(name === "value" && from.tagName !== "OPTION")) from.setAttribute(name, value);
}
function morph(current, next) {
  if (current.nodeType !== next.nodeType || current.nodeName !== next.nodeName || REPLACED.has(next.nodeName)) { current.replaceWith(next); return; }
  if (current.nodeType === Node.TEXT_NODE) { if (current.data !== next.data) current.data = next.data; return; }
  syncAttributes(current, next);
  if (current.tagName === "SELECT") {
    const value = next.value;
    current.replaceChildren(...next.children);
    current.value = value;
    return;
  }
  if (current.tagName === "INPUT" || current.tagName === "TEXTAREA") return;
  morphChildren(current, next);
}
function morphChildren(current, next) {
  const from = [...current.childNodes];
  const to = [...next.childNodes];
  to.forEach((node, index) => { if (from[index]) morph(from[index], node); else current.append(node); });
  from.slice(to.length).forEach((node) => node.remove());
}
export function swapFields(container, html) {
  const template = document.createElement("template");
  template.innerHTML = html;
  morphChildren(container, template.content);
}

export function classificationFields(esc, lookups, values, { disabled = false, keepInactive = false, lockState = false } = {}) {
  const kerala = lockState ? fixedState(lookups, values) : null;
  return CLASS_DIMENSIONS.map(([key, label, list, name]) => {
    const choices = classificationOptions(lookups, key, values);
    const locked = key === "state_id" && !!kerala;
    const current = values[key];
    const missing = keepInactive && current && !choices.some((row) => String(row.id) === String(current));
    const old = missing && lookups?.[list]?.find((row) => String(row.id) === String(current));
    return `<label class="ei-field">${label}<select name="${key}" aria-label="${esc(label)}" ${disabled || locked || (!choices.length && !missing) ? "disabled" : ""} ${locked ? 'title="Kerala is fixed for IK"' : ""}>
      <option value="">${keepInactive ? "Not set" : "Any"}</option>
      ${missing ? `<option value="${esc(current)}" selected>${esc(old?.[name] || current)} (unavailable)</option>` : ""}
      ${choices.map((row) => `<option value="${esc(row.id)}" ${String(row.id) === String(current) ? "selected" : ""}>${esc(row[name])}</option>`).join("")}
      </select></label>`;
  }).join("");
}
