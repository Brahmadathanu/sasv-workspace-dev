// Standalone Debtor KYC module entry (Electron and PWA). It reads ONE capability contract, mounts the shared workbench and never
// requests an Executive Intelligence dataset: a KYC-only account needs no EI entry. Access is re-read on return to the tab and after
// any server refusal, so a granted or revoked right is reflected without a reload.
import { supabase } from "./supabaseClient.js";
import { Platform } from "./platform.js";
import { mountDebtorKycWorkbench } from "./debtor-kyc-workbench.js?v=20261215-kyc11";
import { kycAccessFromResponse, rightsSignature, noRights, hasAnyRight } from "./debtor-kyc-access.js?v=20261215-kyc11";

const root = document.getElementById("kycRoot");
const message = (title, text) => {
  root.setAttribute("aria-busy", "false");
  root.innerHTML = `<div class="kyc-denied" role="alert"><h1></h1><p></p><button type="button" class="kyc-btn" id="kycHome">HOME</button></div>`;
  root.querySelector("h1").textContent = title; root.querySelector("p").textContent = text;
  document.getElementById("kycHome").onclick = () => Platform.goHome();
};

async function readAccess() {
  const { data: { session } = {} } = await supabase.auth.getSession();
  if (!session) return { status: "nosession", rights: noRights() };
  const { data, error } = await supabase.rpc("ei_capabilities");
  return kycAccessFromResponse(data, error);
}

(async function init() {
  const first = await readAccess();
  if (first.status === "nosession") { if (Platform.isElectron) window.location.href = "/login.html"; else Platform.goHome(); return; }
  if (first.status !== "ok") {
    message("Debtor KYC", first.status === "denied" ? "You do not have permission to open Debtor KYC." : "Could not verify your access. Please refresh the page or try again shortly.");
    return;
  }
  let current = first.rights;
  let workbench;
  const read = async (name, args) => { const { data, error } = await supabase.rpc(name, args); if (error) throw error; return data; };
  const reread = async () => {
    const next = await readAccess();
    if (next.status === "nosession") { Platform.goHome(); return null; }
    // A failed re-read (offline) keeps what was granted: the server enforces every request regardless.
    if (next.status === "error" || next.status === "unavailable") return current;
    if (rightsSignature(next.rights) !== rightsSignature(current)) { current = next.rights; if (!hasAnyRight(current)) { workbench.setRights(current); return current; } }
    return next.rights;
  };
  // Deep links from Executive Intelligence: #unclassified opens the unclassified partition, #tools the first management section the person may use.
  const deep = window.location.hash;
  const initialSection = deep === "#tools" ? (current.master?.view ? "masters" : current.commercial?.view ? "commercial" : "register") : undefined;
  workbench = mountDebtorKycWorkbench(root, { read, rights: current, mode: "page", initialSection, initial: deep === "#unclassified" ? { partition: "unclassified" } : undefined, onHome: () => Platform.goHome(), onDenied: reread });
  root.setAttribute("aria-busy", "false");
  let last = Date.now();
  const refresh = async () => { if (Date.now() - last < 30000) return; last = Date.now(); const next = await reread(); if (next) workbench.setRights(next); };
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") refresh(); });
  window.addEventListener("focus", refresh);
  supabase.auth.onAuthStateChange?.((event) => { if (event === "SIGNED_OUT") Platform.goHome(); });
})();
