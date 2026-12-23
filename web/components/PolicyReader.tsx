import Link from "next/link";
import { fileDocument } from "@/app/library/actions";
import type { Sop } from "@/lib/sops";
import { shortDate, STATUS_STYLE, type Status } from "@/lib/tracking";

export type PolicyRow = {
  doc: Sop;
  // Only for policies assigned to you.
  status: { status: Status; date: string | null } | null;
  // When you signed the current revision, if you have.
  signedAt: string | null;
};

// The Policies tab: every policy listed on the left, the open one readable on
// the right. The open policy lives in the address (/policies?doc=ID), so it can
// be linked to. Phones show the list first, then the policy on its own.
export default function PolicyReader({ rows, openId, isAdmin }: { rows: PolicyRow[]; openId: string | null; isAdmin: boolean }) {
  const picked = rows.find((r) => r.doc.id === openId);
  const open = picked ?? rows[0];
  if (!open) return null;
  const { doc, signedAt } = open;

  return (
    <div className="grid gap-5 lg:grid-cols-[17rem_minmax(0,1fr)] lg:items-start">
      <nav aria-label="Policies" className={`${picked ? "hidden lg:block" : ""} lg:sticky lg:top-20`}>
        <ul className="flex flex-col divide-y divide-line overflow-y-auto rounded-[var(--radius-card)] border border-line bg-surface shadow-[var(--shadow)] lg:max-h-[calc(100vh-7rem)]">
          {rows.map(({ doc: d, status }) => (
            <li key={d.id}>
              <Link
                href={`/policies?doc=${d.id}`}
                scroll={false}
                aria-current={d.id === picked?.doc.id ? "true" : undefined}
                className={`flex flex-col gap-1 border-l-4 px-4 py-3 hover:bg-surface-2 ${d.id === doc.id ? "border-transparent lg:border-brand-rule lg:bg-surface-2" : "border-transparent"}`}
              >
                <span className="flex items-center gap-2 font-mono text-[11px] tracking-wide text-accent">
                  {d.id}
                  {d.status === "draft" && <span className="rounded bg-caution-bg px-1.5 py-0.5 text-caution">DRAFT</span>}
                </span>
                <span className="font-semibold leading-snug">{d.title}</span>
                <span className="flex flex-wrap items-center gap-2 text-xs text-muted">
                  Rev {d.revision}
                  {d.for_everyone ? " · Everyone" : d.department && ` · ${d.department.name}`}
                  {status && (
                    <span className="rounded-md px-2 py-0.5 font-semibold" style={{ background: STATUS_STYLE[status.status].bg, color: STATUS_STYLE[status.status].fg }}>
                      {STATUS_STYLE[status.status].text}{status.date && ` ${shortDate(status.date)}`}
                    </span>
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <article className={`${picked ? "flex" : "hidden lg:flex"} min-w-0 flex-col overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface shadow-[var(--shadow)]`}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3 sm:px-5">
          <div className="min-w-0 flex-1 basis-60">
            <Link href="/policies" className="text-sm font-medium text-accent lg:hidden">← All policies</Link>
            <h3 className="font-display text-xl font-bold">{doc.title}</h3>
          </div>
          {isAdmin && (
            <Link href={`/sops/${doc.id}/edit`} className="flex h-10 items-center rounded-lg px-4 text-sm font-semibold text-accent ring-1 ring-accent">
              Edit
            </Link>
          )}
          {signedAt && open.status?.status !== "refresh" ? (
            <Link href={`/sops/${doc.id}#sign-off`} className="rounded-lg px-3 py-2 text-sm font-semibold" style={{ background: STATUS_STYLE.done.bg, color: STATUS_STYLE.done.fg }}>
              ✓ Signed {shortDate(signedAt)}
            </Link>
          ) : (
            <Link href={`/sops/${doc.id}#sign-off`} className="flex h-10 items-center rounded-lg bg-btn px-4 text-sm font-semibold text-white hover:bg-btn-hover">
              {open.status?.status === "refresh" ? "Take refresher" : "Sign off"}
            </Link>
          )}
        </div>
        {/* Keyed so switching policies doesn't add extra Back-button stops. */}
        <iframe
          key={doc.id}
          title={doc.title}
          src={`/sops/${doc.id}/doc`}
          sandbox=""
          loading="lazy"
          className="h-[calc(100vh-11rem)] min-h-[480px] w-full border-t border-line bg-white"
        />
        {isAdmin && (
          <form action={fileDocument} className="border-t border-line px-5 py-2 text-right">
            <input type="hidden" name="id" value={doc.id} />
            <input type="hidden" name="kind" value="sop" />
            <input type="hidden" name="back" value="policy" />
            <button type="submit" className="text-xs text-muted underline">Move back to SOPs</button>
          </form>
        )}
      </article>
    </div>
  );
}
