import Link from "next/link";
import AppShell from "@/components/AppShell";
import Icon from "@/components/Icon";
import PendingButton from "@/components/PendingButton";
import { COMPANY_WIDE, DEPT_COLORS, DEPT_ICONS, deptStyle, inDepartment, listDepartments, listHubSops, type Department } from "@/lib/departments";
import { getMyProfile } from "@/lib/profile";
import { saveDepartment, setDepartmentShown } from "./actions";

// The SOPs tab: one tile per department. People see the departments they have
// SOPs in (and their own); admins see them all and can edit them.
export default async function SopsByDepartment({
  searchParams,
}: {
  searchParams: Promise<{ edit?: string; error?: string; notice?: string }>;
}) {
  const { edit, error, notice } = await searchParams;
  const [profile, depts, sops] = await Promise.all([getMyProfile(), listDepartments(), listHubSops()]);
  const isAdmin = !!profile?.role?.is_admin;
  const editing = isAdmin && edit === "1";
  const myDept = profile?.role?.department?.id ?? null;
  const count = (d: Department) => sops.filter((s) => inDepartment(s, d)).length;
  const shown = depts.filter((d) => (editing || d.active) && (isAdmin || d.id === myDept || count(d) > 0));
  if (count(COMPANY_WIDE) > 0) shown.push(COMPANY_WIDE);

  return (
    <AppShell profile={profile}>
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-8 sm:px-6 sm:py-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-col gap-1">
            <h1 className="font-display text-3xl font-extrabold tracking-tight sm:text-[34px]">SOPs</h1>
            <p className="text-muted">
              {isAdmin ? "Every department in the company. Pick one to see its SOPs." : "The departments you have SOPs in. Pick one to get to your SOPs."}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {myDept && shown.length > 1 && !editing && (
              <Link href={`/departments/${myDept}`} className="inline-flex h-10 items-center gap-2 rounded-[var(--radius-ctl)] border border-line bg-surface px-3.5 text-sm font-semibold hover:border-accent">
                <Icon name="arrowRight" />My department
              </Link>
            )}
            {isAdmin && (
              <Link href={editing ? "/departments" : "/departments?edit=1"}
                className={`inline-flex h-10 items-center gap-2 rounded-[var(--radius-ctl)] border px-3.5 text-sm font-semibold ${editing ? "border-btn bg-btn text-white" : "border-line bg-surface hover:border-accent"}`}>
                <Icon name="pencil" />{editing ? "Done editing" : "Edit departments"}
              </Link>
            )}
          </div>
        </div>

        {error && <p role="alert" className="rounded-lg bg-danger-bg p-3 text-sm text-danger">{error}</p>}
        {notice && <p role="status" className="rounded-lg bg-ok-bg p-3 text-sm text-ok">{notice}</p>}

        {shown.length === 0 ? (
          <p className="rounded-lg border border-line bg-surface p-4 text-sm text-muted">There are no SOPs for your role yet.</p>
        ) : (
          <ul className="stagger grid gap-3 sm:grid-cols-2">
            {shown.map((d) => {
              const n = count(d);
              return (
                <li key={d.id} className="flex flex-col gap-2" style={deptStyle(d.color)}>
                  <Link href={`/departments/${d.id}`}
                    className={`group flex min-h-[76px] items-center gap-3.5 rounded-2xl border border-line bg-surface p-3 pr-4 shadow-[var(--shadow)] transition duration-300 hover:-translate-y-0.5 hover:border-[var(--dc)] ${d.active ? "" : "opacity-55"}`}>
                    <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[var(--dc-bg)] text-[var(--dc)]">
                      <Icon name={d.icon} className="size-6" />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="text-[17px] font-extrabold leading-tight">{d.name}</span>
                      <span className="text-[13px] font-semibold text-muted">
                        {n} SOP{n === 1 ? "" : "s"}{!d.active && " · hidden"}
                      </span>
                    </span>
                    <Icon name="arrowRight" className="size-[18px] text-muted transition group-hover:translate-x-0.5 group-hover:text-[var(--dc)]" />
                  </Link>
                  {editing && d.id !== COMPANY_WIDE.id && (
                    <details className="rounded-2xl border border-line bg-surface px-4 py-2 text-sm">
                      <summary className="cursor-pointer py-1 font-semibold">Edit {d.name}</summary>
                      <DeptForm d={d} />
                      <form action={setDepartmentShown} className="mb-2">
                        <input type="hidden" name="id" value={d.id} />
                        <input type="hidden" name="active" value={d.active ? "0" : "1"} />
                        <PendingButton pendingLabel="Saving…" className="h-10 rounded-[var(--radius-ctl)] border border-line px-3.5 font-semibold hover:border-accent">
                          {d.active ? "Hide this department" : "Show this department"}
                        </PendingButton>
                      </form>
                    </details>
                  )}
                </li>
              );
            })}
            {editing && (
              <li>
                <details className="rounded-2xl border border-dashed border-line px-4 py-3 text-sm">
                  <summary className="cursor-pointer font-semibold text-accent">+ Add a department</summary>
                  <DeptForm />
                </details>
              </li>
            )}
          </ul>
        )}
        {editing && (
          <p className="text-sm text-muted">
            Who sees a department: anyone whose role has an SOP in it, the people in it, and admins. Hiding one takes it off this page without touching its SOPs.
          </p>
        )}
      </main>
    </AppShell>
  );
}

function DeptForm({ d }: { d?: Department }) {
  return (
    <form action={saveDepartment} className="flex flex-col gap-3 py-3">
      {d && <input type="hidden" name="id" value={d.id} />}
      <label className="flex flex-col gap-1 font-semibold">
        Name
        <input name="name" required defaultValue={d?.name} maxLength={60}
          className="h-11 rounded-[var(--radius-ctl)] border border-line bg-background px-3 text-base font-normal" />
      </label>
      <label className="flex flex-col gap-1 font-semibold">
        Short description
        <input name="summary" defaultValue={d?.summary ?? ""} maxLength={200}
          className="h-11 rounded-[var(--radius-ctl)] border border-line bg-background px-3 text-base font-normal" />
      </label>
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 font-semibold">Icon</legend>
        <div className="flex flex-wrap gap-2">
          {DEPT_ICONS.map((i) => (
            <label key={i} className="cursor-pointer">
              <input type="radio" name="icon" value={i} defaultChecked={(d?.icon ?? "doc") === i} className="peer sr-only" />
              <span className="flex size-11 items-center justify-center rounded-xl border-2 border-transparent bg-chip peer-checked:border-accent peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-accent">
                <Icon name={i} className="size-5" />
              </span>
              <span className="sr-only">{i}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 font-semibold">Colour</legend>
        <div className="flex flex-wrap gap-2">
          {DEPT_COLORS.map((c) => (
            <label key={c} className="cursor-pointer" style={deptStyle(c)}>
              <input type="radio" name="color" value={c} defaultChecked={(d?.color ?? "pc") === c} className="peer sr-only" />
              <span className="flex size-11 items-center justify-center rounded-xl border-2 border-transparent bg-[var(--dc-bg)] peer-checked:border-[var(--dc)] peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-accent">
                <span className="size-5 rounded-md bg-[var(--dc)]" />
              </span>
              <span className="sr-only">Colour {c}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <PendingButton pendingLabel="Saving…" className="h-11 self-start rounded-[var(--radius-ctl)] bg-btn px-5 font-semibold text-white hover:bg-btn-hover">
        {d ? "Save" : `Add department`}
      </PendingButton>
    </form>
  );
}
