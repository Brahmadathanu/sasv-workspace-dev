// Executive Intelligence R8 permission contract (client side). DOM-free and deterministic.
//
// The ONLY source of truth is the server's `ei_capabilities()` result (see docs/executive-intelligence-r2/EI_ACCESS_GOVERNANCE_CLIENT_CONTRACT.md).
// This module normalises that one response. It adds no permission system of its own, calls no RPC and invents no rights:
// anything missing, malformed or not strictly `true` is denied (fail closed). Hiding a control is a convenience; every server
// contract still enforces its own authorisation.

// Response key -> client lens (tab) id. Order is the navigation order.
export const LENS_TABS = Object.freeze([
  ["overview", "overview"],
  ["finance", "finance"],
  ["sales", "sales"],
  ["materials", "inventory"],
  ["finished_goods", "finished-goods"],
  ["production", "production"],
  ["alerts", "alerts"],
]);
export const SPECIALIZED_KEYS = Object.freeze(["kyc", "commercial", "lifecycle", "master", "identity", "audit", "export", "amendment", "kyc_export"]);
export const SOURCE_SECTIONS = Object.freeze(["finance", "finished_goods", "materials", "production", "sales"]);
// Which source section feeds each lens when a lens is its own data source.
export const LENS_SOURCE = Object.freeze({ finance: "finance", sales: "sales", inventory: "materials", "finished-goods": "finished_goods", production: "production" });
// Admin Console labels of the assignable targets (all prefixed "Executive Intelligence — "); used by the contract tests.
export const TARGETS = Object.freeze({
  "lenses.overview": ["role:ei-lens-overview", "Overview"], "lenses.materials": ["role:ei-lens-materials", "Materials Inventory"],
  "lenses.finished_goods": ["role:ei-lens-finished-goods", "Finished Goods"], "lenses.production": ["role:ei-lens-production", "Production Performance"],
  "lenses.sales": ["role:ei-lens-sales", "Sales Performance"], "lenses.finance": ["role:ei-lens-finance", "Finance"],
  "lenses.alerts": ["role:ei-lens-alerts", "Management Alerts"], "specialized.kyc": ["role:ei-debtor-kyc", "Debtor KYC"],
  "specialized.commercial": ["role:ei-debtor-commercial", "Debtor commercial terms"],
  "specialized.lifecycle": ["role:ei-debtor-lifecycle", "Debtor lifecycle and verification"],
  "specialized.master": ["role:ei-debtor-master", "Debtor classification master"],
  "specialized.identity": ["role:ei-debtor-identity", "Debtor identity and aliases"],
  "specialized.audit": ["role:ei-debtor-audit", "Debtor audit history"], "specialized.export": ["role:ei-export", "Data export"],
  "specialized.amendment": ["role:ei-debtor-amendment", "Debtor KYC — Verified Profile Amendment"], "specialized.kyc_export": ["role:ei-debtor-export", "Debtor KYC — Export"],
});

const flag = (row) => ({ view: row?.view === true, edit: row?.edit === true && row?.view === true });
const isObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);

export function emptyCapabilities() {
  return {
    entry: { view: false, edit: false }, scope: "all",
    lenses: Object.fromEntries(LENS_TABS.map(([key]) => [key, { view: false, edit: false }])),
    specialized: Object.fromEntries(SPECIALIZED_KEYS.map((key) => [key, { view: false, edit: false }])),
    allowed_source_sections: [],
    controls: { finance_export: false, debtor_lifecycle: false, debtor_balance: false },
    alert_handling_supported: false,
  };
}

// Normalise one ei_capabilities() response. Without EI entry nothing else is honoured, whatever the other flags say.
export function normalizeCapabilities(data) {
  const caps = emptyCapabilities();
  if (!isObject(data) || data.entry?.view !== true) return caps;
  caps.entry = flag(data.entry);
  caps.scope = typeof data.scope === "string" ? data.scope : "all";
  for (const [key] of LENS_TABS) caps.lenses[key] = flag(data.lenses?.[key]);
  for (const key of SPECIALIZED_KEYS) caps.specialized[key] = flag(data.specialized?.[key]);
  caps.allowed_source_sections = Array.isArray(data.allowed_source_sections)
    ? SOURCE_SECTIONS.filter((section) => data.allowed_source_sections.includes(section)) : [];
  const controls = isObject(data.controls) ? data.controls : {};
  caps.controls = { finance_export: controls.finance_export === true, debtor_lifecycle: controls.debtor_lifecycle === true, debtor_balance: controls.debtor_balance === true };
  caps.alert_handling_supported = data.alert_handling_supported === true;
  return caps;
}

// A permission refusal from any request: Postgres 42501 or an HTTP 403 for the authenticated caller.
export const isPermissionDenied = (error) => !!error && (String(error.code) === "42501" || Number(error.status) === 403 || /permission denied|not authori[sz]ed|forbidden/i.test(String(error.message || "")));

// -> { status: "ok" | "denied" | "unavailable" | "error", caps }. Only status "ok" with entry.view opens the module.
export function capabilitiesFromResponse(data, error) {
  if (error) {
    const code = String(error.code || error.status || "");
    const status = code === "42883" || code === "PGRST202" || code === "404" ? "unavailable" : isPermissionDenied(error) ? "denied" : "error";
    return { status, caps: emptyCapabilities() };
  }
  const caps = normalizeCapabilities(data);
  return { status: caps.entry.view ? "ok" : "denied", caps };
}

export const canLensKey = (caps, key) => !!caps?.entry?.view && caps.lenses?.[key]?.view === true;
export function canLens(caps, tabId) {
  const row = LENS_TABS.find(([, id]) => id === tabId);
  return !!row && canLensKey(caps, row[0]);
}
export const visibleTabIds = (caps) => LENS_TABS.map(([, id]) => id).filter((id) => canLens(caps, id));
export const canSource = (caps, section) => !!caps?.entry?.view && caps.allowed_source_sections.includes(section);

// First lens a person may open. `preferred` wins when it is permitted (Overview normally leads).
export function landingTab(caps, preferred = "overview") {
  const tabs = visibleTabIds(caps);
  return tabs.includes(preferred) ? preferred : tabs[0] || null;
}

// The Debtor KYC workspace is entered from any of its own rights. It never depends on Finance or an analytical lens.
export const canEnterKyc = (caps) => !!caps?.entry?.view && ["kyc", "commercial", "master"].some((key) => caps.specialized[key].view);
export const kycOnly = (caps) => canEnterKyc(caps) && visibleTabIds(caps).length === 0;
export const hasAnyAccess = (caps) => !!caps?.entry?.view && (visibleTabIds(caps).length > 0 || canEnterKyc(caps));

// The shape the Debtor workspace consumes. Each right is separate; none implies another.
export function workspaceRights(caps) {
  const s = caps?.specialized || {};
  const right = (key) => ({ view: !!caps?.entry?.view && !!s[key]?.view, edit: !!caps?.entry?.view && !!s[key]?.edit && !!s[key]?.view });
  return {
    kyc: right("kyc"), commercial: right("commercial"), master: right("master"), identity: right("identity"), audit: right("audit"), amendment: right("amendment"),
    kycExport: !!caps?.entry?.view && !!(s.kyc_export?.view || s.kyc_export?.edit),
    lifecycle: !!caps?.controls?.debtor_lifecycle,
    balance: !!caps?.controls?.debtor_balance,
    finance: canLensKey(caps, "finance"),
  };
}

// A stable signature of everything that can change what is shown, to detect a grant or a revoke between two reads.
export const capabilitySignature = (caps) => JSON.stringify([
  caps.entry, LENS_TABS.map(([key]) => caps.lenses[key]), SPECIALIZED_KEYS.map((key) => caps.specialized[key]),
  caps.allowed_source_sections, caps.controls,
]);

// Rights that existed in `before` and are gone in `after`: callers discard locally held data for these.
export function lostRights(before, after) {
  const lost = new Set();
  for (const [key, id] of LENS_TABS) if (canLensKey(before, key) && !canLensKey(after, key)) lost.add(id);
  for (const key of SOURCE_SECTIONS) if (canSource(before, key) && !canSource(after, key)) lost.add(`source:${key}`);
  for (const key of SPECIALIZED_KEYS) if (before?.specialized?.[key]?.view && !after.specialized[key].view) lost.add(`specialized:${key}`);
  if (before?.controls?.finance_export && !after.controls.finance_export) lost.add("control:finance_export");
  if (before?.controls?.debtor_balance && !after.controls.debtor_balance) lost.add("control:debtor_balance");
  if (before?.entry?.view && !after.entry.view) lost.add("entry");
  return lost;
}
