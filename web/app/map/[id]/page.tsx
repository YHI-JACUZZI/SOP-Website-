import Link from "next/link";
import { notFound } from "next/navigation";
import ChartTools from "@/components/ChartTools";
import FlowChart from "@/components/FlowChart";
import AppShell from "@/components/AppShell";
import { fullLineName, listProductLines } from "@/lib/productLines";
import { getMyProfile } from "@/lib/profile";
import { createClient } from "@/lib/supabase/server";
import { getWorkflow, listMyWorkflows } from "@/lib/workflows";

export default async function MapPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; notice?: string; edit?: string }>;
}) {
  const { id } = await params;
  const { error, notice, edit } = await searchParams;
  const supabase = await createClient();
  const [profile, chart, charts, { data: sops }, { data: roles }, { data: departments }, productLines] = await Promise.all([
    getMyProfile(),
    getWorkflow(id),
    listMyWorkflows(),
    // The database only returns SOPs this person may open.
    supabase.from("sops").select("id, title, revision, status").neq("status", "archived"),
    supabase.from("roles").select("id, name, department_id").order("name"),
    supabase.from("departments").select("id, name").order("name"),
    // Sub-types show with their line's name, e.g. "Jacuzzi: Sam's Club".
    listProductLines().then((ls) => ls.map((l) => ({ key: l.key, name: fullLineName(l, ls) }))),
  ]);
  // Not found and not allowed look the same.
  if (!chart) notFound();
  const { workflow, steps } = chart;
  const parent = charts.find((c) => c.id === workflow.parent_id);
  const isAdmin = !!profile?.role?.is_admin;

  return (
    <AppShell profile={profile}>
      <main className="mx-auto flex w-full max-w-[1400px] flex-1 flex-col gap-4 px-4 py-6 sm:px-6">
        <Link href="/map" className="self-start text-sm font-semibold text-accent">← Back to the zoomable map</Link>
        <nav aria-label="Charts" className="flex flex-wrap gap-2 text-sm">
          {charts.map((c) => (
            <Link key={c.id} href={`/map/${c.id}`} aria-current={c.id === workflow.id ? "page" : undefined}
              className={`rounded-lg px-3 py-1.5 font-semibold ring-1 ${
                c.id === workflow.id ? "bg-ink text-on-ink ring-ink" : "bg-surface ring-line hover:ring-accent"
              }`}>
              {c.parent_id ? "↳ " : ""}{c.name}
            </Link>
          ))}
        </nav>
        {isAdmin && (
          <ChartTools
            key={workflow.id}
            chart={{ id: workflow.id, name: workflow.name, summary: workflow.summary, department_id: workflow.department_id, parent_id: workflow.parent_id }}
            charts={charts.map((c) => ({ id: c.id, name: c.name }))}
            departments={departments ?? []}
          />
        )}
        {error && <p role="alert" className="rounded-lg bg-danger-bg p-3 text-sm text-danger">{error}</p>}
        {notice && <p role="status" className="rounded-lg bg-ok-bg p-3 text-sm text-ok">{notice}</p>}
        <div className="flex flex-col gap-1">
          {parent && (
            <Link href={`/map/${parent.id}`} className="text-sm font-medium text-accent">← {parent.name}</Link>
          )}
          <h1 className="font-display text-2xl font-bold">{workflow.name}</h1>
          {workflow.summary && <p className="text-muted">{workflow.summary}</p>}
        </div>
        <FlowChart
          workflow={workflow}
          steps={steps}
          sops={sops ?? []}
          readableCharts={charts.map((c) => c.id)}
          charts={charts.map((c) => ({ id: c.id, name: c.name }))}
          viewer={{ roleId: profile?.role?.id ?? null, deptId: profile?.role?.department?.id ?? null }}
          roles={roles ?? []}
          departments={departments ?? []}
          isAdmin={isAdmin}
          productLines={productLines}
          autoEdit={edit === "1"}
        />
      </main>
    </AppShell>
  );
}
