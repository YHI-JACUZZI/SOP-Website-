"use client";

import { useActionState, useEffect, useState } from "react";
import PendingButton from "@/components/PendingButton";
import { savePerson, setPersonActive, type RowState } from "@/app/admin/people/actions";

type Role = { id: number; name: string; department: { name: string } | null };
type Person = { id: string; email: string; full_name: string | null; job_title: string | null; reports_to: string | null; role: { id: number; name: string } | null };

const field = "h-10 w-full rounded-lg border border-line bg-surface px-2 text-sm";
const label = "text-xs font-semibold uppercase tracking-wide text-muted";
const nameOf = (p: { full_name: string | null; email: string }) => p.full_name || p.email;

// The edit form on one person's page: name, job title, reports-to and role.
export function PersonEditForm({ p, others, roles }: {
  p: Person;
  others: { id: string; full_name: string | null; email: string }[];
  roles: Role[];
}) {
  const [state, action] = useActionState<RowState, FormData>(savePerson, {});
  const [showSaved, setShowSaved] = useState(false);
  const [changed, setChanged] = useState(false);
  useEffect(() => {
    if (!state.saved) return;
    setShowSaved(true);
    setChanged(false);
    const t = setTimeout(() => setShowSaved(false), 4000);
    return () => clearTimeout(t);
  }, [state.saved]);

  return (
    <form action={action} onChange={() => { setChanged(true); setShowSaved(false); }}
      className={`flex flex-col gap-4 rounded-xl bg-surface p-5 ${changed ? "ring-2 ring-accent" : "border border-line"}`}>
      <input type="hidden" name="id" value={p.id} />
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <label htmlFor="pf-name" className={label}>Name</label>
          <input id="pf-name" name="full_name" defaultValue={p.full_name ?? ""} placeholder="Add their name" className={field} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="pf-title" className={label}>Job title</label>
          <input id="pf-title" name="job_title" defaultValue={p.job_title ?? ""} placeholder={p.role?.name ?? "e.g. Lead installer"} className={field} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="pf-reports" className={label}>Reports to</label>
          <select id="pf-reports" name="reports_to" defaultValue={p.reports_to ?? ""} className={field}>
            <option value="">Their department manager</option>
            {others.map((x) => <option key={x.id} value={x.id}>{nameOf(x)}</option>)}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="pf-role" className={label}>Role (what they can see)</label>
          <select id="pf-role" name="role_id" defaultValue={p.role?.id ?? ""} className={field}>
            <option value="">No role yet</option>
            {roles.map((r) => <option key={r.id} value={r.id}>{r.name}{r.department ? ` (${r.department.name})` : ""}</option>)}
          </select>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {showSaved ? (
          <span role="status" className="flex h-10 items-center justify-center rounded-lg bg-ok-bg px-4 font-semibold text-ok">Saved ✓</span>
        ) : (
          <PendingButton pendingLabel="Saving…"
            className={`h-10 rounded-lg px-5 font-semibold ${changed ? "bg-btn text-white" : "text-accent ring-1 ring-accent"}`}>
            Save changes
          </PendingButton>
        )}
        {changed && !state.error && <span className="text-xs font-semibold text-accent">Unsaved changes</span>}
        {state.error && <span role="alert" className="text-sm text-danger">{state.error}</span>}
      </div>
    </form>
  );
}

// Switches someone's account off, after a confirm.
export function RemovePersonButton({ p }: { p: { id: string; full_name: string | null; email: string } }) {
  return (
    <form action={setPersonActive}
      onSubmit={(e) => { if (!window.confirm(`Remove ${nameOf(p)}? They won't be able to sign in. Their signed SOPs and certificates are kept, and you can restore them later.`)) e.preventDefault(); }}>
      <input type="hidden" name="id" value={p.id} />
      <input type="hidden" name="active" value="false" />
      <input type="hidden" name="name" value={nameOf(p)} />
      <PendingButton pendingLabel="Removing…" className="h-10 rounded-lg px-4 text-sm font-semibold text-danger ring-1 ring-danger">Remove from the site</PendingButton>
    </form>
  );
}
