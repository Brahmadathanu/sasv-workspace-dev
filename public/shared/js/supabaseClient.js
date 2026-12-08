// js/supabaseClient.js
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

import {
  createInventoryPreviewFetch,
  createInventoryPreviewSession,
  inventoryPreviewPath,
} from "./inventory-preview-session.js?v=20261208-auth-2";

const isInventoryPreview = Boolean(inventoryPreviewPath(
  window.location.pathname + window.location.search, window.location.origin,
));

// Supabase configuration - using remote instance
const SUPABASE_URL = "https://qhmoqtxpeasamtlxaoak.supabase.co";
const SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFobW9xdHhwZWFzYW10bHhhb2FrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTkwMzc0MDMsImV4cCI6MjA3NDYxMzQwM30.jCGzy4y_-35wEBfvbRABy56mAjO6dr6Tti-aODiwDs4";

// Initialize the client with standard configuration
export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
  },
  global: {
    ...(isInventoryPreview && {
      fetch: createInventoryPreviewFetch({
        requireSession: () => inventoryPreviewSession(),
        fetch: globalThis.fetch.bind(globalThis),
        restOrigin: SUPABASE_URL,
      }),
    }),
    headers: {
      "x-client-info": "daily-worklog-app@1.0.0",
    },
  },
});

const inventoryPreviewSession = createInventoryPreviewSession(supabase.auth, window.location);

// Gate initial rendering as well as subsequent protected transport requests.
export async function inventoryPreviewReady() {
  if (!isInventoryPreview) return true;
  const { state } = await inventoryPreviewSession();
  if (state === "unavailable" && !document.getElementById("inventory-session-retry")) {
    const retry = document.createElement("button");
    retry.id = "inventory-session-retry";
    retry.textContent = "Could not restore your session. Reload to retry.";
    retry.addEventListener("click", () => window.location.reload());
    document.body.prepend(retry);
  }
  return state === "ready";
}

// Schema-scoped query clients derived from the single auth client.
// This avoids multiple GoTrueClient instances under the same storage key.
export const labSupabase = supabase.schema("lab");
export const hrSupabase = supabase.schema("hr");

// Enhanced error handler for CORS and network issues (if needed)
export const handleSupabaseError = (error) => {
  if (error && typeof error === "object") {
    const message = error.message || String(error);
    if (message.includes("CORS") || message.includes("Failed to fetch")) {
      console.error(
        "CORS/Network Error: The Supabase instance may need CORS configuration for localhost:3000",
      );
      console.error(
        'To fix: Add "http://localhost:3000" to the Supabase project\'s CORS allowed origins in the dashboard',
      );
      return {
        ...error,
        userMessage:
          "Network connection error. Please check your connection or contact support.",
        isCorsError: true,
      };
    }
  }
  return error;
};
