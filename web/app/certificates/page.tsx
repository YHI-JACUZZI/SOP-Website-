import Link from "next/link";
import AppShell from "@/components/AppShell";
import Icon from "@/components/Icon";
import { listMyCerts, listUnsigned, type MyCert } from "@/lib/certificates";
import { getMyProfile } from "@/lib/profile";
import { certNumber } from "@/lib/signoff";
import { shortDate } from "@/lib/tracking";

const KINDS = {
  all: "All",
  signoff: "Sign-offs",
  refresher: "Refreshers",
} as const;
type Kind = keyof typeof KINDS;

const DOC_LABEL: Record<string, string> = { policy: "Policy", handbook: "Handbook" };

// My certificates: every sign-off and passed refresher the signed-in person
// has earned. Each card opens the printable certificate.
export default async function MyCertificates({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const { kind: rawKind } = await searchParams;
  const kind: Kind = rawKind && rawKind in KINDS ? (rawKind as Kind) : "all";
  const profile = await getMyProfile();
  const [certs, unsigned] = await Promise.all([listMyCerts(profile?.id ?? ""), listUnsigned(profile?.id ?? "")]);
  const match = (c: MyCert, k: Kind) => k === "all" || (k === "signoff" ? c.kind === "Sign-off" : c.kind === "Refresher");
  const shown = certs.filter((c) => match(c, kind));
  const docs = new Set(certs.map((c) => c.sop_id)).size;

  return (
    <AppShell profile={profile}>
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-8 sm:px-6 sm:py-10">
        <div className="flex flex-col gap-1">
          <h1 className="font-display text-3xl font-extrabold tracking-tight">My certificates</h1>
          <p className="text-muted">
            {certs.length
              ? `${certs.length} certificate${certs.length === 1 ? "" : "s"} across ${docs} document${docs === 1 ? "" : "s"}. Open one to view or print it.`
              : "Your sign-offs and passed refreshers are kept here."}
          </p>
        </div>

        {unsigned.length > 0 && (
          <section className="flex flex-col gap-3 rounded-[var(--radius-card)] bg-caution-bg p-5 text-caution">
            <div>
              <h2 className="font-display text-lg font-bold">Sign to get {unsigned.length === 1 ? "this certificate" : "these certificates"}</h2>
              <p className="text-sm">You marked {unsigned.length === 1 ? "this" : "these"} complete before sign-offs were added. Open each one and sign at the bottom.</p>
            </div>
            <ul className="flex flex-wrap gap-2">
              {unsigned.map((u) => (
                <li key={u.sop_id}>
                  <Link href={`/sops/${u.sop_id}#sign-off`}
                    className="press flex h-10 items-center gap-2 rounded-[var(--radius-ctl)] border border-line bg-surface px-3.5 text-sm font-semibold text-foreground hover:border-accent hover:text-accent">
                    <span className="font-mono text-[11px] text-accent">{u.sop_id}</span>{u.sop?.title} · Sign →
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {certs.length > 0 && (
          <nav aria-label="Filter certificates" className="flex flex-wrap gap-2">
            {(Object.keys(KINDS) as Kind[]).map((k) => {
              const on = k === kind;
              return (
                <Link key={k} href={k === "all" ? "/certificates" : `/certificates?kind=${k}`} aria-current={on ? "page" : undefined}
                  className={`press flex h-9 items-center gap-2 rounded-full px-3.5 text-sm font-semibold ${
                    on ? "bg-btn text-white" : "border border-line bg-surface hover:border-accent hover:text-accent"}`}>
                  {KINDS[k]}
                  <span className={`rounded-full px-1.5 text-xs ${on ? "bg-white/20" : "bg-surface-2 text-muted"}`}>
                    {certs.filter((c) => match(c, k)).length}
                  </span>
                </Link>
              );
            })}
          </nav>
        )}

        {shown.length === 0 ? (
          <div className="flex flex-col items-start gap-3 rounded-[var(--radius-card)] border border-line bg-surface p-6 shadow-[var(--shadow)]">
            <span className="text-accent"><Icon name="award" /></span>
            <p className="font-semibold">{certs.length ? "None of this kind yet." : "No certificates yet."}</p>
            <p className="text-sm text-muted">
              Read an SOP, then sign off at the bottom of it. Your certificate shows up here straight away.
            </p>
            <Link href="/sops?show=open" className="press flex h-10 items-center rounded-[var(--radius-ctl)] bg-btn px-4 text-sm font-semibold text-white hover:bg-btn-hover">
              See what&apos;s left to finish
            </Link>
          </div>
        ) : (
          <ul className="stagger grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {shown.map((c) => (
              <li key={c.certificate_id}>
                <Link href={`/certificates/${c.certificate_id}`}
                  className="lift relative flex h-full flex-col gap-3 overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface p-5 pt-6 shadow-[var(--shadow)] hover:border-accent">
                  <span aria-hidden className="absolute inset-x-0 top-0 h-1.5 bg-[#111]" />
                  <span aria-hidden className="absolute inset-x-0 top-1.5 h-1 bg-[#f47c20]" />
                  <span className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-sm font-semibold" style={{ color: c.kind === "Refresher" ? "var(--info)" : "var(--ok)" }}>
                      <Icon name={c.kind === "Refresher" ? "refresh" : "award"} />
                      {c.kind === "Refresher" ? "Refresher passed" : "Signed off"}
                    </span>
                    {c.sop?.kind && DOC_LABEL[c.sop.kind] && (
                      <span className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[11px] text-muted">{DOC_LABEL[c.sop.kind].toUpperCase()}</span>
                    )}
                  </span>
                  <span className="flex flex-1 flex-col gap-0.5">
                    <span className="font-mono text-[11px] tracking-wide text-accent">{c.sop_id}</span>
                    <span className="font-display text-lg font-bold leading-snug">{c.sop?.title ?? c.sop_id}</span>
                  </span>
                  <span className="flex flex-wrap gap-x-3 gap-y-1 text-[13px] text-muted">
                    <span>{shortDate(c.completed_at)}</span>
                    <span>Rev {c.revision}</span>
                    {c.kind === "Refresher" && c.score != null && c.total ? <span>Score {Math.round((c.score / c.total) * 100)}%</span> : null}
                  </span>
                  <span className="flex items-center justify-between border-t border-line pt-3 text-[13px]">
                    <span className="font-mono text-muted">No. {certNumber(c.certificate_id)}</span>
                    <span className="font-semibold text-accent">View →</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </main>
    </AppShell>
  );
}
