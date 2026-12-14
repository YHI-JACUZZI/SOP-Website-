import Link from "next/link";
import { redirect } from "next/navigation";
import AppShell from "@/components/AppShell";
import PendingButton from "@/components/PendingButton";
import { listProductLines, type ProductLineRow } from "@/lib/productLines";
import { getMyProfile } from "@/lib/profile";
import { addLine, renameLine, setLineShown } from "./actions";

const field = "h-10 min-w-0 flex-1 rounded-[var(--radius-ctl)] border border-line bg-background px-3 text-base";
const btn = "h-10 rounded-[var(--radius-ctl)] border border-line px-3.5 text-sm font-semibold hover:border-accent";

// Admins manage the product lines on the Processes map tabs and the types
// under each one (Jacuzzi: Sam's Club, Home Depot, YHI Jacuzzi…).
export default async function ProductLinesPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const me = await getMyProfile();
  if (!me?.role?.is_admin) redirect("/");
  const { error, notice } = await searchParams;
  const lines = await listProductLines({ includeHidden: true });
  const tops = lines.filter((l) => !l.parent);

  return (
    <AppShell profile={me}>
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-10 sm:px-6">
        <div className="flex flex-col gap-1">
          <h1 className="font-display text-3xl font-bold">Product lines and types</h1>
          <p className="text-muted">
            Each product line is a tab at the top of the <Link href="/map" className="text-accent underline">Processes</Link> map.
            A line with types opens a dropdown, so people can pick e.g. Jacuzzi, then Sam&apos;s Club.
            In the chart editor, tag a step with a type to show it only on those jobs.
          </p>
        </div>

        {error && <p role="alert" className="rounded-lg bg-danger-bg p-3 text-sm text-danger">{error}</p>}
        {notice && <p role="status" className="rounded-lg bg-ok-bg p-3 text-sm text-ok">{notice}</p>}

        {tops.length === 0 && (
          <p className="rounded-lg border border-line bg-surface p-4 text-sm text-muted">
            No product lines yet. Run 0012_map_subflows_and_lines.sql in Supabase to add the starter lines.
          </p>
        )}

        <ul className="flex flex-col gap-4">
          {tops.map((t) => {
            const subs = lines.filter((l) => l.parent === t.key);
            return (
              <li key={t.key} className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4 shadow-[var(--shadow)]">
                <Row l={t} big />
                <ul className="ml-4 flex flex-col gap-2 border-l-2 border-line pl-4">
                  {subs.map((s) => <li key={s.key}><Row l={s} /></li>)}
                  <li>
                    <form action={addLine} className="flex gap-2">
                      <input type="hidden" name="parent" value={t.key} />
                      <input name="name" required maxLength={60} placeholder={`Add a type under ${t.name}`} aria-label={`New type under ${t.name}`} className={field} />
                      <PendingButton pendingLabel="Adding…" className={btn}>Add type</PendingButton>
                    </form>
                  </li>
                </ul>
              </li>
            );
          })}
        </ul>

        <form action={addLine} className="flex gap-2 rounded-2xl border border-dashed border-line p-4">
          <input name="name" required maxLength={60} placeholder="New product line, e.g. Gutters" aria-label="New product line" className={field} />
          <PendingButton pendingLabel="Adding…" className={btn}>Add product line</PendingButton>
        </form>
      </main>
    </AppShell>
  );
}

function Row({ l, big }: { l: ProductLineRow; big?: boolean }) {
  return (
    <div className={`flex flex-wrap items-center gap-2 ${l.active ? "" : "opacity-60"}`}>
      <form action={renameLine} className="flex min-w-[220px] flex-1 gap-2">
        <input type="hidden" name="key" value={l.key} />
        <input name="name" required maxLength={60} defaultValue={l.name} aria-label={`Name of ${l.name}`}
          className={`${field} ${big ? "font-bold" : ""}`} />
        <PendingButton pendingLabel="Saving…" className={btn}>Rename</PendingButton>
      </form>
      <form action={setLineShown}>
        <input type="hidden" name="key" value={l.key} />
        <input type="hidden" name="active" value={l.active ? "0" : "1"} />
        <PendingButton pendingLabel="Saving…" className={btn}>{l.active ? "Hide" : "Show"}</PendingButton>
      </form>
      {!l.active && <span className="text-sm text-muted">Hidden</span>}
    </div>
  );
}
