"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createStepChart } from "@/app/map/actions";
import type { Edge, Lane, Step, StepVersion } from "@/lib/workflows";
import { SIDES, type Side } from "@/lib/process-map/edgePath";
import { insertAfter, insertBefore } from "@/lib/process-map/insertStep";

export type Draft = { lanes: Lane[]; edges: Edge[]; steps: Step[] };
export type Version = { id: number; saved_at: string; who: string | null };
type Role = { id: number; name: string; department_id: number | null };
type Department = { id: number; name: string };

const PALETTE = ["sales", "sm", "admin", "prod", "pc", "fm", "wh", "inst", "pm", "roof"];
const label = "text-xs font-semibold uppercase tracking-wide text-muted";
const input = "h-9 w-full rounded-lg border border-line bg-surface px-2 text-sm";
const small = "h-8 rounded-md px-2 text-sm font-semibold border border-line disabled:opacity-40";

export const newKey = () => "s" + Date.now().toString(36) + Math.floor(Math.random() * 1000).toString(36);

export default function ChartEditPanel({
  draft, setDraft, selKey, setSelKey, selEdge = null, setSelEdge = () => {}, sopIds, charts, chartId, roles, departments,
  dirty, saving, message, onSave, onCancel, versions, onRestore, productLines = [],
}: {
  draft: Draft;
  setDraft: (d: Draft) => void;
  selKey: string | null;
  setSelKey: (k: string | null) => void;
  selEdge?: number | null;
  setSelEdge?: (i: number | null) => void;
  sopIds: string[];
  charts: { id: string; name: string }[];
  chartId: string;
  roles: Role[];
  departments: Department[];
  dirty: boolean;
  saving: boolean;
  message: { ok: boolean; text: string } | null;
  onSave: () => void;
  onCancel: () => void;
  versions: Version[] | null;
  onRestore: (id: number) => void;
  productLines?: { key: string; name: string }[];
}) {
  const step = draft.steps.find((s) => s.key === selKey) ?? null;
  const setStep = (patch: Partial<Step>) =>
    setDraft({ ...draft, steps: draft.steps.map((s) => (s.key === selKey ? { ...s, ...patch } : s)) });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-2">
        <button type="button" onClick={onSave} disabled={!dirty || saving}
          className="h-10 flex-1 rounded-lg bg-btn font-semibold text-white disabled:opacity-40">
          {saving ? "Saving…" : "Save for everyone"}
        </button>
        <button type="button" onClick={onCancel} disabled={saving} className="h-10 rounded-lg px-4 font-semibold border border-line">
          {dirty ? "Discard" : "Done"}
        </button>
      </div>
      {message && (
        <p role="status" className={`rounded-lg p-3 text-sm ${message.ok ? "bg-ok-bg text-ok" : "bg-danger-bg text-danger"}`}>
          {message.text}
        </p>
      )}
      <button type="button" className={small + " self-start"}
        onClick={() => {
          const key = newKey();
          const col = Math.max(0, ...draft.steps.map((s) => s.col)) + 1;
          setDraft({ ...draft, steps: [...draft.steps, blankStep(key, draft.lanes[0]?.key ?? "", col, 0)] });
          setSelKey(key);
        }}>
        + Add a step
      </button>

      {selEdge !== null ? (
        <EdgeForm i={selEdge} draft={draft} setDraft={setDraft} setSelEdge={setSelEdge} setSelKey={setSelKey} />
      ) : step ? (
        <StepForm step={step} setStep={setStep} draft={draft} setDraft={setDraft} setSelKey={setSelKey}
          sopIds={sopIds} charts={charts.filter((c) => c.id !== chartId)} productLines={productLines}
          chartId={chartId} dirty={dirty} />
      ) : (
        <LanesForm draft={draft} setDraft={setDraft} roles={roles} departments={departments} />
      )}

      <details className="text-sm">
        <summary className="cursor-pointer font-semibold">Version history</summary>
        {versions === null ? (
          <p className="pt-2 text-muted">Loading…</p>
        ) : versions.length === 0 ? (
          <p className="pt-2 text-muted">No earlier versions yet. One is kept every time you save.</p>
        ) : (
          <ul className="flex flex-col gap-1 pt-2">
            {versions.map((v) => (
              <li key={v.id} className="flex items-center gap-2">
                <span className="flex-1 text-muted">
                  {new Date(v.saved_at).toLocaleString()}{v.who && ` · ${v.who}`}
                </span>
                <button type="button" className={small} disabled={saving}
                  onClick={() => { if (window.confirm("Put the chart back to how it was before this save? Your current version is kept in the history.")) onRestore(v.id); }}>
                  Restore
                </button>
              </li>
            ))}
          </ul>
        )}
      </details>
      <p className="text-xs text-muted">
        Click a + on an arrow to add a step there; the rest of the chart slides over to make room. Click a step, then drag one of its dots onto another step to draw an arrow (or onto empty space to make a new step). Click a picked step again (or double-click it) to type its name right on the tile.
        Drag a step to move it to another lane or column. Click a step to edit it, click an arrow to reshape it, or click empty space to edit lanes.
      </p>
    </div>
  );
}

export function blankStep(key: string, lane: string, col: number, row: number): Step {
  return {
    key, label: "New step", type: "step", lane, col, row,
    sop_id: null, drill_id: null, owner_role_id: null, owner_department_id: null, note: null,
    description: null, lines: null, versions: {},
  };
}

function StepForm({
  step, setStep, draft, setDraft, setSelKey, sopIds, charts, productLines, chartId, dirty,
}: {
  step: Step;
  setStep: (p: Partial<Step>) => void;
  draft: Draft;
  setDraft: (d: Draft) => void;
  setSelKey: (k: string | null) => void;
  sopIds: string[];
  charts: { id: string; name: string }[];
  productLines: { key: string; name: string }[];
  chartId: string;
  dirty: boolean;
}) {
  const lane = draft.lanes.find((l) => l.key === step.lane);
  const outs = draft.edges.map((e, i) => ({ e, i })).filter((x) => x.e.from === step.key);
  const others = draft.steps.filter((s) => s.key !== step.key);
  const setEdge = (i: number, patch: Partial<Edge>) =>
    setDraft({ ...draft, edges: draft.edges.map((e, j) => (j === i ? clean({ ...e, ...patch }) : e)) });

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold">Edit step</h3>
        <button type="button" className="text-sm text-accent underline" onClick={() => setSelKey(null)}>Edit lanes instead</button>
      </div>
      <label className="flex flex-col gap-1">
        <span className={label}>Name</span>
        <input key={step.key} className={input} value={step.label} onChange={(e) => setStep({ label: e.target.value })}
          onFocus={(e) => { if (e.target.value === "New step") e.target.select(); }} />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1">
          <span className={label}>Shape</span>
          <select className={input} value={step.type} onChange={(e) => setStep({ type: e.target.value as Step["type"] })}>
            <option value="step">Step</option>
            <option value="decision">Decision</option>
            <option value="terminal">Start / end</option>
            <option value="placeholder">Placeholder</option>
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className={label}>Lane (owner)</span>
          <select className={input} value={step.lane} onChange={(e) => setStep({ lane: e.target.value, row: 0 })}>
            {draft.lanes.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}
          </select>
        </label>
      </div>
      {(lane?.rows ?? 1) > 1 && (
        <label className="flex flex-col gap-1">
          <span className={label}>Row in lane</span>
          <select className={input} value={step.row} onChange={(e) => setStep({ row: Number(e.target.value) })}>
            {Array.from({ length: (lane?.rows ?? 1) * 2 - 1 }, (_, i) => i / 2).map((r) => (
              <option key={r} value={r}>{Number.isInteger(r) ? `Row ${r + 1}` : `Between rows ${r + 0.5} and ${r + 1.5}`}</option>
            ))}
          </select>
        </label>
      )}
      <label className="flex flex-col gap-1">
        <span className={label}>SOP ID</span>
        <input className={input} list="sop-ids" placeholder="SOP-PRD-003" value={step.sop_id ?? ""}
          onChange={(e) => setStep({ sop_id: e.target.value.toUpperCase() || null })} />
        <datalist id="sop-ids">{sopIds.map((id) => <option key={id} value={id} />)}</datalist>
      </label>
      <SubChart step={step} setStep={setStep} lane={lane} charts={charts} chartId={chartId} dirty={dirty} />
      <label className="flex flex-col gap-1">
        <span className={label}>What happens here (shown on the map)</span>
        <textarea className={input + " h-auto min-h-16 py-1.5"} rows={3} value={step.description ?? ""}
          placeholder="One or two sentences"
          onChange={(e) => setStep({ description: e.target.value || null })} />
      </label>
      {productLines.length > 0 && <LinesForm step={step} setStep={setStep} productLines={productLines} charts={charts} />}
      <label className="flex flex-col gap-1">
        <span className={label}>Needs confirming (admins only)</span>
        <input className={input} value={step.note ?? ""} onChange={(e) => setStep({ note: e.target.value || null })} />
      </label>

      <div className="flex flex-col gap-2">
        <span className={label}>Arrows out of this step</span>
        {outs.length === 0 && <p className="text-sm text-muted">None yet.</p>}
        {outs.map(({ e, i }) => (
          <div key={i} className="flex flex-col gap-1 rounded-lg p-2 border border-line">
            <div className="flex items-center gap-2 text-sm">
              <span className="flex-1 font-semibold">→ {draft.steps.find((s) => s.key === e.to)?.label ?? e.to}</span>
              <button type="button" className="text-danger underline"
                onClick={() => setDraft({ ...draft, edges: draft.edges.filter((_, j) => j !== i) })}>Remove</button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input className={input} placeholder="Label (Yes, No…)" value={e.label ?? ""} onChange={(ev) => setEdge(i, { label: ev.target.value })} />
              <select className={input} value={e.fromSide || e.toSide || e.via?.length ? "custom" : e.exit === "bottom" ? "bottom" : e.route ?? ""}
                onChange={(ev) => {
                  const val = ev.target.value;
                  const auto = { fromSide: undefined, toSide: undefined, via: undefined };
                  setEdge(i, val === "bottom" ? { ...auto, exit: "bottom", route: undefined } : { ...auto, exit: undefined, route: (val || undefined) as Edge["route"] });
                }}>
                <option value="">Auto</option>
                {(e.fromSide || e.toSide || e.via?.length) && <option value="custom" disabled>Shaped by hand</option>}
                <option value="rv">Right, then down</option>
                <option value="bottom">Down, then right</option>
                <option value="lv">Back left (loop)</option>
                <option value="down-over">Down and over</option>
              </select>
            </div>
          </div>
        ))}
        <select className={input} value="" onChange={(e) => {
          if (!e.target.value) return;
          setDraft({ ...draft, edges: [...draft.edges, { from: step.key, to: e.target.value }] });
        }}>
          <option value="">+ Add an arrow to…</option>
          {others.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>
      </div>

      <div className="flex flex-wrap gap-2">
        {(["before", "after"] as const).map((where) => (
          <button key={where} type="button" className={small} onClick={() => {
            const key = newKey();
            const n = blankStep(key, step.lane, 0, 0);
            const next = where === "before" ? insertBefore(draft, step.key, n) : insertAfter(draft, step.key, n);
            if (!next) return;
            setDraft({ ...draft, ...next });
            setSelKey(key);
          }}>+ Add a step {where}</button>
        ))}
        <button type="button" className={small + " text-danger"} onClick={() => {
          if (!window.confirm(`Delete "${step.label}" and its arrows?`)) return;
          setDraft({
            ...draft,
            steps: draft.steps.filter((s) => s.key !== step.key),
            edges: draft.edges.filter((e) => e.from !== step.key && e.to !== step.key),
          });
          setSelKey(null);
        }}>Delete step</button>
      </div>
    </div>
  );
}

const SIDE_NAMES: Record<Side, string> = { top: "Top", right: "Right", bottom: "Bottom", left: "Left" };

// The side panel for one arrow, shown when an arrow is clicked on the chart.
function EdgeForm({
  i, draft, setDraft, setSelEdge, setSelKey,
}: {
  i: number;
  draft: Draft;
  setDraft: (d: Draft) => void;
  setSelEdge: (i: number | null) => void;
  setSelKey: (k: string | null) => void;
}) {
  const e = draft.edges[i];
  if (!e) return null;
  const set = (patch: Partial<Edge>) => setDraft({ ...draft, edges: draft.edges.map((x, j) => (j === i ? clean({ ...x, ...patch }) : x)) });
  const name = (k: string) => draft.steps.find((s) => s.key === k)?.label ?? k;
  const shaped = !!(e.fromSide || e.toSide || e.via?.length);
  const sidePick = (which: "fromSide" | "toSide") => (
    <select className={input} value={e[which] ?? ""} onChange={(ev) => set({ [which]: (ev.target.value || undefined) as Side | undefined, via: undefined })}>
      <option value="">Automatic</option>
      {SIDES.map((sd) => <option key={sd} value={sd}>{SIDE_NAMES[sd]}</option>)}
    </select>
  );
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <h3 className="flex-1 font-semibold">Arrow</h3>
        <button type="button" className="text-sm text-accent underline" onClick={() => setSelEdge(null)}>Close</button>
      </div>
      <p className="text-sm">
        <button type="button" className="text-accent underline" onClick={() => setSelKey(e.from)}>{name(e.from)}</button>
        {" → "}
        <button type="button" className="text-accent underline" onClick={() => setSelKey(e.to)}>{name(e.to)}</button>
      </p>
      <label className="flex flex-col gap-1">
        <span className={label}>Label</span>
        <input className={input} placeholder="Yes, No…" value={e.label ?? ""} onChange={(ev) => set({ label: ev.target.value })} />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1"><span className={label}>Leaves from</span>{sidePick("fromSide")}</label>
        <label className="flex flex-col gap-1"><span className={label}>Lands on</span>{sidePick("toSide")}</label>
      </div>
      <label className="flex flex-col gap-1">
        <span className={label}>Points to</span>
        <select className={input} value={e.to} onChange={(ev) => set({ to: ev.target.value, via: undefined })}>
          {draft.steps.filter((s) => s.key !== e.from).map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={small} disabled={!shaped && !e.route && !e.exit}
          onClick={() => set({ fromSide: undefined, toSide: undefined, via: undefined, route: undefined, exit: undefined })}>
          Reset to automatic
        </button>
        <button type="button" className={small + " text-danger"} onClick={() => {
          setDraft({ ...draft, edges: draft.edges.filter((_, j) => j !== i) });
          setSelEdge(null);
        }}>Delete arrow</button>
      </div>
      <p className="text-xs text-muted">
        On the chart: drag a round end to another side of its step (top, right, bottom or left), or onto another step.
        Drag the small bars on the line to slide that part of the line.
      </p>
    </div>
  );
}

export function clean(e: Edge): Edge {
  const out: Edge = { from: e.from, to: e.to };
  if (e.label) out.label = e.label;
  if (e.route) out.route = e.route;
  if (e.exit) out.exit = e.exit;
  if (e.fromSide) out.fromSide = e.fromSide;
  if (e.toSide) out.toSide = e.toSide;
  if (e.via?.length) out.via = e.via;
  return out;
}

function LanesForm({
  draft, setDraft, roles, departments,
}: {
  draft: Draft;
  setDraft: (d: Draft) => void;
  roles: Role[];
  departments: Department[];
}) {
  const lanes = draft.lanes;
  const setLanes = (next: Lane[]) => setDraft({ ...draft, lanes: next });
  const used = (l: Lane) => draft.steps.some((s) => s.lane === l.key);
  const maxRow = (l: Lane) => Math.max(0, ...draft.steps.filter((s) => s.lane === l.key).map((s) => s.row));
  const swap = (i: number, j: number) => { const n = [...lanes]; [n[i], n[j]] = [n[j], n[i]]; setLanes(n); };

  return (
    <div className="flex flex-col gap-3">
      <h3 className="font-semibold">Lanes</h3>
      <p className="text-sm text-muted">Each lane belongs to a role or department, and its steps belong to them too.</p>
      <ul className="flex flex-col gap-2">
        {lanes.map((l, i) => (
          <li key={l.key} className="flex flex-col gap-1 rounded-lg p-2 border border-line">
            <div className="flex items-center gap-1">
              <i className="inline-block h-3 w-3 shrink-0 rounded-sm" style={{ background: `var(--r-${l.color})` }} />
              <input className={input} aria-label="Lane name" value={l.label}
                onChange={(e) => setLanes(lanes.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
            </div>
            <div className="flex flex-wrap items-center gap-1 text-sm">
              <button type="button" className={small} aria-label="Move lane up" disabled={i === 0} onClick={() => swap(i, i - 1)}>↑</button>
              <button type="button" className={small} aria-label="Move lane down" disabled={i === lanes.length - 1} onClick={() => swap(i, i + 1)}>↓</button>
              <span className="ml-2 text-muted">Rows</span>
              <button type="button" className={small} disabled={(l.rows ?? 1) <= 1 || Math.ceil(maxRow(l)) >= (l.rows ?? 1) - 1}
                onClick={() => setLanes(lanes.map((x, j) => (j === i ? { ...x, rows: (x.rows ?? 1) - 1 } : x)))}>−</button>
              <span>{l.rows ?? 1}</span>
              <button type="button" className={small}
                onClick={() => setLanes(lanes.map((x, j) => (j === i ? { ...x, rows: (x.rows ?? 1) + 1 } : x)))}>+</button>
              <div className="flex-1" />
              <button type="button" className="text-danger underline disabled:no-underline disabled:opacity-40" disabled={used(l)}
                title={used(l) ? "Move or delete its steps first" : undefined}
                onClick={() => setLanes(lanes.filter((_, j) => j !== i))}>Remove</button>
            </div>
          </li>
        ))}
      </ul>
      <select className={input} value="" onChange={(e) => {
        const [kind, id] = e.target.value.split(":");
        if (!kind) return;
        const key = (kind === "r" ? "role-" : "dept-") + id;
        const name = kind === "r" ? roles.find((r) => String(r.id) === id)?.name : departments.find((d) => String(d.id) === id)?.name;
        const color = PALETTE.find((c) => !lanes.some((l) => l.color === c)) ?? PALETTE[lanes.length % PALETTE.length];
        const lane: Lane = { key, label: name ?? key, color, ...(kind === "r" ? { role_id: Number(id) } : { department_id: Number(id) }) };
        setLanes([...lanes, lane]);
      }}>
        <option value="">+ Add a lane for…</option>
        <optgroup label="Roles">
          {roles.filter((r) => r.department_id !== null && !lanes.some((l) => l.role_id === r.id)).map((r) => <option key={r.id} value={`r:${r.id}`}>{r.name}</option>)}
        </optgroup>
        <optgroup label="Departments">
          {departments.filter((d) => !lanes.some((l) => l.department_id === d.id)).map((d) => <option key={d.id} value={`d:${d.id}`}>{d.name}</option>)}
        </optgroup>
      </select>
    </div>
  );
}

// Product lines: a step can be used on only some lines, and can have its own
// name, SOP or detailed chart on a line.
function LinesForm({
  step, setStep, productLines, charts,
}: {
  step: Step;
  setStep: (p: Partial<Step>) => void;
  productLines: { key: string; name: string }[];
  charts: { id: string; name: string }[];
}) {
  const only = step.lines ?? null;
  const vers = step.versions ?? {};
  const toggleLine = (k: string) => {
    const cur = only ?? [];
    const next = cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k];
    setStep({ lines: next.length ? next : null });
  };
  const setVer = (k: string, v: StepVersion | null) => {
    const next = { ...vers };
    if (v) next[k] = v; else delete next[k];
    setStep({ versions: next });
  };
  const patchVer = (k: string, patch: Partial<StepVersion>) => {
    const v: StepVersion = { ...(vers[k] ?? {}), ...patch };
    (Object.keys(v) as (keyof StepVersion)[]).forEach((f) => { if (!v[f]) delete v[f]; });
    setVer(k, v);
  };
  const chip = (on: boolean) => `h-8 rounded-full px-3 text-sm font-semibold border ${on ? "bg-btn border-btn text-white" : "border-line"}`;

  return (
    <details className="flex flex-col gap-2 rounded-lg border border-line p-2" open={!!only || Object.keys(vers).length > 0}>
      <summary className="cursor-pointer text-sm font-semibold">Product lines</summary>
      <div className="flex flex-col gap-3 pt-2">
        <div className="flex flex-col gap-1">
          <span className={label}>Used on</span>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className={chip(!only)} onClick={() => setStep({ lines: null })}>All lines</button>
            {productLines.map((l) => (
              <button key={l.key} type="button" aria-pressed={!!only?.includes(l.key)} className={chip(!!only?.includes(l.key))}
                onClick={() => toggleLine(l.key)}>{l.name}</button>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <span className={label}>Own version on a line</span>
          {productLines.filter((l) => !only || only.includes(l.key)).map((l) => {
            const v = vers[l.key];
            return (
              <div key={l.key} className="flex flex-col gap-1">
                <label className="flex items-center gap-2 text-sm font-semibold">
                  <input type="checkbox" checked={!!v} onChange={(e) => setVer(l.key, e.target.checked ? {} : null)} />
                  {l.name}
                </label>
                {v && (
                  <div className="ml-6 grid gap-1.5">
                    <input className={input} placeholder={`Name on ${l.name} jobs (blank = same)`} value={v.label ?? ""}
                      onChange={(e) => patchVer(l.key, { label: e.target.value })} />
                    <input className={input} list="sop-ids" placeholder="SOP ID (blank = same)" value={v.sop_id ?? ""}
                      onChange={(e) => patchVer(l.key, { sop_id: e.target.value.toUpperCase() })} />
                    <select className={input} value={v.drill_id ?? ""} onChange={(e) => patchVer(l.key, { drill_id: e.target.value })}>
                      <option value="">Detailed chart: same</option>
                      {charts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                    <input className={input} placeholder="What happens here (blank = same)" value={v.description ?? ""}
                      onChange={(e) => patchVer(l.key, { description: e.target.value })} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </details>
  );
}

// Link a step to a detailed chart: pick one that exists, or make a new one
// that starts with this step's lane.
function SubChart({
  step, setStep, lane, charts, chartId, dirty,
}: {
  step: Step;
  setStep: (p: Partial<Step>) => void;
  lane: Lane | undefined;
  charts: { id: string; name: string }[];
  chartId: string;
  dirty: boolean;
}) {
  const router = useRouter();
  const [made, setMade] = useState<{ id: string; name: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const all = [...charts, ...made.filter((m) => !charts.some((c) => c.id === m.id))];
  const linked = all.find((c) => c.id === step.drill_id);

  async function make() {
    if (!lane) return;
    setBusy(true);
    setErr(null);
    const res = await createStepChart({ parentId: chartId, name: step.label, lane });
    setBusy(false);
    if ("error" in res) { setErr(res.error); return; }
    setMade((m) => [...m, res]);
    setStep({ drill_id: res.id });
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-1.5">
      <label className="flex flex-col gap-1">
        <span className={label}>Opens detailed chart</span>
        <select className={input} value={step.drill_id ?? ""} onChange={(e) => setStep({ drill_id: e.target.value || null })}>
          <option value="">None</option>
          {all.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </label>
      {!step.drill_id && (
        <button type="button" className={small + " self-start"} disabled={busy || !lane} onClick={make}>
          {busy ? "Making…" : "+ Create a detailed chart for this step"}
        </button>
      )}
      {linked && (
        dirty ? (
          <p className="text-xs text-muted">Click <b>Save for everyone</b> to keep this link. Then you can open {linked.name} to build it.</p>
        ) : (
          <Link href={`/map/${linked.id}`} className="text-sm font-semibold text-accent">Open {linked.name} to edit it →</Link>
        )
      )}
      {err && <p role="alert" className="text-sm text-danger">{err}</p>}
    </div>
  );
}
