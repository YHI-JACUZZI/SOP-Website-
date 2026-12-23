import { redirect } from "next/navigation";
import AppShell from "@/components/AppShell";
import EditTable, { type EditRow } from "@/components/EditTable";
import { getMyProfile } from "@/lib/profile";
import { createClient } from "@/lib/supabase/server";

type Row = Omit<EditRow, "department"> & { department: { name: string } | null };

// Admins pick any SOP, policy or handbook section to edit.
export default async function EditPage() {
  const me = await getMyProfile();
  if (!me?.role?.is_admin) redirect("/");

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("sops")
    .select("id, title, revision, status, kind, for_everyone, updated_at, department:departments(name)")
    .order("id")
    .returns<Row[]>();

  return (
    <AppShell profile={me}>
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-10 sm:px-6">
        <div>
          <h1 className="font-display text-3xl font-bold">Edit</h1>
          <p className="text-muted">
            Click a document to change its title, ID, who it&apos;s for or its text.
          </p>
        </div>
        {error ? (
          <p role="alert" className="rounded-lg bg-danger-bg p-3 text-sm text-danger">Couldn&apos;t load the documents. Refresh the page to try again.</p>
        ) : (
          <EditTable rows={(data ?? []).map((d) => ({ ...d, department: d.department?.name ?? null }))} />
        )}
      </main>
    </AppShell>
  );
}
