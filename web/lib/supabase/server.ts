import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { parsePreview, PREVIEW_COOKIE, previewValue, type PreviewTarget } from "@/lib/previewTarget";

// Who the admin is previewing as right now, or null when they're just themselves.
export async function getPreview(): Promise<PreviewTarget | null> {
  return parsePreview((await cookies()).get(PREVIEW_COOKIE)?.value);
}

// Supabase client for server components, server actions and route handlers.
// It reads and writes the login cookie so each request knows who is signed in.
// During a preview it asks the database to answer as the previewed person or role;
// pass a preview (or null for none) to override that.
export async function createClient(preview?: PreviewTarget | null) {
  const cookieStore = await cookies();
  const as = preview === undefined ? await getPreview() : preview;

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      global: { headers: as ? { "x-preview-as": previewValue(as) } : {} },
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options),
            );
          } catch {
            // Server components can't set cookies; the middleware refreshes them instead.
          }
        },
      },
    },
  );
}
