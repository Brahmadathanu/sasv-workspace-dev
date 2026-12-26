// Periodic Reporting — export footer: the actual export time (IST) and nothing else.
// Circulated reports carry no exporter identity (owner decision, issue #641): only the export time is handed to the drawing code.
const IST = "Asia/Kolkata";

/** "21 Dec 2026, 02:35 PM IST" for the given instant (the export time, not the report period, the server time or a cached timestamp). */
export function exportStamp(at = new Date()) {
  const d = at instanceof Date ? at : new Date(at);
  if (!Number.isFinite(d.getTime())) return "time unavailable";
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: IST, day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.day} ${p.month} ${p.year}, ${p.hour}:${p.minute} ${String(p.dayPeriod || "").toUpperCase()} IST`;
}

/** The footer line of every export. */
export function footerText(exportedAt) {
  return `Exported on ${exportStamp(exportedAt || new Date())}`;
}
