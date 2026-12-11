import { createClient } from "@supabase/supabase-js";
import { config } from "./config.js";

// Service-role client: server only. Never ship this key to the frontend.
export const supabase = createClient(config.SUPABASE_URL, config.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
