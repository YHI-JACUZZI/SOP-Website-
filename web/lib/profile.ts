import { createClient, getPreview } from "@/lib/supabase/server";

export type Profile = {
  id: string;
  email: string;
  full_name: string | null;
  active: boolean;
  role: {
    id: number;
    name: string;
    is_admin: boolean;
    is_manager: boolean;
    department: { id: number; name: string } | null;
  } | null;
};

export const PROFILE_FIELDS =
  "id, email, full_name, active, role:roles(id, name, is_admin, is_manager, department:departments(id, name))";

// Stands in for a person when previewing a role.
const NOBODY = "00000000-0000-0000-0000-000000000000";

// The signed-in person's profile, or null if they aren't signed in
// (or the Phase 3 database setup hasn't been run yet). While an admin is
// previewing, it's the previewed person's profile, or a stand-in for the role.
export async function getMyProfile(): Promise<Profile | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const preview = await getPreview();
  if (preview?.kind === "role") {
    const { data: role } = await supabase
      .from("roles")
      .select("id, name, is_admin, is_manager, department:departments(id, name)")
      .eq("id", preview.id)
      .maybeSingle<NonNullable<Profile["role"]>>();
    return role && { id: NOBODY, email: "", full_name: `Sample ${role.name}`, active: true, role };
  }

  const { data } = await supabase
    .from("profiles")
    .select(PROFILE_FIELDS)
    .eq("id", preview?.id ?? user.id)
    .maybeSingle<Profile>();
  return data;
}
