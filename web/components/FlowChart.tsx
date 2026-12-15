"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import ChartEditPanel, { blankStep, clean, newKey, type Draft, type Version } from "@/components/ChartEditPanel";
import { isArrowKey, stepByArrowKey } from "@/lib/process-map/arrowKeys";
import { insertAfter, insertBefore, insertOnArrow } from "@/lib/process-map/insertStep";
import { anchor, customRoute, nearestSide, SIDES, type Box, type Side } from "@/lib/process-map/edgePath";
import { createStepChart } from "@/app/map/actions";
import { createClient } from "@/lib/supabase/client";
import type { Edge, Step, Workflow } from "@/lib/workflows";

type SopInfo = { id: string; title: string; revision: string; status: string };
type Role = { id: number; name: string; department_id: number | null };
type Viewer = { roleId: number | null; deptId: number | null };
type Department = { id: number; name: string };

const HEAD = 16, COLW = 144, ROWH = 112, NW = 130, NH = 74;

const v = (name: string) => `var(--r-${name})`;
const vbg = (name: string) => `var(--r-${name}-bg)`;

function wrap(text: string, max: number) {
  const lines: string[] = [];
  let cur = "";
  for (const w of text.split(" ")) {
    if ((cur + " " + w).trim().length > max && cur) { lines.push(cur); cur = w; }
    else cur = (cur + " " + w).trim();
  }
  if (cur) lines.push(cur);
  return lines;
}

// Half width and height of a box, used to start and end arrows at its edge.
function half(s: Step) {
  if (s.type === "decision") return { w: 60, h: 42 };
  if (s.type === "terminal") return { w: Math.min(COLW / 2 - 10, Math.max(36, s.label.length * 4.6 + 14)), h: 18 };
  return { w: NW / 2, h: NH / 2 };
}

type Pt = [number, number];
type Pos = { x: number; y: number; s: Step };

const boxOf = (P: Pos): Box => { const h = half(P.s); return { x: P.x, y: P.y, hw: h.w, hh: h.h }; };
// Hand-shaped arrows store bends in grid units (see lib/process-map/edgePath.ts).
const gridToPx = (c: number, r: number): Pt => [HEAD + c * COLW, r * ROWH + 12];
const pxToGrid = (x: number, y: number): Pt => [(x - HEAD) / COLW, (y - 12) / ROWH];

// Same arrow routing as the test site, so charts look the same.
function route(A: Pos, B: Pos, o: Edge, vertical: boolean) {
  const custom = customRoute(boxOf(A), boxOf(B), o, gridToPx);
  if (custom) {
    const [a, b] = custom;
    const lx = a[1] === b[1] ? (a[0] + b[0]) / 2 - 10 : a[0] + 6, ly = a[1] === b[1] ? a[1] - 8 : (a[1] + b[1]) / 2;
    return { pts: custom, lx, ly, label: o.label };
  }
  const ha = half(A.s), hb = half(B.s);
  const tb = (P: Pos, h: { h: number }, down: boolean) => (down ? P.y - h.h : P.y + h.h);
  let pts: Pt[];
  let lx: number | undefined, ly: number | undefined;
  if (o.route === "lv") {
    pts = [[A.x - ha.w, A.y], [B.x, A.y], [B.x, B.y + hb.h]]; lx = B.x + 8; ly = A.y - 8;
  } else if (o.route === "down-over") {
    const my = B.y - hb.h - 22;
    pts = [[A.x, A.y + ha.h], [A.x, my], [B.x, my], [B.x, B.y - hb.h]];
  } else if (A.s.col === B.s.col && Math.abs(A.y - B.y) > 1) {
    const down = B.y > A.y, vx = A.x + (A.s.type === "terminal" ? 0 : 26);
    pts = [[vx, tb(A, ha, !down)], [vx, tb(B, hb, down)]];
  } else if ((vertical || o.route === "rv") && Math.abs(A.y - B.y) > 1) {
    const down = B.y > A.y;
    pts = [[A.x + ha.w, A.y], [B.x, A.y], [B.x, tb(B, hb, down)]];
  } else if (o.exit === "bottom") {
    const sy = A.y + ha.h;
    pts = [[A.x, sy], [A.x, B.y], [B.x - hb.w, B.y]]; lx = A.x + 6; ly = (sy + B.y) / 2;
  } else {
    const sx = A.x + ha.w, ex = B.x - hb.w;
    if (Math.abs(A.y - B.y) < 1) { pts = [[sx, A.y], [ex, A.y]]; lx = (sx + ex) / 2 - 10; ly = A.y - 8; }
    else { const mx = ex - 18; pts = [[sx, A.y], [mx, A.y], [mx, B.y], [ex, B.y]]; lx = sx + 6; ly = A.y - 8; }
  }
  return { pts, lx, ly, label: o.label };
}

// Turn routes into SVG paths, with a small hop where a line crosses another.
function withJumps(routes: { pts: Pt[] }[]) {
  const R = 5;
  const segs = routes.map((r) => r.pts.slice(1).map((q, i) => [r.pts[i], q] as [Pt, Pt]));
  return routes.map((r, ri) => {
    let d = `M${r.pts[0][0]},${r.pts[0][1]}`;
    for (const [P, Q] of segs[ri]) {
      if (Math.abs(P[1] - Q[1]) > 0.5) { d += Math.abs(P[0] - Q[0]) > 0.5 ? ` L${Q[0]},${Q[1]}` : ` V${Q[1]}`; continue; }
      const y = P[1], dir = Q[0] > P[0] ? 1 : -1, lo = Math.min(P[0], Q[0]), hi = Math.max(P[0], Q[0]);
      const xs = new Set<number>();
      segs.forEach((ss, j) => {
        if (j === ri) return;
        for (const [U, V] of ss) {
          if (Math.abs(U[0] - V[0]) > 0.5) continue;
          const x = U[0], y0 = Math.min(U[1], V[1]), y1 = Math.max(U[1], V[1]);
          if (x > lo + R + 2 && x < hi - R - 2 && y > y0 + 1 && y < y1 - 1) xs.add(x);
        }
      });
      [...xs].sort((m, n) => dir * (m - n)).forEach((x) => {
        d += ` H${x - dir * R} A${R},${R} 0 0 ${dir > 0 ? 1 : 0} ${x + dir * R},${y}`;
      });
      d += ` H${Q[0]}`;
    }
    return d;
  });
}

export default function FlowChart({
  workflow, steps, sops, readableCharts, charts, viewer, roles, departments, isAdmin, productLines = [], autoEdit = false,
}: {
  workflow: Workflow;
  steps: Step[];
  sops: SopInfo[];
  readableCharts: string[];
  charts: { id: string; name: string }[];
  viewer: Viewer;
  roles: Role[];
  departments: Department[];
  isAdmin: boolean;
  productLines?: { key: string; name: string }[];
  autoEdit?: boolean; // open straight into edit mode (a chart just made from a step)
}) {
  const router = useRouter();
  // Edit mode (admins): changes go into a draft until "Save for everyone".
  const [draft, setDraft] = useState<Draft | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [drag, setDrag] = useState<{ key: string; dx: number; dy: number; x0: number; y0: number } | null>(null);
  // Arrow being reshaped: the live copy of the arrow while a handle is dragged.
  const [edrag, setEdrag] = useState<{ i: number; kind: "from" | "to" | "via"; vi: number; edge: Edge; moved: boolean } | null>(null);
  const [selEdge, setSelEdge] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const handledAt = useRef(0); // last arrow-handle press, so its click doesn't clear the selection
  const editing = draft !== null;
  const wf = useMemo(() => {
    if (!draft) return workflow;
    const edges = edrag ? draft.edges.map((e, j) => (j === edrag.i ? edrag.edge : e)) : draft.edges;
    return { ...workflow, lanes: draft.lanes, edges };
  }, [workflow, draft, edrag]);
  const st = editing ? draft.steps : steps;
  const update = (d: Draft) => { setDraft(d); setDirty(true); setMessage(null); };

  async function loadVersions() {
    setVersions(null);
    const { data } = await createClient()
      .from("workflow_versions")
      .select("id, saved_at, saved_by:profiles(email, full_name)")
      .eq("workflow_id", workflow.id)
      .order("saved_at", { ascending: false })
      .limit(20)
      .returns<{ id: number; saved_at: string; saved_by: { email: string; full_name: string | null } | null }[]>();
    setVersions((data ?? []).map((v) => ({ id: v.id, saved_at: v.saved_at, who: v.saved_by?.full_name || v.saved_by?.email || null })));
  }

  function startEditing() {
    setDraft({ lanes: structuredClone(workflow.lanes), edges: structuredClone(workflow.edges), steps: structuredClone(steps) });
    setDirty(false);
    setMessage(null);
    setSelKey(null);
    setSelEdge(null);
    setViewAs("all");
    void loadVersions();
  }

  function stopEditing() {
    if (dirty && !window.confirm("Throw away your unsaved changes?")) return;
    setDraft(null);
    setSelKey(null);
    setSelEdge(null);
  }

  async function save(d: Draft | null = draft): Promise<boolean> {
    const draft = d;
    if (!draft) return false;
    const keys = new Set(draft.steps.map((s) => s.key));
    if (draft.steps.some((s) => !s.label.trim())) { setMessage({ ok: false, text: "Every step needs a name." }); return false; }
    setSaving(true);
    const { error } = await createClient().rpc("save_workflow", {
      w: workflow.id,
      new_lanes: draft.lanes,
      new_edges: draft.edges.filter((e) => keys.has(e.from) && keys.has(e.to)),
      new_steps: draft.steps.map(({ key, label, type, lane, col, row, sop_id, drill_id, note, description, lines, versions }) => ({
        key, label: label.trim(), type, lane, col, row, sop_id, drill_id, note,
        description: description ?? null, lines: lines?.length ? lines : null, versions: versions ?? {},
      })),
    });
    setSaving(false);
    if (error) { setMessage({ ok: false, text: `Didn't save: ${error.message}` }); return false; }
    setDirty(false);
    setMessage({ ok: true, text: "Saved. Everyone now sees this version." });
    router.refresh();
    void loadVersions();
    return true;
  }

  // One click on the chart: make a detailed chart for a step, link it, save, and open it ready to edit.
  const [making, setMaking] = useState<string | null>(null);
  async function makeSubChart(key: string) {
    if (!draft || making) return;
    const s = draft.steps.find((x) => x.key === key);
    const lane = draft.lanes.find((l) => l.key === s?.lane) ?? draft.lanes[0];
    if (!s || !lane) return;
    if (dirty && !window.confirm("This saves your changes to this chart for everyone, then opens the new detailed chart. Go ahead?")) return;
    setMaking(key);
    setMessage(null);
    const res = await createStepChart({ parentId: workflow.id, name: s.label, lane });
    if ("error" in res) { setMaking(null); setMessage({ ok: false, text: res.error }); return; }
    const next = { ...draft, steps: draft.steps.map((x) => (x.key === key ? { ...x, drill_id: res.id } : x)) };
    setDraft(next);
    const ok = await save(next);
    setMaking(null);
    if (ok) { setDraft(null); router.push(`/map/${res.id}?edit=1`); }
  }
  function openSubChart(id: string) {
    if (dirty && !window.confirm("Leave without saving your changes to this chart?")) return;
    setDraft(null);
    router.push(`/map/${id}`);
  }

  async function restore(id: number) {
    setSaving(true);
    const { error } = await createClient().rpc("restore_workflow_version", { version_id: id });
    setSaving(false);
    if (error) { setMessage({ ok: false, text: `Didn't restore: ${error.message}` }); return; }
    setDraft(null);
    setSelKey(null);
    router.refresh();
  }

  useEffect(() => {
    if (autoEdit && isAdmin) startEditing();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // After a save or restore, pick up the fresh chart from the server.
  useEffect(() => {
    if (draft && !dirty) setDraft({ lanes: structuredClone(workflow.lanes), edges: structuredClone(workflow.edges), steps: structuredClone(steps) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workflow, steps]);
  const [selKey, setSelKey] = useState<string | null>(null);
  // Step whose name is being typed right on its tile (edit mode).
  const [naming, setNaming] = useState<{ key: string; was: string } | null>(null);
  function startNaming(key: string) {
    const s = draft?.steps.find((x) => x.key === key);
    if (s) setNaming({ key, was: s.label });
  }
  const [viewAs, setViewAs] = useState<string>("all"); // admins only: preview a role
  const [zoom, setZoom] = useState<number | null>(null); // null = fit the whole chart

  const who: Viewer | null = useMemo(() => {
    if (!isAdmin) return viewer;
    if (editing) return null;
    if (viewAs === "all") return null;
    const r = roles.find((x) => String(x.id) === viewAs);
    return r ? { roleId: r.id, deptId: r.department_id } : null;
  }, [isAdmin, viewAs, viewer, roles, editing]);

  const mine = (s: Step) =>
    !who || s.type === "terminal" ||
    (s.owner_role_id !== null && s.owner_role_id === who.roleId) ||
    (s.owner_department_id !== null && s.owner_department_id === who.deptId);

  const geo = useMemo(() => {
    const laneY: Record<string, { y: number; rows: number }> = {};
    let y = 0;
    for (const l of wf.lanes) { const rows = l.rows || 1; laneY[l.key] = { y, rows }; y += rows * ROWH; }
    const cols = Math.max(0, ...st.map((s) => s.col)) + 1 + (editing ? 1 : 0);
    const W = HEAD + cols * COLW + 4, H = y;
    const pos: Record<string, Pos> = {};
    for (const s of st) {
      const ly = laneY[s.lane] ?? laneY[wf.lanes[0]?.key];
      if (!ly) continue;
      pos[s.key] = { x: HEAD + s.col * COLW + COLW / 2, y: ly.y + s.row * ROWH + ROWH / 2 + 12, s };
    }
    const routes = wf.edges
      .map((e, ei) => (pos[e.from] && pos[e.to] ? { ...route(pos[e.from], pos[e.to], e, wf.routing === "vertical"), ei } : null))
      .filter((r) => r !== null);
    return { laneY, W, H, pos, routes, paths: withJumps(routes) };
  }, [wf, st, editing]);

  // Viewing: the arrow keys walk the chart along its arrows (Left also goes back).
  const svgWrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (editing || !selKey) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "SELECT" || t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || !isArrowKey(e.key)) return;
      e.preventDefault();
      const arrows = geo.routes.map((r) => ({ from: wf.edges[r.ei].from, to: wf.edges[r.ei].to, pts: r.pts }));
      const k = stepByArrowKey(selKey, e.key, arrows);
      if (!k) return;
      setSelKey(k);
      // Keep the step in view and give it keyboard focus.
      const node = svgWrap.current?.querySelector<SVGGElement>(`[data-step="${CSS.escape(k)}"]`);
      node?.focus({ preventScroll: true });
      node?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editing, selKey, geo, wf]);

  // Pointer position in chart units.
  function toChart(e: { clientX: number; clientY: number }) {
    const m = svgRef.current?.getScreenCTM();
    if (!m) return { x: 0, y: 0 };
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  }

  function onStepDown(e: ReactPointerEvent<SVGGElement>, key: string) {
    if (!editing) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = toChart(e);
    setDrag({ key, dx: 0, dy: 0, x0: p.x, y0: p.y });
  }

  function onStepMove(e: ReactPointerEvent<SVGGElement>) {
    if (!drag) return;
    const p = toChart(e);
    setDrag({ ...drag, dx: p.x - drag.x0, dy: p.y - drag.y0 });
  }

  // Drop: snap to the column, lane and row under the pointer.
  function onStepUp(e: ReactPointerEvent<SVGGElement>) {
    if (!drag || !draft) return;
    const d = drag;
    setDrag(null);
    // A click on a step that is already picked opens its name for typing.
    if (Math.hypot(d.dx, d.dy) < 5) { if (selKey === d.key) startNaming(d.key); else pickStep(d.key); return; }
    const p = toChart(e);
    // Snap the box's centre to the nearest half step, so a step can sit between two columns or rows.
    const half2 = (v: number) => Math.round(v * 2) / 2;
    const P = geo.pos[d.key];
    const cx = (P?.x ?? p.x) + d.dx, cy = (P?.y ?? p.y) + d.dy;
    const col = Math.max(0, half2((cx - HEAD) / COLW - 0.5));
    let lane = wf.lanes[wf.lanes.length - 1], row = 0;
    for (const l of wf.lanes) {
      const ly = geo.laneY[l.key];
      if (p.y < ly.y + ly.rows * ROWH || l === lane) {
        lane = l;
        row = Math.max(0, Math.min(ly.rows - 1, half2((cy - ly.y - 12) / ROWH - 0.5)));
        break;
      }
    }
    update({ ...draft, steps: draft.steps.map((s) => (s.key === d.key ? { ...s, col, row, lane: lane.key } : s)) });
    pickStep(d.key);
  }

  // ----- Adding a step right on the chart -----
  // The "+" buttons open a column for the new step and slide the rest of the chart along.
  type Plus = { id: string; x: number; y: number; title: string; run: () => void };
  function insert(make: (c: Draft, s: Step) => Pick<Draft, "steps" | "edges"> | null) {
    if (!draft) return;
    const key = newKey();
    const next = make(draft, blankStep(key, draft.lanes[0]?.key ?? "", 0, 0));
    if (!next) return;
    update({ ...draft, ...next });
    pickStep(key);
    setNaming({ key, was: "New step" });
  }
  const pluses: Plus[] = [];
  // Connection dots on the picked step: drag one onto another step to draw a new arrow.
  const dots: [number, number, Side][] = [];
  if (editing && !drag && !edrag && !naming && selKey && geo.pos[selKey]) {
    for (const sd of SIDES) { const [x, y] = anchor(boxOf(geo.pos[selKey]), sd); dots.push([x, y, sd]); }
  }
  if (editing && !drag && !edrag) {
    const incoming = new Set(draft.edges.map((e) => e.to));
    const sideBtn = (s: Step, where: "before" | "after") => {
      const P = geo.pos[s.key];
      if (!P) return;
      const hw = half(s).w;
      pluses.push({
        id: `${where}-${s.key}`, x: P.x + (where === "before" ? -hw - 7 : hw + 7), y: P.y,
        title: where === "before" ? `Add a step before "${s.label}"` : `Add a step after "${s.label}"`,
        run: () => insert((c, n) => (where === "before" ? insertBefore(c, s.key, n) : insertAfter(c, s.key, n))),
      });
    };
    for (const s of draft.steps) {
      // The front of the chart. A picked step shows its connection dots instead.
      if (s.key !== selKey && !incoming.has(s.key)) sideBtn(s, "before");
    }
    for (const r of geo.routes) {
      if (r.ei === selEdge) continue; // that arrow shows its reshaping handles instead
      // The middle of the arrow's longest straight part.
      let best = { len: -1, x: 0, y: 0 };
      r.pts.slice(1).forEach((Q, k) => {
        const P = r.pts[k], len = Math.hypot(Q[0] - P[0], Q[1] - P[1]);
        if (len > best.len) best = { len, x: (P[0] + Q[0]) / 2, y: (P[1] + Q[1]) / 2 };
      });
      if (pluses.some((p) => Math.hypot(p.x - best.x, p.y - best.y) < 18)) continue;
      if (dots.some(([x, y]) => Math.hypot(x - best.x, y - best.y) < 20)) continue; // keep clear of the connection dots
      const SP = selKey ? geo.pos[selKey] : undefined; // keep clear of the "Detailed chart" button
      if (SP && Math.abs(best.x - SP.x) < 75 && Math.abs(best.y - (SP.y - half(SP.s).h - 20)) < 20) continue;
      const e = draft.edges[r.ei];
      const a = draft.steps.find((s) => s.key === e.from), b = draft.steps.find((s) => s.key === e.to);
      pluses.push({
        id: `arrow-${r.ei}`, x: best.x, y: best.y,
        title: `Add a step between "${a?.label ?? ""}" and "${b?.label ?? ""}"`,
        run: () => insert((c, n) => insertOnArrow(c, r.ei, n)),
      });
    }
  }

  function pickStep(k: string | null) { setSelKey(k); setSelEdge(null); if (k !== naming?.key) setNaming(null); }
  function pickEdge(i: number) { setSelEdge(i); setSelKey(null); }

  // ----- Reshaping an arrow -----
  // Each end sits on one of a step's 4 connection points (the middle of a side),
  // and the line is made of straight arms that can be slid sideways.
  // Turn an automatic arrow into a shaped one with the same arms. Returns null
  // when its arms can't be kept as they are (it then takes the standard shape).
  function materialize(e: Edge, pts: Pt[]): { edge: Edge; same: boolean } {
    if (e.via?.length) return { edge: e, same: true };
    const A = boxOf(geo.pos[e.from]), B = boxOf(geo.pos[e.to]);
    const fromSide = e.fromSide ?? nearestSide(A, pts[0]), toSide = e.toSide ?? nearestSide(B, pts[pts.length - 1]);
    const base = { ...e, route: undefined, exit: undefined, fromSide, toSide };
    const trial = { ...base, via: pts.slice(1, -1).map(([x, y]) => pxToGrid(x, y)) };
    if (trial.via.length && customRoute(A, B, trial, gridToPx)?.length === pts.length) return { edge: trial, same: true };
    const elbow = customRoute(A, B, base, gridToPx) ?? pts;
    return { edge: { ...base, via: elbow.slice(1, -1).map(([x, y]) => pxToGrid(x, y)) }, same: false };
  }

  function onHandleDown(ev: ReactPointerEvent<SVGElement>, i: number, kind: "from" | "to" | "arm", k: number) {
    if (!draft) return;
    ev.stopPropagation();
    ev.preventDefault(); // no text selection or native drag, which would cancel the pointer
    handledAt.current = Date.now();
    const r = geo.routes.find((x) => x.ei === i);
    if (!r) return;
    const e = draft.edges[i];
    if (kind === "from" || kind === "to") {
      svgRef.current?.setPointerCapture(ev.pointerId);
      setEdrag({ i, kind, vi: -1, edge: e, moved: false });
      return;
    }
    const m = materialize(e, r.pts);
    if (!m.same) { update({ ...draft, edges: draft.edges.map((x, j) => (j === i ? clean(m.edge) : x)) }); return; }
    svgRef.current?.setPointerCapture(ev.pointerId);
    setEdrag({ i, kind: "via", vi: k, edge: m.edge, moved: false });
  }

  function onHandleMove(ev: ReactPointerEvent<SVGSVGElement>) {
    if (!edrag || !draft) return;
    const p = toChart(ev);
    const e = edrag.edge, orig = draft.edges[edrag.i];
    if (edrag.kind === "via") {
      // Slide arm k (between points k and k+1, which are bends k-1 and k) sideways.
      const via = [...(e.via ?? [])], a = edrag.vi - 1, b = edrag.vi;
      if (!via[a] || !via[b]) return;
      const g = pxToGrid(p.x, p.y);
      if (Math.abs(via[a][0] - via[b][0]) < 1e-6) {
        const c = Math.round(g[0] * 8) / 8;
        via[a] = [c, via[a][1]]; via[b] = [c, via[b][1]];
      } else {
        const r = Math.round(g[1] * 8) / 8;
        via[a] = [via[a][0], r]; via[b] = [via[b][0], r];
      }
      setEdrag({ ...edrag, edge: { ...e, via }, moved: true });
      return;
    }
    // An end: drop it on another step to reconnect, or near its step to pick a connection point.
    const end = edrag.kind === "from" ? "from" : "to", other = end === "from" ? e.to : e.from;
    const sideKey = end === "from" ? "fromSide" : "toSide";
    let key = orig[end];
    for (const s of draft.steps) {
      const P = geo.pos[s.key];
      if (!P || s.key === other) continue;
      const b = boxOf(P);
      if (Math.abs(p.x - b.x) <= b.hw + 8 && Math.abs(p.y - b.y) <= b.hh + 8) { key = s.key; break; }
    }
    const P = geo.pos[key];
    if (!P) return;
    const side = nearestSide(boxOf(P), p);
    const same = key === orig[end] && side === orig[sideKey];
    setEdrag({ ...edrag, moved: true, edge: { ...orig, route: undefined, exit: undefined, [end]: key, [sideKey]: side, via: same ? orig.via : undefined } });
  }

  // ----- Drawing a new arrow from a connection dot -----
  const [link, setLink] = useState<{ from: string; side: Side; x: number; y: number } | null>(null);
  const stepAt = (p: { x: number; y: number }, not: string) =>
    draft?.steps.find((s) => {
      const P = geo.pos[s.key];
      if (!P || s.key === not) return false;
      const b = boxOf(P);
      return Math.abs(p.x - b.x) <= b.hw + 8 && Math.abs(p.y - b.y) <= b.hh + 8;
    }) ?? null;
  function onDotDown(ev: ReactPointerEvent<SVGElement>, side: Side) {
    if (!draft || !selKey) return;
    ev.stopPropagation();
    ev.preventDefault();
    handledAt.current = Date.now();
    svgRef.current?.setPointerCapture(ev.pointerId);
    const p = toChart(ev);
    setLink({ from: selKey, side, x: p.x, y: p.y });
  }
  function onLinkMove(ev: ReactPointerEvent<SVGSVGElement>) {
    if (!link) return;
    const p = toChart(ev);
    setLink({ ...link, x: p.x, y: p.y });
  }
  function onLinkUp() {
    if (!link || !draft) return;
    const l = link;
    setLink(null);
    handledAt.current = Date.now();
    const target = stepAt(l, l.from);
    if (target) {
      // Dropped on a step: a new arrow to the side it was dropped nearest.
      if (draft.edges.some((e) => e.from === l.from && e.to === target.key)) { setMessage({ ok: false, text: "Those two steps already have an arrow between them." }); return; }
      const edge: Edge = { from: l.from, to: target.key, fromSide: l.side, toSide: nearestSide(boxOf(geo.pos[target.key]), l) };
      update({ ...draft, edges: [...draft.edges, edge] });
      pickEdge(draft.edges.length);
      return;
    }
    // Dropped on empty space: a new step there, joined by the arrow.
    const [ax, ay] = anchor(boxOf(geo.pos[l.from]), l.side);
    if (Math.hypot(l.x - ax, l.y - ay) < 40) return;
    const half2 = (v: number) => Math.round(v * 2) / 2;
    const col = Math.max(0, half2((l.x - HEAD) / COLW - 0.5));
    let lane = wf.lanes[wf.lanes.length - 1], row = 0;
    for (const ln of wf.lanes) {
      const ly = geo.laneY[ln.key];
      if (l.y < ly.y + ly.rows * ROWH || ln === lane) { lane = ln; row = Math.max(0, Math.min(ly.rows - 1, half2((l.y - ly.y - 12) / ROWH - 0.5))); break; }
    }
    const key = newKey();
    update({ ...draft, steps: [...draft.steps, blankStep(key, lane.key, col, row)], edges: [...draft.edges, { from: l.from, to: key, fromSide: l.side }] });
    pickStep(key);
    setNaming({ key, was: "New step" });
  }

  function deleteEdge(i: number) {
    if (!draft || !draft.edges[i]) return;
    update({ ...draft, edges: draft.edges.filter((_, j) => j !== i) });
    setSelEdge(null);
  }
  // Delete or Backspace removes the picked arrow.
  useEffect(() => {
    if (!editing || selEdge === null) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "SELECT" || t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); deleteEdge(selEdge); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function onHandleUp() {
    if (!edrag || !draft) return;
    const d = edrag;
    setEdrag(null);
    handledAt.current = Date.now();
    if (!d.moved) return;
    update({ ...draft, edges: draft.edges.map((e, j) => (j === d.i ? clean(d.edge) : e)) });
  }

  const sopById = new Map(sops.map((s) => [s.id, s]));
  const laneOf = (key: string) => wf.lanes.find((l) => l.key === key) ?? wf.lanes[0];
  const sel = st.find((s) => s.key === selKey) ?? null;
  const myCount = st.filter((s) => s.type !== "terminal" && s.sop_id && mine(s)).length;
  const written = st.filter((s) => s.type !== "terminal" && s.sop_id && mine(s) && sopById.has(s.sop_id)).length;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          {isAdmin && !editing && (
            <label className="flex items-center gap-2">
              <span className="font-semibold text-muted">Viewing as</span>
              <select value={viewAs} onChange={(e) => setViewAs(e.target.value)}
                className="h-9 rounded-lg border border-line bg-surface px-2">
                <option value="all">Admin (all roles)</option>
                {roles.filter((r) => r.department_id !== null).map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            </label>
          )}
          {editing && <span className="rounded bg-caution-bg px-2 py-1 font-semibold text-caution">Editing{dirty ? " · unsaved changes" : ""}</span>}
          <div className="flex-1" />
          {isAdmin && !editing && (
            <button type="button" onClick={startEditing} className="h-9 rounded-lg bg-ink px-4 font-semibold text-on-ink">Edit chart</button>
          )}
          <div className="flex overflow-hidden rounded-lg border border-line">
            <button type="button" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(0.4, (z ?? 1) - 0.15))}
              className="h-9 w-9 bg-surface font-semibold">−</button>
            <button type="button" onClick={() => setZoom(null)} className="h-9 border-x border-line bg-surface px-3 font-semibold">
              {zoom === null ? "Fit" : `${Math.round(zoom * 100)}%`}
            </button>
            <button type="button" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(2, (z ?? 1) + 0.15))}
              className="h-9 w-9 bg-surface font-semibold">+</button>
          </div>
        </div>

        <div ref={svgWrap} className="overflow-auto rounded-xl bg-surface border border-line">
          <svg ref={svgRef} onPointerMove={edrag ? onHandleMove : link ? onLinkMove : undefined} onPointerUp={edrag ? onHandleUp : link ? onLinkUp : undefined}
            onClick={(e) => { if (Date.now() - handledAt.current < 400) return; if (editing && e.target === e.currentTarget) pickStep(null); }} viewBox={`0 0 ${geo.W} ${geo.H}`} width={zoom === null ? "100%" : geo.W * zoom} height={zoom === null ? undefined : geo.H * zoom} role="img"
            aria-label={`${workflow.name} flowchart`} className={`block ${editing ? "select-none" : ""}`}>
            <defs>
              <marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0,0 L10,5 L0,10 z" style={{ fill: "var(--muted)" }} />
              </marker>
              <marker id="arr-sel" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M0,0 L10,5 L0,10 z" style={{ fill: "var(--accent)" }} />
              </marker>
            </defs>
            {wf.lanes.map((l, i) => {
              const ly = geo.laneY[l.key];
              return (
                <g key={l.key}>
                  <rect x={0} y={ly.y} width={geo.W} height={ly.rows * ROWH} onClick={() => editing && pickStep(null)} style={{ fill: i % 2 ? "var(--lane-b)" : "var(--lane-a)" }} />
                  <line x1={0} y1={ly.y} x2={geo.W} y2={ly.y} style={{ stroke: "var(--line)" }} />
                  <rect x={0} y={ly.y + 8} width={4} height={ly.rows * ROWH - 16} rx={2} style={{ fill: v(l.color) }} />
                  <text x={14} y={ly.y + 22} className="font-mono text-[13px] font-medium uppercase tracking-wider" style={{ fill: v(l.color) }}>
                    {l.label}
                  </text>
                </g>
              );
            })}
            {geo.paths.map((d, i) => (
              <g key={i}>
                {editing && (
                  <path d={d} className="cursor-pointer" onClick={() => pickEdge(geo.routes[i].ei)}
                    style={{ fill: "none", stroke: "transparent", strokeWidth: 14 }} />
                )}
                <path d={d} markerEnd={selEdge === geo.routes[i].ei ? "url(#arr-sel)" : "url(#arr)"} className="pointer-events-none"
                  style={{ fill: "none", stroke: selEdge === geo.routes[i].ei ? "var(--accent)" : "var(--muted)", strokeWidth: selEdge === geo.routes[i].ei ? 2.5 : 1.5 }} />
                {geo.routes[i].label && geo.routes[i].lx !== undefined && (
                  <text x={geo.routes[i].lx} y={geo.routes[i].ly} className="font-mono text-[12.5px]" style={{ fill: "var(--muted)" }}>
                    {geo.routes[i].label}
                  </text>
                )}
              </g>
            ))}
            {st.map((s) => {
              const P = geo.pos[s.key];
              if (!P) return null;
              const c = laneOf(s.lane).color;
              const term = s.type === "terminal";
              const fill = term ? "var(--surface)" : vbg(c);
              const stroke = term ? "var(--muted)" : v(c);
              const width = selKey === s.key ? 3 : 1.5;
              const lines = wrap(s.label, s.type === "decision" ? 10 : 15);
              const tw = half(s).w;
              return (
                <g key={s.key} data-step={s.key} tabIndex={0} role="button" aria-label={`${s.label}, ${laneOf(s.lane).label}`}
                  onClick={() => { if (!editing) setSelKey(s.key); }}
                  onPointerDown={(e) => onStepDown(e, s.key)} onPointerMove={onStepMove} onPointerUp={onStepUp}
                  transform={drag?.key === s.key ? `translate(${drag.dx},${drag.dy})` : undefined}
                  onDoubleClick={() => { if (editing) { pickStep(s.key); startNaming(s.key); } }}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter" && e.key !== " " && e.key !== "F2") return;
                    e.preventDefault();
                    if (editing && (selKey === s.key || e.key === "F2")) { pickStep(s.key); startNaming(s.key); } else setSelKey(s.key);
                  }}
                  className={`${editing ? (drag?.key === s.key ? "cursor-grabbing" : "cursor-grab") : "cursor-pointer"} outline-none transition-opacity focus-visible:[&>.shape]:stroke-[3] ${editing ? "touch-none" : ""}`}
                  style={{ opacity: mine(s) ? 1 : 0.22 }}>
                  {s.type === "decision" ? (
                    <polygon className="shape" points={`${P.x},${P.y - 42} ${P.x + 60},${P.y} ${P.x},${P.y + 42} ${P.x - 60},${P.y}`}
                      style={{ fill, stroke, strokeWidth: width }} />
                  ) : term ? (
                    <rect className="shape" x={P.x - tw} y={P.y - 18} width={tw * 2} height={36} rx={18} style={{ fill, stroke, strokeWidth: width }} />
                  ) : (
                    <>
                      {s.drill_id && (
                        <rect x={P.x - NW / 2 + 5} y={P.y - NH / 2 + 5} width={NW} height={NH} rx={6}
                          style={{ fill, stroke, strokeWidth: 1.5 }} />
                      )}
                      <rect className="shape" x={P.x - NW / 2} y={P.y - NH / 2} width={NW} height={NH} rx={6}
                        strokeDasharray={s.type === "placeholder" ? "5 4" : undefined}
                        style={{ fill, stroke, strokeWidth: width }} />
                    </>
                  )}
                  {naming?.key !== s.key && lines.map((ln, i) => (
                    <text key={i} x={P.x} y={P.y + (i - (lines.length - 1) / 2) * 17 + 5} textAnchor="middle"
                      className="pointer-events-none text-[15px]" style={{ fill: "var(--foreground)" }}>
                      {ln}
                    </text>
                  ))}
                  {s.note && isAdmin && (
                    <circle cx={P.x + (s.type === "decision" ? 40 : NW / 2 - 8)} cy={P.y - (s.type === "decision" ? 26 : NH / 2 - 8)} r={4}
                      style={{ fill: "var(--warn)" }} />
                  )}
                </g>
              );
            })}
            {editing && naming && geo.pos[naming.key] && (() => {
              const P = geo.pos[naming.key], h = half(P.s);
              // A decision's text area sits inside the diamond.
              const w = P.s.type === "decision" ? 84 : h.w * 2 - 8, ht = P.s.type === "decision" ? 52 : h.h * 2 - 6;
              const setLabel = (label: string) => update({ ...draft, steps: draft.steps.map((x) => (x.key === naming.key ? { ...x, label } : x)) });
              return (
                <foreignObject x={P.x - w / 2} y={P.y - ht / 2} width={w} height={ht}>
                  <textarea aria-label="Step name" autoFocus value={P.s.label}
                    onFocus={(e) => e.currentTarget.select()}
                    onPointerDown={(e) => e.stopPropagation()}
                    onChange={(e) => setLabel(e.target.value.replace(/\n/g, " "))}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); setNaming(null); }
                      if (e.key === "Escape") { e.preventDefault(); setLabel(naming.was); setNaming(null); }
                    }}
                    onBlur={() => setNaming(null)}
                    className="h-full w-full resize-none rounded-md border-0 bg-transparent p-1 text-center text-[15px] leading-[17px] outline-2 outline-accent"
                    style={{ color: "var(--foreground)", outlineStyle: "solid" }} />
                </foreignObject>
              );
            })()}
            {editing && !drag && !edrag && !naming && sel && sel.type !== "terminal" && geo.pos[sel.key] && (() => {
              const P = geo.pos[sel.key], h = half(sel);
              const has = !!sel.drill_id;
              const text = making === sel.key ? "Making…" : has ? "Open detailed chart →" : "+ Detailed chart";
              const w = text.length * 7 + 20, y = P.y - h.h - 20;
              const run = () => (has ? openSubChart(sel.drill_id!) : makeSubChart(sel.key));
              return (
                <g role="button" tabIndex={0} className="group cursor-pointer outline-none"
                  aria-label={has ? `Open the detailed chart for "${sel.label}"` : `Make a detailed chart for "${sel.label}"`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => { e.stopPropagation(); handledAt.current = Date.now(); run(); }}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); run(); } }}>
                  <title>{has ? "Open this step's detailed chart" : "Make a detailed chart for this step and open it"}</title>
                  <rect x={P.x - w / 2} y={y - 11} width={w} height={22} rx={11}
                    className="transition-[filter] group-hover:brightness-110 group-focus-visible:[stroke-width:3]"
                    style={{ fill: "var(--accent)", stroke: "var(--accent)", strokeWidth: 1 }} />
                  <text x={P.x} y={y + 4.5} textAnchor="middle" className="pointer-events-none text-[12.5px] font-semibold" style={{ fill: "#fff" }}>{text}</text>
                </g>
              );
            })()}
            {link && (() => {
              const [ax, ay] = anchor(boxOf(geo.pos[link.from]), link.side);
              const t = stepAt(link, link.from);
              const tb = t ? boxOf(geo.pos[t.key]) : null;
              const [bx, by] = tb ? anchor(tb, nearestSide(tb, link)) : [link.x, link.y];
              return (
                <g className="pointer-events-none">
                  {tb && <rect x={tb.x - tb.hw - 4} y={tb.y - tb.hh - 4} width={tb.hw * 2 + 8} height={tb.hh * 2 + 8} rx={8}
                    style={{ fill: "none", stroke: "var(--accent)", strokeWidth: 2, strokeDasharray: "4 3" }} />}
                  <line x1={ax} y1={ay} x2={bx} y2={by} markerEnd="url(#arr-sel)" style={{ stroke: "var(--accent)", strokeWidth: 2, strokeDasharray: "6 4" }} />
                </g>
              );
            })()}
            {!link && dots.map(([x, y, sd]) => (
              <circle key={sd} cx={x} cy={y} r={5.5} className="cursor-crosshair touch-none"
                onPointerDown={(e) => onDotDown(e, sd)}
                style={{ fill: "var(--accent)", stroke: "var(--surface)", strokeWidth: 2 }}>
                <title>Drag onto another step to draw an arrow (or onto empty space to make a new step)</title>
              </circle>
            ))}
            {pluses.map((p) => (
              <g key={p.id} role="button" tabIndex={0} aria-label={p.title} className="group cursor-pointer outline-none"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => { e.stopPropagation(); handledAt.current = Date.now(); p.run(); }}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); p.run(); } }}>
                <title>{p.title}</title>
                <circle cx={p.x} cy={p.y} r={14} style={{ fill: "transparent" }} />
                <circle cx={p.x} cy={p.y} r={8.5}
                  className="opacity-80 transition-[opacity,stroke-width] group-hover:opacity-100 group-hover:[stroke-width:2.5] group-focus-visible:[stroke-width:3]"
                  style={{ fill: "var(--surface)", stroke: "var(--accent)", strokeWidth: 1.5 }} />
                <path d={`M${p.x - 4},${p.y} H${p.x + 4} M${p.x},${p.y - 4} V${p.y + 4}`} className="pointer-events-none"
                  style={{ stroke: "var(--accent)", strokeWidth: 2, strokeLinecap: "round" }} />
              </g>
            ))}
            {editing && selEdge !== null && (() => {
              const r = geo.routes.find((x) => x.ei === selEdge);
              if (!r) return null;
              const pts = r.pts, n = pts.length;
              return (
                <g aria-label="Arrow handles">
                  {!edrag && (() => {
                    // Trash can beside the middle of the arrow's longest straight part.
                    let b = { len: -1, x: 0, y: 0, vert: false };
                    pts.slice(1).forEach((Q, k) => {
                      const P = pts[k], len = Math.hypot(Q[0] - P[0], Q[1] - P[1]);
                      if (len > b.len) b = { len, x: (P[0] + Q[0]) / 2, y: (P[1] + Q[1]) / 2, vert: Math.abs(P[0] - Q[0]) < 0.5 };
                    });
                    const x = b.x + (b.vert ? 22 : 0), y = b.y - (b.vert ? 0 : 22);
                    const del = () => deleteEdge(selEdge);
                    return (
                      <g role="button" tabIndex={0} aria-label="Delete this arrow" className="group cursor-pointer outline-none"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => { e.stopPropagation(); handledAt.current = Date.now(); del(); }}
                        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); del(); } }}>
                        <title>Delete this arrow</title>
                        <circle cx={x} cy={y} r={13} className="group-hover:[fill:var(--danger)] group-focus-visible:[stroke-width:3]"
                          style={{ fill: "var(--surface)", stroke: "var(--danger)", strokeWidth: 1.5 }} />
                        {/* trash can */}
                        <path d={`M${x - 5.5},${y - 4} H${x + 5.5} M${x - 2},${y - 4} V${y - 6} H${x + 2} V${y - 4} M${x - 4.5},${y - 4} L${x - 3.7},${y + 6} H${x + 3.7} L${x + 4.5},${y - 4} M${x - 1.3},${y - 1.5} V${y + 3.5} M${x + 1.3},${y - 1.5} V${y + 3.5}`}
                          className="pointer-events-none group-hover:[stroke:#fff]"
                          style={{ fill: "none", stroke: "var(--danger)", strokeWidth: 1.4, strokeLinecap: "round", strokeLinejoin: "round" }} />
                      </g>
                    );
                  })()}
                  {edrag && edrag.kind !== "via" && (() => {
                    // The 4 connection points of the step the dragged end is on.
                    const end = edrag.kind === "from" ? "from" : "to";
                    const P = geo.pos[edrag.edge[end]];
                    if (!P) return null;
                    const on = edrag.edge[end === "from" ? "fromSide" : "toSide"];
                    return SIDES.map((sd) => {
                      const [x, y] = anchor(boxOf(P), sd);
                      return <circle key={sd} cx={x} cy={y} r={5} className="pointer-events-none"
                        style={{ fill: sd === on ? "var(--accent)" : "var(--surface)", stroke: "var(--accent)", strokeWidth: 1.5 }} />;
                    });
                  })()}
                  {pts.slice(1).map((Q, k) => {
                    const P = pts[k];
                    // Only the arms between two bends slide; the ones on a step stay put.
                    if (k < 1 || k + 1 > n - 2) return null;
                    const len = Math.hypot(Q[0] - P[0], Q[1] - P[1]);
                    if (len < 16) return null;
                    const vert = Math.abs(P[0] - Q[0]) < 0.5;
                    const mx = (P[0] + Q[0]) / 2, my = (P[1] + Q[1]) / 2;
                    return (
                      <rect key={`a${k}`} x={mx - (vert ? 4 : 11)} y={my - (vert ? 11 : 4)} width={vert ? 8 : 22} height={vert ? 22 : 8} rx={4}
                        className={`${vert ? "cursor-ew-resize" : "cursor-ns-resize"} touch-none`}
                        onPointerDown={(e) => onHandleDown(e, selEdge, "arm", k)}
                        style={{ fill: "var(--surface)", stroke: "var(--accent)", strokeWidth: 2 }}>
                        <title>{vert ? "Drag left or right to move this part of the line" : "Drag up or down to move this part of the line"}</title>
                      </rect>
                    );
                  })}
                  {(["from", "to"] as const).map((end) => {
                    const P = end === "from" ? pts[0] : pts[n - 1];
                    return (
                      <circle key={end} cx={P[0]} cy={P[1]} r={8} className="cursor-grab touch-none"
                        onPointerDown={(e) => onHandleDown(e, selEdge, end, 0)}
                        style={{ fill: end === "to" ? "var(--accent)" : "var(--surface)", stroke: "var(--accent)", strokeWidth: 2.5 }}>
                        <title>{end === "from" ? "Drag to another side of the step to change where the arrow starts" : "Drag to another side, or onto another step, to change where the arrow lands"}</title>
                      </circle>
                    );
                  })}
                </g>
              );
            })()}
          </svg>
        </div>

        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
          {wf.lanes.map((l) => (
            <span key={l.key} className="flex items-center gap-1.5">
              <i className="inline-block h-3 w-3 rounded-sm" style={{ background: v(l.color) }} />{l.label}
            </span>
          ))}
          <span className="flex items-center gap-1.5">
            <i className="inline-block h-3 w-3 rounded-sm border-[1.5px] border-muted shadow-[2px_2px_0_var(--muted)]" />
            Has a detailed flowchart
          </span>
          {isAdmin && (
            <span className="flex items-center gap-1.5">
              <i className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: "var(--warn)" }} />Needs confirming
            </span>
          )}
        </div>
      </div>

      <aside className="flex flex-col gap-3 self-start rounded-xl bg-surface p-5 border border-line">
        <h2 className="font-display text-lg font-bold">{editing ? "Edit chart" : "Step details"}</h2>
        {editing ? (
          <ChartEditPanel draft={draft} setDraft={update} selKey={selKey} setSelKey={pickStep}
            selEdge={selEdge !== null && draft.edges[selEdge] ? selEdge : null} setSelEdge={(i) => (i === null ? setSelEdge(null) : pickEdge(i))}
            sopIds={sops.map((x) => x.id)} charts={charts} chartId={workflow.id} roles={roles} departments={departments}
            dirty={dirty} saving={saving} message={message} onSave={() => void save()} onCancel={stopEditing}
            versions={versions} onRestore={restore} productLines={productLines} />
        ) : !sel ? (
          <>
            <p className="text-sm text-muted">
              Click any step to see who owns it and open its SOP. Then use the arrow keys to follow the arrows (Left also goes back).
              {who && " Your steps are in full colour; the rest are faded."}
            </p>
            <dl className="grid grid-cols-[1fr_auto] gap-y-1 text-sm">
              <dt className="text-muted">{who ? "Steps for this role" : "Steps on this chart"}</dt><dd className="font-semibold">{myCount}</dd>
              <dt className="text-muted">SOPs you can open</dt><dd className="font-semibold">{written} of {myCount}</dd>
            </dl>
          </>
        ) : (
          <StepPanel step={sel} lane={laneOf(sel.lane)} sop={sel.sop_id ? sopById.get(sel.sop_id) : undefined}
            canDrill={!!sel.drill_id && readableCharts.includes(sel.drill_id)} isAdmin={isAdmin}
            next={workflow.edges.filter((e) => e.from === sel.key).map((e) => steps.find((x) => x.key === e.to)).filter((x): x is Step => !!x)}
            onPick={setSelKey} />
        )}
      </aside>
    </div>
  );
}

function StepPanel({
  step, lane, sop, canDrill, isAdmin, next, onPick,
}: {
  step: Step;
  lane: { label: string; color: string };
  sop: SopInfo | undefined;
  canDrill: boolean;
  isAdmin: boolean;
  next: Step[];
  onPick: (k: string) => void;
}) {
  return (
    <>
      <h3 className="font-semibold">{step.label}</h3>
      <span className="self-start rounded px-2 py-0.5 text-sm font-semibold" style={{ color: v(lane.color), background: vbg(lane.color) }}>
        {lane.label}
      </span>
      {step.sop_id && (
        sop ? (
          <Link href={`/sops/${sop.id}`} className="flex flex-col rounded-lg p-3 border border-line hover:ring-accent">
            <span className="font-mono text-[11px] tracking-wide text-accent">
              {sop.id} · Rev {sop.revision}{sop.status === "draft" && " · DRAFT"}
            </span>
            <span className="font-semibold">{sop.title}</span>
            <span className="text-sm text-accent">Open SOP →</span>
          </Link>
        ) : (
          <p className="text-sm text-muted">
            {step.sop_id}: no SOP you can open yet.
          </p>
        )
      )}
      {canDrill && step.drill_id && (
        <Link href={`/map/${step.drill_id}`} className="h-10 rounded-lg bg-btn px-4 text-center font-semibold leading-10 text-white">
          Open detailed flowchart
        </Link>
      )}
      {next.length > 0 && (
        <div className="flex flex-col gap-1 text-sm">
          <span className="font-semibold text-muted">Next</span>
          {next.map((n) => (
            <button key={n.key} type="button" onClick={() => onPick(n.key)} className="text-left text-accent underline">
              {n.label}
            </button>
          ))}
        </div>
      )}
      {isAdmin && step.note && (
        <p className="rounded-lg p-3 text-sm" style={{ color: "var(--warn)", background: "var(--warn-bg)" }}>{step.note}</p>
      )}
    </>
  );
}
