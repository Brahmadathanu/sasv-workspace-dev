// Product Recipes: rules and text that need no page.

export const STATUS = Object.freeze({
  NO_RECIPE: { label: "No recipe", tone: "neutral" },
  TO_CHECK: { label: "To check", tone: "warning" },
  IN_REVIEW: { label: "In review", tone: "info" },
  APPROVED: { label: "Approved", tone: "success" },
});
export const BASIS_UNITS = Object.freeze(["mL", "g", "Capsule", "Tablet", "Pill"]);
export const WORDINGS = Object.freeze(["is processed out of", "contains"]);
export const QS = "q.s.";

/** Lower case, without accents, so "sunthi" finds "Śuṇṭhī". Malayalam and Tamil vowel signs are kept. */
export const fold = (text) => String(text ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC").trim().toLowerCase();

const matches = (haystack, query) => fold(query).split(/\s+/).every((word) => haystack.includes(word));

export function filterProducts(rows, f) {
  return rows.filter((r) =>
    (!f.category || r.category === f.category) &&
    (!f.subCategory || r.sub_category === f.subCategory) &&
    (!f.group || r.product_group === f.group) &&
    (!f.subGroup || r.sub_group === f.subGroup) &&
    (!f.status || r.status === f.status) &&
    (!f.productStatus || r.product_status === f.productStatus) &&
    (!f.query || matches(fold(`${r.product_name} ${r.malayalam_name || ""}`), f.query)));
}

/** The name people know an ingredient by, in English letters; the list's own main name is usually the scientific one. */
export const titleOf = (i) => i?.sanskrit_name || i?.malayalam_roman || i?.name || i?.malayalam_name || "";

/** The names shown for one part of an ingredient: the part's own (mace, neem oil), else the ingredient's. */
export function namesFor(i, partId) {
  const own = (type, script) => partId && (i?.names || []).find((n) => n.main && n.part_id === partId && n.type === type)?.[script];
  const malayalam = own("MALAYALAM", "native") || i?.malayalam_name || "";
  return { title: own("SANSKRIT", "roman") || i?.title || titleOf(i) || malayalam, malayalam_name: malayalam };
}

/** The name beside the scientific one in the disclosed list. */
export const localName = (line) => (line.title && line.title !== line.scientific_name ? line.title : line.malayalam_name || line.title || line.name || "");

/** The scientific or chemical name, or the English name of an ingredient that has none; empty when that is already its title. */
export const formalName = (i) => i?.scientific_name || (i?.name !== i?.title && i?.name) || "";

/** Adds that name to every line of a recipe or an earlier copy of it. */
export const withTitles = (recipe, byId) => {
  for (const line of recipe.lines) {
    const known = byId.get(line.ingredient_id);
    if (known) Object.assign(line, namesFor(known, line.part_id)); else line.title = titleOf(line);
  }
  return recipe;
};

const BASIS_WORDS = [["Capsule", /capsule/i], ["Tablet", /tablet/i], ["Pill", /pill|gulika|gutika|vatakam|mathirai/i], ["g", /podi|cho?ornam|chooranam|churnam|lehyam|rasayanam|powder/i]];

/** What "each" starts as for a product that has no recipe yet. The name decides first: a group can cover several forms. */
export function defaultBasis(product) {
  const unitIn = (text) => BASIS_WORDS.find(([, words]) => words.test(text || ""))?.[0];
  const unit = unitIn(product.product_name) || unitIn(product.sub_group) || unitIn(product.product_group) || "mL";
  return { basis_quantity: unit === "g" || unit === "mL" ? 10 : 1, basis_unit: unit };
}

/** Gives each ingredient one folded text holding every name it is known by. */
export const indexIngredients = (rows) => rows.map((i) => ({
  ...i,
  title: titleOf({ ...i, malayalam_roman: (i.names || []).find((n) => n.type === "MALAYALAM" && n.main && !n.part_id)?.roman }),
  // A plant whose parts have different names has no single Malayalam name: show every recorded one.
  malayalam_name: i.malayalam_name || (i.names || []).filter((n) => n.type === "MALAYALAM" && n.native).map((n) => n.native).join(", "),
  search: fold([i.name, i.scientific_name, i.chemical_name, i.common_name, i.trade_name, i.sanskrit_name, i.malayalam_name, i.tamil_name, ...(i.names || []).flatMap((n) => [n.roman, n.native])].filter(Boolean).join(" | ")),
}));

/** Names that begin with what was typed come first. */
export function searchIngredients(indexed, query) {
  const q = fold(query);
  if (!q) return indexed;
  const starts = (i) => i.search.split(" | ").some((name) => name.startsWith(q));
  const found = indexed.filter((i) => matches(i.search, q));
  return [...found.filter(starts), ...found.filter((i) => !starts(i))];
}

/** The typed quantity as a plain decimal text; "" when empty, null when it is not a usable number. */
export function readQuantity(text) {
  const value = String(text ?? "").trim();
  if (!value) return "";
  return /^(\d+\.?\d*|\.\d+)$/.test(value) && Number(value) > 0 ? value : null;
}

export const isProprietary = (product) => product?.sub_category === "Proprietary";

/** What is missing on one line. The database applies the same rule when a recipe is sent and approved. */
export function lineGaps(line, proprietary) {
  const gaps = [];
  const sheetPart = String(line.source_text?.part ?? "").trim();
  if (!line.ingredient_id) gaps.push("ingredient");
  if (!line.part_id && sheetPart && sheetPart !== "-") gaps.push("part used");
  if (!line.is_qs && (!line.quantity || !line.uom_id)) gaps.push("quantity");
  if (proprietary && !line.publication_id) gaps.push("book");
  return gaps;
}

export function recipeGaps(recipe, proprietary) {
  if (!recipe.lines.length) return ["The recipe has no ingredients"];
  return recipe.lines.flatMap((line, i) => {
    const gaps = lineGaps(line, proprietary);
    return gaps.length ? [`Line ${i + 1}: ${gaps.join(", ")} missing`] : [];
  });
}

const LINE_FIELDS = ["id", "ingredient_id", "part_id", "quantity", "is_qs", "uom_id", "publication_id", "reference_chapter", "reference_page", "reference_yoga", "note", "is_purified"];

export const toPayload = (recipe) => ({
  basis_quantity: recipe.basis_quantity,
  basis_unit: recipe.basis_unit,
  basis_weight: recipe.basis_weight,
  wording: recipe.wording,
  lines: recipe.lines.map((line) => Object.fromEntries(LINE_FIELDS.map((k) => [k, line[k] === "" ? null : line[k] ?? null]))),
});

/** Lines of another recipe, as new lines of this one. */
export const copyLines = (lines) => lines.map((line) => ({ ...line, id: null, source_text: null }));

/** The part used, and whether the material is purified first. */
export const partText = (line) => [line.part, line.is_purified && (line.part ? "purified" : "Purified")].filter(Boolean).join(", ");
export const quantityText = (line) => (line.is_qs ? QS : [line.quantity, line.unit].filter((v) => v != null && v !== "").join(" "));

export const basisText = (r) => {
  const countable = !["mL", "g"].includes(r.basis_unit);
  const amount = countable && Number(r.basis_quantity) === 1 ? r.basis_unit : `${r.basis_quantity} ${r.basis_unit}`;
  return `Each ${amount}${r.basis_weight ? ` of ${r.basis_weight}` : ""} ${r.wording}:`;
};

/** The disclosed list as text that pastes into Word or Excel as columns. */
export const disclosedText = (r) => [
  basisText(r),
  ...r.lines.map((l) => [`${l.scientific_name || l.name || ""}${partText(l) ? ` (${partText(l)})` : ""}`, localName(l), quantityText(l)].join("\t")),
].join("\n");

/** The same list as one running paragraph, for labels: short part names, and neighbours of the same quantity share one "each".
 *  shortPart(line) gives the abbreviation of its part, such as "Sd." */
export function disclosedParagraph(r, shortPart = () => "") {
  const groups = [];
  for (const l of r.lines) {
    const part = partText({ ...l, part: shortPart(l) || l.part });
    const formal = l.scientific_name || l.name;
    const local = localName(l);
    const name = [formal, part && `(${part})`, local !== formal && local].filter(Boolean).join(" ");
    const quantity = quantityText(l);
    if (groups.at(-1)?.quantity === quantity) groups.at(-1).names.push(name); else groups.push({ quantity, names: [name] });
  }
  const text = groups.map(({ names, quantity }) => [names.join(", ") + (quantity && names.length > 1 ? ", each" : ""), quantity].filter(Boolean).join(" ")).join("; ");
  return `${basisText(r)}\n${text}${text.endsWith(".") ? "" : "."}`;
}

/** Plain sentences for what changed between two saved recipes. */
export function describeChanges(before, after) {
  if (!before) return [];
  const out = [];
  const basis = (r) => basisText(r).replace(/:$/, "");
  if (basis(before) !== basis(after)) out.push(`"${basis(before)}" changed to "${basis(after)}"`);
  const old = new Map(before.lines.map((l) => [l.id, l]));
  for (const line of after.lines) {
    const was = old.get(line.id);
    old.delete(line.id);
    const name = line.title || line.name || "Line without ingredient";
    if (!was) { out.push(`${name} added`); continue; }
    const fields = [["ingredient", was.title || was.name, line.title || line.name], ["part", partText(was), partText(line)], ["quantity", quantityText(was), quantityText(line)],
      ["book", was.book, line.book], ["chapter", was.reference_chapter, line.reference_chapter], ["page", was.reference_page, line.reference_page], ["note", was.note, line.note]];
    for (const [label, a, b] of fields) if ((a || "") !== (b || "")) out.push(`${name}, ${label}: ${a || "blank"} to ${b || "blank"}`);
  }
  for (const gone of old.values()) out.push(`${gone.title || gone.name || "Line without ingredient"} removed`);
  const order = (r, ids) => r.lines.map((l) => l.id).filter((id) => ids.has(id)).join();
  const ids = (r) => new Set(r.lines.map((l) => l.id));
  if (order(before, ids(after)) !== order(after, ids(before))) out.push("Order of lines changed");
  return out;
}

// ---- ingredients ----------------------------------------------------------------------------------------------------
export const NAME_TYPES = Object.freeze([["SANSKRIT", "Sanskrit"], ["MALAYALAM", "Malayalam"], ["TAMIL", "Tamil"], ["COMMON", "English"], ["TRADE", "Trade"], ["SCIENTIFIC", "Scientific"]]);
export const LONGEVITY = Object.freeze(["Annual", "Annual - Perennial", "Biennial", "Ephemeral", "Perennial"]);
export const HABITS = Object.freeze(["Aquatic", "Carnivorous", "Climber", "Creeper", "Epiphyte", "Herb", "Parasitic", "Shrub", "Succulent", "Tree", "Twiner"]);
export const ACTIVITIES = Object.freeze(["Collection", "Procurement", "Possession", "Use in manufacture", "Sale", "Export", "Import"]);
export const SOURCES = Object.freeze(["Any", "Wild", "Cultivated or captive-bred"]);
export const EFFECTS = Object.freeze(["Banned", "Permit needed", "Quota", "Allowed with conditions"]);

export const hasScript = (type) => ["SANSKRIT", "TAMIL", "MALAYALAM"].includes(type);

// Devanagari, Tamil and Malayalam keep the same letter at the same place of their Unicode block, so one table reads all three.
const CONSONANTS = Object.fromEntries("k kh g gh \u1e45 c ch j jh \u00f1 \u1e6d \u1e6dh \u1e0d \u1e0dh \u1e47 t th d dh n \u1e49 p ph b bh m y r \u1e5f l \u1e37 \u1e3b v \u015b \u1e63 s h".split(" ").map((c, i) => [0x15 + i, c]));
const VOWELS = { 0x05: "a", 0x06: "\u0101", 0x07: "i", 0x08: "\u012b", 0x09: "u", 0x0a: "\u016b", 0x0b: "r\u0325", 0x0e: "e", 0x0f: "\u0113", 0x10: "ai", 0x12: "o", 0x13: "\u014d", 0x14: "ou" };
const SIGNS = { 0x3e: "\u0101", 0x3f: "i", 0x40: "\u012b", 0x41: "u", 0x42: "\u016b", 0x43: "r\u0325", 0x46: "e", 0x47: "\u0113", 0x48: "ai", 0x4a: "o", 0x4b: "\u014d", 0x4c: "ou", 0x57: "ou" };
const CHILLUS = { 0x7a: "\u1e47", 0x7b: "n", 0x7c: "r", 0x7d: "l", 0x7e: "\u1e37", 0x7f: "k" };
const VIRAMA = 0x4d;

/** A name in Malayalam, Tamil or Devanagari script, written in English letters as the ingredient list does: each word with a capital. */
export function romanize(text) {
  const letters = [...String(text ?? "").normalize("NFC").replace(/([\u0D23\u0D28\u0D30\u0D32\u0D33])\u0D4D\u200D/g, (_, c) => "\u0D7A\u0D7B\u0D7C\u0D7D\u0D7E"["\u0D23\u0D28\u0D30\u0D32\u0D33".indexOf(c)]).replace(/[\u200B-\u200F]/g, "")];
  const at = (i) => { const code = letters[i]?.codePointAt(0) ?? 0; return (code >= 0x900 && code < 0x980) || (code >= 0xb80 && code < 0xc00) || (code >= 0xd00 && code < 0xd80) ? code & 0x7f : 0; };
  let out = "";
  for (let i = 0; i < letters.length; i += 1) {
    const c = at(i);
    const next = at(i + 1);
    if (!c) out += letters[i];
    else if (CONSONANTS[c]) {
      out += CONSONANTS[c];
      if (SIGNS[next] || next === VIRAMA) i += 1;
      if (SIGNS[next]) out += SIGNS[next];
      // Malayalam ends a word on a short u where the script only drops the vowel; Tamil and Sanskrit do not.
      else if (next === VIRAMA) { if (!at(i + 1) && letters[i].codePointAt(0) >= 0xd00 && !/(^|[^y])y$/.test(out)) out += "u"; } else out += "a";
    } else if (c === 0x02) out += next >= 0x15 && next <= 0x19 ? "\u1e45" : "m";
    else out += VOWELS[c] ?? CHILLUS[c] ?? (c === 0x03 ? "\u1e25" : "");
  }
  return out.normalize("NFC").replace(/(^|[\s(/-])(\p{L})/gu, (_, before, letter) => before + letter.toUpperCase());
}
/** What the English-letters box holds after the name in its own script changed: what the user wrote there stays. */
export const romanAfter = (roman, before, native) => (!roman?.trim() || fold(roman) === fold(romanize(before)) ? romanize(native) : roman);
/** Short text for the list: "IUCN EN" for Endangered (EN), else the category in full. */
export const regulationText = (r) => [r.regulation, r.category?.match(/\(([A-Z]+)\)$/)?.[1] || r.category].filter(Boolean).join(" ");

/** The colour of a regulation's label: by how threatened the plant is, or by whether anything is banned. */
export function regulationTone(r) {
  const code = r.category?.match(/\(([A-Z]+)\)$/)?.[1];
  if (["EX", "EW", "CR", "EN"].includes(code) || r.restrictions?.some((x) => x.effect === "Banned")) return "danger";
  if (["VU", "NT", "CD"].includes(code)) return "warning";
  if (code === "LC") return "success";
  return code || !r.restrictions?.length ? "neutral" : "info";
}

/** Rows ordered by one column, empty ones always last. */
export function sortRows(rows, valueOf, descending = false) {
  const empty = (v) => v == null || v === "";
  const keyed = rows.map((row) => ({ row, v: valueOf(row) }));
  return keyed.sort((a, b) => empty(a.v) - empty(b.v) || (empty(a.v) ? 0 : (typeof a.v === "number" ? a.v - b.v : fold(a.v).localeCompare(fold(b.v))) * (descending ? -1 : 1))).map((k) => k.row);
}

/** Whether a name can be the main one: the main English names of the whole ingredient stand in its own boxes. */
export const canBeMain = (n) => hasScript(n.type) || !!n.part_id;

/** Exactly one main name for each language and part; a name just marked wins. */
export function settleMains(names, marked = null) {
  const groups = Map.groupBy(names, (n) => `${n.type}|${n.part_id || 0}`);
  for (const group of groups.values()) {
    const main = group.includes(marked) ? marked : group.find((n) => n.main) || group[0];
    for (const n of group) n.main = n === main && canBeMain(n);
  }
  return names;
}

export const blankIngredient = () => ({ id: null, row_version: null, scientific_name: null, chemical_name: null, product_id: null, common_name: null, trade_name: null, variety: null, family: null, longevity: null, habit: null, notes: null, is_active: true,
  names: [], part_ids: [], stock_items: [], regulations: [], used_in: 0 });

const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k] === "" ? null : o[k] ?? null]));

/** What is stored for an ingredient. Rows left empty are not sent. */
export const ingredientPayload = (i) => ({
  ...pick(i, ["scientific_name", "chemical_name", "product_id", "common_name", "trade_name", "variety", "family", "longevity", "habit", "notes", "is_active"]),
  part_ids: i.part_ids,
  names: settleMains(i.names.map((n) => ({ ...pick(n, ["id", "type", "part_id", "roman"]), native: (hasScript(n.type) && n.native) || null, main: !!n.main })).filter((n) => n.roman?.trim() || n.native?.trim())),
  stock_items: i.stock_items.map((s) => ({ stock_item_id: s.stock_item_id, part_id: i.part_ids.includes(s.part_id) ? s.part_id : null, is_purified: !!s.is_purified })),   // a part known only from stock stays there
});
export const regulationsPayload = (i) => i.regulations.map((r) => ({
  ...pick(r, ["id", "regulation_id", "category_id", "part_id", "effective_from", "effective_to", "checked_on", "reference", "note"]),
  restrictions: r.restrictions.map((x) => pick(x, ["activity", "source", "effect", "condition"])),
}));

/** Where a part of an ingredient is still used, in plain words; empty when it can be taken away. */
export function partUses(i, partId) {
  const count = (rows, one) => { const n = rows.filter((r) => r.part_id === partId).length; return n ? [`${n} ${one}${n === 1 ? "" : "s"}`] : []; };
  return [...count(i.names, "name"), ...count(i.stock_items, "stock item"), ...count(i.regulations, "regulation")].join(", ");
}
