import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import AppShell from "@/components/AppShell";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMyProfile, PROFILE_FIELDS, type Profile } from "@/lib/profile";
import PreviewButton from "@/components/PreviewButton";
import { SignInLinkButton } from "@/components/LinkForms";
import { PersonEditForm, RemovePersonButton } from "@/components/PersonEdit";
import { type Assignment } from "@/lib/tracking";

type Role = { id: number; name: string; department: { name: string } | null };
type Person = Profile & { job_title: string | null; reports_to: string | null; start_date: string | null; created_at: string };

const nameOf = (p: { full_name: string | null; email: string }) => p.full_name || p.email;
const card = "flex flex-col gap-3 rounded-xl border border-line bg-surface p-5";
const longDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

// One person's page behind Manage people: their details, what their role
// lets them see, sign-in link, and Remove.
export default async function PersonPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await getMyProfile();
  if (!me?.role?.is_admin) redirect("/");
  const { id } = await params;

  const supabase = await createClient();
  const [{ data: p }, { data: people }, { data: roles }, { data: assignments }, { data: completions }] = await Promise.all([
    supabase.from("profiles").select(`${PROFILE_FIELDS}, job_title, reports_to, start_date, created_at`).eq("id", id).maybeSingle<Person>(),
    supabase.from("profiles").select("id, full_name, email, active").order("full_name").returns<{ id: string; full_name: string | null; email: string; active: boolean }[]>(),
    supabase.from("roles").select("id, name, department:departments(name)").order("name").returns<Role[]>(),
    supabase.from("assignments").select("id, sop_id, person_id, role_id, due_date, refresh_months").returns<Assignment[]>(),
    supabase.from("completions").select("sop_id").eq("person_id", id).returns<{ sop_id: string }[]>(),
  ]);
  if (!p) notFound();

  const admin = createAdminClient();
  const lastSignIn = admin ? (await admin.auth.admin.getUserById(id)).data.user?.last_sign_in_at ?? "never" : null;

  const roleId = p.role?.id ?? null;
  const assigned = new Set((assignments ?? []).filter((a) => a.person_id === id || (roleId !== null && a.role_id === roleId)).map((a) => a.sop_id));
  const done = new Set((completions ?? []).map((c) => c.sop_id).filter((s) => assigned.has(s)));
  const others = (people ?? []).filter((x) => x.active && x.id !== id);
  const isMe = p.id === me.id;

  const access = !p.role
    ? "No role yet, so they only see company-wide SOPs, policies and the handbook."
    : p.role.is_admin
      ? "Admin: sees and edits everything, including Manage people, Import SOP and chart editing."
      : p.role.is_manager
        ? `Manager: sees ${p.role.department?.name ?? "their department"} SOPs and charts, plus Team progress, and can assign SOPs to their team.`
        : `Sees SOPs and charts for the ${p.role.name} role${p.role.department ? ` in ${p.role.department.name}` : ""}, plus anything assigned to them.`;

  return (
    <AppShell profile={me}>
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-10 sm:px-6">
        <Link href="/admin/people" className="text-sm font-semibold text-accent hover:underline">‹ Back to Manage people</Link>

        <div>
          <h1 className="font-display text-3xl font-bold">{nameOf(p)}{isMe && <span className="text-lg font-normal text-muted"> (you)</span>}</h1>
          <p className="text-muted">
            {p.email}
            {p.job_title && <> · {p.job_title}</>}
            {!p.active && <> · <span className="font-semibold text-danger">Removed</span></>}
          </p>
        </div>

        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ["Last signed in", lastSignIn === null ? "–" : lastSignIn === "never" ? "Not yet" : longDate(lastSignIn)],
            ["Account made", longDate(p.created_at)],
            ["Start date", p.start_date ? longDate(p.start_date) : "–"],
            ["SOPs done", assigned.size ? `${done.size} of ${assigned.size}` : "None assigned"],
          ].map(([k, v]) => (
            <div key={k} className="rounded-xl border border-line bg-surface p-3">
              <dt className="text-xs font-semibold uppercase tracking-wide text-muted">{k}</dt>
              <dd className="mt-1 font-semibold">{v}</dd>
            </div>
          ))}
        </dl>

        <section className="flex flex-col gap-3">
          <h2 className="font-display text-lg font-bold">Details</h2>
          <PersonEditForm p={p} others={others} roles={roles ?? []} />
        </section>

        <section className={card}>
          <h2 className="font-display text-lg font-bold">What they can see</h2>
          <p className="text-sm">{access}</p>
          <p className="text-xs text-muted">This comes from their role. Change the role above to change it.</p>
          {p.active && !p.role?.is_admin && (
            <div><PreviewButton as={`person:${p.id}`} name={nameOf(p)}>See the site as {nameOf(p)}</PreviewButton></div>
          )}
        </section>

        <section className={card}>
          {lastSignIn === "never" ? (
            <>
              <h2 className="font-display text-lg font-bold">Invite</h2>
              <p className="-mt-2 text-sm text-muted">They haven&apos;t signed in yet. Make their link, then click &ldquo;Email invite&rdquo; to send it from your own email.</p>
              <SignInLinkButton email={p.email} name={p.full_name} invite label="Make invite link" />
            </>
          ) : (
            <>
              <h2 className="font-display text-lg font-bold">Sign-in</h2>
              <p className="-mt-2 text-sm text-muted">For a lost link or a forgotten password. Make a link, then copy it or email it to them.</p>
              <SignInLinkButton email={p.email} name={p.full_name} />
            </>
          )}
        </section>

        <section className={card}>
          <h2 className="font-display text-lg font-bold">More about them</h2>
          <div className="flex flex-wrap gap-4 text-sm font-semibold">
            <Link href={`/onboarding?person=${p.id}`} className="text-accent underline">Onboarding checklist</Link>
            {p.role?.department && <Link href="/team" className="text-accent underline">Team progress</Link>}
            <Link href="/org" className="text-accent underline">Org chart</Link>
          </div>
        </section>

        {!isMe && p.active && (
          <section className={card}>
            <h2 className="font-display text-lg font-bold">Remove</h2>
            <p className="-mt-2 text-sm text-muted">They won&apos;t be able to sign in. Their signed SOPs and certificates are kept, and you can restore them from the bottom of Manage people.</p>
            <div><RemovePersonButton p={p} /></div>
          </section>
        )}
      </main>
    </AppShell>
  );
}
