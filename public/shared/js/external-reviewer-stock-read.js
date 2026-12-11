import { supabase } from "./supabaseClient.js";
export async function isExternalReviewer() {
  const { data, error } = await supabase.rpc("app_is_external_reviewer");
  if (error) return false;
  return data === true;
}
export async function readExternalStock(kind) {
  const { data, error } = await supabase.rpc("erp_external_stock_snapshot",{ p_kind:kind });
  if (error) throw error;
  return Array.isArray(data)?data:[];
}
