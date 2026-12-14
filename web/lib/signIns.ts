import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

// When each account last signed in, from Supabase's own login records.
// Returns null when the secret key isn't set up, so callers can skip it.
export async function lastSignIns(): Promise<Map<string, string | null> | null> {
  const admin = createAdminClient();
  if (!admin) return null;
  const out = new Map<string, string | null>();
  for (let page = 1; page < 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) return out.size ? out : null;
    for (const u of data.users) out.set(u.id, u.last_sign_in_at ?? null);
    if (data.users.length < 1000) break;
  }
  return out;
}
