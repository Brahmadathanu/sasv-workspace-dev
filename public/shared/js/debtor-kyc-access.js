// Debtor KYC capability contract for the shared workbench (standalone module AND Executive Intelligence shortcut). DOM-free.
//
// The ONLY source of truth is the server's `ei_capabilities()` result. For the standalone module the EI `entry` flag is irrelevant:
// the server derives specialized.kyc from module:debtor-kyc (or from the EI grant) and never lets the standalone grant imply EI entry
// or a lens. This module adds no permission of its own; anything missing or not strictly `true` is denied (fail closed).
import { isPermissionDenied } from "./ei-capabilities.js";

export const KYC_MODULE_TARGET = "module:debtor-kyc";
export const noRights = () => ({ view: false, edit: false, lifecycle: false, balance: false });

const isObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);

// ei_capabilities() payload -> the four rights the workbench renders from. Edit needs view; lifecycle needs edit;
// the balance column needs the server's debtor_balance control (Finance-backed), never inferred from KYC alone.
export function kycRightsFromCapabilities(data) {
  if (!isObject(data) || !isObject(data.specialized)) return noRights();
  const kyc = data.specialized.kyc;
  const view = isObject(kyc) && kyc.view === true;
  const edit = view && kyc.edit === true;
  const controls = isObject(data.controls) ? data.controls : {};
  return { view, edit, lifecycle: edit && controls.debtor_lifecycle === true, balance: view && controls.debtor_balance === true };
}

// Adapter for Executive Intelligence, whose own contract (workspaceRights) already folds EI entry into each right.
export function kycRightsFromWorkspace(rights) {
  const view = !!rights?.kyc?.view;
  const edit = view && !!rights.kyc.edit;
  return { view, edit, lifecycle: edit && !!rights.lifecycle, balance: view && !!rights.balance };
}

// -> { status: "ok" | "denied" | "unavailable" | "error", rights }
export function kycAccessFromResponse(data, error) {
  if (error) {
    const code = String(error.code || error.status || "");
    const status = code === "42883" || code === "PGRST202" || code === "404" ? "unavailable" : isPermissionDenied(error) ? "denied" : "error";
    return { status, rights: noRights() };
  }
  const rights = kycRightsFromCapabilities(data);
  return { status: rights.view ? "ok" : "denied", rights };
}

export const rightsSignature = (rights) => `${+!!rights.view}${+!!rights.edit}${+!!rights.lifecycle}${+!!rights.balance}`;
