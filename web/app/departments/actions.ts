"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { DEPT_COLORS, DEPT_ICONS } from "@/lib/departments";
import { getMyProfile } from "@/lib/profile";
import { SOP_ID_PATTERN } from "@/lib/sops";
import { createClient } from "@/lib/supabase/server";

const text = (v: FormDataEntryValue | null, max = 200) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const go = (path: string, key: "error" | "notice", msg: string): never =>
  redirect(`${path}${path.includes("?") ? "&" : "?"}${key}=${encodeURIComponent(msg)}`);
const NEEDS_SQL = "Run 0013_sops_by_department.sql in Supabase first.";

async function requireAdmin(back: string) {
  const me = await getMyProfile();
  if (!me?.role?.is_admin) go(back, "error", "Only admins can do that.");
}

// Add a department, or change one's name, icon, colour and description.
export async function saveDepartment(formData: FormData) {
  const back = "/departments?edit=1";
  await requireAdmin(back);
  const id = Number(formData.get("id")) || null;
  const name = text(formData.get("name"), 60);
  const icon = text(formData.get("icon"));
  const color = text(formData.get("color"));
  const summary = text(formData.get("summary"), 200) || null;
  if (!name) go(back, "error", "Give the department a name.");
  if (!(DEPT_ICONS as readonly string[]).includes(icon) || !(DEPT_COLORS as readonly string[]).includes(color)) go(back, "error", "Pick an icon and a colour.");
  const supabase = await createClient();
  let error;
  if (id) {
    ({ error } = await supabase.from("departments").update({ name, icon, color, summary }).eq("id", id));
  } else {
    const { data } = await supabase.from("departments").select("sort").order("sort", { ascending: false }).limit(1);
    const sort = ((data?.[0]?.sort as number | undefined) ?? 0) + 1;
    ({ error } = await supabase.from("departments").insert({ name, icon, color, summary, sort }));
  }
  if (error) go(back, "error", error.code === "23505" ? `There's already a department called ${name}.` : /column/.test(error.message) ? NEEDS_SQL : `Couldn't save: ${error.message}`);
  revalidatePath("/departments", "layout");
  go(back, "notice", `${name} saved.`);
}

// Hide a department from the SOPs tab, or show it again. Nothing is deleted.
export async function setDepartmentShown(formData: FormData) {
  const back = "/departments?edit=1";
  await requireAdmin(back);
  const id = Number(formData.get("id"));
  const active = formData.get("active") === "1";
  const supabase = await createClient();
  const { error } = await supabase.from("departments").update({ active }).eq("id", id);
  if (error) go(back, "error", /column/.test(error.message) ? NEEDS_SQL : `Couldn't save: ${error.message}`);
  revalidatePath("/departments", "layout");
  go(back, "notice", active ? "Department shown again." : "Department hidden. Its SOPs are untouched.");
}

// Mark an SOP as General (basics for everyone in its department), or not.
export async function setSopGeneral(formData: FormData) {
  const dept = Number(formData.get("dept"));
  const view = text(formData.get("view"), 20) || "process";
  const back = `/departments/${dept}?view=${encodeURIComponent(view)}&edit=1`;
  await requireAdmin(back);
  const id = String(formData.get("id") ?? "");
  if (!SOP_ID_PATTERN.test(id)) go(back, "error", "Pick an SOP.");
  const supabase = await createClient();
  const { error } = await supabase.from("sops").update({ general: formData.get("general") === "1" }).eq("id", id);
  if (error) go(back, "error", /column/.test(error.message) ? NEEDS_SQL : `Couldn't save: ${error.message}`);
  revalidatePath(`/departments/${dept}`);
  redirect(back);
}
