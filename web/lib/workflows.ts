import { createClient } from "@/lib/supabase/server";
import type { Side } from "@/lib/process-map/edgePath";

// A lane belongs to a role or a department; its steps take that owner.
export type Lane = { key: string; label: string; color: string; rows?: number; role_id?: number; department_id?: number };
// fromSide/toSide/via: an arrow an admin shaped by hand (see lib/process-map/edgePath.ts).
export type Edge = {
  from: string; to: string; label?: string; route?: "lv" | "rv" | "down-over"; exit?: "bottom";
  fromSide?: Side; toSide?: Side; via?: [number, number][];
};

export type WorkflowSummary = {
  id: string;
  name: string;
  parent_id: string | null;
  department: { name: string } | null;
};

export type Workflow = WorkflowSummary & {
  summary: string | null;
  department_id: number | null;
  parent_step: string | null;
  lanes: Lane[];
  edges: Edge[];
  routing: string | null;
};

export type Step = {
  key: string;
  label: string;
  type: "step" | "decision" | "terminal" | "placeholder";
  lane: string;
  col: number;
  row: number;
  sop_id: string | null;
  drill_id: string | null;
  owner_role_id: number | null;
  owner_department_id: number | null;
  note: string | null;
  // Added by 0012_map_subflows_and_lines.sql (empty until that file is run).
  description?: string | null;
  lines?: string[] | null;
  versions?: Record<string, StepVersion> | null;
};

// A different name, SOP or detailed chart for one product line.
export type StepVersion = { label?: string; sop_id?: string; drill_id?: string; description?: string };

const STEP_FIELDS = "workflow_id, key, label, type, lane, col, row, sop_id, drill_id, owner_role_id, owner_department_id, note";
const STEP_FIELDS_NEW = `${STEP_FIELDS}, description, lines, versions`;

const SUMMARY_FIELDS = "id, name, parent_id, department:departments(name)";

// Only charts the database's permission rules let this person see.
export async function listMyWorkflows(): Promise<WorkflowSummary[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("workflows")
    .select(SUMMARY_FIELDS)
    .order("sort")
    .order("name")
    .returns<WorkflowSummary[]>();
  return data ?? [];
}

export async function getWorkflow(id: string): Promise<{ workflow: Workflow; steps: Step[] } | null> {
  if (!/^[a-z0-9-]{1,64}$/.test(id)) return null;
  const supabase = await createClient();
  const [{ data: workflow }, { data: steps }] = await Promise.all([
    supabase
      .from("workflows")
      .select(`${SUMMARY_FIELDS}, summary, department_id, parent_step, lanes, edges, routing`)
      .eq("id", id)
      .maybeSingle<Workflow>(),
    selectSteps(id),
  ]);
  if (!workflow) return null;
  return { workflow, steps: (steps ?? []) as unknown as Step[] };
}

// Steps with the newer fields, or without them if 0012 hasn't been run yet.
async function selectSteps(chartId?: string) {
  const supabase = await createClient();
  const get = (fields: string) => {
    const q = supabase.from("workflow_steps").select(fields);
    return chartId ? q.eq("workflow_id", chartId) : q;
  };
  const first = await get(STEP_FIELDS_NEW);
  if (!first.error) return first;
  return get(STEP_FIELDS);
}

// Every SOP ID a chart step already points at, written or not.
export async function listStepSopIds(): Promise<string[]> {
  const { data } = await selectSteps();
  const steps = (data ?? []) as unknown as Step[];
  return [...new Set(steps.flatMap((s) => [s.sop_id, ...Object.values(s.versions ?? {}).map((v) => v.sop_id)]).filter((x): x is string => !!x))];
}

export type MapChart = Workflow & { summary: string | null; steps: Step[] };

// Every chart this person may see, with its steps, for the zoomable map.
export async function getAllCharts(): Promise<MapChart[]> {
  const supabase = await createClient();
  const [{ data: workflows }, { data: steps }] = await Promise.all([
    supabase
      .from("workflows")
      .select(`${SUMMARY_FIELDS}, summary, department_id, parent_step, lanes, edges, routing`)
      .order("sort")
      .returns<Workflow[]>(),
    selectSteps(),
  ]);
  const byChart = new Map<string, Step[]>();
  for (const s of (steps ?? []) as unknown as (Step & { workflow_id?: string })[]) {
    const id = s.workflow_id!;
    if (!byChart.has(id)) byChart.set(id, []);
    byChart.get(id)!.push(s);
  }
  return (workflows ?? []).map((w) => ({ ...w, steps: byChart.get(w.id) ?? [] }));
}
