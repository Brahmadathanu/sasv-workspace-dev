const HUB_PATH = "/utilities-hub/";
const RETURN_KEY = "sasv.inventoryPreview.returnTo";
const previewPaths = new Set([
  "/shared/stock-purchase-explorer.html",
  "/shared/procurement-execution-console.html",
  "/shared/mrp-material-board.html",
]);
const defaultCanonicalPaths = new Set([
  "/shared/stock-purchase-explorer",
  "/shared/mrp-material-board",
]);

// Only the three canonical preview pages may be sign-in destinations.
export function inventoryPreviewPath(value, origin) {
  if (!value?.startsWith("/") || value.startsWith("//")) return null;
  let url;
  try { url = new URL(value, origin); } catch { return null; }
  const isPreview = previewPaths.has(url.pathname) || previewPaths.has(url.pathname + ".html");
  if (url.origin !== origin || !isPreview) return null;
  const mode = url.searchParams.get("inventoryPreview");
  // C1: Explorer and MRP Material Board read canonical consumption by default; "legacy" is the client rollback switch.
  // The procurement console needs the explicit read-only "canonical" mode to use the preview session.
  if (mode !== "canonical" && !(mode === null && defaultCanonicalPaths.has(url.pathname.replace(/\.html$/, "")))) return null;
  return url.pathname + url.search;
}

export function previewSignInPath(location) {
  const path = inventoryPreviewPath(location.pathname + location.search, location.origin);
  return path ? HUB_PATH + "?returnTo=" + encodeURIComponent(path) : HUB_PATH;
}

export function previewReturnPath(location, storage) {
  const params = new URLSearchParams(location.search);
  const requested = params.get("returnTo");
  try {
    if (requested !== null) {
      const path = inventoryPreviewPath(requested, location.origin);
      if (path) storage?.setItem(RETURN_KEY, path);
      else storage?.removeItem(RETURN_KEY);
      return path;
    }
    if (!location.pathname.startsWith("/utilities-hub/auth/")) return null;
    return inventoryPreviewPath(storage?.getItem(RETURN_KEY), location.origin);
  } catch {
    return inventoryPreviewPath(requested, location.origin);
  }
}

export function clearPreviewReturn(storage) {
  try { storage?.removeItem(RETURN_KEY); } catch { /* storage may be unavailable */ }
}

function sessionErrorState(error) {
  if (error.code === "refresh_token_not_found" ||
      error.code === "refresh_token_already_used" ||
      error.name === "AuthSessionMissingError" ||
      [400, 401, 403].includes(error.status)) return "sign-in";
  return "unavailable";
}

export function createInventoryPreviewSession(auth, location) {
  let pending;
  let redirecting = false;

  async function restore() {
    try {
      const { data, error } = await auth.getSession();
      if (error) return { state: sessionErrorState(error) };
      const session = data?.session;
      if (!session?.user?.id || !session.access_token) return { state: "sign-in" };

      if (session.expires_at && session.expires_at <= Date.now() / 1000) {
        const { data: fresh, error: refreshError } = await auth.refreshSession();
        if (refreshError) return { state: sessionErrorState(refreshError) };
        const renewed = fresh?.session;
        if (!renewed?.user?.id || !renewed.access_token ||
            (renewed.expires_at && renewed.expires_at <= Date.now() / 1000)) {
          return { state: "sign-in" };
        }
        return { state: "ready", session: renewed };
      }
      return { state: "ready", session };
    } catch (error) {
      return { state: sessionErrorState(error) };
    }
  }

  return async function requireSession() {
    if (!pending) pending = restore().finally(() => { pending = undefined; });
    const result = await pending;
    if (result.state === "sign-in" && !redirecting) {
      redirecting = true;
      location.replace(previewSignInPath(location));
    }
    return result;
  };
}

export function createInventoryPreviewFetch({ requireSession, fetch, restOrigin }) {
  return async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input.url ?? input.href, restOrigin);
    if (url.origin !== restOrigin || !url.pathname.startsWith("/rest/v1/")) {
      return fetch(input, init);
    }
    const result = await requireSession();
    if (result.state !== "ready") {
      return new Response(JSON.stringify({
        message: result.state === "sign-in"
          ? "Sign in to open the inventory preview."
          : "Session restoration is temporarily unavailable. Reload to retry.",
      }), {
        status: result.state === "sign-in" ? 401 : 503,
        headers: { "Content-Type": "application/json" },
      });
    }
    (init?.signal ?? input.signal)?.throwIfAborted();
    const headers = new Headers(init?.headers ?? input.headers);
    headers.set("Authorization", `Bearer ${result.session.access_token}`);
    return fetch(input, { ...init, headers });
  };
}
