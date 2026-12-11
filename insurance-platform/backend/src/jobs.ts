import { supabase } from "./supabase.js";
import { runMailWorker, requeueStale } from "./email.js";
import { removeDocs } from "./upload.js";

// Background work that runs inside the API process. Every step is idempotent, so running
// it on several instances at once is safe.
async function cleanup() {
  const now = new Date().toISOString();
  try {
    // Uploads that never became a registration (abandoned drafts) are deleted after 48 hours.
    const cut = new Date(Date.now() - 48 * 3600_000).toISOString();
    const { data: old } = await supabase.from("registration_documents").select("id,storage_path").is("registration_id", null).lt("created_at", cut).limit(200);
    if (old?.length) {
      await removeDocs(old.map((d) => d.storage_path));
      await supabase.from("registration_documents").delete().in("id", old.map((d) => d.id));
    }
    await supabase.from("user_permissions").delete().lt("expires_at", now); // expired temporary rights
    await supabase.from("application_grants").delete().lt("expires_at", now);
    await supabase.from("login_attempts").delete().lt("at", new Date(Date.now() - 7 * 86_400_000).toISOString());
    await supabase.from("email_queue").delete().eq("status", "sent").lt("sent_at", new Date(Date.now() - 30 * 86_400_000).toISOString());
  } catch (e) {
    console.error("cleanup error", (e as Error).message);
  }
}

export function startJobs(): () => void {
  let tick = 0;
  const mail = setInterval(() => {
    void runMailWorker();
    if (++tick % 12 === 0) void requeueStale(); // about once a minute
  }, 5_000);
  const clean = setInterval(() => void cleanup(), 60 * 60_000);
  setTimeout(() => void cleanup(), 30_000);
  return () => { clearInterval(mail); clearInterval(clean); };
}
