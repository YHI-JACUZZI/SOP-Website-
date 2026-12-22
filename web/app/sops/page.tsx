import Link from "next/link";
import AppShell from "@/components/AppShell";
import DashboardHeader from "@/components/DashboardHeader";
import { getMyProfile } from "@/lib/profile";
import { listMySops } from "@/lib/sops";
import { createClient } from "@/lib/supabase/server";
import {
  isAssigned, shortDate, statusFor, STATUS_STYLE,
  type Assignment, type Completion, type Refresher, type Status, type View,
} from "@/lib/tracking";

const ORDER = { overdue: 0, refresh: 1, reread: 2, reading: 3, todo: 4, done: 5 } as const;

// The dashboard tiles open this page with one of these filters.
const FILTERS = {
  all: { label: "All", empty: "", keep: () => true },
  open: { label: "To finish", empty: "Nothing left to finish. You're all caught up.", keep: (s: Status) => s !== "done" },
  overdue: { label: "Overdue", empty: "Nothing is overdue. Nice work.", keep: (s: Status) => s === "overdue" },
  refresh: { label: "Refreshers due", empty: "No refreshers are due right now.", keep: (s: Status) => s === "refresh" },
  done: { label: "Done", empty: "Nothing finished yet.", keep: (s: Status) => s === "done" },
} as const;
type Filter = keyof typeof FILTERS;

// One section per kind of document. "All" always shows the ones with an empty
// note; the rest only appear when there's something in them.
const SECTIONS = [
  { kind: "sop", title: "SOPs", empty: "No SOPs for your role yet." },
  { kind: "policy", title: "Policies", empty: "No policies are assigned to you right now." },
  { kind: "handbook", title: "Employee handbook", empty: null },
] as const;

// My SOPs: every SOP for your role, plus the policies and handbook sections
// assigned to you, each in its own section, with where you are on each one.
// The filters (?show=open|overdue|refresh|done) match the dashboard tiles.
export default async function MySops({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const { show: rawShow } = await searchParams;
  const show: Filter = rawShow && rawShow in FILTERS ? (rawShow as Filter) : "all";
  const supabase = await createClient();
  const profile = await getMyProfile();
  const me = profile?.id ?? "";
  const [sops, { data: completions }, { data: views }, { data: assignments }, { data: refreshers }] = await Promise.all([
    listMySops(),
    supabase.from("completions").select("sop_id, person_id, revision, completed_at").eq("person_id", me).returns<Completion[]>(),
    supabase.from("sop_views").select("sop_id, person_id, first_viewed_at, last_viewed_at").eq("person_id", me).returns<View[]>(),
    supabase.from("assignments").select("id, sop_id, person_id, role_id, due_date, refresh_months").returns<Assignment[]>(),
    supabase.from("refreshers").select("sop_id, person_id, revision, score, passed, completed_at").eq("person_id", me).returns<Refresher[]>(),
  ]);
  const roleId = profile?.role?.id ?? null;
  const allRows = sops
    .filter((sop) => sop.kind === "sop" || isAssigned(sop.id, me, roleId, assignments ?? []))
    .map((sop) => ({
      sop,
      ...statusFor({
        sopId: sop.id, revision: sop.revision, personId: me, roleId,
        completions: completions ?? [], views: views ?? [], assignments: assignments ?? [], refreshers: refreshers ?? [],
      }),
    }))
    .sort((a, b) => ORDER[a.status] - ORDER[b.status] || (a.due ?? "9").localeCompare(b.due ?? "9") || a.sop.id.localeCompare(b.sop.id));
  const inView = (f: Filter) => allRows.filter((r) => FILTERS[f].keep(r.status));
  const shown = inView(show);
  const sections = SECTIONS
    .map((s) => ({ ...s, rows: shown.filter((r) => r.sop.kind === s.kind) }))
    .filter((s) => s.rows.length > 0 || (show === "all" && s.empty));
  const countOf = (f: Filter) => inView(f).length;

  return (
    <AppShell profile={profile}>
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-8 sm:px-6 sm:py-10">
        <DashboardHeader profile={profile} active="mysops" />
        <nav aria-label="Filter my SOPs" className="flex flex-wrap gap-2">
          {(Object.keys(FILTERS) as Filter[]).map((f) => {
            const on = f === show;
            return (
              <Link key={f} href={f === "all" ? "/sops" : `/sops?show=${f}`} aria-current={on ? "page" : undefined}
                className={`press flex h-9 items-center gap-2 rounded-full px-3.5 text-sm font-semibold ${
                  on ? "bg-btn text-white" : "border border-line bg-surface hover:border-accent hover:text-accent"}`}>
                {FILTERS[f].label}
                <span className={`rounded-full px-1.5 text-xs ${on ? "bg-white/20" : "bg-surface-2 text-muted"}`}>{countOf(f)}</span>
              </Link>
            );
          })}
        </nav>
        {sections.length === 0 && (
          <p className="rounded-lg bg-ok-bg p-4 text-sm font-semibold text-ok">{FILTERS[show].empty}</p>
        )}
        {sections.map((section) => (
          <section key={section.kind} aria-labelledby={`my-${section.kind}`} className="flex flex-col gap-3">
            <h2 id={`my-${section.kind}`} className="flex items-baseline gap-2 font-display text-lg font-bold">
              {section.title}
              <span className="text-sm font-semibold text-muted">{section.rows.length}</span>
            </h2>
            {section.rows.length === 0 ? (
              <p className="rounded-lg border border-line bg-surface p-4 text-sm text-muted">{section.empty}</p>
            ) : (
              <ul className="stagger flex flex-col divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface shadow-[var(--shadow)]">
                {section.rows.map(({ sop, status, date, due, nextRefresh }) => (
                  <li key={sop.id}>
                    <Link href={`/sops/${sop.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 hover:bg-surface-2">
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="flex items-center gap-2 font-mono text-[11px] tracking-wide text-accent">
                          {sop.id}
                          {sop.status === "draft" && <span className="rounded bg-caution-bg px-1.5 py-0.5 text-caution">DRAFT</span>}
                        </span>
                        <span className="font-semibold">{sop.title}</span>
                        <span className="text-xs text-muted">
                          Rev {sop.revision}
                          {sop.department && ` · ${sop.department.name}`}
                          {due && status !== "done" && ` · due ${shortDate(due)}`}
                          {status === "done" && nextRefresh && ` · refresher ${shortDate(nextRefresh)}`}
                        </span>
                      </span>
                      <span className="whitespace-nowrap rounded-md px-2 py-0.5 text-[13px] font-semibold"
                        style={{ background: STATUS_STYLE[status].bg, color: STATUS_STYLE[status].fg }}>
                        {STATUS_STYLE[status].text}
                        {date && ` ${shortDate(date)}`}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </main>
    </AppShell>
  );
}
