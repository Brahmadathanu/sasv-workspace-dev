/* eslint-env node */

const { createClient } = require("@supabase/supabase-js");
const { ERROR_KINDS, workerError } = require("./errors");

const SUPABASE_URL = "https://qhmoqtxpeasamtlxaoak.supabase.co";
const SUPABASE_ANON_KEY =
  "sb_publishable_4B59JuHg-PNOAeaAzsFkMg_Rk81sm2a";

function createUserScopedClient(accessToken) {
  const token = String(accessToken || "").trim();
  if (!token) {
    throw workerError(ERROR_KINDS.AUTHORIZATION, "A session token is required.");
  }
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: SUPABASE_ANON_KEY,
      },
    },
  });
}

async function callWorkerRpc(accessToken, name, args) {
  const client = createUserScopedClient(accessToken);
  try {
    const { data, error } = await client.rpc(name, args);
    if (error) throw error;
    return data;
  } finally {
    try {
      await client.removeAllChannels();
    } catch {
      // memory-only client; ignore
    }
  }
}

async function requireWorkerViewPermission(accessToken) {
  return callWorkerRpc(accessToken, "rpc_eaushadhi_require_permission", {
    p_edit: false,
  });
}

module.exports = {
  SUPABASE_URL,
  createUserScopedClient,
  callWorkerRpc,
  requireWorkerViewPermission,
};
