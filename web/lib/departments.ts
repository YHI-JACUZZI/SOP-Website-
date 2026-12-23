import type { IconName } from "@/components/Icon";
import { createClient } from "@/lib/supabase/server";

// A department as the SOPs tab shows it. icon, color, summary, sort and active
// come from 0013_sops_by_department.sql; before that file is run they're missing
// and the defaults below are used.
export type Department = {
  id: number;
  name: string;
  icon: IconName;
  color: DeptColor;
  summary: string | null;
  sort: number;
  active: boolean;
};

// Icons and colours an admin can pick for a department.
export const DEPT_ICONS = ["building", "megaphone", "trend", "hammer", "bookOpen", "gear", "people", "truck", "doc"] as const satisfies readonly IconName[];
export const DEPT_COLORS = ["wh", "admin", "sales", "sm", "prod", "pm", "pc", "roof"] as const;
export type DeptColor = (typeof DEPT_COLORS)[number];

// The role colours already in globals.css, which have light and dark versions.
export const deptStyle = (c: DeptColor) =>
  ({ "--dc": `var(--r-${c})`, "--dc-bg": `var(--r-${c}-bg)` }) as React.CSSProperties;

const DEFAULTS: Record<string, { icon: IconName; color: DeptColor }> = {
  Admin: { icon: "building", color: "admin" },
  Marketing: { icon: "megaphone", color: "sales" },
  Sales: { icon: "trend", color: "sm" },
  Production: { icon: "hammer", color: "wh" },
  HR: { icon: "bookOpen", color: "prod" },
};

// Company-wide SOPs (IDs with COM) belong to no department. The SOPs tab shows
// them as one more tile, which can't be edited or hidden.
export const COMPANY_WIDE: Department = {
  id: 0, name: "Company Wide", icon: "people", color: "pc",
  summary: "SOPs that apply across the whole company.", sort: 0, active: true,
};
export const inDepartment = (s: HubSop, d: Department) => (s.department_id ?? COMPANY_WIDE.id) === d.id;

type Row = { id: number; name: string; icon?: string | null; color?: string | null; summary?: string | null; sort?: number | null; active?: boolean | null };

export function toDepartment(r: Row): Department {
  const d = DEFAULTS[r.name];
  const icon = (DEPT_ICONS as readonly string[]).includes(r.icon ?? "") ? (r.icon as IconName) : d?.icon ?? "doc";
  const color = (DEPT_COLORS as readonly string[]).includes(r.color ?? "") ? (r.color as DeptColor) : d?.color ?? "pc";
  return { id: r.id, name: r.name, icon, color, summary: r.summary ?? null, sort: r.sort ?? 0, active: r.active ?? true };
}

// Every department, in the order admins set (hidden ones included).
export async function listDepartments(): Promise<Department[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("departments").select("*").returns<Row[]>();
  return (data ?? []).map(toDepartment).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
}

export type HubSop = {
  id: string;
  title: string;
  status: string;
  department_id: number | null;
  general: boolean;
  roles: string[];
};

// SOPs (not policies or handbook pages) this person may open, with the roles
// each is for. The database's permission rules do the filtering.
export async function listHubSops(): Promise<HubSop[]> {
  const supabase = await createClient();
  const base = "id, title, status, department_id, kind";
  const first = await supabase.from("sops").select(`${base}, general`).neq("status", "archived").order("id");
  const res = first.error ? await supabase.from("sops").select(base).neq("status", "archived").order("id") : first;
  const [{ data: links }, { data: roles }] = await Promise.all([
    supabase.from("sop_roles").select("sop_id, role_id"),
    supabase.from("roles").select("id, name"),
  ]);
  const roleName = new Map((roles ?? []).map((r) => [r.id as number, r.name as string]));
  const rolesOf = new Map<string, string[]>();
  for (const l of links ?? []) {
    const n = roleName.get(l.role_id as number);
    if (n) rolesOf.set(l.sop_id as string, [...(rolesOf.get(l.sop_id as string) ?? []), n]);
  }
  type R = { id: string; title: string; status: string; department_id: number | null; kind?: string; general?: boolean };
  return ((res.data ?? []) as R[])
    .filter((s) => (s.kind ?? "sop") === "sop")
    .map((s) => ({
      id: s.id, title: s.title, status: s.status, department_id: s.department_id,
      general: !!s.general, roles: (rolesOf.get(s.id) ?? []).sort(),
    }));
}
