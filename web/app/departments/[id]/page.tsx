import Link from "next/link";
import { notFound } from "next/navigation";
import AppShell from "@/components/AppShell";
import Icon from "@/components/Icon";
import { COMPANY_WIDE, deptStyle, inDepartment, listDepartments, listHubSops, type HubSop } from "@/lib/departments";
import { getMyProfile } from "@/lib/profile";
import { getAllCharts } from "@/lib/workflows";
import { setSopGeneral } from "../actions";

const VIEWS = [
  { id: "process", label: "By process" },
  { id: "role", label: "By role" },
  { id: "general", label: "General" },
  { id: "all", label: "All" },
] as const;
type ViewId = (typeof VIEWS)[number]["id"];

// One department's SOPs, grouped by process, by role, the General basics, or all.
export default async function DepartmentSops({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ view?: string; edit?: string; error?: string }>;
}) {
  const { id } = await params;
  const { view: v, edit, error } = await searchParams;
  const view: ViewId = VIEWS.some((x) => x.id === v) ? (v as ViewId) : "process";
  const [profile, depts, allSops, charts] = await Promise.all([getMyProfile(), listDepartments(), listHubSops(), getAllCharts()]);
  const dept = [...depts, COMPANY_WIDE].find((d) => String(d.id) === id);
  if (!dept) notFound();
  const isAdmin = !!profile?.role?.is_admin;
  const editing = isAdmin && edit === "1";
  const sops = allSops.filter((s) => inDepartment(s, dept));
  // Not your department and nothing in it for you looks the same as not found.
  if (!isAdmin && sops.length === 0 && profile?.role?.department?.id !== dept.id) notFound();

  // A process an SOP belongs to: a chart with a step that links to it.
  const processOf = new Map<string, { id: string; name: string }>();
  // The most detailed chart wins: a step deep inside Production beats the company map.
  const parentOf = new Map(charts.map((c) => [c.id, c.parent_id]));
  const depth = (cid: string) => { let n = 0, p = parentOf.get(cid); while (p && n < 20) { n++; p = parentOf.get(p); } return n; };
  for (const c of [...charts].sort((x, y) => depth(y.id) - depth(x.id))) {
    if (c.id === "company") continue;
    for (const st of c.steps) {
      const ids = [st.sop_id, ...Object.values(st.versions ?? {}).map((x) => x.sop_id)].filter(Boolean) as string[];
      for (const sid of ids) if (!processOf.has(sid)) processOf.set(sid, { id: c.id, name: c.name });
    }
  }

  const shown = view === "general" ? sops.filter((s) => s.general) : sops;
  const tabHref = (t: ViewId) => `/departments/${dept.id}?view=${t}${editing ? "&edit=1" : ""}`;

  const row = (s: HubSop) => (
    <li key={s.id} className="flex items-center gap-2 pr-3">
      <Link href={`/sops/${s.id}`} className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 hover:text-accent">
        <span className="font-mono text-[11px] tracking-wide text-accent">{s.id}</span>
        <span className="min-w-0 flex-1 font-semibold">{s.title}</span>
        {s.status === "draft" && <span className="rounded bg-caution-bg px-1.5 py-0.5 text-[11px] font-semibold text-caution">DRAFT</span>}
        {s.general && <span className="rounded-full bg-[var(--dc-bg)] px-2 py-0.5 text-xs font-bold text-[var(--dc)]">General</span>}
      </Link>
      {editing && (
        <form action={setSopGeneral}>
          <input type="hidden" name="id" value={s.id} />
          <input type="hidden" name="dept" value={dept.id} />
          <input type="hidden" name="view" value={view} />
          <input type="hidden" name="general" value={s.general ? "0" : "1"} />
          <button type="submit" aria-pressed={s.general}
            className={`h-8 whitespace-nowrap rounded-full border px-3 text-xs font-semibold ${s.general ? "border-[var(--dc)] text-[var(--dc)]" : "border-dashed border-line text-muted hover:border-accent"}`}>
            {s.general ? "General ✓" : "Mark General"}
          </button>
        </form>
      )}
    </li>
  );
  const list = (items: HubSop[]) => (
    <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">{items.map(row)}</ul>
  );
  const empty = (
    <p className="rounded-lg border border-dashed border-line p-4 text-sm text-muted">
      {view === "general" ? "No General SOPs yet." : "No SOPs here yet."}
      {isAdmin && view === "general" && " Turn on Edit and mark the basics everyone in this department should know."}
    </p>
  );

  let body: React.ReactNode = empty;
  if (shown.length > 0) {
    if (view === "process") {
      const groups = new Map<string, { id: string; name: string; items: HubSop[] }>();
      const loose: HubSop[] = [];
      for (const s of shown) {
        const p = processOf.get(s.id);
        if (!p) { loose.push(s); continue; }
        if (!groups.has(p.id)) groups.set(p.id, { ...p, items: [] });
        groups.get(p.id)!.items.push(s);
      }
      body = (
        <div className="stagger grid gap-4 md:grid-cols-2">
          {[...groups.values()].map((g) => (
            <section key={g.id} className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-line bg-surface-2 p-4">
              <h2 className="flex flex-wrap items-center gap-2 text-[17px] font-extrabold">
                <span className="flex-1">{g.name}</span>
                <Link href={`/map?sop=${encodeURIComponent(g.items[0].id)}`}
                  className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-ctl)] border border-line px-3 text-[13px] font-bold text-accent hover:border-accent">
                  <Icon name="arrowRight" className="size-4" />View flowchart
                </Link>
              </h2>
              {list(g.items)}
            </section>
          ))}
          {loose.length > 0 && (
            <section className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-line bg-surface-2 p-4">
              <h2 className="text-[17px] font-extrabold">Not part of a process yet</h2>
              {list(loose)}
            </section>
          )}
        </div>
      );
    } else if (view === "role") {
      const roles = [...new Set(shown.flatMap((s) => (s.roles.length ? s.roles : ["Not assigned to a role"])))].sort((a, b) =>
        a === "Not assigned to a role" ? 1 : b === "Not assigned to a role" ? -1 : a.localeCompare(b));
      body = (
        <div className="stagger grid gap-4 md:grid-cols-2">
          {roles.map((r) => {
            const items = shown.filter((s) => (s.roles.length ? s.roles.includes(r) : r === "Not assigned to a role"));
            return (
              <section key={r} className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-line bg-surface-2 p-4">
                <h2 className="flex items-center gap-2 text-[17px] font-extrabold">
                  <Icon name="user" className="size-[18px] text-[var(--dc)]" />
                  <span className="flex-1">{r}</span>
                  <span className="text-[13px] font-semibold text-muted">{items.length} SOP{items.length === 1 ? "" : "s"}</span>
                </h2>
                {list(items)}
              </section>
            );
          })}
        </div>
      );
    } else if (view === "general") {
      body = list(shown);
    } else {
      body = (
        <div className="overflow-x-auto rounded-[var(--radius-card)] border border-line bg-surface">
          <table className="w-full min-w-[640px] border-collapse text-sm">
            <thead>
              <tr className="text-left text-xs text-muted">
                <th className="px-4 py-3 font-semibold">SOP</th>
                <th className="px-4 py-3 font-semibold">Process</th>
                <th className="px-4 py-3 font-semibold">General</th>
                <th className="px-4 py-3 font-semibold">Roles</th>
              </tr>
            </thead>
            <tbody>
              {[...shown].sort((a, b) => a.title.localeCompare(b.title)).map((s) => (
                <tr key={s.id} className="border-t border-line">
                  <td className="px-4 py-2.5">
                    <Link href={`/sops/${s.id}`} className="font-semibold hover:text-accent">{s.title}</Link>
                    <span className="ml-2 font-mono text-[11px] text-muted">{s.id}</span>
                  </td>
                  <td className="px-4 py-2.5">{processOf.get(s.id)?.name ?? ""}</td>
                  <td className="px-4 py-2.5">{s.general ? "Yes" : ""}</td>
                  <td className="px-4 py-2.5">{s.roles.join(", ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
  }

  return (
    <AppShell profile={profile}>
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-8 sm:px-6 sm:py-10" style={deptStyle(dept.color)}>
        <nav aria-label="Breadcrumb" className="-mb-3 flex items-center gap-1.5 text-sm font-semibold text-muted">
          <Link href="/departments" className="hover:text-accent">SOPs</Link>
          <span aria-hidden>›</span>
          <span className="text-foreground">{dept.name}</span>
        </nav>
        <div className="flex flex-wrap items-center gap-4">
          <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-[var(--dc-bg)] text-[var(--dc)]">
            <Icon name={dept.icon} className="size-7" />
          </span>
          <div className="flex min-w-0 flex-1 flex-col">
            <h1 className="font-display text-3xl font-extrabold tracking-tight">{dept.name}</h1>
            {dept.summary && <p className="text-muted">{dept.summary}</p>}
          </div>
          {isAdmin && (
            <Link href={editing ? `/departments/${dept.id}?view=${view}` : `/departments/${dept.id}?view=${view}&edit=1`}
              className={`inline-flex h-10 items-center gap-2 rounded-[var(--radius-ctl)] border px-3.5 text-sm font-semibold ${editing ? "border-btn bg-btn text-white" : "border-line bg-surface hover:border-accent"}`}>
              <Icon name="pencil" />{editing ? "Done editing" : "Edit"}
            </Link>
          )}
        </div>

        <div role="tablist" aria-label="View" className="flex flex-wrap gap-1 self-start rounded-2xl border border-line bg-surface p-1">
          {VIEWS.map((t) => (
            <Link key={t.id} role="tab" aria-selected={view === t.id} href={tabHref(t.id)} scroll={false}
              className={`flex h-10 items-center rounded-xl px-4 text-sm font-bold transition ${view === t.id ? "bg-[image:var(--glow)] text-white shadow-[var(--glow-shadow)]" : "text-muted hover:text-foreground"}`}>
              {t.label}
            </Link>
          ))}
        </div>

        {error && <p role="alert" className="rounded-lg bg-danger-bg p-3 text-sm text-danger">{error}</p>}
        {view === "general" && shown.length > 0 && (
          <p className="-mt-2 text-sm text-muted">The basics everyone in {dept.name} should know, whatever their role. They show in the other views too.</p>
        )}
        {body}
        {isAdmin && (
          <Link href="/admin/import" className="inline-flex h-10 items-center gap-2 self-start rounded-[var(--radius-ctl)] border border-dashed border-accent px-3.5 text-sm font-semibold text-accent">
            <Icon name="plus" />Import or create an SOP
          </Link>
        )}
      </main>
    </AppShell>
  );
}
