// Debtor KYC structured-field rules (client side). DOM-free.
//
// These mirror the server's normalisation so a person sees a precise message before saving. The server stays authoritative: its
// 22023 / 23514 refusals are shown inline too. Nothing here title-cases, abbreviates or otherwise rewrites a business name, and no
// third address line exists: the profile has exactly two address lines plus locality, postal code, state and country.

export const PROFILE_FIELDS = Object.freeze([
  "business_name", "contact_person", "phone", "alternate_phone", "email", "address_line_1", "address_line_2", "locality",
  "postal_code", "state_name", "country_name", "gstin", "notes",
]);
// Fields where a blank (or a placeholder such as NA / NIL) means "not provided". Business name is kept exactly; notes are free text.
const NULLABLE_PLACEHOLDER = new Set(["contact_person", "phone", "alternate_phone", "email", "address_line_1", "address_line_2", "locality", "postal_code", "state_name", "country_name", "gstin"]);
const PLACEHOLDER = /^(na|n\/a|n\.a\.?|nil|null|none|-+|\.+)$/i;

const GST_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
export function gstinChecksumOk(gstin) {
  if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)) return false;
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const product = GST_ALPHABET.indexOf(gstin[i]) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return GST_ALPHABET[(36 - (sum % 36)) % 36] === gstin[14];
}

export const MESSAGES = Object.freeze({
  postal_code: "Enter a six-digit PIN code that does not start with 0.",
  phone: "Enter 7 to 15 digits, with an optional leading +. A repeated digit such as 0000000000 is not a phone number.",
  alternate_phone: "Enter 7 to 15 digits, with an optional leading +. A repeated digit such as 0000000000 is not a phone number.",
  email: "Enter an email address such as name@example.com.",
  gstin: "Enter a valid 15-character GSTIN. The check character does not match.",
});

// Returns { value, error }. `value` is what is sent (null for "not provided"); `error` is a field-specific message or "".
export function normalizeField(key, raw, { stateNames = [] } = {}) {
  const text = raw == null ? "" : String(raw);
  if (key === "business_name") {
    const value = text.trim();
    // The name is stored exactly as typed (no case or abbreviation changes). The server decides whether it may be empty.
    return { value: value || null, error: "" };
  }
  if (key === "notes") return { value: text.trim() || null, error: "" };
  let value = text.trim();
  if (NULLABLE_PLACEHOLDER.has(key) && PLACEHOLDER.test(value)) value = "";
  if (!value) return { value: null, error: "" };
  switch (key) {
    case "postal_code": {
      value = value.replace(/[\s-]/g, "");
      return /^[1-9][0-9]{5}$/.test(value) ? { value, error: "" } : { value, error: MESSAGES.postal_code };
    }
    case "phone":
    case "alternate_phone": {
      value = value.replace(/[\s().-]/g, "");
      const digits = value.replace(/^\+/, "");
      const ok = /^\+?[0-9]{7,15}$/.test(value) && !/^(\d)\1+$/.test(digits);
      return { value, error: ok ? "" : MESSAGES[key] };
    }
    case "email": {
      const at = value.lastIndexOf("@");
      const normal = at > 0 ? value.slice(0, at) + "@" + value.slice(at + 1).toLowerCase() : value;
      return { value: normal, error: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normal) ? "" : MESSAGES.email };
    }
    case "gstin": {
      value = value.replace(/\s/g, "").toUpperCase();
      return { value, error: gstinChecksumOk(value) ? "" : MESSAGES.gstin };
    }
    case "state_name": {
      const hit = stateNames.find((name) => String(name).toLowerCase() === value.toLowerCase());
      return { value: hit || value, error: "" };
    }
    case "country_name":
      return { value: /^india$/i.test(value) ? "India" : value, error: "" };
    default:
      return { value, error: "" };
  }
}

// Normalise and validate the whole profile form. `values` is the raw form data keyed by field name.
export function normalizeProfile(values, options) {
  const profile = {};
  const errors = {};
  for (const key of PROFILE_FIELDS) {
    const { value, error } = normalizeField(key, values[key], options);
    profile[key] = value;
    if (error) errors[key] = error;
  }
  return { profile, errors };
}

// A server refusal that names one of the structured fields becomes an inline message on that field.
export function fieldFromServerError(error) {
  const text = `${error?.message ?? ""} ${error?.details ?? ""} ${error?.hint ?? ""}`.toLowerCase();
  if (!text.trim()) return "";
  if (/alternate_phone|alternate phone/.test(text)) return "alternate_phone";
  return ["postal_code", "gstin", "email", "phone", "business_name"].find((key) => text.includes(key)) || (/\bpin\b|postal/.test(text) ? "postal_code" : "");
}
