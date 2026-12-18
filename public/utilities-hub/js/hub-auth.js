// public/utilities-hub/js/hub-auth.js
// =============================================================================
// SASV Utilities Hub — Auth, Access Control, and Curated Utilities Grid
// Requires: ../../shared/js/supabaseClient.js (exporting `supabase`)
// Uses the canonical registry view `v_app_module_registry` as the sole
// navigation source for the PWA hub.
// =============================================================================

import { supabase } from "../../shared/js/supabaseClient.js";
import { clearPreviewReturn, previewReturnPath } from "../../shared/js/inventory-preview-session.js?v=20261208-auth-2";

const previewDestination = previewReturnPath(window.location, window.sessionStorage);
function resumeInventoryPreview(session) {
  if (!previewDestination || !session?.user?.id || !session.access_token) return false;
  clearPreviewReturn(window.sessionStorage);
  window.location.replace(previewDestination);
  return true;
}
import {
  buildPermissionMap,
  getModuleAccessLevel,
  loadClientModuleRegistry,
  loadNavigationSections,
  normalizeModuleKey,
  getModuleKeyAliases,
} from "../../shared/js/module-registry.js";
import {
  isLauncherPresentationV1Enabled,
  planSection,
  getContractEntry,
  matchModules,
  readPins,
  togglePin,
  resolveQuickAccess,
  scopeFromUser,
} from "../../shared/js/launcher-presentation.js";

// WP09 G2: the default-off flag (localStorage LAUNCHER_PRESENTATION_V1 === "1") now only gates the OPTIONAL subgroup/family
// presentation. Basic search + Quick Access and their identity/render-generation safeguards are always active.
const presentationOn = isLauncherPresentationV1Enabled();
if (presentationOn) {
  document.documentElement.dataset.launcherPresentation = "v1";
  const css = document.createElement("link");
  css.rel = "stylesheet";
  css.href = "../shared/css/launcher-presentation.css";
  document.head.appendChild(css);
}

let activeRenderPromise = null;
let queuedRenderReason = null;
let lastRenderedSessionKey = null;
let presentationRenderVersion = 0;

function getSessionRenderKey(session) {
  return session?.user?.id || "anon";
}

async function getUserPermissions(userId) {
  if (!userId) return null;
  try {
    const { data, error } = await supabase.rpc("get_user_permissions", {
      p_user_id: userId,
    });
    if (error) {
      console.debug("getUserPermissions RPC error", error);
      return null;
    }
    return Array.isArray(data) ? data : [];
  } catch (e) {
    console.debug("getUserPermissions failed", e);
    return null;
  }
}

const elRoot = document.getElementById("hub-root");
const elEmpty = document.getElementById("hub-empty");
const elGreeting = document.getElementById("hub-greeting");
const elUserName = document.getElementById("hub-user-name");

const elLoginForm = document.getElementById("hub-login-form");
const elEmail = document.getElementById("auth-email");
const elPassword = document.getElementById("auth-password");
const elSignInBtn = document.getElementById("auth-signin");
const elAuthMsg = document.getElementById("auth-msg");

const elLoggedIn = document.getElementById("hub-logged-in");
const btnLogout = document.getElementById("hub-logout");

function setBusy(on) {
  elRoot?.setAttribute("aria-busy", on ? "true" : "false");
}

function safeText(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function guessNameFromEmail(email) {
  if (!email) return "";
  const namePart = email.split("@")[0] || "";
  return namePart
    .replace(/[._-]+/g, " ")
    .split(" ")
    .map((word) => (word ? word[0].toUpperCase() + word.slice(1) : ""))
    .join(" ")
    .trim();
}

function showMsg(text, isError = false) {
  if (!elAuthMsg) return;
  elAuthMsg.textContent = text || "";
  elAuthMsg.style.color = isError ? "#b91c1c" : "#6b7280";
}

function clearMsgSoon(ms = 3000) {
  if (!elAuthMsg) return;
  setTimeout(() => {
    elAuthMsg.textContent = "";
  }, ms);
}

function formatSectionLabel(sectionKey) {
  const normalized = normalizeModuleKey(sectionKey);
  if (!normalized) return "Other";
  return normalized
    .split("-")
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : ""))
    .join(" ");
}

function sortByCuration(a, b) {
  const sectionDelta = (a.sectionSort ?? 999) - (b.sectionSort ?? 999);
  if (sectionDelta !== 0) return sectionDelta;

  const orderDelta = (a.order ?? 999) - (b.order ?? 999);
  if (orderDelta !== 0) return orderDelta;

  return (a.label || "").localeCompare(b.label || "");
}

function renderMessageCard(title, message) {
  return `
    <article class="hub-card" role="status" aria-live="polite">
      <h3>${safeText(title)}</h3>
      <p>${safeText(message)}</p>
    </article>`;
}

// WP09 G2: subgroup headings + collapsible families for one section. Input is the already permission-filtered
// list for this section (accessLevel "none" never reaches here), so empty families/subgroups cannot exist.
function renderSectionPresentation(section, list, renderCard) {
  const sectionKey = list[0]?.sectionKey || "";
  const plan = planSection(list, sectionKey);
  let out = `
      <div class="hub-section" data-section-key="${safeText(sectionKey)}">
        <h3 class="hub-section-title">${safeText(section.label)}</h3>
        ${section.description ? `<p>${safeText(section.description)}</p>` : ""}`;
  plan.subgroups.forEach((sub) => {
    out += `<div class="hub-subgroup" data-subgroup="${safeText(sub.label)}" data-subgroup-fallback="${sub.fallback ? "true" : "false"}"><h4 class="hub-subgroup__title">${safeText(sub.label)}</h4><div class="hub-grid">`;
    sub.nodes.forEach((node) => {
      if (node.kind === "module") {
        out += renderCard(node.item);
        return;
      }
      const bodyId = `family-${node.id}`;
      const open = node.items.length === 1;
      out += `<div class="hub-family" data-family-id="${safeText(node.id)}"><button type="button" class="hub-family__toggle" aria-expanded="${open ? "true" : "false"}" aria-controls="${safeText(bodyId)}"><span class="hub-family__title">${safeText(node.label)}</span><span class="hub-family__count">${node.items.length}</span><span class="hub-family__chevron" aria-hidden="true"></span></button><div class="hub-family__body" id="${safeText(bodyId)}" role="group" aria-label="${safeText(node.label)}"${open ? "" : " hidden"}>${node.items.map(renderCard).join("")}</div></div>`;
    });
    out += "</div></div>";
  });
  return out + "</div>";
}

function renderUtilitiesSectioned(utilities, accessMap) {
  const bySection = new Map();
  utilities
    .map((utility) => ({
      ...utility,
      sectionLabel:
        utility.sectionLabel || formatSectionLabel(utility.sectionKey),
      sectionSort: utility.sectionSort ?? 999,
      order: utility.order ?? 999,
      accessLevel: accessMap[utility.id] || "none",
    }))
    .filter((utility) => utility.accessLevel !== "none")
    .forEach((utility) => {
      if (!bySection.has(utility.sectionLabel)) {
        bySection.set(utility.sectionLabel, {
          label: utility.sectionLabel,
          description: utility.sectionDescription || "",
          sort: utility.sectionSort ?? 999,
          items: [],
        });
      }
      const bucket = bySection.get(utility.sectionLabel);
      if (!bucket.description && utility.sectionDescription) {
        bucket.description = utility.sectionDescription;
      }
      bucket.sort = Math.min(bucket.sort, utility.sectionSort ?? 999);
      bucket.items.push(utility);
    });

  const sections = Array.from(bySection.values()).sort(
    (left, right) => left.sort - right.sort,
  );

  let html = "";
  sections.forEach((section) => {
    const list = section.items.sort(sortByCuration);
    if (!list.length) return;

    const renderCard = (utility) => {
      const isLockedView = utility.accessLevel === "view";
      const isReadEntry = utility.accessLevel === "read";
      const href = isLockedView ? "#" : utility.href;
      const title = isLockedView
        ? "View-only access. Contact admin for full access."
        : isReadEntry
          ? "Read-only access"
          : "";
      const action = isLockedView
        ? '<span class="hub-card-note">View only</span>'
        : isReadEntry
          ? '<span class="hub-card-note">Read only</span>'
          : "";

      return `
        <article class="hub-card${isLockedView ? " muted" : ""}" tabindex="-1">
          <h3><a href="${safeText(href)}" data-href="${safeText(utility.href)}" data-module-key="${safeText(utility.moduleKey)}"${isLockedView ? ' aria-disabled="true"' : ""}${title ? ` title="${safeText(title)}"` : ""}>${safeText(utility.label)}</a></h3>
          <p>${safeText(utility.description || "")}</p>
          ${action}
        </article>`;
    };

    if (!presentationOn) {
      html += `
      <div class="hub-section">
        <h3 class="hub-section-title">${safeText(section.label)}</h3>
        ${section.description ? `<p>${safeText(section.description)}</p>` : ""}
        <div class="hub-grid">`;
      list.forEach((utility) => {
        html += renderCard(utility);
      });
      html += "</div></div>";
    } else {
      html += renderSectionPresentation(section, list, renderCard);
    }
  });

  return (
    html ||
    renderMessageCard(
      "No tools available",
      "You do not currently have access to any tools. Contact admin.",
    )
  );
}

async function loadUtilities() {
  const [registryRows, sectionRows] = await Promise.all([
    loadClientModuleRegistry("pwa"),
    loadNavigationSections(),
  ]);
  const sectionMetaByKey = new Map();
  const sectionMetaByLabel = new Map();

  sectionRows.forEach((row) => {
    sectionMetaByKey.set(row.key, row);
    if (row.label) {
      sectionMetaByLabel.set(row.label, row);
    }
  });

  return registryRows.map((row) => {
    const sectionLabel = row.sectionLabel || formatSectionLabel(row.sectionKey);
    const sectionMeta =
      sectionMetaByKey.get(row.sectionKey) ||
      sectionMetaByLabel.get(sectionLabel) ||
      null;

    return {
      id: row.moduleKey,
      key: row.moduleKey,
      moduleKey: row.moduleKey,
      label: row.label,
      description: row.description || "",
      href: row.routePath || "#",
      sectionKey: row.sectionKey,
      sectionLabel,
      sectionDescription: sectionMeta?.description || "",
      sectionSort: sectionMeta?.sortOrder ?? 999,
      order: row.sortOrder ?? 999,
      minNavMode: row.minNavMode || "view",
    };
  });
}

async function loadAccessMap(userId, utilities) {
  const map = {};
  utilities.forEach((utility) => {
    map[utility.id] = "none";
  });
  if (!userId) return map;

  try {
    const perms = await getUserPermissions(userId);
    if (!perms) return map;

    const permissionMap = buildPermissionMap(perms);
    utilities.forEach((utility) => {
      map[utility.id] = getModuleAccessLevel(
        { moduleKey: utility.moduleKey, minNavMode: utility.minNavMode },
        permissionMap,
      );
    });
  } catch (e) {
    console.debug("loadAccessMap RPC failed", e);
  }

  return map;
}

async function showGreeting(session) {
  if (!elGreeting || !elUserName) return;

  if (!session?.user) {
    elGreeting.style.display = "none";
    elUserName.textContent = "";
    return;
  }

  const displayName =
    session.user.user_metadata?.full_name ||
    guessNameFromEmail(session.user.email) ||
    "there";

  elUserName.textContent = displayName;
  elGreeting.style.display = "block";
}

function updateAuthUI(session) {
  const signedIn = !!session?.user;
  document.body.classList.toggle("hub-signed-in", signedIn);
  if (elLoginForm) elLoginForm.style.display = signedIn ? "none" : "flex";
  if (elLoggedIn) elLoggedIn.style.display = signedIn ? "flex" : "none";
  if (!signedIn && elPassword) elPassword.value = "";
}

async function signInWithPassword(event) {
  event?.preventDefault?.();
  const email = elEmail?.value?.trim();
  const password = elPassword?.value ?? "";

  if (!email || !password) {
    showMsg("Enter email and password.", true);
    clearMsgSoon();
    return;
  }

  if (elSignInBtn) elSignInBtn.disabled = true;
  showMsg("Signing in…");
  try {
    const { data: signInResult, error } =
      await supabase.auth.signInWithPassword({ email, password });

    if (error) {
      const msg = /invalid/.test(error.message || "")
        ? "Invalid email or password."
        : error.message || "Sign-in failed.";
      showMsg(msg, true);
      clearMsgSoon(4000);
      return;
    }

    if (resumeInventoryPreview(signInResult?.session)) return;
    showMsg("Signed in.");
    clearMsgSoon();
  } catch (e) {
    console.error(e);
    showMsg("Sign-in failed. Try again.", true);
    clearMsgSoon(4000);
  } finally {
    if (elSignInBtn) elSignInBtn.disabled = false;
  }
}

async function signUpWithPassword(event) {
  event?.preventDefault?.();
  const email = elEmail?.value?.trim();
  const password = elPassword?.value ?? "";

  if (!email || !password) {
    showMsg("Enter email and a new password.", true);
    clearMsgSoon();
    return;
  }

  if (elSignInBtn) elSignInBtn.disabled = true;
  showMsg("Creating account…");

  try {
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: new URL(
          "/utilities-hub/auth/callback.html",
          location.origin,
        ).href,
      },
    });

    if (error) {
      if ((error.message || "").toLowerCase().includes("exists")) {
        showMsg(
          "Account already exists. Use Sign in or Forgot password.",
          true,
        );
      } else {
        showMsg(error.message || "Sign-up failed.", true);
      }
      clearMsgSoon(5000);
      return;
    }

    showMsg("Account created. Check your email if confirmation is required.");
    clearMsgSoon(6000);
  } catch (e) {
    console.error(e);
    showMsg("Sign-up failed. Try again.", true);
    clearMsgSoon(5000);
  } finally {
    if (elSignInBtn) elSignInBtn.disabled = false;
  }
}

async function sendPasswordReset(event) {
  event?.preventDefault?.();
  const email = elEmail?.value?.trim();
  if (!email) {
    showMsg("Enter your email first.", true);
    clearMsgSoon();
    return;
  }

  showMsg("Sending reset email…");
  try {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: new URL("/utilities-hub/auth/callback.html", location.origin)
        .href,
    });
    if (error) throw error;
    showMsg("Check your email for the reset link.");
    clearMsgSoon(6000);
  } catch (e) {
    console.error(e);
    showMsg("Could not send reset email.", true);
    clearMsgSoon(5000);
  }
}

async function logoutFlow() {
  try {
    await supabase.auth.signOut();
  } catch (e) {
    console.warn("Sign-out failed:", e);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// WP09 G2: shared search + per-user LOCAL Quick Access for the PWA.
// All data below is derived from the permission-filtered utilities of the CURRENT render; nothing is cached across users.
const hubTools = { root: null, scope: "guest", entries: [], bound: false, paletteIndex: -1, paletteReturnFocus: null };

function ensureHubToolsRoot() {
  if (hubTools.root) return hubTools.root;
  if (!elRoot?.parentNode) return null;
  const root = document.createElement("section");
  root.id = "hub-tools";
  root.className = "hub-tools";
  root.setAttribute("aria-label", "Search and Quick Access");
  elRoot.parentNode.insertBefore(root, elRoot);
  hubTools.root = root;
  return root;
}

function clearHubTools() {
  closeHubPalette(false);
  hubTools.scope = "guest";
  hubTools.entries = [];
  if (hubTools.root) hubTools.root.innerHTML = "";
}

function buildHubEntries(utilities, accessMap) {
  return utilities
    .filter((utility) => (accessMap[utility.id] || "none") !== "none")
    .map((utility) => {
      const level = accessMap[utility.id];
      const contract = getContractEntry(utility.moduleKey, utility.sectionKey);
      return {
        moduleKey: utility.moduleKey,
        label: utility.label,
        description: utility.description || "",
        subgroup: contract ? contract.subgroup : "",
        sectionLabel: utility.sectionLabel || formatSectionLabel(utility.sectionKey),
        aliases: getModuleKeyAliases(utility.moduleKey),
        locked: level === "view",
        href: level === "view" ? "#" : utility.href || "#",
        accessLevel: level,
      };
    });
}

function renderHubQuickAccess() {
  const host = hubTools.root?.querySelector("#hub-quick");
  if (!host) return;
  const pinned = resolveQuickAccess(readPins(globalThis.localStorage, hubTools.scope), hubTools.entries);
  host.innerHTML = pinned.length
    ? `<h3 class="hub-quick__title">Quick Access</h3><ul class="hub-quick__list">${pinned
        .map(
          (entry) =>
            `<li class="hub-quick__item"><a href="${safeText(entry.href)}" data-module-key="${safeText(entry.moduleKey)}">${safeText(entry.label)}</a><button type="button" class="hub-pin" data-action="unpin" data-module-key="${safeText(entry.moduleKey)}" aria-pressed="true" aria-label="Unpin ${safeText(entry.label)} from Quick Access" title="Unpin from Quick Access">&#9733;</button></li>`,
        )
        .join("")}</ul><p class="hub-search__note">Quick Access is personal to this browser and only shows tools you can open.</p>`
    : "";
}

function renderHubSearchResults(query) {
  const list = hubTools.root?.querySelector("#hub-search-results");
  if (!list) return;
  const pins = new Set(readPins(globalThis.localStorage, hubTools.scope));
  const hits = String(query || "").trim() ? matchModules(query, hubTools.entries) : [];
  if (!String(query || "").trim()) {
    list.innerHTML = "";
    return;
  }
  list.innerHTML = hits.length
    ? hits
        .map((entry) => {
          const key = normalizeModuleKey(entry.moduleKey);
          const pinned = pins.has(key);
          const pinBtn = entry.locked
            ? '<span class="hub-card-note">View only</span>'
            : `<button type="button" class="hub-pin" data-action="pin" data-module-key="${safeText(entry.moduleKey)}" aria-pressed="${pinned ? "true" : "false"}" aria-label="${pinned ? "Unpin" : "Pin"} ${safeText(entry.label)} ${pinned ? "from" : "to"} Quick Access" title="${pinned ? "Unpin from" : "Pin to"} Quick Access">&#9733;</button>`;
          return `<li class="hub-search__result"${entry.locked ? ' aria-disabled="true"' : ""} data-module-key="${safeText(entry.moduleKey)}"><a href="${safeText(entry.href)}"${entry.locked ? ' aria-disabled="true"' : ""} data-module-key="${safeText(entry.moduleKey)}">${safeText(entry.label)}</a>${pinBtn}</li>`;
        })
        .join("")
    : '<li class="hub-search__empty">No matching tools.</li>';
}

// Command palette: reuse the current permission-filtered entries and the same personal pins.
function hubPalette() {
  return hubTools.root?.querySelector("#hub-command-palette");
}

function closeHubPalette(restoreFocus = true) {
  const dialog = hubPalette();
  const wasOpen = dialog?.open;
  const previous = hubTools.paletteReturnFocus;
  hubTools.paletteReturnFocus = null;
  hubTools.paletteIndex = -1;
  if (wasOpen) dialog.close();
  if (dialog) {
    dialog.querySelector("#hub-command-input").value = "";
    dialog.querySelector("#hub-command-results").innerHTML = "";
    dialog.querySelector("#hub-command-status").textContent = "";
  }
  if (restoreFocus && wasOpen && previous?.isConnected) previous.focus();
}

function setHubPaletteActive(index, scroll = true) {
  const dialog = hubPalette();
  const rows = Array.from(dialog?.querySelectorAll(".hub-command__result") || []);
  hubTools.paletteIndex = index >= 0 && index < rows.length ? index : -1;
  rows.forEach((row, i) => row.classList.toggle("is-active", i === hubTools.paletteIndex));
  const active = rows[hubTools.paletteIndex];
  if (active && scroll) active.scrollIntoView({ block: "nearest" });
  if (dialog) dialog.querySelector("#hub-command-status").textContent = active
    ? active.querySelector(".hub-command__name").textContent
    : `${rows.length} available tools`;
}

function renderHubPaletteResults(query, activeIndex = -1) {
  const dialog = hubPalette();
  if (!dialog?.open) return;
  const list = dialog.querySelector("#hub-command-results");
  const entries = hubTools.entries.filter((entry) => !entry.locked && entry.href && entry.href !== "#");
  const hits = String(query || "").trim() ? matchModules(query, entries) : entries.slice(0, 20);
  const pins = new Set(readPins(globalThis.localStorage, hubTools.scope));
  list.innerHTML = hits.length
    ? hits.map((entry) => {
        const pinned = pins.has(normalizeModuleKey(entry.moduleKey));
        const label = safeText(entry.label);
        const key = safeText(entry.moduleKey);
        const action = pinned ? "Unpin" : "Pin";
        return `<li class="hub-command__result"><a href="${safeText(entry.href)}" data-module-key="${key}"><span class="hub-command__name">${label}</span><small>${safeText(entry.sectionLabel)}</small></a><button type="button" class="hub-pin" data-action="pin" data-module-key="${key}" aria-pressed="${pinned}" aria-label="${action} ${label} ${pinned ? "from" : "to"} Quick Access" title="${action} Quick Access">&#9733;</button></li>`;
      }).join("")
    : '<li class="hub-search__empty">No matching tools.</li>';
  setHubPaletteActive(activeIndex, false);
}

function openHubPalette() {
  const dialog = hubPalette();
  const input = dialog?.querySelector("#hub-command-input");
  if (!dialog || !input || typeof dialog.showModal !== "function") return false;
  if (!dialog.open) {
    hubTools.paletteReturnFocus = document.activeElement;
    dialog.showModal();
  }
  input.value = "";
  renderHubPaletteResults("");
  input.focus();
  return true;
}

function handleHubPaletteKey(event) {
  const dialog = hubPalette();
  const input = dialog?.querySelector("#hub-command-input");
  if (!dialog?.open || !input || event.isComposing) return;
  if (event.key === "Escape") {
    event.preventDefault();
    closeHubPalette();
    return;
  }
  // Keep focus in the search box while highlighting results, like Electron.
  if (event.target !== input) return;
  const rows = Array.from(dialog.querySelectorAll(".hub-command__result"));
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    if (!rows.length) return;
    const next = event.key === "ArrowDown"
      ? Math.min(hubTools.paletteIndex + 1, rows.length - 1)
      : Math.max(hubTools.paletteIndex - 1, 0);
    setHubPaletteActive(next);
  } else if (event.key === "Enter") {
    event.preventDefault();
    const row = rows[hubTools.paletteIndex] || (rows.length === 1 ? rows[0] : null);
    row?.querySelector("a").click();
  }
}

function bindHubToolsOnce(root) {
  if (hubTools.bound) return;
  hubTools.bound = true;
  root.addEventListener("input", (event) => {
    if (event.target?.id === "hub-search-input") renderHubSearchResults(event.target.value);
    if (event.target?.id === "hub-command-input") renderHubPaletteResults(event.target.value);
  });
  // Match the Electron launcher's keyboard shortcut without creating a second search UI.
  // Resolve the input on each keypress: revalidation/sign-out clears and recreates it.
  document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey ||
        !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k") return;
    const input = root.querySelector("#hub-search-input");
    if (!input || input.disabled || !input.getClientRects().length) return;
    event.preventDefault();
    if (!openHubPalette()) { input.focus(); input.select(); }
  });
  root.addEventListener("keydown", (event) => {
    if (event.target.closest?.("#hub-command-palette")) {
      handleHubPaletteKey(event);
      return;
    }
    const input = root.querySelector("#hub-search-input");
    if (event.key === "Escape" && input?.value &&
        (event.target === input || event.target.closest?.("#hub-search-results"))) {
      event.preventDefault();
      input.value = "";
      renderHubSearchResults("");
      input.focus();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "Enter") return;
    const links = Array.from(root.querySelectorAll("#hub-search-results .hub-search__result a:not([aria-disabled='true'])"));
    if (!links.length) return;
    const i = links.indexOf(document.activeElement);
    if (event.key === "Enter") {
      if (event.target === input) {
        event.preventDefault();
        links[0].click();
      }
      return;
    }
    event.preventDefault();
    if (event.key === "ArrowDown") (links[i + 1] || links[links.length - 1]).focus();
    else if (i <= 0) input.focus();
    else links[i - 1].focus();
  });
  root.addEventListener("click", (event) => {
    const dialog = hubPalette();
    if (event.target === dialog || event.target.closest?.("[data-hub-command-close]")) {
      closeHubPalette();
      return;
    }
    const paletteLink = event.target.closest?.("#hub-command-results a");
    if (paletteLink) {
      event.preventDefault();
      const entry = hubTools.entries.find((e) => e.moduleKey === paletteLink.dataset.moduleKey);
      if (!dialog?.open || !entry || entry.locked || !entry.href || entry.href === "#") return;
      closeHubPalette();
      window.location.href = entry.href;
      return;
    }
    const disabled = event.target.closest?.("a[aria-disabled='true']");
    if (disabled) {
      event.preventDefault();
      return;
    }
    const btn = event.target.closest?.("button.hub-pin");
    if (!btn) return;
    const key = normalizeModuleKey(btn.dataset.moduleKey || "");
    const entry = hubTools.entries.find((e) => normalizeModuleKey(e.moduleKey) === key);
    // Pins require an enabled, routable module that is visible to the CURRENT user.
    if (!entry || entry.locked || !entry.href || entry.href === "#") return;
    togglePin(globalThis.localStorage, hubTools.scope, key);
    renderHubQuickAccess();
    renderHubSearchResults(root.querySelector("#hub-search-input")?.value || "");
    if (dialog?.open) {
      const paletteInput = dialog.querySelector("#hub-command-input");
      const wasKeyboardFocused = document.activeElement === btn;
      renderHubPaletteResults(paletteInput.value, hubTools.paletteIndex);
      if (wasKeyboardFocused) {
        const replacement = Array.from(dialog.querySelectorAll("button.hub-pin"))
          .find((b) => normalizeModuleKey(b.dataset.moduleKey) === key);
        (replacement || paletteInput).focus();
      }
    }
  });
  root.addEventListener("pointerover", (event) => {
    const row = event.target.closest?.(".hub-command__result");
    if (!row || row.contains(event.relatedTarget)) return;
    const rows = Array.from(hubPalette()?.querySelectorAll(".hub-command__result") || []);
    setHubPaletteActive(rows.indexOf(row), false);
  });
  // Delegated family toggle (keyboard-accessible native buttons).
  elRoot?.addEventListener("click", (event) => {
    const toggle = event.target.closest?.(".hub-family__toggle");
    if (!toggle) return;
    const body = toggle.parentElement?.querySelector(".hub-family__body");
    if (!body) return;
    const open = toggle.getAttribute("aria-expanded") !== "true";
    toggle.setAttribute("aria-expanded", open ? "true" : "false");
    body.hidden = !open;
  });
}

function renderHubTools(session, utilities, accessMap) {
  const root = ensureHubToolsRoot();
  if (!root) return;
  hubTools.scope = scopeFromUser(session?.user);
  hubTools.entries = buildHubEntries(utilities, accessMap);
  const shortcutModifier = /mac/i.test(navigator.userAgentData?.platform || navigator.platform || "") ? "⌘" : "Ctrl";
  root.innerHTML = `<div class="hub-search"><label class="hub-search__label" for="hub-search-input">Search tools by name, description, group or former name</label><input id="hub-search-input" class="hub-search__input" type="search" autocomplete="off" enterkeyhint="search" placeholder="Search tools…" aria-controls="hub-search-results" title="Open command palette (Ctrl+K / Cmd+K)"><span class="hub-search__shortcut" aria-hidden="true"><kbd>${shortcutModifier}</kbd><span>+</span><kbd>K</kbd></span></div><ul id="hub-search-results" class="hub-search__results" aria-live="polite"></ul><div id="hub-quick" class="hub-quick"></div><dialog id="hub-command-palette" aria-label="Jump to module" aria-keyshortcuts="Control+K Meta+K"><div class="hub-command__panel"><div class="hub-command__header"><label class="hub-search__label" for="hub-command-input">Jump to module</label><input id="hub-command-input" class="hub-search__input" type="search" placeholder="Type a module name…" autocomplete="off" spellcheck="false" aria-controls="hub-command-results"><button type="button" data-hub-command-close aria-label="Close command palette" title="Close (Esc)">Esc</button></div><ul id="hub-command-results" class="hub-command__results"></ul><div id="hub-command-status" class="hub-search__label" role="status" aria-live="polite"></div><div class="hub-command__footer"><span>↑ ↓ Navigate</span><span>Enter Open</span><span>Esc Close</span></div></div></dialog>`;
  const dialog = hubPalette();
  dialog?.addEventListener("cancel", (event) => { event.preventDefault(); closeHubPalette(); });
  renderHubQuickAccess();
  bindHubToolsOnce(root);
}

async function performRender() {
  const renderVersion = presentationRenderVersion;
  setBusy(true);
  if (elEmpty) elEmpty.style.display = "none";

  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (renderVersion !== presentationRenderVersion) return;
  lastRenderedSessionKey = getSessionRenderKey(session);

  updateAuthUI(session);
  await showGreeting(session);
  if (renderVersion !== presentationRenderVersion) return;

  if (!session?.user) {
    clearHubTools();
    if (elRoot) {
      elRoot.innerHTML = renderMessageCard(
        "Sign in required",
        "Sign in to view available utilities and request access.",
      );
    }
    if (elEmpty) elEmpty.style.display = "none";
    setBusy(false);
    return;
  }

  // External implementation reviewers remain quarantined until the
  // server-side security and disclosure checks are explicitly accepted.
  // This notice is UX only: database RLS is the enforcement boundary.
  try {
    const { data: isExternalReviewer, error: reviewerError } =
      await supabase.rpc("app_is_external_reviewer");
    if (renderVersion !== presentationRenderVersion) return;
    if (reviewerError) throw reviewerError;
    const { data: reviewerState, error: stateError } =
      isExternalReviewer === true
        ? await supabase.rpc("app_external_reviewer_access_state")
        : { data: "staff", error: null };
    if (renderVersion !== presentationRenderVersion) return;
    if (isExternalReviewer === true && (stateError || reviewerState !== "review_approved")) {
      clearHubTools();
      if (elRoot) {
        elRoot.innerHTML = renderMessageCard(
          "External reviewer access pending",
          "Your account is registered for the ERP review. Restricted, read-only module access has not yet been activated. Contact the SASV administrator for a supervised demonstration.",
        );
      }
      if (elEmpty) elEmpty.style.display = "none";
      setBusy(false);
      return;
    }
  } catch (error) {
    // Older/offline clients may not have the reviewer RPC. Preserve the
    // ordinary staff launcher; the backend quarantine still applies.
    console.debug("External reviewer status unavailable", error);
  }

  if (renderVersion !== presentationRenderVersion) return;
  if (resumeInventoryPreview(session)) return;

  let utilities;
  let accessMap;
  try {
    utilities = await loadUtilities();
    accessMap = await loadAccessMap(session?.user?.id, utilities);
  } catch (error) {
    if (renderVersion !== presentationRenderVersion) return;
    console.error("Failed to load PWA module registry", error);
    clearHubTools();
    if (elRoot) {
      elRoot.innerHTML = renderMessageCard(
        "Module registry unavailable",
        "Tools could not be loaded right now. Contact admin if this keeps happening.",
      );
    }
    if (elEmpty) elEmpty.style.display = "none";
    setBusy(false);
    return;
  }

  // An identity/revalidation signal can arrive while the old permission request
  // is pending. Only the latest requested render may publish launcher state.
  if (renderVersion !== presentationRenderVersion) return;
  if (elRoot) {
    elRoot.innerHTML = renderUtilitiesSectioned(utilities, accessMap);
    elRoot.classList.remove("hub-grid");
    elRoot.classList.add("hub-root-sectioned");
  }
  renderHubTools(session, utilities, accessMap);
  const hasVisible = utilities.some(
    (utility) => (accessMap[utility.id] || "none") !== "none",
  );
  if (elEmpty) elEmpty.style.display = hasVisible ? "none" : "";

  setBusy(false);
}

async function render(reason = "manual") {
  presentationRenderVersion++;
  clearHubTools();
  setBusy(true);
  if (elEmpty) elEmpty.style.display = "none";
  if (elRoot) elRoot.innerHTML = renderMessageCard("Loading modules…", "Checking your access…");
  if (activeRenderPromise) {
    queuedRenderReason = reason;
    return activeRenderPromise;
  }

  activeRenderPromise = (async () => {
    let nextReason = reason;

    while (nextReason) {
      queuedRenderReason = null;
      await performRender();
      nextReason = queuedRenderReason;
    }
  })();

  try {
    await activeRenderPromise;
  } finally {
    activeRenderPromise = null;
  }
}

function handleSignedInSignal(reason) {
  render(reason).catch(console.error);
}

function wireEvents() {
  elLoginForm?.addEventListener("submit", signInWithPassword);
  btnLogout?.addEventListener("click", logoutFlow);

  elRoot?.addEventListener("click", (event) => {
    const link =
      event.target.closest && event.target.closest("a[aria-disabled='true']");
    if (!link) return;
    event.preventDefault();
    event.stopPropagation();
    alert(
      "This module is view-only for your account. Contact admin for full access.",
    );
  });

  document
    .getElementById("auth-signup")
    ?.addEventListener("click", signUpWithPassword);
  document
    .getElementById("auth-forgot")
    ?.addEventListener("click", sendPasswordReset);

  try {
    const authChannel = new BroadcastChannel("sasv-auth");
    authChannel.addEventListener("message", (event) => {
      if (event?.data?.type === "signed-in") {
        handleSignedInSignal("broadcast:signed-in");
      }
    });
  } catch {
    // BroadcastChannel is not available on all mobile browsers.
  }

  navigator.serviceWorker?.addEventListener("message", (event) => {
    if (event?.data?.type === "signed-in") {
      handleSignedInSignal("sw:signed-in");
    }
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      handleSignedInSignal("visibilitychange");
    }
  });

  window.addEventListener("pageshow", () => {
    handleSignedInSignal("pageshow");
  });

  supabase.auth.onAuthStateChange((event, session) => {
    const sessionKey = getSessionRenderKey(session);

    if (event === "INITIAL_SESSION") {
      return;
    }

    if (event === "SIGNED_IN" && activeRenderPromise &&
        sessionKey === lastRenderedSessionKey) {
      return;
    }

    if (sessionKey === lastRenderedSessionKey) {
      return;
    }

    render(`auth:${event}`).catch(console.error);
  });
}

(async function boot() {
  try {
    wireEvents();
    await render("boot");
  } catch (e) {
    console.error(e);
    showMsg("Something went wrong. Reload the page.", true);
  }
})();
