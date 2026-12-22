import { SOP_ID_PATTERN } from "@/lib/docId";
import { createClient } from "@/lib/supabase/server";

export type Sop = {
  id: string;
  title: string;
  revision: string;
  status: string;
  kind: "sop" | "handbook" | "policy";
  for_everyone: boolean;
  department: { name: string } | null;
};

const SOP_FIELDS = "id, title, revision, status, kind, for_everyone, department:departments(name)";

export { SOP_ID_PATTERN };

// Only returns SOPs the database's permission rules let this person see.
// Drafts come back for admins only.
export async function listMySops(): Promise<Sop[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("sops")
    .select(SOP_FIELDS)
    .neq("status", "archived")
    .order("id")
    .returns<Sop[]>();
  return data ?? [];
}

export async function getSop(id: string): Promise<Sop | null> {
  if (!SOP_ID_PATTERN.test(id)) return null;
  const supabase = await createClient();
  const { data } = await supabase
    .from("sops")
    .select(SOP_FIELDS)
    .eq("id", id)
    .maybeSingle<Sop>();
  return data;
}
