/* eslint-env node */

/**
 * The portal's actions box takes free text as its own entry. When a product's actions include "Other",
 * the wording behind it is typed there in place of "Other" itself. Derived from the approved diseases, the same way the screen
 * does it (public/shared/js/eaushadhi-disease-map.js).
 */
const exactKey = (text) => String(text || "").trim().toLowerCase();
const looseKey = (text) => exactKey(String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, ""));

const needsSpecify = (content) =>
  (Array.isArray(content?.actions) ? content.actions : []).some(
    (item) => exactKey(item?.portal_option_value) === "other",
  );

/** Pure: the distinct "Other" wordings for the diseases in the text. */
function otherWordings(diseasesText, records) {
  const usable = (records || []).filter((r) => r?.action_id && r.portal_heading);
  const found = new Set();
  for (const term of String(diseasesText || "").split(/[,;\n]+/).map((t) => t.trim()).filter(Boolean)) {
    const row =
      usable.find((r) => exactKey(r.disease) === exactKey(term)) ||
      usable.find((r) => looseKey(r.disease) === looseKey(term));
    if (row?.portal_specify) found.add(String(row.portal_specify).trim());
  }
  return [...found].sort((a, b) => a.localeCompare(b));
}

/** What goes into the box: the listed choices, with the typed wording in place of "Other". */
function actionsToEnter(values, content) {
  if (!needsSpecify(content)) return { expected: values, typed: [], unusable: false };
  const typed = (content?.action_specify || []).filter(Boolean);
  return {
    expected: [...values.filter((value) => exactKey(value) !== "other"), ...typed],
    typed,
    // the portal joins entries with commas, so a comma would split one wording into two
    unusable: !typed.length || typed.some((text) => text.includes(",")),
  };
}

/** Adds content.action_specify when "Other" is one of the actions; otherwise returns the content as it is. */
async function withActionSpecify(content, callRpc) {
  if (!needsSpecify(content)) return content;
  const records = await callRpc("rpc_eaushadhi_disease_classification", {});
  return { ...content, action_specify: otherWordings(content?.details?.diseases_conditions, records) };
}

module.exports = { actionsToEnter, needsSpecify, otherWordings, withActionSpecify };
