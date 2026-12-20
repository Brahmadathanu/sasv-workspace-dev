// Target-safety rules of the EA-SERVER regression runner. Pure functions: no I/O, no connection. The runner applies
// classifyTarget() BEFORE it spawns any process that could connect, and isDisposableCatalog() on the cluster's own
// catalog before it creates its throw-away database.
export const PROD_REF = 'qhmoqtxpeasamtlxaoak';
export const CONFIRM_ENV = 'EAUSHADHI_TEST_PG_CONFIRM_DISPOSABLE';
export const CONFIRM_VALUE = 'I_CONFIRM_THIS_CLUSTER_IS_DISPOSABLE';
const HOSTED = /supabase\.(co|com|net|in)|pooler|amazonaws\.com|rds\.|azure|googleapis|neon\.tech|render\.com|railway\.app|fly\.dev|aivencloud|cockroach|timescale/i;

// Returns { ok, kind, reason }. kind: 'socket' | 'loopback' | 'confirmed-remote'. Anything unrecognised is refused.
export function classifyTarget(url, env = {}) {
  if (!url || typeof url !== 'string') return { ok: false, reason: 'EAUSHADHI_TEST_PG_URL is not set. The runner never defaults to a database; point it at a disposable cluster.' };
  if (HOSTED.test(url) || url.includes(PROD_REF)) return { ok: false, reason: 'the URL looks like a hosted Supabase / production database.' };
  const m = url.match(/^postgres(?:ql)?:\/\/(?:[^@/?]*@)?([^/?]*)(\/[^?]*)?(\?.*)?$/i);
  if (!m) return { ok: false, reason: 'EAUSHADHI_TEST_PG_URL is not a postgres:// URL' };
  const hostPart = m[1];
  const query = new URLSearchParams((m[3] || '').replace(/^\?/, ''));
  if (hostPart === '') {
    const h = query.get('host') || '';
    if (h.startsWith('/')) return { ok: true, kind: 'socket' };
    if (h === '' ) return { ok: true, kind: 'socket' };   // libpq default local socket
    return classifyHost(h, env);
  }
  if (query.get('host')) return { ok: false, reason: 'ambiguous target: both an authority host and a host= parameter were given.' };
  return classifyHost(hostPart.replace(/:\d+$/, '').replace(/^\[|\]$/g, ''), env);
}
function classifyHost(host, env) {
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return { ok: true, kind: 'loopback' };
  if (env[CONFIRM_ENV] === CONFIRM_VALUE) return { ok: true, kind: 'confirmed-remote' };
  return { ok: false, reason: `host "${host}" is not a local socket or loopback address; set ${CONFIRM_ENV}=${CONFIRM_VALUE} only for a cluster that is genuinely disposable.` };
}

// The SQL the runner executes (read-only) against the admin database to positively identify a plain, disposable PostgreSQL
// cluster: a Supabase project always carries these schemas / roles; the disposable test cluster carries none of them.
export const CATALOG_MARKER_SQL = `select (
    exists (select 1 from pg_namespace where nspname in ('supabase_migrations','vault','pgsodium','realtime','graphql','graphql_public','extensions'))
 or exists (select 1 from pg_roles where rolname in ('supabase_admin','supabase_auth_admin','supabase_storage_admin','supabase_read_only_user','supabase_replication_admin'))
 or exists (select 1 from pg_database where datname in ('${PROD_REF}'))
 or exists (select 1 from pg_namespace where nspname = 'regulatory')
)::int`;
// psql -At output of CATALOG_MARKER_SQL: '0' means no Supabase/production marker.
export function isDisposableCatalog(output) { return String(output).trim() === '0'; }
// The only database the runner may create or drop.
export const DB_NAME_RE = /^eaushadhi_reg_[0-9a-f]{8}$/;
