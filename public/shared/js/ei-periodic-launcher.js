// Executive Intelligence → Periodic Reporting launcher. A separate, additive module: it reads the SAME server capability contract
// (ei_capabilities) the EI controller uses, reveals the header trigger for people allowed to enter Executive Intelligence, and mounts the drawer.
// It never touches the seven lenses and registers nothing as an application module.
import { supabase } from "./supabaseClient.js";
import { capabilitiesFromResponse, capabilitySignature, kycOnly } from "./ei-capabilities.js?ei-r8=2";
import { mountPeriodicDrawer, canOpenPeriodic } from "./ei-periodic-drawer.js?v=20261217-pr3";

const trigger = document.getElementById("openPeriodic");
let caps = null, lastRead = 0, sig = "";
async function read() {
  lastRead = Date.now();
  const { data: { session } = {} } = await supabase.auth.getSession();
  if (!session) return null;
  const { data, error } = await supabase.rpc("ei_capabilities");
  const r = capabilitiesFromResponse(data, error);
  return r.status === "ok" ? r.caps : r.status === "denied" ? false : undefined; // undefined: unverifiable, keep what was granted
}
if (trigger) {
  const drawer = mountPeriodicDrawer({ trigger, getCaps: () => caps, kycOnly });
  const apply = async () => {
    const next = await read();
    if (next === undefined) return;
    caps = next || null;
    const ok = canOpenPeriodic(caps, kycOnly);
    trigger.hidden = !ok;
    if (!ok) drawer.close({ restore: false });
    else if (sig && capabilitySignature(caps) !== sig) drawer.refresh();
    sig = caps ? capabilitySignature(caps) : "";
  };
  apply();
  const again = () => { if (document.visibilityState === "visible" && Date.now() - lastRead > 30000) apply(); };
  document.addEventListener("visibilitychange", again); window.addEventListener("focus", again);
  supabase.auth.onAuthStateChange?.((event) => { if (event === "SIGNED_OUT") { caps = null; trigger.hidden = true; drawer.close({ restore: false }); } else if (event === "SIGNED_IN") apply(); });
}
