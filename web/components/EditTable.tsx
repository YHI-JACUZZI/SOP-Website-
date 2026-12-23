"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { shortDate } from "@/lib/tracking";

export type EditRow = {
  id: string;
  title: string;
  revision: string;
  status: string;
  kind: "sop" | "policy" | "handbook";
  for_everyone: boolean;
  updated_at: string;
  department: string | null;
};

const KIND = { sop: "SOP", policy: "Policy", handbook: "Handbook" } as const;
const STATUS: Record<string, { text: string; style: string }> = {
  published: { text: "Published", style: "bg-ok-bg text-ok" },
  draft: { text: "Draft", style: "bg-caution-bg text-caution" },
  archived: { text: "Archived", style: "bg-line text-muted" },
};

const input = "h-10 rounded-lg border border-line bg-surface px-3 text-sm";
const th = "px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-muted";
const td = "whitespace-nowrap px-3 py-2.5 align-middle";

// Every document as one line. Click a row to open its edit page.
export default function EditTable({ rows }: { rows: EditRow[] }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("");
  const s = q.trim().toLowerCase();
  const shown = rows.filter((r) => (!kind || r.kind === kind)
    && (!s || [r.id, r.title, r.department].some((v) => v?.toLowerCase().includes(s))));

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title, ID or department"
          aria-label="Search documents" className={`${input} min-w-0 flex-1 sm:max-w-sm`} />
        <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Type" className={input}>
          <option value="">All types</option>
          <option value="sop">SOPs</option>
          <option value="policy">Policies</option>
          <option value="handbook">Employee handbook</option>
        </select>
        {(s || kind) && <span className="self-center text-sm text-muted">Showing {shown.length} of {rows.length}</span>}
      </div>

      <div className="relative overflow-x-auto rounded-xl border border-line bg-surface">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="border-b border-line">
            <tr>
              <th className={th}>Title</th>
              <th className={th}>ID</th>
              <th className={th}>Type</th>
              <th className={th}>Department</th>
              <th className={th}>Revision</th>
              <th className={th}>Status</th>
              <th className={th}>Last changed</th>
              <th className={th}><span className="sr-only">Open</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {shown.map((r) => {
              const st = STATUS[r.status] ?? { text: r.status, style: "bg-line text-muted" };
              return (
                <tr key={r.id} onClick={() => router.push(`/sops/${r.id}/edit`)}
                  className="cursor-pointer transition-colors hover:bg-accent/5">
                  <td className="min-w-48 px-3 py-2.5 align-middle">
                    <Link href={`/sops/${r.id}/edit`} onClick={(e) => e.stopPropagation()} className="font-semibold hover:underline">{r.title}</Link>
                  </td>
                  <td className={`${td} font-mono text-xs text-accent`}>{r.id}</td>
                  <td className={td}>{KIND[r.kind] ?? "SOP"}</td>
                  <td className={td}>{r.department ?? (r.for_everyone ? "Company-wide" : <span className="text-muted">–</span>)}</td>
                  <td className={td}>{r.revision}</td>
                  <td className={td}><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${st.style}`}>{st.text}</span></td>
                  <td className={td}>{shortDate(r.updated_at)}</td>
                  <td className={`${td} text-right text-muted`} aria-hidden>›</td>
                </tr>
              );
            })}
            {shown.length === 0 && (
              <tr><td colSpan={8} className="px-3 py-6 text-center text-muted">{rows.length ? "No documents match." : "No documents yet."}</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
