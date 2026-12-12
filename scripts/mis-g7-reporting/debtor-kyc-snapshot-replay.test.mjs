// Replays the Debtor KYC repository migrations on an ephemeral, non-production PostgreSQL started by the repository harness.
// Proves the snapshot reproduces the deployed contract from the previous repository baseline (11-argument register) and that
// the registration migration is idempotent. Skipped when no local PostgreSQL binaries are available. Never touches production.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

// Self-contained ephemeral server on a loopback TCP port (works on Windows and Linux; never a shared or production database).
function findBin() {
  const cands = [process.env.PG_BIN, ...(fs.existsSync("/usr/lib/postgresql") ? fs.readdirSync("/usr/lib/postgresql").sort().reverse().map((v) => `/usr/lib/postgresql/${v}/bin`) : []),
    ...(process.env.PATH || "").split(path.delimiter)].filter(Boolean);
  return cands.find((b) => ["initdb", "initdb.exe"].some((x) => fs.existsSync(path.join(b, x)))) || null;
}
function startPg() {
  const bin = findBin();
  if (!bin || (process.getuid && process.getuid() === 0)) return null;
  const bx = (c) => path.join(bin, c);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kyc-replay-"));
  const data = path.join(dir, "data"), port = String(30000 + Math.floor(Math.random() * 20000));
  let r = spawnSync(bx("initdb"), ["-D", data, "-A", "trust", "-U", "postgres", "--no-sync"], { encoding: "utf8" });
  if (r.status !== 0) return null;
  r = spawnSync(bx("pg_ctl"), ["-D", data, "-o", `-p ${port} -c listen_addresses=127.0.0.1 -c fsync=off${process.platform === "win32" ? "" : ` -c unix_socket_directories=${dir}`}`, "-l", path.join(dir, "log"), "-w", "start"], { stdio: "ignore" }); // stdio ignored: the daemon must not inherit a pipe we wait on
  if (r.status !== 0) return null;
  const psql = (db, script) => { const x = spawnSync(bx("psql"), ["-h", "127.0.0.1", "-p", port, "-U", "postgres", "-d", db, "-X", "-A", "-t", "-q", "-v", "ON_ERROR_STOP=1"], { input: script, encoding: "utf8" }); return { out: (x.stdout || "").trim(), err: (x.stderr || "").trim(), status: x.status }; };
  return { psql, createDb: (n) => spawnSync(bx("createdb"), ["-h", "127.0.0.1", "-p", port, "-U", "postgres", n]),
    stop() { spawnSync(bx("pg_ctl"), ["-D", data, "-m", "immediate", "-w", "stop"]); fs.rmSync(dir, { recursive: true, force: true }); } };
}

const mig = (n) => fs.readFileSync(new URL("../../supabase/migrations/" + n + ".sql", import.meta.url), "utf8");
const fix = (n) => fs.readFileSync(new URL("../../supabase/tests/mis_g7/debtor_kyc/" + n, import.meta.url), "utf8");
const SNAPSHOT = "20261212150000_debtor_kyc_live_contract_snapshot";
const REGISTRATION = "20261212151000_debtor_kyc_module_registration";
const LIVE_PROSRC_MD5 = { ei_has_capability: "8a1b0d4ba7f03e06273816b6821f0c1f", ei_debtor_register_page: "ade4462f3b34ccb196cb51c1ec729eb7" };
const sig16 = "text,integer,integer,text,integer,integer,bigint,bigint,bigint,text,bigint,text,text,text,text[],text";

test("snapshot and registration migrations replay on a non-production database", { timeout: 240000 }, (t) => {
  const pg = startPg();
  if (!pg) return t.skip("no local PostgreSQL binaries");
  try {
    const db = "kyc_snapshot_replay";
    pg.createDb(db);
    const run = (sql) => { const r = pg.psql(db, sql); assert.equal(r.status, 0, r.err); return r.out; };
    run(fix("baseline.sql"));
    run(mig("20261127144051_ei_r8_finance_ageing"));
    run(fix("capture.sql"));
    for (const n of ["20261128084946_ei_r8_debtor_kyc_canonical", "20261128153420_ei_r8_state_sorting",
      "20261129081907_ei_r8_kyc_canonical_refinement", "20261129082939_ei_r8_kyc_register_permission_fix", "20261129085156_ei_r8_kyc_structured_fields"]) run(mig(n));
    // Previous repository baseline of the authorisation function: present, with the live ACL (authenticated + service_role).
    run(`CREATE OR REPLACE FUNCTION app_private.ei_has_capability(p_target text, p_mode text DEFAULT 'view'::text) RETURNS boolean LANGUAGE sql STABLE SET search_path TO 'pg_catalog' AS $$SELECT false$$;
         REVOKE ALL ON FUNCTION app_private.ei_has_capability(text,text) FROM PUBLIC, anon; GRANT EXECUTE ON FUNCTION app_private.ei_has_capability(text,text) TO authenticated, service_role;`);
    const acl = (sig) => run(`select coalesce((select array_to_string(proacl,',') from pg_proc where oid='${sig}'::regprocedure),'')`);
    const aclHas = (a, role) => a.split(",").some((x) => x.startsWith(role + "="));
    const registers = () => run("select count(*) from pg_proc where proname='ei_debtor_register_page' and pronamespace='public'::regnamespace");
    assert.equal(run("select oid::regprocedure::text from pg_proc where proname='ei_debtor_register_page'"), "ei_debtor_register_page(text,integer,integer,text,integer,integer,bigint,bigint,bigint,text,bigint)", "previous baseline is the 11-argument register");
    const capAclBefore = acl("app_private.ei_has_capability(text,text)");

    run(mig(SNAPSHOT));

    assert.equal(registers(), "1", "exactly one canonical register signature remains");
    assert.equal(run("select oid::regprocedure::text from pg_proc where proname='ei_debtor_register_page'"), `ei_debtor_register_page(${sig16})`);
    const regAcl = acl(`public.ei_debtor_register_page(${sig16})`);
    assert.ok(aclHas(regAcl, "authenticated") && aclHas(regAcl, "postgres"), regAcl);
    for (const role of ["anon", "service_role", ""]) assert.equal(aclHas(regAcl, role), false, `no execute for ${role || "PUBLIC"}: ${regAcl}`);
    assert.equal(acl("app_private.ei_has_capability(text,text)"), capAclBefore, "authorisation function ACL preserved");
    for (const [name, md5] of Object.entries(LIVE_PROSRC_MD5)) {
      assert.equal(run(`select md5(prosrc) from pg_proc where proname='${name}' and pronamespace in ('public'::regnamespace,'app_private'::regnamespace)`), md5, `${name} body must equal the accepted live body`);
    }
    const attrs = run(`select prosecdef, provolatile, proconfig::text from pg_proc where oid='public.ei_debtor_register_page(${sig16})'::regprocedure`);
    assert.equal(attrs, 't|s|{"search_path=pg_catalog, public"}');

    run(mig(SNAPSHOT)); // idempotent replay
    assert.equal(registers(), "1");
    assert.equal(acl(`public.ei_debtor_register_page(${sig16})`), regAcl);

    // Server contract for intentional clearing, on the repository's own ei_debtor_save: absent key keeps, JSON null stores NULL, stale revision refuses.
    const asActor = (n, sql) => run(`select fixture.claim(${n}); set role authenticated; ${sql}; reset role;`);
    const debtorId = run("select min(id) from public.ei_debtor");
    const save = (rev, profile, reason) => `select public.ei_debtor_save(${debtorId},${rev},null,${profile === null ? "null" : `'${profile}'::jsonb`},'SAVE','${reason}')`;
    asActor(1, save(0, '{"phone":"9876543210","email":"seed@example.com","contact_person":"Seed"}', "seed"));
    const row = () => run(`select phone||'|'||coalesce(email,'~')||'|'||coalesce(contact_person,'~')||'|'||revision from public.ei_debtor_kyc where debtor_id=${debtorId}`);
    assert.equal(row(), "9876543210|seed@example.com|Seed|1");
    asActor(1, save(1, '{"phone":null}', "clear"));
    assert.equal(run(`select coalesce(phone,'~')||'|'||email||'|'||contact_person||'|'||revision from public.ei_debtor_kyc where debtor_id=${debtorId}`), "~|seed@example.com|Seed|2", "JSON null stored a genuine NULL; omitted fields were kept");
    asActor(1, save(2, '{"locality":"Only"}', "other"));
    assert.equal(run(`select coalesce(phone,'~')||'|'||email from public.ei_debtor_kyc where debtor_id=${debtorId}`), "~|seed@example.com", "an omitted field is never touched");
    const stale = pg.psql(db, `select fixture.claim(1); set role authenticated; ${save(1, '{"phone":null}', "stale")};`);
    assert.notEqual(stale.status, 0); assert.match(stale.err, /40001|revision|changed/i, "a stale revision is refused");

    // Registration: replay against the live catalogue shape (tables and constraints as observed read-only in production).
    run(`CREATE TABLE IF NOT EXISTS public.app_nav_sections(key text primary key); INSERT INTO public.app_nav_sections VALUES ('admin') ON CONFLICT DO NOTHING;
      CREATE TABLE IF NOT EXISTS public.permission_targets(key text primary key);
      ALTER TABLE public.permission_targets ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'module', ADD COLUMN IF NOT EXISTS label text NOT NULL DEFAULT '', ADD COLUMN IF NOT EXISTS sort_order int NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS is_assignable boolean NOT NULL DEFAULT true, ADD COLUMN IF NOT EXISTS meta jsonb NOT NULL DEFAULT '{}', ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
      CREATE TABLE public.app_modules(module_key text primary key, target_key text not null unique references public.permission_targets(key), label text not null, description text, section_key text references public.app_nav_sections(key), sort_order int not null default 0, icon_key text, is_active boolean not null default true, is_assignable boolean not null default true, show_in_navigation boolean not null default true, min_nav_mode text not null check (min_nav_mode in ('view','edit','read')), created_at timestamptz not null default now(), updated_at timestamptz not null default now());
      CREATE TABLE public.app_module_clients(module_key text not null references public.app_modules(module_key) on delete cascade, client_key text not null check (client_key in ('electron','pwa')), route_path text not null, nav_enabled boolean not null default true, launch_mode text not null default 'direct' check (launch_mode in ('direct','router')), created_at timestamptz not null default now(), updated_at timestamptz not null default now(), primary key(module_key,client_key));`);
    run(mig(REGISTRATION)); run(mig(REGISTRATION));
    assert.equal(run("select count(*) from public.app_modules where module_key='debtor-kyc'"), "1");
    assert.equal(run("select string_agg(client_key||'='||route_path, ',' order by client_key) from public.app_module_clients where module_key='debtor-kyc'"), "electron=public/shared/debtor-kyc.html,pwa=public/shared/debtor-kyc.html");
    assert.equal(run("select count(*) from public.permission_targets where key='module:debtor-kyc'"), "1");
  } finally { pg.stop(); }
});
