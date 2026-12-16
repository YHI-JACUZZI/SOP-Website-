import { createClient } from "@/lib/supabase/server";

export type MyCert = {
  sop_id: string;
  revision: string;
  completed_at: string;
  certificate_id: string;
  sop: { title: string; kind?: string | null } | null;
  kind: "Sign-off" | "Refresher";
  score?: number | null;
  total?: number | null;
};

type Row = Omit<MyCert, "kind">;

// Every certificate the signed-in person has earned: signed sign-offs and
// passed refreshers, newest first.
export async function listMyCerts(personId: string): Promise<MyCert[]> {
  if (!personId) return [];
  const supabase = await createClient();
  const [{ data: signed }, { data: passed }] = await Promise.all([
    supabase.from("completions").select("sop_id, revision, completed_at, certificate_id, sop:sops(title, kind)")
      .eq("person_id", personId).not("signed_name", "is", null).returns<Row[]>(),
    supabase.from("refreshers").select("sop_id, revision, completed_at, certificate_id, score, total, sop:sops(title, kind)")
      .eq("person_id", personId).eq("passed", true).returns<Row[]>(),
  ]);
  return [
    ...(signed ?? []).map((c) => ({ ...c, kind: "Sign-off" as const })),
    ...(passed ?? []).map((c) => ({ ...c, kind: "Refresher" as const })),
  ].sort((a, b) => b.completed_at.localeCompare(a.completed_at));
}

// Finished with the old "Mark as complete" button but never signed, so no
// certificate yet. Signing the SOP now turns each one into a certificate.
export async function listUnsigned(personId: string) {
  if (!personId) return [];
  const supabase = await createClient();
  const { data } = await supabase.from("completions").select("sop_id, revision, completed_at, sop:sops(title, revision)")
    .eq("person_id", personId).is("signed_name", null)
    .returns<{ sop_id: string; revision: string; completed_at: string; sop: { title: string; revision: string } | null }[]>();
  // Only the SOP's current revision can be signed.
  return (data ?? []).filter((c) => c.sop && c.sop.revision === c.revision);
}
