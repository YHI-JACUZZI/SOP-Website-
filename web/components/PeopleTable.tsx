"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

export type PeopleRow = {
  id: string;
  name: string;
  email: string;
  hasName: boolean;
  jobTitle: string | null;
  role: string | null;
  department: string | null;
  reportsTo: string | null;
  // Last sign-in, "never" if they haven't used their link yet, null if unknown.
  lastSignIn: string | "never" | null;
  isMe: boolean;
};

const input = "h-10 rounded-lg border border-line bg-surface px-3 text-sm";
const th = "px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-muted";
const td = "whitespace-nowrap px-3 py-2 align-middle";

function Status({ r }: { r: PeopleRow }) {
  if (!r.hasName) return <span className="rounded-full bg-caution-bg px-2 py-0.5 text-xs font-semibold text-caution">Needs a name</span>;
  if (!r.role) return <span className="rounded-full bg-caution-bg px-2 py-0.5 text-xs font-semibold text-caution">No role</span>;
  if (r.lastSignIn === "never") return <span className="rounded-full bg-line px-2 py-0.5 text-xs font-semibold text-muted">Not signed in yet</span>;
  return <span className="rounded-full bg-ok-bg px-2 py-0.5 text-xs font-semibold text-ok">Active</span>;
}

// Everyone on Manage people as one line each. Click a row to open that
// person's page, where their details and access are edited.
export default function PeopleTable({ rows }: { rows: PeopleRow[] }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [dept, setDept] = useState("");
  const depts = useMemo(() => [...new Set(rows.map((r) => r.department ?? "No department"))].sort(), [rows]);

  const shown = rows.filter((r) => {
    if (dept && (r.department ?? "No department") !== dept) return false;
    const s = q.trim().toLowerCase();
    if (!s) return true;
    return [r.name, r.email, r.jobTitle, r.role, r.reportsTo].some((v) => v?.toLowerCase().includes(s));
  });

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email, title or role"
          aria-label="Search people" className={`${input} min-w-0 flex-1 sm:max-w-sm`} />
        <select value={dept} onChange={(e) => setDept(e.target.value)} aria-label="Department" className={input}>
          <option value="">All departments</option>
          {depts.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
        {(q || dept) && <span className="self-center text-sm text-muted">Showing {shown.length} of {rows.length}</span>}
      </div>

      <div className="overflow-x-auto rounded-xl border border-line bg-surface">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="border-b border-line">
            <tr>
              <th className={th}>Name</th>
              <th className={th}>Job title</th>
              <th className={th}>Role</th>
              <th className={th}>Department</th>
              <th className={th}>Reports to</th>
              <th className={th}>Status</th>
              <th className={th}><span className="sr-only">Open</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {shown.map((r) => (
              <tr key={r.id} onClick={() => router.push(`/admin/people/${r.id}`)}
                className="cursor-pointer transition-colors hover:bg-accent/5">
                <td className={td}>
                  <Link href={`/admin/people/${r.id}`} onClick={(e) => e.stopPropagation()} title={r.email} className="whitespace-nowrap font-semibold hover:underline">
                    {r.name}{r.isMe && <span className="font-normal text-muted"> (you)</span>}
                  </Link>
                </td>
                <td className={td}>{r.jobTitle ?? <span className="text-muted">–</span>}</td>
                <td className={td}>{r.role ?? <span className="text-muted">–</span>}</td>
                <td className={td}>{r.department ?? <span className="text-muted">–</span>}</td>
                <td className={td}>{r.reportsTo ?? <span className="text-muted">Dept manager</span>}</td>
                <td className={td}><Status r={r} /></td>
                <td className={`${td} text-right text-muted`} aria-hidden>›</td>
              </tr>
            ))}
            {shown.length === 0 && (
              <tr><td colSpan={7} className="px-3 py-6 text-center text-muted">No one matches.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
