// Debtor KYC capability contract for the shared workbench (standalone module AND Executive Intelligence shortcut). DOM-free.
//
// The ONLY source of truth is the server's `ei_capabilities()` result. For the standalone module the EI `entry` flag is irrelevant:
// the server derives specialized.kyc from module:debtor-kyc (or from the EI grant) and never lets the standalone grant imply EI entry
// or a lens. This module adds no permission of its own; anything missing or not strictly `true` is denied (fail closed).
import { isPermissionDenied } from "./ei-capabilities.js?ei-r8=2";

export const KYC_MODULE_TARGET = "module:debtor-kyc";
const none = () => ({ view: false, edit: false });
// view/edit/lifecycle; amendment (verified-profile amendment), export (KYC export), master, commercial, identity and audit are the separately
// assignable rights (none implies another). Debtor KYC is strictly non-financial: there is no balance or Finance right here at all.
export const noRights = () => ({ view: false, edit: false, lifecycle: false, amendment: none(), export: false, master: none(), commercial: none(), identity: none(), audit: none() });

const isObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);

// A specialist right is strictly `view === true`; edit additionally needs view. Anything else is denied.
const specialist = (group, key) => {
  const flags = isObject(group) ? group[key] : null;
  const view = isObject(flags) && flags.view === true;
  return { view, edit: view && flags.edit === true };
};

const exportFlag = (flags) => isObject(flags) && (flags.view === true || flags.edit === true);

// ei_capabilities() payload -> the rights the workbench renders from. Edit needs view; lifecycle needs edit;
// export needs specialized.kyc_export (view or edit) on top of KYC view; amendment needs specialized.amendment.edit on top of KYC edit.
// The server already requires a Debtor KYC entry (module or EI) for every specialist right, so standalone users get exactly what is granted.
export function kycRightsFromCapabilities(data) {
  if (!isObject(data) || !isObject(data.specialized)) return noRights();
  const kyc = data.specialized.kyc;
  const view = isObject(kyc) && kyc.view === true;
  const edit = view && kyc.edit === true;
  const controls = isObject(data.controls) ? data.controls : {};
  const s = data.specialized;
  return {
    view, edit, lifecycle: edit && controls.debtor_lifecycle === true,
    amendment: edit ? specialist(s, "amendment") : none(), export: view && exportFlag(s.kyc_export),
    master: specialist(s, "master"), commercial: specialist(s, "commercial"), identity: specialist(s, "identity"), audit: specialist(s, "audit"),
  };
}

// Adapter for Executive Intelligence, whose own contract (workspaceRights) already folds EI entry into each right.
export function kycRightsFromWorkspace(rights) {
  const view = !!rights?.kyc?.view;
  const edit = view && !!rights.kyc.edit;
  const pick = (key) => ({ view: !!rights?.[key]?.view, edit: !!rights?.[key]?.view && !!rights[key].edit });
  return {
    view, edit, lifecycle: edit && !!rights.lifecycle, amendment: edit ? pick("amendment") : none(), export: view && !!rights?.kycExport,
    master: pick("master"), commercial: pick("commercial"), identity: pick("identity"), audit: pick("audit"),
  };
}

// Any right that opens a section of the workspace (the register needs `view`; masters and terms have their own).
export const hasAnyRight = (rights) => !!(rights?.view || rights?.master?.view || rights?.commercial?.view);

// -> { status: "ok" | "denied" | "unavailable" | "error", rights }
export function kycAccessFromResponse(data, error) {
  if (error) {
    const code = String(error.code || error.status || "");
    const status = code === "42883" || code === "PGRST202" || code === "404" ? "unavailable" : isPermissionDenied(error) ? "denied" : "error";
    return { status, rights: noRights() };
  }
  const rights = kycRightsFromCapabilities(data);
  return { status: hasAnyRight(rights) ? "ok" : "denied", rights };
}

const flags = (r) => `${+!!r?.view}${+!!r?.edit}`;
export const rightsSignature = (rights) => `${+!!rights.view}${+!!rights.edit}${+!!rights.lifecycle}${+!!rights.export}-${flags(rights.amendment)}${flags(rights.master)}${flags(rights.commercial)}${flags(rights.identity)}${flags(rights.audit)}`;
