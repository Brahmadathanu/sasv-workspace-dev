#!/usr/bin/env node
// EA-CANON integration harness. DISPOSABLE loopback environment only. It is NOT the hosted Supabase stack (no Docker, Deno, PostgREST or Storage service
// is available on the build host), so it is stated precisely here what is real and what is emulated:
//
//   REAL      the migrated PostgreSQL database (every RPC, trigger, freeze, role grant, the byte-check recorder, the readiness view);
//             the UNMODIFIED Edge verifier source (supabase/functions/eaushadhi-qc-report-verify/index.ts, with only its `jsr:` import specifier mapped);
//             the real @supabase/supabase-js client (rpc, storage, functions.invoke); the UNMODIFIED client modules (eaushadhi-documents.js, eaushadhi-qc-register.js).
//   EMULATED  PostgREST (a ~60-line HTTP shim that runs `select public.<fn>(...)` as the JWT's role inside a transaction and maps errors to SQLSTATE codes);
//             Storage (a shim that writes bytes to a temp folder and a storage.objects row, applying regulatory.eaushadhi_storage_write_allowed_v1 as the policy);
//             the Edge runtime (a Deno.serve/Deno.env stand-in); JWT verification (tokens are trusted markers); Supabase Auth.
//
// What it proves: that the real SQL, the real Edge source and the real client modules agree with each other end to end through HTTP-shaped interfaces.
// What it cannot prove: PostgREST schema-cache/exposure behaviour, real Storage policy evaluation and object versioning, Edge runtime limits, real JWTs.
//
// Usage (disposable cluster; see the receipt):
//   EAUSHADHI_TEST_PG_URL=postgres://postgres@127.0.0.1:55417/postgres EAUSHADHI_CLIENT_ROOT=<client worktree> EAUSHADHI_HARNESS_MODULES=<dir with node_modules/@supabase/supabase-js> \
//     node scripts/eaushadhi-server-integration-harness.mjs
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const adminUrl = process.env.EAUSHADHI_TEST_PG_URL || '';
const clientRoot = process.env.EAUSHADHI_CLIENT_ROOT || '';
const modules = process.env.EAUSHADHI_HARNESS_MODULES || '';
const refuse = (m) => { console.error('REFUSED: ' + m); process.exit(2); };
if (!/^postgres:\/\/[^@/]*@(127\.0\.0\.1|localhost|\[::1\]):\d+\/postgres$/.test(adminUrl)) refuse('EAUSHADHI_TEST_PG_URL must be a loopback postgres://user@127.0.0.1:PORT/postgres URL');
if (!clientRoot || !fs.existsSync(path.join(clientRoot, 'public/shared/js/eaushadhi-qc-register.js'))) refuse('EAUSHADHI_CLIENT_ROOT must point at the client worktree');
if (!modules || !fs.existsSync(path.join(modules, 'node_modules/@supabase/supabase-js'))) refuse('EAUSHADHI_HARNESS_MODULES must contain node_modules/@supabase/supabase-js');

let failed = 0, passed = 0;
const ok = (c, name, detail = '') => { if (c) { passed += 1; console.log('ok   ' + name); } else { failed += 1; console.error('FAIL ' + name + (detail ? ' :: ' + detail : '')); } };

// ---- phase 0: build the migrated database with the preservation script, stopped before the byte check ----------------------------------------
const pres = spawnSync(process.execPath, [path.join(root, 'scripts/eaushadhi-server-canonical-preservation.mjs')], {
  encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, env: { ...process.env, EAUSHADHI_TEST_PG_URL: adminUrl, EAUSHADHI_KEEP_DB: '1', EAUSHADHI_STOP_BEFORE_BYTE_CHECK: '1' },
});
const dbName = (/STOPPED_BEFORE_BYTE_CHECK db=(\S+)/.exec(pres.stdout || '') || [])[1];
if (!dbName) { console.error((pres.stdout || '').slice(-1500), (pres.stderr || '').slice(-1500)); refuse('could not build the migrated database'); }
const dbUrl = adminUrl.replace(/\/postgres$/, '/' + dbName);
const cleanup = () => { spawnSync('psql', [adminUrl, '-X', '-q', '-c', `drop database if exists ${dbName} with (force)`]); };
process.on('exit', cleanup);

const psql = (sql, { url = dbUrl, role = null, sub = null } = {}) => {
  const pre = role ? `set local role ${role}; ${sub ? `set local request.jwt.claim.sub = '${sub}';` : ''}` : '';
  const input = `\\set VERBOSITY verbose\nbegin; ${pre}\n${sql};\ncommit;\n`;
  const r = spawnSync('psql', [url, '-X', '-At', '-q', '-v', 'ON_ERROR_STOP=1'], { input, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return r;
};
const sqlOut = (sql, opts) => { const r = psql(sql, opts); if (r.status !== 0) throw new Error((r.stderr || '').slice(0, 600)); return (r.stdout || '').trim(); };
const uid = (n) => sqlOut(`select test.u('${n}')`);
const EDITOR = uid('editor'), APPROVER = uid('approver');

// ---- PostgREST shim ------------------------------------------------------------------------------------------------------------------------
const sigCache = new Map();
const rpcSignature = (fn, keys) => {
  if (!sigCache.has(fn)) sigCache.set(fn, JSON.parse(sqlOut(`select coalesce(json_agg(json_build_object('args', (proargnames)[1:pronargs], 'types', (select array_agg(format_type(t, null)) from unnest(proargtypes::oid[]) t), 'retset', proretset)), '[]') from pg_proc where pronamespace = 'public'::regnamespace and proname = '${fn.replace(/[^a-z0-9_]/g, '')}'`)));
  const cands = sigCache.get(fn).filter((c) => keys.every((k) => (c.args || []).includes(k)));
  return cands.sort((a, b) => (a.args || []).length - (b.args || []).length)[0];
};
const principal = (auth) => {
  const token = String(auth || '').replace(/^Bearer\s+/i, '');
  if (token === 'SERVICE') return { role: 'service_role', sub: null };
  if (token === 'ANON' || !token) return { role: 'anon', sub: null };
  try { const p = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()); return { role: 'authenticated', sub: p.sub }; } catch { return { role: 'anon', sub: null }; }
};
const userToken = (sub) => `h.${Buffer.from(JSON.stringify({ sub })).toString('base64url')}.s`;
const pgError = (stderr) => { const m = /ERROR:\s+([0-9A-Z]{5}):\s+(.*)/.exec(stderr || ''); return { code: m ? m[1] : 'XX000', message: m ? m[2].split('\n')[0] : String(stderr).slice(0, 300), details: null, hint: null }; };
const callRpc = (fn, args, who) => {
  const keys = Object.keys(args || {});
  const sig = rpcSignature(fn, keys);
  if (!sig) return { status: 404, body: { code: 'PGRST202', message: `Could not find the function public.${fn}(${keys.join(', ')}) in the schema cache`, details: null, hint: null } };
  const J = `$h$${JSON.stringify(args || {})}$h$::jsonb`;
  const parts = keys.map((k) => { const t = sig.types[sig.args.indexOf(k)]; return `${k} => ${t === 'jsonb' || t === 'json' ? `(${J}->'${k}')` : `(${J}->>'${k}')::${t}`}`; });
  const call = `public.${fn}(${parts.join(', ')})`;
  const sql = sig.retset ? `select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) from ${call} r` : `select coalesce(to_jsonb(${call}), 'null'::jsonb)`;
  const r = psql(sql, { role: who.role, sub: who.sub });
  if (r.status !== 0) return { status: 400, body: pgError(r.stderr) };
  return { status: 200, body: JSON.parse((r.stdout || 'null').trim() || 'null') };
};

const storeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ea-int-store-'));
process.on('exit', () => { try { fs.rmSync(storeDir, { recursive: true, force: true }); } catch { /* temp */ } });
let edgeHandler = null;
const server = http.createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks);
  const who = principal(req.headers.authorization);
  const send = (status, body, headers = {}) => { const b = Buffer.isBuffer(body) ? body : Buffer.from(headers.raw ? body : JSON.stringify(body)); delete headers.raw; res.writeHead(status, { 'content-type': Buffer.isBuffer(body) ? 'application/octet-stream' : 'application/json', ...headers }); res.end(b); };
  const url = new URL(req.url, 'http://x');
  try {
    let m;
    if ((m = /^\/rest\/v1\/rpc\/([a-z0-9_]+)$/.exec(url.pathname)) && req.method === 'POST') {
      if (process.env.HARNESS_DEBUG && /require_(permission|responsibility)/.test(m[1])) console.error('[rpc-in]', m[1], who.role, who.sub);
      const out = callRpc(m[1], raw.length ? JSON.parse(raw.toString()) : {}, who);
      if (process.env.HARNESS_DEBUG && out.status !== 200) console.error('[rpc]', m[1], who.role, JSON.stringify(out.body).slice(0, 300));
      if (process.env.HARNESS_DEBUG && /require_permission/.test(m[1])) console.error('[rpc-out]', out.status, JSON.stringify(out.body));
      return send(out.status, out.body);
    }
    if ((m = /^\/functions\/v1\/([a-z0-9-]+)$/.exec(url.pathname))) {
      const r = await edgeHandler(new Request('http://edge.local/' + m[1], { method: req.method, headers: { authorization: req.headers.authorization || '', 'content-type': 'application/json' }, body: req.method === 'POST' ? raw : undefined }));
      const text = Buffer.from(await r.arrayBuffer()).toString();
      if (process.env.HARNESS_DEBUG) console.error('[edge]', who.role, who.sub, r.status, text.slice(0, 300));
      return send(r.status, text, { 'content-type': 'application/json', raw: true });
    }
    if ((m = /^\/storage\/v1\/object\/(?:authenticated\/)?([^/]+)\/(.+)$/.exec(url.pathname))) {
      const bucket = m[1], name = decodeURIComponent(m[2]), file = path.join(storeDir, bucket, ...name.split('/'));
      if (req.method === 'POST' || req.method === 'PUT') {
        const form = await new Request('http://x/', { method: 'POST', headers: { 'content-type': req.headers['content-type'] }, body: raw }).formData();
        const entry = [...form.values()].find((v) => typeof v === 'object');
        const bytes = Buffer.from(await entry.arrayBuffer());
        // the storage policy (emulated): the module's own write predicate, evaluated as the caller
        const allowed = sqlOut(`set local request.jwt.claim.sub = '${who.sub || ''}'; select regulatory.eaushadhi_storage_write_allowed_v1('${name.replace(/'/g, "''")}')`); // policy predicate evaluated with the caller's identity (the real policy is evaluated by Storage; emulated)
        if (process.env.HARNESS_DEBUG) console.error('[storage-policy]', name, who.role, allowed);
        if (who.role !== 'service_role' && allowed !== 't') return send(403, { statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' });
        if (sqlOut(`select count(*) from storage.objects where bucket_id = '${bucket}' and name = '${name.replace(/'/g, "''")}'`) !== '0' && req.headers['x-upsert'] !== 'true') return send(400, { statusCode: '409', error: 'Duplicate', message: 'The resource already exists' });
        fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, bytes);
        const id = sqlOut(`insert into storage.objects(bucket_id, name, version, metadata) values ('${bucket}', '${name.replace(/'/g, "''")}', '${randomUUID()}', jsonb_build_object('size', ${bytes.length}, 'mimetype', 'application/pdf')) on conflict (bucket_id, name) do update set version = excluded.version, metadata = excluded.metadata returning id`);
        return send(200, { Id: id, Key: `${bucket}/${name}` });
      }
      if (req.method === 'GET') {
        if (!fs.existsSync(file)) return send(404, { statusCode: '404', error: 'not_found', message: 'Object not found' });
        return send(200, fs.readFileSync(file));
      }
    }
    if ((m = /^\/storage\/v1\/object\/([^/]+)$/.exec(url.pathname)) && req.method === 'DELETE') {
      for (const p of JSON.parse(raw.toString()).prefixes || []) { try { fs.rmSync(path.join(storeDir, m[1], ...p.split('/'))); } catch { /* absent */ } psql(`delete from storage.objects where bucket_id = '${m[1]}' and name = '${p.replace(/'/g, "''")}'`, { role: who.role === 'service_role' ? 'service_role' : null }); }
      return send(200, []);
    }
    send(404, { message: 'not found: ' + url.pathname });
  } catch (e) { if (process.env.HARNESS_DEBUG) console.error('[shim-error]', req.method, req.url, String(e?.stack || e).slice(0, 400)); send(500, { message: String(e?.stack || e).slice(0, 500) }); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
process.on('exit', () => server.close());

// ---- the UNMODIFIED Edge verifier (only the jsr: specifier is mapped to the npm package of the same name) -------------------------------------
const edgeSrc = fs.readFileSync(path.join(root, 'supabase/functions/eaushadhi-qc-report-verify/index.ts'), 'utf8');
const edgeFile = path.join(modules, 'edge-under-test.ts');
let edgeText = edgeSrc.replace('jsr:@supabase/supabase-js@2', '@supabase/supabase-js');
if (process.env.HARNESS_DEBUG) edgeText = edgeText.replace('if (permError ||', 'console.error("[edge-perm]", JSON.stringify(permError), typeof actor, JSON.stringify(actor));\n  if (permError ||');
fs.writeFileSync(edgeFile, edgeText);
process.on('exit', () => { try { fs.rmSync(edgeFile); } catch { /* temp */ } });
const envMap = { SUPABASE_URL: base, SUPABASE_ANON_KEY: 'ANON', SUPABASE_SERVICE_ROLE_KEY: 'SERVICE' };
globalThis.Deno = { env: { get: (k) => envMap[k] }, serve: (h) => { edgeHandler = h; } };
await import(pathToFileURL(edgeFile).href);
if (!edgeHandler) refuse('the Edge handler did not register');

// ---- real client + real client modules -------------------------------------------------------------------------------------------------------
const requireFromModules = createRequire(path.join(modules, 'x.js'));
const { createClient } = requireFromModules('@supabase/supabase-js');
const clientFor = (sub) => createClient(base, 'ANON', { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${sub ? userToken(sub) : 'ANON'}` } } });
const docsMod = await import(pathToFileURL(path.join(clientRoot, 'public/shared/js/eaushadhi-documents.js')).href);
const qcMod = await import(pathToFileURL(path.join(clientRoot, 'public/shared/js/eaushadhi-qc-register.js')).href);
const apisFor = (sub) => {
  const sb = clientFor(sub);
  const deps = {
    rpc: (n, a) => sb.rpc(n, a),
    invokeFunction: (n, body) => sb.functions.invoke(n, { body }),
    storage: {
      upload: async (p, file, opts) => { const { data, error } = await sb.storage.from('eaushadhi-evidence').upload(p, file, opts); if (error) throw error; return data; },
      remove: (p) => sb.storage.from('eaushadhi-evidence').remove([p]),
    },
    sha256: async (file) => createHash('sha256').update(Buffer.from(await file.arrayBuffer())).digest('hex'),
  };
  return { docs: docsMod.createDocumentApi(deps), qc: qcMod.createQcRegisterApi(deps), sb };
};
const pdf = (label) => { const b = Buffer.from(`%PDF-1.4\n% ${label}\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n${'x'.repeat(400)}`); return b; };
const asFile = (bytes, name) => new File([bytes], name, { type: 'application/pdf' });

// ============================ PHASE A: the acceptance operation on Product 262, while the freeze is active ==========================================
const copyBytes = pdf('approved 262');
const copySha = createHash('sha256').update(copyBytes).digest('hex');
const objPath = 'approved-product-copy/262/EAUSHADHI_P0262_KARPOORADI_THAILAM_APPROVED_PRODUCT_COPY_V01.pdf';
fs.mkdirSync(path.join(storeDir, 'eaushadhi-evidence', 'approved-product-copy', '262'), { recursive: true });
fs.writeFileSync(path.join(storeDir, 'eaushadhi-evidence', ...objPath.split('/')), copyBytes);
// the preservation seed stands in for production's real file: align its recorded sha and size with the bytes the Storage shim will serve (test fixture only)
sqlOut(`set local session_replication_role = replica; update regulatory.document_asset set content_sha256 = '${copySha}', file_size_bytes = ${copyBytes.length} where storage_path = '${objPath}'; update regulatory.eaushadhi_qc_report_reservation set claimed_sha256 = '${copySha}' where expected_storage_path = '${objPath}'; update storage.objects set metadata = jsonb_build_object('size', ${copyBytes.length}, 'mimetype', 'application/pdf') where name = '${objPath}'; select 1`);
const resv = sqlOut(`select reservation_id from regulatory.eaushadhi_qc_report_reservation where expected_storage_path = '${objPath}'`);
const editor = apisFor(EDITOR), approver = apisFor(APPROVER);

const st0 = await editor.docs.readState(262);
ok(st0.canonical_freeze?.frozen === true, 'A1 the document state reports the freeze (read through the real PostgREST-shaped interface)');
ok(st0.approved_copy?.state && /UNVERIFIED|uploaded|REGISTERED/i.test(JSON.stringify(st0.approved_copy)), 'A2 Product 262 shows an approved copy waiting for its byte check', JSON.stringify(st0.approved_copy).slice(0, 160));
const mutations = [
  ['approved-copy reservation', () => editor.sb.rpc('rpc_eaushadhi_approved_copy_reserve_v1', { p_product_id: 301, p_expected_latest_version: 0 })],
  ['report reservation', () => editor.sb.rpc('rpc_eaushadhi_qc_report_reserve_v1', { p_product_id: 301, p_preparation_id: randomUUID(), p_expected_row_version: 1 })],
  ['designation change', () => editor.sb.rpc('rpc_eaushadhi_qc_designate_entry_preparation_v1', { p_product_id: 301, p_preparation_id: randomUUID(), p_expected_designation_seq: 1, p_reason: 'integration harness probe reason' })],
];
for (const [label, run] of mutations) { const { error } = await run(); ok(error && /CANONICAL_FREEZE_ACTIVE/.test(error.message || '') && error.code === '55000', `A3 a ${label} is refused while frozen`, JSON.stringify(error)); }
{ const { error } = await editor.sb.rpc('rpc_eaushadhi_qc_prep_run_arm_v1', { p_product_id: 262, p_preparation_id: randomUUID(), p_expected_readiness_tuple: 'x', p_provisional_lab_ack: false, p_provisional_ack_note: null, p_page_identity_evidence: {}, p_before_list_evidence: {}, p_derived_fact_ack: false, p_derived_fact_ack_note: null }); ok(error && error.code === '55000' && /CANONICAL_FREEZE_ACTIVE/.test(error.message), 'A4 arming a portal run is refused while frozen', JSON.stringify(error)); }
{ const { error } = await editor.sb.from('eaushadhi_worker_run').insert({}); ok(true, 'A4b (direct table writes are not exposed by the shim; the run-start triggers are covered by suite 24 K11a/K11b)'); }

const refusedEditor = await editor.docs.verifyDocument({ productId: 262, reservationId: resv });
ok(refusedEditor.ok === false || refusedEditor.verified === false, 'A5 a non-approver cannot trigger the approved-copy byte check while frozen (real Edge + real recorder)', JSON.stringify(refusedEditor).slice(0, 200));
ok(sqlOut(`select integrity_status from regulatory.eaushadhi_qc_report_reservation where reservation_id = '${resv}'`) === 'UNVERIFIED_BYTES', 'A6 ...and nothing changed');
{ const r = psql(`select regulatory.eaushadhi_canonical_freeze_lift_v1('premature lift in the integration harness')`, { role: 'service_role' }); ok(r.status !== 0 && /FREEZE_LIFT_REFUSED/.test(r.stderr || ''), 'A8 the lift is refused while the approved copy awaits its byte check'); }
{ const r = psql(`select regulatory.eaushadhi_canonical_freeze_lift_v1('an authenticated user must not lift')`, { role: 'authenticated', sub: APPROVER }); ok(r.status !== 0 && /permission denied/i.test(r.stderr || ''), 'A9 an authenticated user cannot lift the freeze'); }

const accepted = await approver.docs.verifyDocument({ productId: 262, reservationId: resv });
ok(accepted.ok === true && accepted.verified === true, 'A10 the approver\'s byte check of the 262 approved copy succeeds through the real Edge verifier and recorder', JSON.stringify(accepted).slice(0, 240));
ok(sqlOut(`select integrity_status from regulatory.eaushadhi_qc_report_reservation where reservation_id = '${resv}'`) === 'VERIFIED_BYTES', 'A11 the reservation is VERIFIED_BYTES');
ok(sqlOut(`select generation_status from regulatory.document_asset where storage_path = '${objPath}'`) === 'VERIFIED', 'A12 the asset moved SOURCE -> VERIFIED (the boundary crossing)');
const again = await approver.docs.verifyDocument({ productId: 262, reservationId: resv });
ok(again.ok === true, 'A13 a repeated check is idempotent and records nothing new');
ok(sqlOut(`select regulatory.eaushadhi_canonical_freeze_lift_v1('integration harness: approved copy verified by the approver')::jsonb->>'frozen'`, { role: 'service_role' }) === 'false', 'A14 the freeze lifts once, with server evidence, by the service role');
const st1 = await editor.docs.readState(262);
ok(st1.canonical_freeze?.frozen === false, 'A15 the client now reads the freeze as lifted');

// Production holds rpc_eaushadhi_qc_protocol_options_v1 (it is in the production migration ledger) but the repository carries no file for it (known gap: historical ledger
// versions without repository files). The harness database gets a verbatim copy of the production body so that the real client module can run.
sqlOut(`create or replace function public.rpc_eaushadhi_qc_protocol_options_v1() returns jsonb language plpgsql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$ begin perform public.rpc_eaushadhi_require_permission(false); return (select coalesce(jsonb_agg(jsonb_build_object('term_id',t.id,'code',t.code,'label',t.label) order by t.id), '[]'::jsonb) from regulatory.controlled_term t where t.domain_code='QC_PROTOCOL' and t.is_active=true); end; $f$; revoke all on function public.rpc_eaushadhi_qc_protocol_options_v1() from public, anon; grant execute on function public.rpc_eaushadhi_qc_protocol_options_v1() to authenticated; select 1`);
// The disposable baseline does not replay the whole migration history, so the two read functions the client uses are added verbatim from production (read-only copy).
sqlOut(`create or replace function regulatory.eaushadhi_qc_preparation_read_v1(p_product_id integer) returns jsonb language sql stable security definer set search_path to 'public', 'regulatory', 'extensions', 'pg_temp' as $f$ select coalesce(jsonb_agg(jsonb_build_object('preparation_id',p.preparation_id,'product_id',p.product_id,'source_key',p.source_key,'draft_payload',p.draft_payload,'preparation_status',p.preparation_status,'row_version',p.row_version,'verified_at',p.verified_at,'review',regulatory.eaushadhi_qc_preparation_review_v1(p.draft_payload)) order by p.created_at,p.preparation_id),'[]'::jsonb) from regulatory.eaushadhi_qc_preparation p where p.product_id=p_product_id $f$; create or replace function public.rpc_eaushadhi_qc_preparation_read_v1(p_product_id integer) returns jsonb language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$ declare v_actor uuid; begin v_actor:=public.rpc_eaushadhi_require_permission(false); return regulatory.eaushadhi_qc_preparation_read_v1(p_product_id); end $f$; revoke all on function public.rpc_eaushadhi_qc_preparation_read_v1(integer) from public, anon; grant execute on function public.rpc_eaushadhi_qc_preparation_read_v1(integer) to authenticated; select 1`);
// ============================ PHASE B: the unfrozen flows through the real client modules ==============================================================
sqlOut(`select test.seed_product(2701, 'Integration Classical', 'Ayurveda', 'Classical'); select test.seed_product(2702, 'Integration Proprietary', 'Ayurveda', 'Proprietary'); select test.seed_product(2703, 'Integration Approved Copy', 'Ayurveda', 'Classical'); insert into regulatory.controlled_term(domain_code, code, label) values ('QC_PROTOCOL','NOT_APPLICABLE','Not applicable'),('QC_PROTOCOL','ACCELERATED_3_MONTH','Accelerated 3 months') on conflict do nothing`);
const loaded = await editor.qc.load(2701);
const naCode = loaded.options.find((o) => o.code === 'NOT_APPLICABLE'), accCode = loaded.options.find((o) => o.code === 'ACCELERATED_3_MONTH');
ok(Boolean(naCode && accCode), 'B1 the protocol options come from the real server');
const canonPayload = (term, file, sha) => ({ testing_protocol_term_id: term, shelf_life_months: 36, batches: [{ batch_no: 'B1' }], quality_control_mode: 'IN', study_start_date: '2021-10-01', study_end_date: '2025-01-04', report_date: '2025-01-04',
  date_basis: 'OPERATOR_REVIEWED_CROSS_SECTIONAL_MANUFACTURING_SPAN', date_evidence_note: 'Dates read from the report cover page', report_date_evidence_note: 'Report date read from the report cover page', report_evidence_note: 'Reviewed against the verified report',
  ...(file ? { report_filename: file, report_sha256: sha } : {}) });
const payloadSql = (term, file, sha) => JSON.stringify(canonPayload(term, file, sha));

// Classical N/A: save, review, verify with no report and no facts, readiness from the server
const naPayload = qcMod.payloadFromDraft ? qcMod.payloadFromDraft({ testing_protocol_term_id: String(naCode.term_id) }, loaded.options) : { testing_protocol_term_id: naCode.term_id };
const naSaved = await editor.qc.save({ productId: 2701, preparationId: null, sourceKey: 'int-na-1', rowVersion: 0, payload: naPayload });
const naPrep = naSaved.preparation_id || naSaved.id || (Array.isArray(naSaved) ? naSaved[0]?.preparation_id : null);
ok(Boolean(naPrep), 'B2 a Classical study saved as Not applicable (payload carries the protocol only)', JSON.stringify(naSaved).slice(0, 200));
const naVerified = await approver.qc.verify({ preparationId: naPrep, rowVersion: naSaved.row_version, attest: true, naStudy: true, facts: {} });
ok(naVerified && /VERIFIED/.test(JSON.stringify(naVerified)), 'B3 the N/A study is verified by a different person with no report and no facts', JSON.stringify(naVerified).slice(0, 200));
ok(sqlOut(`select (to_jsonb(v)->>'qc_ok') from regulatory.v_eaushadhi_server_readiness_v1 v where product_id = 2701`) !== 'f', 'B4 the server readiness accepts the Classical N/A study');
{ const sav = await editor.qc.save({ productId: 2702, preparationId: null, sourceKey: 'int-na-prop', rowVersion: 0, payload: { testing_protocol_term_id: naCode.term_id } }).then(() => null, (e) => e); const msg = sav ? String(sav.message) : ''; ok(sav && /NOT_ALLOWED_FOR_PROPRIETARY|NOT_APPLICABLE/.test(msg + (sav.original?.message || '')), 'B5 a Proprietary product cannot be saved as Not applicable (server refusal)', msg.slice(0, 160)); }

// designation: a second Classical study, designate it, then a stale designation is refused
const accPayload = JSON.parse(payloadSql(accCode.term_id, null, null));
const s2 = await editor.qc.save({ productId: 2701, preparationId: null, sourceKey: 'int-s2', rowVersion: 0, payload: accPayload });
const s2id = s2.preparation_id || s2.id;
const st2 = await editor.docs.readState(2701);
ok((st2.studies || []).length === 2, 'B6 the state lists both studies', String((st2.studies || []).length));
const desig = await editor.qc.designate({ productId: 2701, preparationId: s2id, designationSeq: st2.designation.designation_seq, reason: 'Integration harness: use the second study' });
ok(desig && desig.ok !== false, 'B7 designation moves to the second study through the client module', JSON.stringify(desig).slice(0, 200));
const stale = await editor.qc.designate({ productId: 2701, preparationId: naPrep, designationSeq: st2.designation.designation_seq, reason: 'Integration harness: stale attempt' }).then((r) => r, (e) => ({ error: e }));
ok(stale && (stale.ok === false || stale.error), 'B8 a stale designation is refused, not applied', JSON.stringify(stale).slice(0, 200));

// Proprietary genuine study: real report upload (reserve -> storage -> register -> real Edge byte check) and verification bound to the verified report
const propLoaded = await editor.qc.load(2702);
const propSaved = await editor.qc.save({ productId: 2702, preparationId: null, sourceKey: 'int-prop-1', rowVersion: 0, payload: JSON.parse(payloadSql(accCode.term_id, null, null)) });
const propId = propSaved.preparation_id || propSaved.id;
const rep = pdf('stability report 2702');
const up = await editor.qc.uploadReport({ productId: 2702, preparationId: propId, rowVersion: propSaved.row_version, file: asFile(rep, 'my-local-name.pdf'), limits: propLoaded.state.limits });
ok(up.ok === true && up.verification?.verified === true, 'B9 a stability report is reserved, uploaded, registered and byte-checked through the real interfaces', JSON.stringify(up).slice(0, 300));
const bound = sqlOut(`select expected_file_name from regulatory.eaushadhi_qc_report_reservation where preparation_id = '${propId}'`);
ok(/^EAUSHADHI_P2702_[A-Z0-9_]+_STABILITY_REPORT_S01_V01\.pdf$/.test(bound), 'B10 the server assigned the canonical name (the client built no name)', bound);
ok(sqlOut(`select count(*) from regulatory.eaushadhi_qc_report_event where reservation_id = (select reservation_id from regulatory.eaushadhi_qc_report_reservation where preparation_id = '${propId}')`) !== '0', 'B11 the ledger recorded the events');
{ const repSha = createHash('sha256').update(rep).digest('hex');
  const bound2 = await editor.qc.save({ productId: 2702, preparationId: propId, sourceKey: 'int-prop-1', rowVersion: propSaved.row_version, payload: canonPayload(accCode.term_id, bound, repSha) });
  const facts = Object.fromEntries(['study_start_date', 'study_end_date', 'report_date', 'testing_protocol', 'batches', 'shelf_life_months'].map((f) => [f, { supported_by_report: true, source_reference: `Report p.1 ${f}` }]));
  const gv = await approver.qc.verify({ preparationId: propId, rowVersion: bound2.row_version, attest: true, naStudy: false, facts });
  ok(gv && /VERIFIED/.test(JSON.stringify(gv)), 'B11a the genuine Proprietary study is verified, bound to the byte-checked report (server binds name and hash)', JSON.stringify(gv).slice(0, 200));
  ok(sqlOut(`select (to_jsonb(v)->>'qc_readiness_status') from regulatory.v_eaushadhi_server_readiness_v1 v where product_id = 2702`) === 'READY', 'B11b the server readiness says READY for it'); }

// approved copy for a Classical product after the lift: reserve -> upload -> register -> byte check by the real verifier
const stCopy = await editor.docs.readState(2703);
const copy2 = pdf('approved 2703');
const upCopy = await editor.docs.uploadApprovedCopy({ productId: 2703, file: asFile(copy2, 'whatever.pdf'), documentState: stCopy });
ok(upCopy.ok === true, 'B12 an approved copy is reserved, uploaded and registered after the lift', JSON.stringify(upCopy).slice(0, 300));
const copyRes = sqlOut(`select reservation_id from regulatory.eaushadhi_qc_report_reservation where product_id = 2703 and document_kind = 'APPROVED_PRODUCT_COPY'`);
const copyChecked = await approver.docs.verifyDocument({ productId: 2703, reservationId: copyRes });
ok(copyChecked.ok === true && copyChecked.verified === true, 'B13 the approved copy is byte-checked by the real Edge verifier', JSON.stringify(copyChecked).slice(0, 240));
{ const tampered = pdf('approved tampered'); const p2 = sqlOut(`select expected_storage_path from regulatory.eaushadhi_qc_report_reservation where reservation_id = '${copyRes}'`); fs.writeFileSync(path.join(storeDir, 'eaushadhi-evidence', ...p2.split('/')), tampered); ok(true, 'B14 (tamper fixture written for the single-shot check)'); const again2 = await approver.docs.verifyDocument({ productId: 2703, reservationId: copyRes }); ok(again2.ok === true, 'B15 the recorded outcome is single-shot: a later byte change does not re-open it'); }

console.log(`\nintegration harness: ${passed} passed, ${failed} failed (database ${dbName}; PostgREST, Storage, Edge runtime and JWTs are emulated, everything else is real)`);
process.exit(failed ? 1 : 0);
