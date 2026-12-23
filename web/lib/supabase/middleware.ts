import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { parsePreview, PREVIEW_COOKIE } from "@/lib/previewTarget";

// Pages anyone can open without signing in.
const PUBLIC_PATHS = ["/login", "/forgot-password", "/auth"];

// Runs before every page: keeps the login fresh and sends signed-out
// visitors to the sign-in screen.
export async function updateSession(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC_PATHS.some(
    (p) => path === p || path.startsWith(`${p}/`),
  );
  // Signing in or out always ends a preview (see lib/previewTarget.ts).
  const endPreview = isPublic && request.cookies.has(PREVIEW_COOKIE);
  if (endPreview) request.cookies.delete(PREVIEW_COOKIE);

  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value),
          );
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }

  if (endPreview) response.cookies.delete(PREVIEW_COOKIE);

  // Previewing as a user is look only: nothing can be sent except starting or
  // leaving a preview. The database refuses changes too.
  if (
    parsePreview(request.cookies.get(PREVIEW_COOKIE)?.value) &&
    !["GET", "HEAD"].includes(request.method) &&
    !path.startsWith("/preview/")
  ) {
    return new NextResponse("You're previewing as a user, so nothing can be changed. Exit the preview first.", { status: 403 });
  }

  return response;
}
