// Supply Batch Plan chronology — READ-ONLY live contract and latency check over PostgREST.
// Requires an authenticated planner's access token (never committed):
//   SBP_ACCESS_TOKEN=<user JWT> node scripts/supply-batch-plan-live-verify.mjs [headerId ...]
// Reads only v_batch_plan_batches_status with the exact client projection. No writes, no RPCs.
import { CHRONOLOGY_SELECT_COLUMNS, summarizeChronology } from "../public/shared/js/supply-batch-plan-chronology.js";
import fs from "node:fs";

const src = fs.readFileSync(new URL("../public/shared/js/supabaseClient.js", import.meta.url), "utf8");
const URL_ = /SUPABASE_URL\s*=\s*"([^"]+)"/.exec(src)[1];
const ANON = /SUPABASE_ANON_KEY\s*=\s*\n?\s*"([^"]+)"/.exec(src)[1];
const token = process.env.SBP_ACCESS_TOKEN;
if (!token) { console.error("Set SBP_ACCESS_TOKEN to an authenticated planner access token."); process.exit(2); }
const headers = (process.argv.slice(2).length ? process.argv.slice(2) : ["33", "34"]).map(Number);
const RUNS = 7;
const pct = (a, p) => a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.ceil((p / 100) * a.length) - 1)];

let failed = false;
for (const id of headers) {
  const url = `${URL_}/rest/v1/v_batch_plan_batches_status?select=${CHRONOLOGY_SELECT_COLUMNS}&header_id=eq.${id}&order=product_id,month_start,batch_no_seq`;
  const times = []; let rows = null; let status = 0;
  for (let i = 0; i < RUNS; i++) {
    const t0 = performance.now();
    const res = await fetch(url, { headers: { apikey: ANON, Authorization: `Bearer ${token}` } });
    const body = await res.json();
    times.push(performance.now() - t0); status = res.status; rows = res.ok ? body : body;
  }
  const s = summarizeChronology(Array.isArray(rows) ? rows : null, { queryFailed: status !== 200 });
  const ok = status === 200 && s.available && s.duplicateRows === 0;
  if (!ok) failed = true;
  console.log(JSON.stringify({
    header: id, http: status, contractAvailable: s.available, rows: s.total, uniqueRows: s.total - s.duplicateRows,
    valid: s.valid, conflict: s.conflict, review: s.review, noEvidence: s.noEvidence, unmapped: s.unmapped, wip: s.wip, sizeMismatch: s.sizeMismatch,
    latencyMs: { runs: RUNS, min: Math.round(Math.min(...times)), p50: Math.round(pct(times, 50)), p95: Math.round(pct(times, 95)), max: Math.round(Math.max(...times)) },
    ...(status === 200 ? {} : { error: rows }),
  }));
}
process.exit(failed ? 1 : 0);
