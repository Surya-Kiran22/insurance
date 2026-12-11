import { supabase } from "./supabase.js";

// Maintenance flag, cached for 15 seconds so it does not cost a database query per request.
let cache = { on: false, at: 0 };

export async function isMaintenance(): Promise<boolean> {
  if (Date.now() - cache.at < 15_000) return cache.on;
  const { data } = await supabase.from("app_settings").select("value").eq("key", "maintenance_mode").maybeSingle();
  cache = { on: data?.value === true, at: Date.now() };
  return cache.on;
}

export async function setMaintenance(on: boolean) {
  await supabase.from("app_settings").upsert({ key: "maintenance_mode", value: on, updated_at: new Date().toISOString() });
  cache = { on, at: Date.now() };
}
