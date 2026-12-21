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
/** A verified exporter from an authenticated user object (the Supabase auth user), or { name: null }. Display name first, then the verified e-mail; both only for the expected user. */
export function exporterFromUser(user, expectedId = null) {
  if (!user || typeof user !== "object" || !user.id) return { name: null, at: new Date() };
  if (expectedId && String(user.id) !== String(expectedId)) return { name: null, at: new Date() };
  const meta = user.user_metadata && typeof user.user_metadata === "object" ? user.user_metadata : {};
  return { name: clean(meta.full_name) || clean(meta.name) || clean(user.email), at: new Date() };
}
/** Resolve the exporter at export time from the server-verified session (auth.getUser verifies the token with the server). Never throws. */
export async function resolveExporter(supabase, expectedId = null) {
  try {
    const { data } = await supabase.auth.getUser();
    const r = exporterFromUser(data?.user, expectedId);
    return { ...r, at: new Date() };
  } catch { return { name: null, at: new Date() }; }
}
/** The footer line. The exporter object carries the name (or null) and the export instant; nothing else is ever printed. */
export function footerText(exporter) {
  const e = exporter && typeof exporter === "object" ? exporter : {};
  return `Exported by: ${clean(e.name) || "name not verified"} | ${exportStamp(e.at || new Date())}`;
}
