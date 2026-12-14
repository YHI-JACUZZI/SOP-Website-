import { createClient } from "@/lib/supabase/server";

// A product line (Jacuzzi, Roofing…) or a sub-type under one (Jacuzzi: Sam's
// Club, Home Depot…). parent is null for a top-level line.
export type ProductLine = { key: string; name: string; parent: string | null };
export type ProductLineRow = ProductLine & { sort: number; active: boolean };

// Every product line, sub-types right after their line. Empty until
// 0012_map_subflows_and_lines.sql has been run; no sub-types until 0014.
export async function listProductLines({ includeHidden = false } = {}): Promise<ProductLineRow[]> {
  const supabase = await createClient();
  let rows: ProductLineRow[] = [];
  const full = await supabase.from("product_lines").select("key, name, sort, active, parent_key").order("sort");
  if (!full.error) {
    rows = (full.data ?? []).map((r) => ({ key: r.key, name: r.name, sort: r.sort, active: r.active, parent: r.parent_key ?? null }));
  } else {
    // 0014 not run yet: no parent_key column, so no sub-types.
    const { data } = await supabase.from("product_lines").select("key, name, sort, active").order("sort");
    rows = (data ?? []).map((r) => ({ key: r.key, name: r.name, sort: r.sort, active: r.active, parent: null }));
  }
  const keys = new Set(rows.map((r) => r.key));
  const tops = rows.filter((r) => !r.parent || !keys.has(r.parent));
  const out: ProductLineRow[] = [];
  for (const t of tops) {
    if (!includeHidden && !t.active) continue;
    out.push({ ...t, parent: null });
    for (const c of rows) if (c.parent === t.key && (includeHidden || c.active)) out.push(c);
  }
  return out;
}

// Name to show where a sub-type appears on its own, e.g. "Jacuzzi: Sam's Club".
export function fullLineName(l: ProductLine, all: ProductLine[]) {
  const p = l.parent ? all.find((x) => x.key === l.parent) : null;
  return p ? `${p.name}: ${l.name}` : l.name;
}
