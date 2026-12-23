import Link from "next/link";
import { notFound } from "next/navigation";
import AppShell from "@/components/AppShell";
import ImportForm from "@/components/ImportForm";
import { getMyProfile } from "@/lib/profile";
import { getSop } from "@/lib/sops";
import { createClient } from "@/lib/supabase/server";
import { listStepSopIds } from "@/lib/workflows";

// Admins change a document after it's published: its title, ID, who it's
// for, and the text itself.
export default async function EditDocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [me, sop] = await Promise.all([getMyProfile(), getSop(id)]);
  if (!sop || !me?.role?.is_admin) notFound();

  const supabase = await createClient();
  const [{ data: sops }, { data: roles }, { data: departments }, { data: sopRoles }, plannedIds] =
    await Promise.all([
      supabase.from("sops").select("id, title, revision, department_id, status, kind, for_everyone").order("id"),
      supabase.from("roles").select("id, name, department_id").order("name"),
      supabase.from("departments").select("id, name").order("name"),
      supabase.from("sop_roles").select("sop_id, role_id"),
      listStepSopIds(),
    ]);

  return (
    <AppShell profile={me}>
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-6 py-10">
        <div className="flex flex-col gap-1">
          <Link href={`/sops/${sop.id}`} className="self-start text-sm font-medium text-accent">← Back to the document</Link>
          <h1 className="font-display text-3xl font-bold">Edit {sop.title}</h1>
          <p className="text-muted">
            Change the title, ID or details on the left, and click into the
            document to change its text. Nothing changes for your team until you save.
          </p>
        </div>
        <ImportForm
          key={sop.id}
          editId={sop.id}
          sops={sops ?? []}
          roles={roles ?? []}
          departments={departments ?? []}
          sopRoles={sopRoles ?? []}
          plannedIds={plannedIds}
          me={me.full_name || me.email}
        />
      </main>
    </AppShell>
  );
}
