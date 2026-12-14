import { redirect } from "next/navigation";
import AppShell from "@/components/AppShell";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile, PROFILE_FIELDS, type Profile } from "@/lib/profile";
import { AddPersonForm } from "@/components/LinkForms";
import PeopleTable, { type PeopleRow } from "@/components/PeopleTable";
import { lastSignIns } from "@/lib/signIns";
import { setPersonActive } from "./actions";

type Role = { id: number; name: string; department: { name: string } | null };
type Person = Profile & { job_title: string | null; reports_to: string | null };

const nameOf = (p: { full_name: string | null; email: string }) => p.full_name || p.email;

export default async function ManagePeoplePage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const me = await getMyProfile();
  if (!me?.role?.is_admin) redirect("/");

  const { error, notice } = await searchParams;
  const supabase = await createClient();
  const [{ data: people }, { data: roles }, signIns] = await Promise.all([
    supabase.from("profiles").select(`${PROFILE_FIELDS}, job_title, reports_to`).order("full_name", { nullsFirst: true }).order("email").returns<Person[]>(),
    supabase.from("roles").select("id, name, department:departments(name)").order("name").returns<Role[]>(),
    lastSignIns(),
  ]);
  const everyone = people ?? [];
  const byId = new Map(everyone.map((p) => [p.id, p]));
  const current = everyone.filter((p) => p.active);
  const removed = everyone.filter((p) => !p.active);
  const missingNames = current.filter((p) => !p.full_name).length;

  const rows: PeopleRow[] = current.map((p) => {
    const boss = p.reports_to ? byId.get(p.reports_to) : null;
    const signIn = signIns?.has(p.id) ? signIns.get(p.id) ?? "never" : null;
    return {
      id: p.id,
      name: nameOf(p),
      email: p.email,
      hasName: !!p.full_name,
      jobTitle: p.job_title,
      role: p.role?.name ?? null,
      department: p.role?.department?.name ?? null,
      reportsTo: boss ? nameOf(boss) : null,
      lastSignIn: signIn,
      isMe: p.id === me.id,
    };
  });

  return (
    <AppShell profile={me}>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-8 px-4 py-10 sm:px-6">
        <div>
          <h1 className="font-display text-3xl font-bold">Manage people</h1>
          <p className="text-muted">
            Click anyone to change their name, title, who they report to, their role, or to get them a sign-in link.
            {missingNames > 0 && ` ${missingNames} ${missingNames === 1 ? "person has" : "people have"} no name yet.`}
          </p>
        </div>

        {error && <p role="alert" className="rounded-lg bg-danger-bg p-3 text-sm text-danger">{error}</p>}
        {notice && <p role="status" className="rounded-lg bg-ok-bg p-3 text-sm text-ok">{notice}</p>}

        <details className="group rounded-xl border border-line bg-surface p-5">
          <summary className="cursor-pointer font-display text-lg font-bold">+ Add someone</summary>
          <p className="mt-1 mb-3 text-sm text-muted">Makes their account and gives you a sign-in link to send them yourself.</p>
          <AddPersonForm roles={roles ?? []} />
        </details>

        <section className="flex flex-col gap-3">
          <h2 className="font-display text-lg font-bold">Everyone ({current.length})</h2>
          <PeopleTable rows={rows} />
        </section>

        {removed.length > 0 && (
          <details className="rounded-[var(--radius-card)] border border-line bg-surface p-4 shadow-[var(--shadow)]">
            <summary className="cursor-pointer font-display text-lg font-bold">Removed ({removed.length})</summary>
            <p className="mt-2 text-sm text-muted">They can&apos;t sign in and don&apos;t show on People or the Org chart. Their signed SOPs and certificates are kept.</p>
            <ul className="mt-3 flex flex-col divide-y divide-line">
              {removed.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span><span className="font-semibold">{nameOf(p)}</span> <span className="text-sm text-muted">{p.email}</span></span>
                  <form action={setPersonActive}>
                    <input type="hidden" name="id" value={p.id} />
                    <input type="hidden" name="active" value="true" />
                    <input type="hidden" name="name" value={nameOf(p)} />
                    <button type="submit" className="text-sm font-semibold text-accent underline">Restore</button>
                  </form>
                </li>
              ))}
            </ul>
          </details>
        )}
      </main>
    </AppShell>
  );
}
