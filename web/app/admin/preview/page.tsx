import { redirect } from "next/navigation";
import AppShell from "@/components/AppShell";
import PreviewButton from "@/components/PreviewButton";
import { getMyProfile, PROFILE_FIELDS, type Profile } from "@/lib/profile";
import { createClient } from "@/lib/supabase/server";

type Role = { id: number; name: string; is_admin: boolean; is_manager: boolean; department: { name: string } | null };

const nameOf = (p: Profile) => p.full_name || p.email;
const card = "overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface shadow-[var(--shadow)]";
const row = "flex items-center justify-between gap-4 px-5 py-3";

// Admins pick a role or a person here and see the whole site the way they do.
export default async function PreviewPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const me = await getMyProfile();
  if (!me?.role?.is_admin) redirect("/");

  const { error } = await searchParams;
  const supabase = await createClient();
  const [{ data: roles }, { data: people }] = await Promise.all([
    supabase.from("roles").select("id, name, is_admin, is_manager, department:departments(name)").eq("is_admin", false).order("id").returns<Role[]>(),
    supabase.from("profiles").select(PROFILE_FIELDS).eq("active", true).order("full_name").returns<Profile[]>(),
  ]);
  const team = (people ?? []).filter((p) => !p.role?.is_admin);

  return (
    <AppShell profile={me}>
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-10 sm:px-6">
        <div>
          <h1 className="font-display text-3xl font-bold">Preview as user</h1>
          <p className="text-muted">
            See the site the way your team does: their menu, SOPs, processes and dashboard. It&apos;s look only, so nothing gets signed or changed.
          </p>
        </div>
        {error && <p role="alert" className="rounded-lg bg-danger-bg p-3 text-sm text-danger">{error}</p>}

        <div className="grid items-start gap-6 lg:grid-cols-2">
          <section className={card}>
            <div className="border-b border-line px-5 py-4">
              <h2 className="font-display text-lg font-bold">A role</h2>
              <p className="text-[13px] text-muted">What anyone new in that role would see</p>
            </div>
            <ul className="divide-y divide-line">
              {(roles ?? []).map((r) => (
                <li key={r.id} className={row}>
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{r.name}</span>
                    <span className="block text-[13px] text-muted">{r.department?.name ?? "No department"}{r.is_manager && " · Manager"}</span>
                  </span>
                  <PreviewButton as={`role:${r.id}`} name={r.name} />
                </li>
              ))}
            </ul>
          </section>

          <section className={card}>
            <div className="border-b border-line px-5 py-4">
              <h2 className="font-display text-lg font-bold">A person</h2>
              <p className="text-[13px] text-muted">Includes their own assignments, progress and certificates</p>
            </div>
            {team.length === 0 && <p className="px-5 py-4 text-sm text-muted">Nobody here yet. Add people on Manage people.</p>}
            <ul className="divide-y divide-line">
              {team.map((p) => (
                <li key={p.id} className={row}>
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{nameOf(p)}</span>
                    <span className="block text-[13px] text-muted">{p.role?.name ?? "No role yet"}</span>
                  </span>
                  <PreviewButton as={`person:${p.id}`} name={nameOf(p)} />
                </li>
              ))}
            </ul>
          </section>
        </div>
      </main>
    </AppShell>
  );
}
