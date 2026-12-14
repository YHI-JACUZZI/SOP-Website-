"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getMyProfile } from "@/lib/profile";
import { createClient } from "@/lib/supabase/server";

const BACK = "/admin/lines";
const NEEDS_SQL = "Run 0014_product_line_subtypes.sql in Supabase first.";
const text = (v: FormDataEntryValue | null, max = 60) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const go = (key: "error" | "notice", msg: string): never => redirect(`${BACK}?${key}=${encodeURIComponent(msg)}`);
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "line";

async function requireAdmin() {
  const me = await getMyProfile();
  if (!me?.role?.is_admin) go("error", "Only admins can do that.");
}

function done(msg: string): never {
  revalidatePath(BACK);
  revalidatePath("/map", "layout");
  return go("notice", msg);
}

// Add a product line, or a type under one (parent = the line's key).
export async function addLine(formData: FormData) {
  await requireAdmin();
  const name = text(formData.get("name"));
  const parent = text(formData.get("parent"), 40) || null;
  if (!name) go("error", "Give it a name.");
  const supabase = await createClient();
  const { data: rows, error: readErr } = await supabase.from("product_lines").select("key, sort, parent_key");
  if (readErr) go("error", /parent_key/.test(readErr.message) ? NEEDS_SQL : `Couldn't save: ${readErr.message}`);
  const all = (rows ?? []) as { key: string; sort: number; parent_key: string | null }[];
  if (parent && !all.some((r) => r.key === parent && !r.parent_key)) go("error", "That product line no longer exists.");
  const base = parent ? `${parent}-${slug(name)}` : slug(name);
  let key = base;
  for (let i = 2; all.some((r) => r.key === key); i++) key = `${base}-${i}`;
  const sort = Math.max(0, ...all.filter((r) => (r.parent_key ?? null) === parent).map((r) => r.sort)) + 1;
  const { error } = await supabase.from("product_lines").insert({ key, name, sort, parent_key: parent });
  if (error) go("error", /parent_key/.test(error.message) ? NEEDS_SQL : `Couldn't save: ${error.message}`);
  done(`${name} added.`);
}

export async function renameLine(formData: FormData) {
  await requireAdmin();
  const key = text(formData.get("key"), 40);
  const name = text(formData.get("name"));
  if (!key || !name) go("error", "Give it a name.");
  const supabase = await createClient();
  const { error } = await supabase.from("product_lines").update({ name }).eq("key", key);
  if (error) go("error", `Couldn't save: ${error.message}`);
  done(`Renamed to ${name}.`);
}

// Hide a line or type from the map, or show it again. Chart steps keep their tags.
export async function setLineShown(formData: FormData) {
  await requireAdmin();
  const key = text(formData.get("key"), 40);
  const active = formData.get("active") === "1";
  const supabase = await createClient();
  const { error } = await supabase.from("product_lines").update({ active }).eq("key", key);
  if (error) go("error", `Couldn't save: ${error.message}`);
  done(active ? "Shown on the map again." : "Hidden from the map. Chart steps keep their tags.");
}
