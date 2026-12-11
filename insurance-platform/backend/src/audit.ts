import { supabase } from "./supabase.js";

type Entry = {
  actorId?: string | null;
  actorRole?: string | null;
  action: string;
  target?: string | null;
  oldValue?: unknown;
  newValue?: unknown;
  ip?: string | null;
};

// Hash chaining happens in the database trigger. A failed audit write is logged loudly
// but does not take the request down.
export async function audit(e: Entry): Promise<void> {
  const { error } = await supabase.from("audit_log").insert({
    actor_id: e.actorId ?? null,
    actor_role: e.actorRole ?? null,
    action: e.action,
    target: e.target ?? null,
    old_value: e.oldValue ?? null,
    new_value: e.newValue ?? null,
    ip: e.ip ?? null,
  });
  if (error) console.error("AUDIT WRITE FAILED", e.action, error.message);
}
