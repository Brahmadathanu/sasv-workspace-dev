/**
 * Canonical, dependency-light HOME navigation (PWA + Electron).
 *
 * Why this exists: several modules registered HOME only after auth / reviewer checks, dynamic imports or optional
 * dependency loads, so HOME was dead (or never bound) while a page was loading or after an init failure.
 * One delegated click listener on `document` is installed once and works for any HOME control that exists now or is
 * rendered later (including access-error screens). Pages may register a guarded handler (unsaved-change confirm,
 * autosave flush, contextual destination) with `registerHomeHandler`; until they do, HOME uses the platform default.
 * Destination resolution stays in `Platform.goHome()` (Electron `/index.html`, PWA `/utilities-hub/index.html`).
 */
import { Platform } from "./platform.js";

export const HOME_SELECTOR = "#homeBtn, [data-sasv-home]";
const KEY = "__sasvHomeNav";

function st() {
  return (window[KEY] ||= { installed: false, handler: null, busy: false, target: null });
}

/** Default destination: `Platform.goHome()` unless an explicit page-relative target was configured. */
function defaultNavigate() {
  const { target } = st();
  if (target && target !== "platform") window.location.href = target;
  else Platform.goHome();
}

async function run(event) {
  const s = st();
  if (s.busy) return; // duplicate click / double-activation while a guarded handler is pending
  s.busy = true;
  try {
    await (s.handler || defaultNavigate)(event);
  } catch (err) {
    // A registered guard (unsaved-change confirm, autosave flush) that throws must NOT be bypassed: stay on the page.
    // Only a failure of the default destination itself is reported.
    console.error("[home-nav] HOME blocked: navigation guard or destination failed", err);
  } finally {
    // Navigation normally unloads the page; if it was cancelled (beforeunload) HOME must be usable again.
    setTimeout(() => { s.busy = false; }, 600);
  }
}

function onClick(event) {
  const el = event.target?.closest?.(HOME_SELECTOR);
  if (!el || el.disabled || el.getAttribute("aria-disabled") === "true") return;
  if (event.defaultPrevented && !el.hasAttribute("data-sasv-home")) return;
  event.preventDefault();
  run(event);
}

/**
 * Install the single delegated listener (idempotent). `target` is an optional page-relative href for
 * Electron root pages whose HOME has always been `index.html`; omit to use `Platform.goHome()`.
 */
export function installHomeNavigation({ target } = {}) {
  const s = st();
  if (target) s.target = target;
  if (!s.installed) {
    document.addEventListener("click", onClick);
    s.installed = true;
  }
  return s;
}

/**
 * Register the page's guarded HOME behaviour (replaces any earlier registration; never adds a second listener).
 * The handler decides whether to leave (e.g. unsaved-change confirm) and must call `goHomeNow()` itself.
 */
export function registerHomeHandler(handler) {
  installHomeNavigation();
  st().handler = typeof handler === "function" ? handler : null;
}

/** Navigate home now (honours the configured target; `Platform.goHome` is itself de-duplicated). */
export function goHomeNow() {
  defaultNavigate();
}

/** Render a standalone HOME button (used by screens that replace the whole document, e.g. access errors). */
export function homeButtonHtml() {
  return '<button type="button" id="homeBtn" data-sasv-home class="sasv-home-btn" title="HOME" aria-label="HOME" ' +
    'style="display:inline-flex;align-items:center;gap:6px;min-width:44px;min-height:44px;padding:8px 14px;' +
    'border:1px solid #c9d3df;border-radius:8px;background:#fff;color:#26384a;font:600 14px Arial,sans-serif;cursor:pointer">' +
    '<span aria-hidden="true">&#8962;</span><span class="home-label">HOME</span></button>';
}
