import { type NextRequest, NextResponse } from "next/server";
import { PROFILE_FIELDS, type Profile } from "@/lib/profile";
import { parsePreview, PREVIEW_COOKIE, previewValue } from "@/lib/previewTarget";
import { createClient } from "@/lib/supabase/server";

// Starts previewing the site as a person or role. Admins only.
export async function POST(request: NextRequest) {
  const go = (path: string) => NextResponse.redirect(new URL(path, request.url), { status: 303 });
  const fail = (message: string) => go(`/admin/preview?error=${encodeURIComponent(message)}`);

  const supabase = await createClient(null);
  const { data: isAdmin } = await supabase.rpc("is_admin");
  if (!isAdmin) return go("/");

  const target = parsePreview(String((await request.formData()).get("as")));
  if (!target) return fail("Pick a role or a person to preview.");

  let roleId: number | null = target.kind === "role" ? target.id : null;
  if (target.kind === "person") {
    const { data: person } = await supabase.from("profiles").select(PROFILE_FIELDS).eq("id", target.id).maybeSingle<Profile>();
    if (!person?.active) return fail("That person isn't active, so there's nothing to preview.");
    if (person.role?.is_admin) return fail("Admins see everything you see, so there's nothing to preview.");
    roleId = person.role?.id ?? null;
  }

  // Make sure the database really answers as them before showing anything as
  // "their view". If 0016 hasn't been run it would still answer as the admin.
  const asThem = await createClient(target);
  const { data: seenRole, error } = await asThem.rpc("my_role_id");
  if (error || seenRole !== roleId)
    return fail("Previews aren't switched on in the database yet. Run 0016_preview_as_user.sql in Supabase, then try again.");

  const response = go("/");
  response.cookies.set(PREVIEW_COOKIE, previewValue(target), {
    httpOnly: true, sameSite: "lax", secure: request.nextUrl.protocol === "https:", path: "/", maxAge: 60 * 60 * 4,
  });
  return response;
}
