// Periodic Reporting — export footer: the verified exporter and the actual export time (IST).
// The exporter is the signed-in user who performs the export, resolved from the authenticated session at export time. It is never the report issuer,
// a typed name, or an unrelated account. When no verified name can be established the footer says so instead of attributing the export to anyone.
const IST = "Asia/Kolkata";

/** "21 Dec 2026, 02:35 PM IST" for the given instant (the export time, not the report period, the server time or a cached timestamp). */
export function exportStamp(at = new Date()) {
  const d = at instanceof Date ? at : new Date(at);
  if (!Number.isFinite(d.getTime())) return "time unavailable";
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: IST, day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.day} ${p.month} ${p.year}, ${p.hour}:${p.minute} ${String(p.dayPeriod || "").toUpperCase()} IST`;
}

const clean = (v) => (typeof v === "string" && v.trim() ? v.trim().replace(/\s+/g, " ") : null);
/** The verified account of an authenticated user object (the Supabase auth user): id and e-mail only. User-editable profile metadata is never used as a name. */
export function exporterFromUser(user, expectedId = null) {
  if (!user || typeof user !== "object" || !user.id) return { id: null, name: null, at: new Date() };
  if (expectedId && String(user.id) !== String(expectedId)) return { id: null, name: null, at: new Date() };
  return { id: String(user.id), name: clean(user.email), at: new Date() };
}
export const STAFF_CONTEXT_VIEW = "v_current_user_staff_context";
/**
 * Resolve the exporter at export time. Identity comes from auth.getUser(), which the auth server verifies (the session cache is not trusted), and must be the signed-in
 * user of this page. The display name is the staff-master name for that verified account (the user-scoped staff context view, accepted only when its user_id is the
 * verified id); without one the verified e-mail is used, and without that the footer says the name is not verified. Never throws.
 */
export async function resolveExporter(supabase, expectedId = null) {
  try {
    const { data } = await supabase.auth.getUser();
    const r = exporterFromUser(data?.user, expectedId);
    if (!r.id) return { ...r, at: new Date() };
    try {
      const q = await supabase.from(STAFF_CONTEXT_VIEW).select("user_id, full_name").eq("user_id", r.id).maybeSingle();
      const row = q && !q.error ? q.data : null;
      if (row && String(row.user_id) === r.id && clean(row.full_name)) return { id: r.id, name: clean(row.full_name), at: new Date() };
    } catch { /* the staff context is optional; the verified e-mail remains */ }
    return { ...r, at: new Date() };
  } catch { return { id: null, name: null, at: new Date() }; }
}
/** The footer line. The exporter object carries the name (or null) and the export instant; nothing else is ever printed. */
export function footerText(exporter) {
  const e = exporter && typeof exporter === "object" ? exporter : {};
  return `Exported by: ${clean(e.name) || "name not verified"} | ${exportStamp(e.at || new Date())}`;
}
