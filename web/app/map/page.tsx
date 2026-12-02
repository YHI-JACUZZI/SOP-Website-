import AppShell from "@/components/AppShell";
import ProcessMap from "@/components/ProcessMap";
import { getMyProfile } from "@/lib/profile";
import type { ChartIn, MapInput } from "@/lib/process-map/engine";
import { createClient } from "@/lib/supabase/server";
import { getAllCharts } from "@/lib/workflows";
import "./process-map.css";

// The zoomable company map: every chart this person may see, nested inside
// the steps that open them. Each chart can still be edited on /map/[id].
export default async function MapHome({
  searchParams,
}: {
  searchParams: Promise<{ sop?: string; chart?: string; step?: string }>;
}) {
  const focus = await searchParams;
  const supabase = await createClient();
  const profile = await getMyProfile();
  const [charts, { data: sops }, { data: roles }, { data: departments }, lines, { data: done }] = await Promise.all([
    getAllCharts(),
    // The database only returns SOPs this person may open.
    supabase.from("sops").select("id, title, status").neq("status", "archived"),
    supabase.from("roles").select("id, name, department_id"),
    supabase.from("departments").select("id, name").order("name"),
    // Empty until 0012_map_subflows_and_lines.sql has been run.
    supabase.from("product_lines").select("key, name").eq("active", true).order("sort").then((r) => r.data ?? []),
    profile ? supabase.from("completions").select("sop_id").eq("person_id", profile.id) : Promise.resolve({ data: [] }),
  ]);

  const rootId = charts.find((c) => c.id === "company")?.id ?? charts.find((c) => !c.parent_id)?.id ?? charts[0]?.id ?? "";
  const input: MapInput = {
    rootId,
    charts: Object.fromEntries(charts.map((c): [string, ChartIn] => [c.id, {
      id: c.id, name: c.name, summary: c.summary, lanes: c.lanes, edges: c.edges,
      steps: c.steps.map((s) => ({ ...s, description: s.description ?? null, lines: s.lines ?? null, versions: s.versions ?? null })),
    }])),
    lines: lines as { key: string; name: string }[],
    roleDept: Object.fromEntries((roles ?? []).map((r) => [r.id as number, (r.department_id as number | null) ?? null])),
    doneSops: [...new Set(((done ?? []) as { sop_id: string }[]).map((d) => d.sop_id))],
  };

  // Highlight choices: the departments and roles that own lanes on the charts.
  const seen = new Set<string>();
  const deptOwners: { key: string; label: string; color: string }[] = [];
  const roleOwners: { key: string; label: string; color: string }[] = [];
  for (const c of charts) {
    for (const l of c.lanes) {
      const key = l.role_id ? `r:${l.role_id}` : l.department_id ? `d:${l.department_id}` : null;
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const name = l.role_id
        ? roles?.find((r) => r.id === l.role_id)?.name ?? l.label
        : departments?.find((d) => d.id === l.department_id)?.name ?? l.label;
      (l.role_id ? roleOwners : deptOwners).push({ key, label: name as string, color: l.color });
    }
  }
  deptOwners.sort((a, b) => a.label.localeCompare(b.label));
  roleOwners.sort((a, b) => a.label.localeCompare(b.label));
  const myOwner = profile?.role?.id ? `r:${profile.role.id}` : null;

  return (
    <AppShell profile={profile}>
      {rootId ? (
        <ProcessMap
          input={input}
          sops={(sops ?? []) as { id: string; title: string; status: string }[]}
          owners={{ departments: deptOwners, roles: roleOwners }}
          myOwner={myOwner}
          isAdmin={!!profile?.role?.is_admin}
          focus={{ sop: focus.sop, chart: focus.chart, step: focus.step }}
        />
      ) : (
        <main className="mx-auto w-full max-w-3xl px-6 py-10">
          <h1 className="font-display text-2xl font-bold">Company map</h1>
          <p className="mt-2 text-muted">There are no charts you can see yet.</p>
        </main>
      )}
    </AppShell>
  );
}
