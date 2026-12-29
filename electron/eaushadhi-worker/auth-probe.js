/* eslint-env node */

/**
 * Fail-closed authenticated-session probe.
 * Intended for page.evaluate: collectAuthProbeSignals must not close over Node.
 */

function normalizePath(href, baseHref) {
  const raw = String(href || "").trim();
  if (!raw) return "";
  try {
    const url = new URL(raw, baseHref || "https://www.e-aushadhi.gov.in/");
    const path = String(url.pathname || "").replace(/\/+$/, "") || "/";
    return path.toLowerCase();
  } catch {
    const path = raw.split(/[?#]/)[0].replace(/\/+$/, "");
    return path.toLowerCase() || "";
  }
}

function expectedLogoutPath(spec) {
  const raw = spec && spec.logoutPath ? spec.logoutPath : "/logout";
  return normalizePath(raw, "https://www.e-aushadhi.gov.in/");
}

function collectAuthProbeSignals(spec) {
  function normalizePathLocal(href, baseHref) {
    const raw = String(href || "").trim();
    if (!raw) return "";
    try {
      const url = new URL(raw, baseHref || "https://www.e-aushadhi.gov.in/");
      const path = String(url.pathname || "").replace(/\/+$/, "") || "/";
      return path.toLowerCase();
    } catch {
      const path = raw.split(/[?#]/)[0].replace(/\/+$/, "");
      return path.toLowerCase() || "";
    }
  }

  function expectedLogoutPathLocal(probeSpec) {
    const raw = probeSpec && probeSpec.logoutPath ? probeSpec.logoutPath : "/logout";
    return normalizePathLocal(raw, "https://www.e-aushadhi.gov.in/");
  }

  function associatedLabelTextLocal(field, doc) {
    const parts = [];
    const id = String(field?.id || "").trim();
    if (id && doc && typeof doc.querySelectorAll === "function") {
      const labels = doc.querySelectorAll("label") || [];
      for (const label of labels) {
        if (String(label.getAttribute("for") || "") === id) {
          parts.push(String(label.textContent || ""));
        }
      }
    }
    let current = field && field.parent;
    while (current) {
      const tag = String(current.tagName || "").toLowerCase();
      if (tag === "label") {
        parts.push(String(current.textContent || ""));
        break;
      }
      current = current.parent;
    }
    return parts.join(" ");
  }

  function classifyCredentialEntryLocal(field, doc) {
    const tag = String(field?.tagName || "").toLowerCase();
    if (tag !== "input" && tag !== "textarea") return null;
    const type = String(field.getAttribute("type") || field.type || "").toLowerCase();
    const id = String(field.id || "");
    const name = String(field.getAttribute("name") || field.name || "");
    const autocomplete = String(field.getAttribute("autocomplete") || "").toLowerCase();
    const placeholder = String(field.getAttribute("placeholder") || "");
    const ariaLabel = String(field.getAttribute("aria-label") || "");
    const labelText = associatedLabelTextLocal(field, doc);
    const hay = `${id} ${name} ${type} ${autocomplete} ${placeholder} ${ariaLabel} ${labelText}`.toLowerCase();
    if (type === "password") return "password_input";
    if (/\b(otp|one[-\s]?time|totp)\b/.test(hay) || autocomplete === "one-time-code") {
      return "otp_entry";
    }
    if (/\bcaptcha\b/.test(hay)) return "captcha_entry";
    return null;
  }

  const doc = globalThis.document;
  const loc = globalThis.location;
  const baseHref = loc && loc.href ? loc.href : "https://www.e-aushadhi.gov.in/";
  const logoutSelector = (spec && spec.logoutSelector) || "#logoutForm";
  const wantedLogoutPath = expectedLogoutPathLocal(spec);
  const logoutEl = doc ? doc.querySelector(logoutSelector) : null;
  const hrefCandidates = [];
  if (logoutEl) {
    hrefCandidates.push(logoutEl.getAttribute("action"));
    hrefCandidates.push(logoutEl.getAttribute("href"));
    if (logoutEl.action) hrefCandidates.push(String(logoutEl.action));
    const nested = logoutEl.querySelectorAll ? logoutEl.querySelectorAll("a, button") : [];
    for (const node of nested) {
      hrefCandidates.push(node.getAttribute("href"));
      hrefCandidates.push(node.getAttribute("formaction"));
    }
  }
  const logoutPaths = hrefCandidates
    .map((value) => normalizePathLocal(value, baseHref))
    .filter(Boolean);
  const logoutPathMatch = logoutPaths.some((path) => path === wantedLogoutPath);

  const credentialEntries = [];
  const fields = doc ? doc.querySelectorAll("input, textarea") : [];
  // Every signed-in portal page carries a closed "Extend Session" box with its own password and captcha.
  // While it is closed it is not a sign-in screen; once it opens, its fields count again.
  function inClosedExtendSessionBox(field) {
    const box = typeof field.closest === "function" ? field.closest("#extendModal") : null;
    return Boolean(box) && typeof globalThis.getComputedStyle === "function" && globalThis.getComputedStyle(box).display === "none";
  }
  for (const field of fields) {
    if (inClosedExtendSessionBox(field)) continue;
    const kind = classifyCredentialEntryLocal(field, doc);
    if (!kind) continue;
    credentialEntries.push({
      kind,
      tag: String(field.tagName || "").toLowerCase(),
      id: field.id || null,
      name: field.getAttribute("name") || field.name || null,
      type: String(field.getAttribute("type") || field.type || "") || null,
    });
  }

  const dashboardSelector = spec && spec.dashboardPath ? spec.dashboardPath : "/admin/custom_dashboard1";
  const dashboardPresent = Boolean(
    doc &&
      Array.from(doc.querySelectorAll("a")).some((anchor) => {
        const path = normalizePathLocal(anchor.getAttribute("href"), baseHref);
        return path === String(dashboardSelector).replace(/\/+$/, "").toLowerCase();
      }),
  );

  return {
    logoutPresent: Boolean(logoutEl),
    logoutPathMatch,
    expectedLogoutPath: wantedLogoutPath,
    credentialEntries,
    dashboardPresent,
  };
}

function evaluateAuthProbe(signals, spec) {
  const ignored = Array.isArray(spec && spec.ignoreNavLabels) ? spec.ignoreNavLabels : [];
  void ignored;
  if (signals?.credentialEntries?.length) {
    return {
      authenticated: false,
      reason: "Credential-entry controls are present.",
      signals,
    };
  }
  if (!signals?.logoutPresent || !signals?.logoutPathMatch) {
    return {
      authenticated: false,
      reason: "Authenticated logout control was not proven.",
      signals,
    };
  }
  return {
    authenticated: true,
    reason: null,
    signals,
  };
}

async function probeAuthenticatedSession(page, spec) {
  if (!page || typeof page.evaluate !== "function") {
    return {
      authenticated: false,
      reason: "Current page cannot be inspected.",
      signals: null,
    };
  }
  const signals = await page.evaluate(collectAuthProbeSignals, spec || {});
  return evaluateAuthProbe(signals, spec);
}

module.exports = {
  collectAuthProbeSignals,
  evaluateAuthProbe,
  probeAuthenticatedSession,
  normalizePath,
  expectedLogoutPath,
};
