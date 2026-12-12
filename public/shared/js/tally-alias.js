// Reusable Tally master alias helper (module-gated server lookup, batched, cached for the session).
// Source of truth: public.inv_stock_item_tally_master_alias via inv_tally_master_alias_lookup (<= 500 ids per request).
// Aliases are supplementary display information: a failed lookup never fails the list that asked for it.
import { supabase } from "./supabaseClient.js";

const MAX_IDS = 500;
const cache = new Map(); // `${module}|${id}` -> [{ text, sourceType, tallyItemName }]
const inflight = new Map(); // `${module}|${id}` -> Promise

const key = (module, id) => `${module}|${id}`;

function normalise(rows) {
  const out = new Map();
  for (const r of Array.isArray(rows) ? rows : []) {
    const id = Number(r?.stock_item_id);
    const text = String(r?.alias_text ?? "").trim();
    if (!Number.isFinite(id) || !text) continue;
    const list = out.get(id) || [];
    if (!list.some((a) => a.text === text)) list.push({ text, sourceType: r.source_type || "", tallyItemName: r.tally_item_name || "" });
    out.set(id, list);
  }
  return out;
}

async function fetchBatch(module, ids, signal) {
  const request = supabase.rpc("inv_tally_master_alias_lookup", { p_module: module, p_item_ids: ids });
  const { data, error } = await (signal ? request.abortSignal(signal) : request);
  if (error) throw error;
  return normalise(data);
}

/** Resolve aliases for item ids. Returns Map(id -> alias[]); ids without aliases are absent. Never rejects. */
export async function fetchTallyAliases(module, itemIds, signal) {
  const ids = [...new Set((itemIds || []).filter((v) => v != null && v !== "").map(Number).filter(Number.isFinite))];
  const result = new Map();
  const missing = [];
  const pending = [];
  for (const id of ids) {
    const k = key(module, id);
    if (cache.has(k)) { const v = cache.get(k); if (v.length) result.set(id, v); }
    else if (inflight.has(k)) pending.push(inflight.get(k));
    else missing.push(id);
  }
  if (signal?.aborted) return result;
  for (let i = 0; i < missing.length; i += MAX_IDS) {
    const batch = missing.slice(i, i + MAX_IDS);
    const promise = fetchBatch(module, batch, signal).then((found) => {
      for (const id of batch) cache.set(key(module, id), found.get(id) || []);
    });
    for (const id of batch) inflight.set(key(module, id), promise);
    pending.push(promise);
    promise.catch(() => {}).finally(() => batch.forEach((id) => inflight.delete(key(module, id))));
  }
  await Promise.allSettled(pending);
  for (const id of ids) { const v = cache.get(key(module, id)); if (v?.length) result.set(id, v); }
  return result;
}

/** Attach `aliases` (array of {text,...}) to rows carrying `inv_stock_item_id` (or the given id field). */
export async function attachTallyAliases(module, rows, signal, idField = "inv_stock_item_id") {
  const list = rows || [];
  const map = await fetchTallyAliases(module, list.map((r) => r?.[idField]), signal);
  for (const row of list) row.aliases = map.get(Number(row?.[idField])) || [];
  return list;
}

export const TALLY_ALIAS_LABEL = "Tally Alias / Part No.";

export function clearTallyAliasCache() { cache.clear(); }
